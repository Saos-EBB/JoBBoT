import { Resolver } from 'node:dns/promises';
import type { Job, MailQuelle } from '../scrapers/interface.ts';
import type { Storage } from '../storage/json-store.ts';
import { sucheInStufen, type LaufQuellen } from './mail-kette.ts';
import { extractFromDescription } from './find-email.ts';

// Mail-Check direkt nach dem Scrape (Kevin: "ein Modul in der Pipeline, das direkt
// alle auf gefundene Mailadresse checkt"): für jeden neu gespeicherten Job eine
// Bewerbungsadresse suchen und die gefundene gleich prüfen.
//
// Ergebnis steht in job.mailCheck:
//   ok     — Adresse da, ihre Domain nimmt Mail an (MX- oder A/AAAA-Eintrag)
//   tot    — Adresse da, aber kaputt: Syntax falsch, Domain existiert nicht oder
//            verweigert Mail ausdrücklich (Null-MX, RFC 7505). Kein Entwurf dorthin.
//   unklar — Adresse da, DNS hat nicht sauber geantwortet (Timeout, SERVFAIL).
//            Zählt NICHT als tot — ein wackliges Netz soll keine Jobs kosten.
//   keine  — gesucht (Kette, lib/mail-kette.ts), nichts gefunden. Der Auto-Entwurf
//            sucht dann nicht noch einmal.
// Fehlt das Feld, wurde nie geprüft (Altbestand, oder die Suche selbst ist gescheitert).
//
// Geprüft wird nur die Domain, nicht das Postfach: ein SMTP-Probe (RCPT TO ohne zu
// senden) wird von vielen Servern geblockt oder als Spam gewertet und kann die eigene
// Absenderadresse auf Sperrlisten bringen. Das Risiko ist es nicht wert.
export type MailCheck = NonNullable<Job['mailCheck']>;
export type DomainVerdict = 'ok' | 'tot' | 'unklar';

const ADDRESS_RE = /^[a-zA-Z0-9._%+-]+@([a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*\.[a-zA-Z]{2,})$/;

// firmenabc liefert den mailto-href roh: "jobs%40firma.at?subject=..." ist möglich.
export function cleanAddress(raw: string): string {
  let s = raw.trim().replace(/^mailto:/i, '').split('?')[0];
  try { s = decodeURIComponent(s); } catch { /* bleibt roh */ }
  return s.replace(/\.+$/, '').toLowerCase();
}

// Passt die Domain einer Adresse zum Firmennamen? Nur für Remote-Jobs verlangt: dort
// kommt die Adresse ausschließlich aus der Beschreibung, und ein Inserat eines
// Personaldienstleisters oder einer Jobbörse nennt oft eine fremde Domain.
// Ein Wort des Firmennamens (ab 3 Zeichen, ohne Rechtsform) muss in einem Teil der
// Domain stecken — oder umgekehrt: "fluencetraining.com" ↔ "Fluence International",
// "jobs.worldline.com" ↔ "Worldline", "soellradl.com" ↔ "Söllradl".
const RECHTSFORM = new Set(['gmbh', 'gesmbh', 'mbh', 'ag', 'kg', 'og', 'eu', 'inc', 'llc', 'ltd', 'limited', 'corp', 'corporation', 'co', 'sa', 'sas', 'bv', 'ab', 'oy', 'plc', 'group', 'gruppe', 'holding', 'international', 'the', 'und', 'and', 'datentechnik', 'engineering', 'software', 'services', 'solutions', 'technologies', 'technology', 'digital']);
const DOMAIN_FUELL = new Set(['jobs', 'job', 'careers', 'career', 'karriere', 'mail', 'email', 'hr', 'recruiting', 'apply', 'www']);

function namensVarianten(s: string): string[] {
  const klein = s.toLowerCase();
  const ohne = klein.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const ersetzt = klein.replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');
  return [...new Set([ohne, ersetzt])];
}

export function adresseZurFirma(email: string, company: string): boolean {
  const domain = email.split('@')[1]?.toLowerCase() ?? '';
  const teile = domain.split('.').slice(0, -1).filter(t => !DOMAIN_FUELL.has(t)).map(t => t.replace(/-/g, ''));
  if (!teile.length) return false;
  const woerter = namensVarianten(company).flatMap(v => v.split(/[^a-z0-9]+/)).filter(w => w.length >= 3 && !RECHTSFORM.has(w));
  const ganz = namensVarianten(company).map(v => v.replace(/[^a-z0-9]/g, ''));
  return teile.some(t => t.length >= 3 && (woerter.some(w => t.includes(w)) || ganz.some(g => g.includes(t))));
}

export interface DnsLookup {
  resolveMx(domain: string): Promise<{ exchange: string; priority: number }[]>;
  resolve4(domain: string): Promise<string[]>;
  resolve6(domain: string): Promise<string[]>;
}

// "Gibt es nicht" vs. "konnte nicht fragen": nur die ersten beiden zählen als tot.
const NICHT_DA = new Set(['ENOTFOUND', 'ENODATA']);
const code = (err: unknown) => (err as { code?: string })?.code ?? '';

function defaultDns(): DnsLookup {
  return new Resolver({ timeout: 5000, tries: 2 });
}

export async function pruefeDomain(email: string, dns: DnsLookup = defaultDns()): Promise<DomainVerdict> {
  const domain = ADDRESS_RE.exec(email)?.[1];
  if (!domain) return 'tot';
  try {
    const mx = await dns.resolveMx(domain);
    // Null-MX: genau ein Eintrag mit leerem Ziel = "diese Domain empfängt keine Mail".
    if (mx.length === 1 && (mx[0].exchange === '' || mx[0].exchange === '.')) return 'tot';
    if (mx.length > 0) return 'ok';
  } catch (err) {
    if (!NICHT_DA.has(code(err))) return 'unklar';
    if (code(err) === 'ENOTFOUND') return 'tot';
  }
  // Kein MX-Eintrag: laut RFC 5321 gilt dann der A/AAAA-Eintrag als Mailserver.
  for (const lookup of [dns.resolve4.bind(dns), dns.resolve6.bind(dns)]) {
    try {
      if ((await lookup(domain)).length > 0) return 'ok';
    } catch (err) {
      if (!NICHT_DA.has(code(err))) return 'unklar';
    }
  }
  return 'tot';
}

export interface MailCheckOptions {
  storage: Storage;
  // Erst erzeugt, wenn eine Firma gesucht werden muss (lib/anschreiben-runner.ts
  // createBrowserQuellen) — steht die Adresse überall im Text, startet nichts.
  quellen: () => LaufQuellen;
  pruefe?: (email: string) => Promise<DomainVerdict>;
  onProgress?: (current: number, total: number, company: string) => void;
  // Stopp-Knopf: danach startet keine Suche mehr. Bisher Gefundenes bleibt gespeichert.
  signal?: AbortSignal;
}

export interface MailCheckOutcome {
  geprueft: number;
  ok: number;
  tot: number;
  unklar: number;
  keine: number;
}

// Was schon über die Firmen bekannt ist, auch von Stellen außerhalb des Laufs:
// Adresse, oder null = schon erfolglos gesucht. Eine Adresse schlägt ein "keine".
// Remote-Jobs zählen nicht mit, in keine Richtung: ihre Firmen sind meist international,
// eine gleichnamige österreichische Firma ist eine andere.
export async function firmenWissen(storage: Storage): Promise<Map<string, string | null>> {
  const wissen = new Map<string, string | null>();
  for (const j of await storage.list()) {
    if (j.remote) continue;
    if (j.email && j.mailCheck !== 'tot') wissen.set(j.company, j.email);
    else if (j.mailCheck === 'keine' && !wissen.has(j.company)) wissen.set(j.company, null);
  }
  return wissen;
}

// Für den Knopf mailSucheX: passende Jobs, die noch nie geprüft wurden, neueste zuerst.
// Schon geprüfte kommen nicht wieder dran; "keine" heißt schon erfolglos gesucht.
export async function offeneMailSuche(storage: Storage, anzahl: number): Promise<string[]> {
  const datum = (j: Job) => Date.parse(j.postedAt ?? j.scrapedAt) || 0;
  return (await storage.list({ status: 'triaged' }))
    .filter(j => (j.fit === 'matched' || j.fit === 'offstack') && !j.mailCheck)
    .sort((a, b) => datum(b) - datum(a))
    .slice(0, anzahl)
    .map(j => j.id);
}

export async function pruefeMailadressen(ids: string[], o: MailCheckOptions): Promise<MailCheckOutcome> {
  const out: MailCheckOutcome = { geprueft: 0, ok: 0, tot: 0, unklar: 0, keine: 0 };
  const pruefe = o.pruefe ?? (email => pruefeDomain(email));
  // Je Firma nur EINE Suche (auch über frühere Läufe) und pro Lauf je Domain nur EINE
  // DNS-Abfrage — eine Firma schreibt oft mehrere Stellen gleichzeitig aus.
  const proFirma = await firmenWissen(o.storage);
  const proDomain = new Map<string, Promise<DomainVerdict>>();
  let fertig = 0;

  const speichere = async (job: Job, roh: string | null, quelle: MailQuelle | undefined) => {
    out.geprueft++;
    o.onProgress?.(++fertig, ids.length, job.company);
    if (!roh) {
      await o.storage.update(job.id, { mailCheck: 'keine' });
      out.keine++;
      return;
    }
    const email = cleanAddress(roh);
    const domain = email.split('@')[1] ?? '';
    if (!proDomain.has(domain)) proDomain.set(domain, pruefe(email));
    const urteil = ADDRESS_RE.test(email) ? await proDomain.get(domain)! : 'tot';
    await o.storage.update(job.id, { email, mailCheck: urteil, mailQuelle: quelle });
    out[urteil]++;
  };

  // 1. Was ohne Suche geht: eigene Adresse, Beschreibung, schon bekannte Firma. Der Rest
  //    wird nach Firma gebündelt (Remote je Job: dort zählt nur der eigene Text).
  const offen = new Map<string, Job[]>();
  for (const id of ids) {
    if (o.signal?.aborted) break;
    const job: Job | null = await o.storage.get(id);
    if (!job) continue;

    let roh = job.email || extractFromDescription(job.description);
    let quelle: MailQuelle | undefined = job.email ? job.mailQuelle : roh ? 'beschreibung' : undefined;
    // Remote-Jobs (job.remote): die Adresse aus der Beschreibung nur, wenn ihre Domain
    // zur Firma passt; sonst die Kette (lib/mail-kette.ts), die bei Remote nur das
    // Impressum fragt. Nie eine Adresse von einem anderen Job derselben Firma.
    if (job.remote && roh && !job.email && !adresseZurFirma(cleanAddress(roh), job.company)) {
      console.warn(`[mail-check] Remote: ${roh} passt nicht zu "${job.company}" — nicht übernommen`);
      roh = null;
      quelle = undefined;
    }
    if (roh) { await speichere(job, roh, quelle); continue; }
    if (!job.remote && proFirma.has(job.company)) { await speichere(job, proFirma.get(job.company)!, 'firma'); continue; }
    const key = job.remote ? `remote:${job.id}` : job.company;
    offen.set(key, [...(offen.get(key) ?? []), job]);
  }

  // 2. Die Kette in Stufen über alle offenen Firmen (lib/mail-kette.ts sucheInStufen).
  if (offen.size === 0 || o.signal?.aborted) return out;
  const gruppen = [...offen.values()];
  const q = o.quellen();
  try {
    await sucheInStufen(gruppen.map(g => g[0]), q, {
      signal: o.signal,
      onErgebnis: async (erster, e) => {
        const gruppe = gruppen.find(g => g[0] === erster)!;
        // Suche selbst gescheitert (Timeout, Sperre): kein "keine" setzen, sonst würde
        // der Job nie wieder gesucht.
        if (e instanceof Error) { console.warn(`[mail-check] Suche fehlgeschlagen: ${erster.company}`, e.message); return; }
        for (const job of gruppe) await speichere(job, e?.email ?? null, e?.quelle);
      },
    });
  } finally {
    await q.close();
  }
  return out;
}

// Mailsuche neben dem Scrape (Kevin, 2026-11-14: "die Mailsuche kann direkt loslegen,
// wenn ein Job ohne Mail reinkommt"): runScrape meldet die neuen Jobs jedes Portals,
// sobald es fertig ist (onNeu), und die Suche dafür läuft sofort an, während die
// anderen Portale noch scrapen. Die Portale kommen nacheinander dran (eine Kette), so
// suchen firmenabc und Herold nie doppelt. Fortschritt über alle Portale zusammen.
export function mailSucheNebenher(o: MailCheckOptions): { neu: (ids: string[]) => void; fertig: () => Promise<MailCheckOutcome> } {
  const summe: MailCheckOutcome = { geprueft: 0, ok: 0, tot: 0, unklar: 0, keine: 0 };
  let gesamt = 0;
  let erledigt = 0;
  let kette = Promise.resolve();
  return {
    neu(ids) {
      gesamt += ids.length;
      kette = kette.then(async () => {
        const basis = erledigt;
        const r = await pruefeMailadressen(ids, { ...o, onProgress: (i, _n, firma) => o.onProgress?.(basis + i, gesamt, firma) });
        for (const k of Object.keys(summe) as (keyof MailCheckOutcome)[]) summe[k] += r[k];
        erledigt += ids.length;
      }).catch(err => { console.warn('[mail-check] Mailsuche neben dem Scrape gescheitert', err); });
    },
    fertig: async () => { await kette; return summe; },
  };
}
