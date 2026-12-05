import type { Job } from '../scrapers/interface.ts';
import type { Storage } from '../storage/json-store.ts';
import { filterJob } from './filter.ts';
import type { TriagedDecision } from './filter.ts';
import { writeFilterReport } from './filter-report.ts';
import { loadSettings } from './settings.ts';
import { getProvider } from './llm/index.ts';
import type { FilterMode } from './settings.ts';
import { waehleNachBereich, type BereichWahl } from './bereich-wahl.ts';
import { createBereichClassifier, type BereichClassifier } from './bereich-jev.ts';
import { defaultAsk } from './nimble-client.ts';
import { merkeJevUrteile } from './filter-streit.ts';
import { pruefungFuer, type Pruefung } from './filter-nimble.ts';
import { createFassungsWahl, werteFassung } from './cv-fassung.ts';

// Das Geschwister zu lib/scrape-runner.ts und lib/anschreiben-runner.ts: die eine
// Filter-Schleife, die sich CLI und UI teilen. Vorher stand sie zweimal — in
// scripts/run-filter.ts und im /api/filter-Handler — und beide Kopien waren ungetestet.
//
// Sichtbare Folge dieser Doppelung: nur das CLI rief writeFilterReport(). Ein
// Filter-Lauf aus der UI schrieb nichts nach data/filter-log.md, und damit gingen
// genau die LLM-Urteile verloren, die dort zum Vergleich mit den Regex-Urteilen
// gesammelt werden sollen. Deshalb schreibt jetzt der Runner den Bericht, nicht
// der Aufrufer — vergessen kann ihn so keiner mehr.

export type FilterScope = 'new' | 'all';

export interface RunFilterOptions {
  storage: Storage;
  // "all" triagiert jede vorhandene Job-Datei neu (z.B. nach einer Regel-Änderung),
  // "new" nur die noch ungefilterten.
  scope?: FilterScope;
  // Nur diese Jobs (statt `scope`): npm run scrape filtert so jedes Portal, sobald es
  // fertig ist.
  ids?: string[];
  // Ohne Angabe entscheidet config/settings.json.
  mode?: FilterMode;
  // Nur Jobs dieses Bereichs (lib/bereich-wahl.ts), ohne Angabe 'alle'. IT/Büro braucht
  // eine JEV-Einstufung — noch nicht eingestufte Jobs fragt `klassifiziere` (Default:
  // JEV, lib/bereich-jev.ts) vor dem Filtern, auch im Regex-Modus.
  bereich?: BereichWahl;
  klassifiziere?: BereichClassifier;
  // Während der Einstufung (vor dem eigentlichen Filtern).
  onEinstufung?: (i: number, total: number, job: Job) => void;
  // Basis-URL des LLM-Backends; ungesetzt → Default des aktiven Providers.
  host?: string;
  // Vor dem Urteil — das CLI startet damit seinen Spinner, die UI setzt ihren
  // Fortschrittszustand, bevor der (im JEV-Modus langsame) Aufruf beginnt.
  onProgress?: (i: number, total: number, job: Job) => void;
  // Nach dem Urteil: eine Zeile im Terminal bzw. ein Quadrat im Lade-Grid.
  onDecision?: (decision: TriagedDecision, i: number, total: number) => void;
  // Injizierbar wie checkOnline in lib/scrape-runner.ts, damit Tests den Lauf ohne
  // LLM und ohne Regel-Dateien durchspielen können. Was filterJob() selbst
  // entscheidet, deckt test/filter.test.ts ab — hier geht es um die Schleife.
  filter?: (job: Job) => Promise<TriagedDecision>;
  writeReport?: (decisions: TriagedDecision[], mode: FilterMode) => void;
}

export interface FilterOutcome {
  // Der tatsächlich gelaufene Modus, nicht der angefragte — der Bericht und die
  // Zusammenfassung sollen sagen, was passiert ist, nicht was gewünscht war.
  mode: FilterMode;
  matched: number;
  offstack: number;
  brutal: number;
  decisions: TriagedDecision[];
}

export async function runFilter(options: RunFilterOptions): Promise<FilterOutcome> {
  const {
    storage, scope = 'new', host, onProgress, onDecision,
    writeReport = (decisions, mode) => writeFilterReport(decisions, undefined, mode),
  } = options;

  // Einmal aufgelöst statt pro Job: resolveStrategy() liest sonst für jeden Job
  // config/settings.json neu, und eine Änderung mitten im Lauf beurteilte die zweite
  // Hälfte anders als die erste.
  const mode = options.mode ?? loadSettings().filterMode;
  const filter = options.filter ?? (job => filterJob(job, storage, host, mode));

  // Nur im JEV-Modus (nimble) und nur mit dem echten Filter (Tests injizieren `filter`). Ohne das
  // wertet der Filter einen nicht erreichbaren Server als "kein Urteil" und der Lauf
  // sortiert still alles als offstack ein, statt zu scheitern.
  if (mode !== 'regex' && !options.filter) await getProvider().ensureReady(host);

  const imScope = options.ids
    ? (await Promise.all(options.ids.map(id => storage.get(id)))).filter((j): j is Job => j !== null)
    : await storage.list(scope === 'all' ? undefined : { status: 'new' });
  const bereich = options.bereich ?? 'alle';
  let klassifiziere = options.klassifiziere;
  if (!klassifiziere && (bereich === 'it' || bereich === 'buero')) {
    const jev = createBereichClassifier({ ask: defaultAsk(host) });
    let bereit: Promise<void> | null = null;
    klassifiziere = async job => { bereit ??= getProvider().ensureReady(host); await bereit; return jev(job); };
  }
  let jobs = bereich === 'alle' ? imScope
    : await waehleNachBereich(imScope, bereich, { storage, klassifiziere, onEinstufung: options.onEinstufung });

  // JEV prüft IT, Remote und Büro verschieden (lib/filter-nimble.ts pruefungFuer), jede
  // Prüfung mit eigenem Cache-Präfix. Darum erst alle offenen Standort-Jobs einstufen
  // (ein Block), dann am Stück IT → Remote → Büro (Kevin, 2026-11-15). Ohne
  // Einstufung liefe ein Büro-Job durch die IT-Prüfung und flöge als "IT-Rolle" raus.
  if (mode === 'nimble') {
    // Tests mit eigenem Filter bekommen keinen echten Klassifizierer.
    if (!klassifiziere && !options.filter) {
      const jev = createBereichClassifier({ ask: defaultAsk(host) });
      klassifiziere = job => jev(job);
    }
    const offen = jobs.filter(j => !j.remote && !j.bereich);
    if (klassifiziere) {
      for (let i = 0; i < offen.length; i++) {
        options.onEinstufung?.(i, offen.length, offen[i]);
        const b = await klassifiziere(offen[i]);
        // Kein Urteil → nicht speichern, läuft dann durch die IT-Prüfung.
        if (b) await storage.update(offen[i].id, { bereich: b });
      }
      if (offen.length) jobs = (await Promise.all(jobs.map(j => storage.get(j.id)))).filter((j): j is Job => j !== null);
    }
    const REIHE: Record<Pruefung, number> = { it: 0, remote: 1, buero: 2 };
    jobs = [...jobs].sort((a, b) => REIHE[pruefungFuer(a)] - REIHE[pruefungFuer(b)]);
  }

  const decisions: TriagedDecision[] = [];
  let matched = 0, offstack = 0, brutal = 0;

  for (let i = 0; i < jobs.length; i++) {
    const job = jobs[i];
    onProgress?.(i, jobs.length, job);
    const decision = await filter(job);
    decisions.push(decision);
    if (decision.status === 'matched') matched++;
    else if (decision.status === 'uncertain') offstack++;
    else brutal++;
    onDecision?.(decision, i, jobs.length);
  }

  // Lebenslauf-Fassung für jeden passenden Job (lib/cv-fassung.ts). Im JEV-Modus mit
  // JEV für Zweifelsfälle (das Modell ist ohnehin geladen) und immer neu, sonst nur
  // per Regex und nur, wo noch keine steht.
  const fassung = mode === 'nimble' && !options.filter ? createFassungsWahl(defaultAsk(host)) : null;
  for (const d of decisions) {
    if (d.status === 'filtered_out' || (!fassung && d.job.cvFassung)) continue;
    const cvFassung = fassung ? await fassung(d.job) : werteFassung(d.job).fassung;
    if (cvFassung !== d.job.cvFassung) d.job = await storage.update(d.job.id, { cvFassung });
  }

  // Kein Bericht ohne Entscheidungen: ein leerer Lauf hängt sonst einen Kopf ohne
  // Inhalt ans Log. Entspricht dem bisherigen CLI-Verhalten (es stieg bei 0 Jobs
  // vor dem Schreiben aus).
  if (decisions.length > 0) writeReport(decisions, mode);
  // JEV-Urteile für die Streitfälle Regex ↔ JEV (lib/filter-streit.ts); nur mit dem
  // echten Filter, Tests spritzen ihren eigenen ein.
  if (mode === 'nimble' && !options.filter) {
    await merkeJevUrteile(decisions.map(d => ({ id: d.job.id, status: d.status, grund: d.rejectedBy, pruefung: pruefungFuer(d.job) })));
  }

  return { mode, matched, offstack, brutal, decisions };
}
