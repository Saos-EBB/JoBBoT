import type { Job, JobStatus, ScraperAdapter, ScrapedJob, SourceQuery } from '../scrapers/interface.ts';
import type { Storage } from '../storage/json-store.ts';
import { toJob } from './normalize.ts';
import { jobId } from './hash.ts';
import { checkOnline as checkOnlineDefault, type OnlineVerdict } from './offline-check.ts';
import { sleep } from './fetch-page.ts';

export interface SourceOutcome {
  name: string;
  ok: boolean;
  newCount: number;
  skipCount: number;
  // In diesem Lauf ins Offline-Archiv verschoben (siehe Offline-Durchgang unten).
  offlineCount: number;
  // Aus dem Offline-Archiv zurueckgeholt, weil das Inserat wieder aufgetaucht ist.
  backCount: number;
  // ids der in diesem Lauf neu gespeicherten Jobs — für den Mail-Check danach
  // (lib/mail-check.ts).
  newIds: string[];
  // Teilausfälle des Portals (ScrapeOptions.onHinweis), z. B. "Suche gedrosselt (429)".
  // Auch bei ok:true — ein gedrosseltes Portal liefert ja trotzdem einen Teil.
  hinweise: string[];
  // Reine Scrape-Dauer des Adapters (ohne Warten auf einen Scheduler-Slot).
  dauerMs: number;
  error?: unknown;
}

// Nur diese Status werden archiviert. Ab "generated" steckt eigene Arbeit im Job —
// ein geschriebenes Anschreiben, eine Freigabe, ein Versand. Die wegzusortieren, weil
// das Portal das Inserat gezogen hat, waere falsch: die Bewerbung laeuft ja.
// Nebenwirkung, auf die sich das Zurueckholen stuetzt: aus diesen zwei Status ist der
// Vorzustand verlustfrei ableitbar (siehe zurueckAusArchiv()).
const ARCHIVIERBAR = new Set<JobStatus>(['new', 'triaged']);

// Der Weg zurueck aus dem Archiv. Kein gespeichertes previousStatus noetig: archiviert
// werden ausschliesslich new und triaged, und die beiden unterscheidet genau das Feld,
// das den Unterschied ohnehin traegt — ein getriagter Job hat ein fit, ein ungefilterter
// nicht. Die Ableitung ist damit verlustfrei, solange ARCHIVIERBAR so bleibt.
function zurueckAusArchiv(job: Job): JobStatus {
  return job.fit == null ? 'new' : 'triaged';
}

// Obergrenze fuer Nachprueffungen PRO LAUF. Ohne sie feuerte jeder Scrape-Lauf einen
// Request pro nicht gefundenem Job — beim aktuellen Bestand ~250, davon ~200 an
// LinkedIn. devjobs.at hat beim Nachmessen schon auf den ERSTEN Request mit 429
// geantwortet; ein solcher Schwall setzt den ganzen Scraper aufs Spiel, um ein paar
// Karteileichen zu finden. Was nicht drankommt, kommt beim naechsten Lauf dran.
const MAX_OFFLINE_CHECKS = 25;
const OFFLINE_CHECK_PAUSE_MS = 1000;

export interface RunScrapeOptions {
  names: string[];
  registry: Record<string, ScraperAdapter>;
  queriesFor: (name: string) => SourceQuery[];
  keep?: (job: ScrapedJob) => boolean;
  storage: Storage;
  onProgress?: (name: string, current: number, total: number) => void;
  onUnitDone?: (name: string, items: ScrapedJob[]) => void;
  // Neu gespeicherte Jobs eines Portals, sobald DIESES Portal fertig und gespeichert
  // ist, während die anderen noch scrapen — die Mailsuche kann so gleich anfangen
  // (lib/mail-check.ts mailSucheNebenher).
  onNeu?: (name: string, ids: string[]) => void;
  maxConcurrent?: number;
  maxBrowsers?: number;
  // Injizierbar, damit Tests den Offline-Durchgang ohne Netz durchspielen koennen.
  checkOnline?: (job: { source: string; url: string }) => Promise<OnlineVerdict>;
  maxOfflineChecks?: number;
  offlineCheckPauseMs?: number;
}

// Ein Scheduler statt zwei unabhängiger Semaphoren: acquire() prüft BEIDE Limits
// atomar und committet nur, wenn beide Platz haben — sonst wird gewartet, ohne
// eines der beiden Kontingente teilweise zu belegen. Zwei getrennte Semaphoren
// (erst Browser-Slot, dann Gesamt-Slot) führten im Live-Lauf zu Starvation: ein
// Browser-Adapter griff sich zuerst den knappen Browser-Slot, hing dann aber in
// der Gesamt-Slot-Queue fest — und blockierte damit den zweiten Browser-Adapter
// von seinem eigentlich freien Browser-Slot, teils minutenlang. release() weckt
// alle Wartenden; nur wer beide Limits jetzt erfüllt, kommt tatsächlich durch.
function createScheduler(maxConcurrent: number, maxBrowsers: number) {
  let active = 0;
  let activeBrowsers = 0;
  let queue: (() => void)[] = [];

  function tryAcquire(isBrowser: boolean): boolean {
    if (active >= maxConcurrent) return false;
    if (isBrowser && activeBrowsers >= maxBrowsers) return false;
    active++;
    if (isBrowser) activeBrowsers++;
    return true;
  }

  async function acquire(isBrowser: boolean): Promise<void> {
    while (!tryAcquire(isBrowser)) {
      await new Promise<void>(resolve => queue.push(resolve));
    }
  }

  function release(isBrowser: boolean): void {
    active--;
    if (isBrowser) activeBrowsers--;
    const waiting = queue;
    queue = [];
    waiting.forEach(resolve => resolve());
  }

  return { acquire, release };
}

// Alle Quellen parallel, aber gedrosselt: max `maxConcurrent` Adapter gleichzeitig
// insgesamt, UND max `maxBrowsers` kind:"browser"-Adapter gleichzeitig — nie zwei
// Playwright-Browser parallel, die sich lokal um CPU/Netzwerk streiten. Ein
// Adapter-Fehler stoppt die anderen nicht. Gespeichert wird jedes Portal, sobald es
// fertig ist, aber immer nur eines zur Zeit (eine Kette) — taucht dieselbe Stelle auf
// zwei Portalen auf, zählt sie beim zuerst fertigen als neu, beim anderen als Dublette.
export async function runScrape(options: RunScrapeOptions): Promise<SourceOutcome[]> {
  const {
    names, registry, queriesFor, keep, storage, onProgress, onUnitDone, onNeu,
    maxConcurrent = 2, maxBrowsers = 1,
    checkOnline = checkOnlineDefault,
    maxOfflineChecks = MAX_OFFLINE_CHECKS,
    offlineCheckPauseMs = OFFLINE_CHECK_PAUSE_MS,
  } = options;

  const scheduler = createScheduler(maxConcurrent, maxBrowsers);

  // Ein einziges list() statt eines exists() pro Ergebnis: exists() liest intern vier
  // Ordner-Listings, das waren bei ~250 Treffern ~1000 readdir-Aufrufe pro Lauf.
  // Geladen erst, wenn das erste Portal fertig ist — so knapp wie möglich vor dem
  // Speichern. Bekannte Einschraenkung: liegen fuer eine id ZWEI Dateien (Altbestand aus
  // einer Zeit vor der jetzigen hash.ts, siehe lib/duplicates.ts), gewinnt die zuletzt
  // gelesene — `npm run duplicates` raeumt das auf.
  let bekannt: Map<string, Job> | null = null;
  // Wer in DIESEM Lauf von irgendeiner Quelle geliefert wurde, steht sicher noch online.
  const gesehen = new Set<string>();
  // Nur Quellen, die tatsaechlich liefen UND durchkamen. Eine uebersprungene oder
  // gescheiterte Quelle darf ihren Bestand nicht ins Archiv schieben.
  const gelaufen = new Set<string>();
  const outcomes: SourceOutcome[] = new Array(names.length);

  const hinweise: string[][] = names.map(() => []);
  const dauer: number[] = names.map(() => 0);

  const speichere = async (i: number, items: ScrapedJob[]) => {
    const name = names[i];
    bekannt ??= new Map((await storage.list()).map(j => [j.id, j]));
    gelaufen.add(name);
    let newCount = 0, skipCount = 0, backCount = 0;
    const newIds: string[] = [];
    for (const scraped of items) {
      const id = jobId(scraped);
      gesehen.add(id);
      const vorhanden = bekannt.get(id);
      if (vorhanden) {
        skipCount++;
        // Wieder da: das Inserat steht erneut in den Suchergebnissen, also war das
        // Archivieren entweder verfrueht oder die Stelle ist neu ausgeschrieben.
        // Nur `status` wird zurueckgesetzt — Beschreibung, email und alles andere
        // bleiben, wie sie sind (storage.update() merged auf den Diskstand).
        if (vorhanden.status === 'offline') {
          const zurueck = await storage.update(id, { status: zurueckAusArchiv(vorhanden) });
          bekannt.set(id, zurueck);
          backCount++;
        }
      }
      else {
        const job = toJob(scraped);
        await storage.save(job);
        // Sofort in die Map, sonst zaehlt dieselbe Stelle aus einer zweiten Quelle
        // im selben Lauf noch einmal als "neu".
        bekannt.set(id, job);
        newIds.push(id);
        newCount++;
      }
    }
    outcomes[i] = { name, ok: true, newCount, skipCount, offlineCount: 0, backCount, newIds, hinweise: hinweise[i], dauerMs: dauer[i] };
    if (newIds.length) onNeu?.(name, newIds);
  };

  let kette = Promise.resolve();
  await Promise.all(names.map(async (name, i) => {
    let items: ScrapedJob[];
    try {
      // Ohne diese Zeile wurde aus einem Portalnamen ohne Adapter ein
      // "Cannot read properties of undefined (reading 'kind')" — als Quellen-Fehlschlag
      // getarnt, ohne zu sagen woran es lag.
      const adapter = registry[name];
      if (!adapter) throw new Error(`Kein Adapter für Quelle "${name}" — bekannt sind: ${Object.keys(registry).join(', ')}`);
      const isBrowser = adapter.kind === 'browser';
      await scheduler.acquire(isBrowser);
      const t0 = Date.now();
      try {
        items = await adapter.scrape({
          queries: queriesFor(name),
          keep,
          onProgress: (current, total) => onProgress?.(name, current, total),
          onUnitDone: units => onUnitDone?.(name, units),
          onHinweis: text => { hinweise[i].push(text); },
        });
      } finally {
        dauer[i] = Date.now() - t0;
        scheduler.release(isBrowser);
      }
    } catch (error) {
      outcomes[i] = { name, ok: false, newCount: 0, skipCount: 0, offlineCount: 0, backCount: 0, newIds: [], hinweise: hinweise[i], dauerMs: dauer[i], error };
      return;
    }
    await (kette = kette.then(() => speichere(i, items)));
  }));

  // Fürs Archiv den frischen Stand: während des Scrapes kann sich ein Status geändert
  // haben (ab "generated" wird nicht mehr archiviert).
  bekannt = new Map((await storage.list()).map(j => [j.id, j]));
  await archiviereOffline({
    bekannt, gesehen, gelaufen, outcomes, storage,
    checkOnline, maxOfflineChecks, offlineCheckPauseMs,
  });

  return outcomes;
}

interface OfflinePassOptions {
  bekannt: Map<string, Job>;
  gesehen: Set<string>;
  gelaufen: Set<string>;
  outcomes: SourceOutcome[];
  storage: Storage;
  checkOnline: (job: { source: string; url: string }) => Promise<OnlineVerdict>;
  maxOfflineChecks: number;
  offlineCheckPauseMs: number;
}

// Zwei Stufen, absichtlich: "im Lauf nicht gefunden" waehlt die KANDIDATEN aus (gratis,
// die Ergebnisse liegen schon vor), ein Einzelabruf der Job-URL BESTAETIGT jeden davon
// (lib/offline-check.ts).
//
// Warum nicht die billige Stufe allein: "nicht gefunden" heisst hier regelmaessig etwas
// anderes als "offline". Die Suchanfragen sind ueber die Einstellungsseite frei
// editierbar — nach einer Aenderung von "Linz" auf "Wels" waere der halbe Bestand
// nicht gefunden. Dazu kommen Pagination-Deckel: ein vor Wochen gescraptes Inserat
// steht laengst nicht mehr auf Seite 1 und ist trotzdem online. Ein still archivierter
// lebender Job ist ein verpasster Job; ein Lauf zu spaet archivierter kostet nichts.
//
// Warum nicht die teure Stufe allein: das waeren ~250 Extra-Requests pro Lauf.
async function archiviereOffline(options: OfflinePassOptions): Promise<void> {
  const kandidaten = [...options.bekannt.values()]
    .filter(job => ARCHIVIERBAR.has(job.status) && !options.gesehen.has(job.id) && options.gelaufen.has(job.source))
    // Aeltestes Inserat zuerst: dort ist die Trefferquote am hoechsten, und die Reihe
    // leert sich von selbst (was archiviert wird, faellt aus ARCHIVIERBAR heraus und
    // gibt seinen Platz frei). Der Preis dafuer ist ehrlich zu benennen: ein altes,
    // aber dauerhaft lebendes Inserat belegt seinen Platz Lauf fuer Lauf.
    .sort((a, b) => a.scrapedAt.localeCompare(b.scrapedAt))
    .slice(0, options.maxOfflineChecks);

  const perSource = new Map(options.outcomes.map(out => [out.name, out]));

  for (let i = 0; i < kandidaten.length; i++) {
    const job = kandidaten[i];
    // Nur ein GEPRUEFTES Offline-Signal archiviert. 'unbekannt' (Rate-Limit, Timeout,
    // oder eine Quelle ohne nachgemessenen Marker) laesst den Job unangetastet.
    if (await options.checkOnline(job) === 'offline') {
      await options.storage.update(job.id, { status: 'offline' });
      const out = perSource.get(job.source);
      if (out) out.offlineCount++;
    }
    if (i < kandidaten.length - 1 && options.offlineCheckPauseMs > 0) await sleep(options.offlineCheckPauseMs);
  }
}
