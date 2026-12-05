import { extractFromDescription, type HeroldTreffer } from './find-email.ts';
import { websiteAusText, istBewerbungsPostfach } from './impressum.ts';
import { decodeEntitiesOnce } from './normalize-description.ts';
import { adresseZurFirma, cleanAddress } from './mail-check.ts';
import type { MailQuelle } from '../scrapers/interface.ts';

// Adresssuche als Kette (Kevin, 2026-11-14), erste Quelle mit Treffer gewinnt:
//   Standort: Beschreibung → Impressum (Website aus dem Text) → Herold →
//             Impressum (Website von Herold) → firmenabc
//   Remote:   Beschreibung → Impressum (Website aus dem Text)
// firmenabc und Herold kennen nur österreichische Firmen. Das Impressum aus dem Text
// steht vorne: schnell (kein Browser) und von der Firma selbst statt aus einem
// Namensvergleich. Herold vor firmenabc: zweimal gemessen (2026-11-14, je 332 Firmen)
// fand Herold 17 bzw. 20 Adressen, firmenabc keine — jeder Herold-Treffer spart eine
// firmenabc-Suche. Jede Verzeichnis-Adresse muss zur Firma passen (adresseZurFirma) und
// ein Bewerbungs-Postfach sein — die 24 Fehlsendungen vom Herbst kamen aus
// Verzeichnis-Treffern einer fremden Firma.
// Wirft ein Verzeichnis (Timeout, Sperre), ist das kein "nichts gefunden"; ein
// gescheitertes Impressum erst, wenn auch der Rest nichts findet.

export interface Fund { email: string; quelle: MailQuelle }
export interface KettenJob { company: string; description: string; remote?: boolean }
export interface KettenQuellen {
  firmenabc: (company: string) => Promise<string | null>;
  herold: (company: string) => Promise<HeroldTreffer | null>;
  impressum: (domain: string) => Promise<string | null>;
}

function domainVon(url: string | null): string | null {
  if (!url) return null;
  try { return new URL(url).hostname.replace(/^www\./, '').toLowerCase(); } catch { return null; }
}

// ── Die Schritte ─────────────────────────────────────────────────────────────
const firma = (job: KettenJob) => decodeEntitiesOnce(job.company);
const passt = (job: KettenJob, email: string) => adresseZurFirma(cleanAddress(email), firma(job));
const passtDomain = (job: KettenJob, d: string) => adresseZurFirma(`x@${d}`, firma(job));

// Standort-Jobs nehmen die Adresse aus dem eigenen Inserat wie bisher ohne Prüfung (oft
// Personalberater oder Konzern-Postfach); Remote nur, wenn sie zur Firma passt.
export function ausBeschreibung(job: KettenJob): Fund | null {
  const e = extractFromDescription(job.description);
  return e && (!job.remote || passt(job, e)) ? { email: e, quelle: 'beschreibung' } : null;
}
export function websiteAusJob(job: KettenJob): string | null {
  return websiteAusText(job.description, d => passtDomain(job, d));
}
// Herold-Treffer → Adresse (nur passend + Bewerbungs-Postfach) und Website fürs Impressum.
export function ausHerold(job: KettenJob, t: HeroldTreffer | null): { fund: Fund | null; website: string | null } {
  const fund = t?.mail && passt(job, t.mail) && istBewerbungsPostfach(cleanAddress(t.mail)) ? { email: t.mail, quelle: 'herold' as const } : null;
  const web = domainVon(t?.web ?? null);
  return { fund, website: web && passtDomain(job, web) ? web : null };
}

export async function sucheKette(job: KettenJob, q: KettenQuellen): Promise<Fund | null> {
  const text = ausBeschreibung(job);
  if (text) return text;
  // Ein gescheitertes Impressum hält die Kette nicht auf; erst wenn danach nichts
  // gefunden wird, zählt es als Fehler (Job bleibt ungeprüft statt "keine").
  let impFehler: unknown = null;
  const impressum = async (d: string): Promise<Fund | null> => {
    try {
      const e = await q.impressum(d);
      return e ? { email: e, quelle: 'impressum' } : null;
    } catch (err) { impFehler = err; return null; }
  };
  const nichts = () => { if (impFehler) throw impFehler; return null; };

  const website = websiteAusJob(job);
  const ausText = website ? await impressum(website) : null;
  if (ausText) return ausText;
  if (job.remote) return nichts();
  const herold = ausHerold(job, await q.herold(firma(job)));
  if (herold.fund) return herold.fund;
  const ausHeroldWeb = herold.website && herold.website !== website ? await impressum(herold.website) : null;
  if (ausHeroldWeb) return ausHeroldWeb;
  const abc = await q.firmenabc(firma(job));
  return abc ? { email: abc, quelle: 'firmenabc' } : nichts();
}

// ── Viele Firmen auf einmal (Mail-Check) ─────────────────────────────────────
// Kevin, 2026-11-14: nicht jede Firma einzeln durch die ganze Kette, sondern stufenweise
// — firmenabc und Herold je 1 Worker (lieber keine Sperre riskieren), Impressum mit 4
// (jede Firma eine andere Website). Gebaut ohne eigene Warteschlangen: jede Firma läuft
// weiter durch sucheKette, aber jede Quelle steht hinter einem Begrenzer. Wer im
// Impressum nichts findet, reiht sich bei Herold ein, und während Herold die nächste
// Firma sucht, fragt firmenabc schon die vorige ab.
// Ein Fehler (Error) heißt: Suche gescheitert, kein "keine" setzen.
export const WORKER = { firmenabc: 1, herold: 1, impressum: 4 };
export interface LaufQuellen extends KettenQuellen { close(): Promise<void> }

// Höchstens n gleichzeitig, Wartende der Reihe nach. Nach einem Stopp startet nichts mehr.
function begrenzt<A, R>(n: number, fn: (a: A) => Promise<R>, signal?: AbortSignal): (a: A) => Promise<R> {
  let laufend = 0;
  const warten: (() => void)[] = [];
  return async a => {
    while (laufend >= n) await new Promise<void>(r => warten.push(r));
    laufend++;
    try {
      if (signal?.aborted) throw new Error('gestoppt');
      return await fn(a);
    } finally {
      laufend--;
      warten.shift()?.();
    }
  };
}

export async function sucheInStufen<J extends KettenJob>(
  jobs: J[],
  q: KettenQuellen,
  o: { signal?: AbortSignal; onErgebnis: (job: J, e: Fund | null | Error) => Promise<void> },
): Promise<void> {
  const lq: KettenQuellen = {
    firmenabc: begrenzt(WORKER.firmenabc, q.firmenabc, o.signal),
    herold: begrenzt(WORKER.herold, q.herold, o.signal),
    impressum: begrenzt(WORKER.impressum, q.impressum, o.signal),
  };
  await Promise.all(jobs.map(async job => {
    let e: Fund | null | Error;
    try { e = await sucheKette(job, lq); } catch (err) { e = err instanceof Error ? err : new Error(String(err)); }
    if (!o.signal?.aborted) await o.onErgebnis(job, e);
  }));
}
