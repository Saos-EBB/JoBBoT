import { config } from '../config.ts';
import { loadJsonConfig } from './load-json-config.ts';
import type { JobFassung, Lebenslauf } from './lebenslauf.ts';
import type { Job } from '../scrapers/interface.ts';
import { askField, defaultAsk, primer, type Ask, type Choice } from './nimble-client.ts';

// Feste Lebenslauf-Fassungen (Kevin, 2026-11-15): sechs Fassungen decken die groben
// Fälle ab, statt pro Job einen eigenen Lebenslauf zu bauen. Daten in
// config/lebenslauf-fassungen.json. Eigener Text sind nur Titelzeile und Kurzprofil;
// alles andere wird aus config/lebenslauf.json ausgewählt und umsortiert, nie
// dazugeschrieben (pruefeFassungen, im Test gegen die echten Dateien).

export const FASSUNGEN = ['support', 'fullstack', 'web', 'backend', 'db', 'buero'] as const;
export type CvFassungName = typeof FASSUNGEN[number];

export interface CvFassung {
  titel: string;
  kurzprofil: string;
  gruppen: string[];
  vorne: string[];
  projekte: string[];
  // Je Berufserfahrung (nach titel) die Nummern der Punkte; fehlt der Eintrag: alle.
  punkte: Record<string, number[]>;
  berufZuerst: boolean;
}
export type CvFassungen = Record<CvFassungName, CvFassung>;

// sprache 'en': config/lebenslauf-fassungen.en.json, passend zu config/lebenslauf.en.json.
export function loadFassungen(configDir: string = config.configDir, sprache: 'de' | 'en' = 'de'): CvFassungen {
  return loadJsonConfig<CvFassungen>(configDir, sprache === 'en' ? 'lebenslauf-fassungen.en.json' : 'lebenslauf-fassungen.json', {
    onMissing: (path: string) => `${path} fehlt oder ist kein gültiges JSON`, wrapParseErrors: true,
  });
}

// Was in einer Fassung nicht zu config/lebenslauf.json passt (leer = alles gut).
export function pruefeFassungen(cv: Lebenslauf, fassungen: CvFassungen): string[] {
  const fehler: string[] = [];
  const begriffe = new Set(Object.values(cv.kenntnisse).flat());
  for (const name of FASSUNGEN) {
    const f = fassungen[name];
    if (!f) { fehler.push(`${name}: fehlt`); continue; }
    for (const g of f.gruppen) if (!cv.kenntnisse[g]) fehler.push(`${name}: Kenntnis-Gruppe "${g}" gibt es nicht`);
    for (const b of f.vorne) if (!begriffe.has(b)) fehler.push(`${name}: Begriff "${b}" steht in keiner Kenntnis-Gruppe`);
    for (const p of f.projekte) if (!cv.projekte.some(x => x.name === p)) fehler.push(`${name}: Projekt "${p}" gibt es nicht`);
    for (const [titel, nummern] of Object.entries(f.punkte)) {
      const e = cv.berufserfahrung.find(x => x.titel === titel);
      if (!e) { fehler.push(`${name}: Berufserfahrung "${titel}" gibt es nicht`); continue; }
      for (const n of nummern) if (!e.punkte?.[n]) fehler.push(`${name}: ${titel} hat keinen Punkt ${n}`);
    }
  }
  return fehler;
}

// Der Lebenslauf in dieser Fassung, fertig für lebenslaufHtml.
export function lebenslaufInFassung(cv: Lebenslauf, f: CvFassung): JobFassung {
  const rang = (b: string) => { const i = f.vorne.indexOf(b); return i < 0 ? Infinity : i; };
  const kenntnisse = Object.fromEntries(f.gruppen.map(g => [g, [...cv.kenntnisse[g]].sort((a, b) => rang(a) - rang(b))]));
  const projekte = f.projekte.map(n => cv.projekte.find(p => p.name === n)!);
  const berufserfahrung = cv.berufserfahrung.map(e => {
    const nummern = f.punkte[e.titel];
    return nummern && e.punkte ? { ...e, punkte: nummern.map(n => e.punkte![n]) } : e;
  });
  return {
    cv: { ...cv, titel: f.titel, kurzprofil: f.kurzprofil, kenntnisse, projekte, berufserfahrung },
    treffer: [],
    bueroZuerst: f.berufZuerst,
  };
}

// ── Welche Fassung für welchen Job ───────────────────────────────────────────
// Büro kommt aus job.bereich. Bei IT zählen Muster im Titel dreifach, in der
// Beschreibung einfach (höchstens dreimal je Fassung). Gewinnt keine klar, ist das ein
// Zweifelsfall: Web und Backend gleichauf heißt Fullstack, sonst fragt JEV (nur im
// JEV-Filterlauf, wenn das Modell ohnehin geladen ist), ohne JEV gilt REIHENFOLGE.
// Kein einziger Treffer → Fullstack (der allgemeine Entwickler-Lebenslauf).
type ItFassung = Exclude<CvFassungName, 'buero'>;
const MUSTER: Record<ItFassung, RegExp> = {
  support: /support|help ?desk|service ?desk|\b(1st|2nd|3rd|first|second|third)[- ]level|it[- ]?techniker|systemtechni|administrat|sysadmin|applikationsbetreu|anwenderbetreu|workplace|field service|client ?management/gi,
  fullstack: /full[- ]?stack/gi,
  web: /front[- ]?end|\bweb|\bui\b|\bux\b|react|angular|\bvue|javascript|html|css/gi,
  backend: /back[- ]?end|\bjava\b|node\.?js|nestjs|\.net\b|c#|python|\bapi\b|microservice|spring/gi,
  db: /datenbank|database|\bsql\b|\bdba\b|data ?(engineer|analyst|warehouse)|\betl\b|\bbi\b|postgres|oracle|mysql/gi,
};
const REIHENFOLGE: ItFassung[] = ['fullstack', 'backend', 'web', 'db', 'support'];

export interface FassungsWertung { fassung: CvFassungName; zweifel: ItFassung[] }

export function werteFassung(job: Pick<Job, 'title' | 'description' | 'bereich'>): FassungsWertung {
  if (job.bereich === 'buero') return { fassung: 'buero', zweifel: [] };
  const text = job.description.replace(/<[^>]+>/g, ' ');
  const punkte = REIHENFOLGE.map(f => ({
    f,
    n: 3 * (job.title.match(MUSTER[f])?.length ? 1 : 0) + Math.min(3, text.match(MUSTER[f])?.length ?? 0),
  }));
  const max = Math.max(...punkte.map(p => p.n));
  if (max === 0) return { fassung: 'fullstack', zweifel: [] };
  const oben = punkte.filter(p => p.n === max).map(p => p.f);
  if (oben.length === 1) return { fassung: oben[0], zweifel: [] };
  if (oben.length === 2 && oben.includes('web') && oben.includes('backend')) return { fassung: 'fullstack', zweifel: [] };
  return { fassung: oben[0], zweifel: oben };
}

const JEV_CHOICES: Choice<ItFassung>[] = [
  { code: 'A', label: 'support', description: 'IT-Support, Helpdesk, IT-Technik, Systemadministration, Applikationsbetreuung' },
  { code: 'B', label: 'fullstack', description: 'Full-Stack-Entwicklung (Frontend und Backend)' },
  { code: 'C', label: 'web', description: 'Web- und Frontend-Entwicklung (React, Angular, HTML/CSS)' },
  { code: 'D', label: 'backend', description: 'Backend-Entwicklung (APIs, Java, Node.js, .NET, Python)' },
  { code: 'E', label: 'db', description: 'Datenbanken, SQL, Daten- und BI-Arbeit' },
];
const JEV_PREFIX = `Schema:\n${JSON.stringify({ fields: [{ name: 'schwerpunkt', description: 'Welcher Schwerpunkt passt am besten zur Stelle?', choices: JEV_CHOICES }] })}\n\nContext:\n`;

// Mit JEV für Zweifelsfälle (ask aus lib/nimble-client.ts). Antwortet JEV nicht oder mit
// einer Fassung außerhalb der Zweifelsfälle, bleibt es bei der Regex-Wahl.
export function createFassungsWahl(ask?: Ask): (job: Job) => Promise<CvFassungName> {
  const a = ask ?? defaultAsk();
  const prime = primer(a, () => JEV_PREFIX);
  return async job => {
    const w = werteFassung(job);
    if (!w.zweifel.length) return w.fassung;
    await prime();
    const prompt = `${JEV_PREFIX}Titel: ${job.title}\n${job.description.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 400)}\n\nField: schwerpunkt`;
    const jev = await askField(a, prompt, JEV_CHOICES.filter(c => w.zweifel.includes(c.label))).catch(() => null);
    return jev ?? w.fassung;
  };
}
