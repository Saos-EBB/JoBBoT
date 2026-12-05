import { config } from '../config.ts';
import { loadJsonConfig } from './load-json-config.ts';
import { checkTitle } from './title-filter.ts';
import type { ScrapedJob } from '../scrapers/interface.ts';

// Ob eine Remote-Stelle in die Remote-Pipeline darf (Kevin: "location egal, solange es
// 100 % remote ist und IT-Support, Dev oder DB"). Eingeschränkt auf "von Österreich aus
// möglich" — die meisten Remote-Inserate stellen nur in den USA oder einem anderen
// Land ein, eine Bewerbung dorthin ist verschwendet.
//
// Deterministisch, kein LLM, Regeln in config/remote.json. Reihenfolge:
//   1. Rolle      — Titel klingt nach Dev/Support/DB (rollen), nicht senior (titelAus,
//                   dazu checkTitle aus lib/title-filter.ts)
//   2. Region     — steht ein erlaubtes Wort drin (weltweit, Europa, EU, Österreich …),
//                   passt es. Sonst nur, wenn nach dem Wegstreichen der Füllwörter
//                   ("Remote", "Home Office") nichts übrig bleibt — eine Region ohne
//                   Einschränkung. "Remote - US", "Germany", "Paris" fallen raus.
//   3. Ausschluss — die Beschreibung verlangt doch ein anderes Land ("US only",
//                   "must reside in the UK", "Wohnsitz in Deutschland"), oder der Titel
//                   nennt eins ("U.S. Based", "APAC Python")
//   4. Hybrid     — Büropflicht in Titel, Region oder Beschreibung (hybrid), oder
//                   "on-site" in Titel/Region (vorOrt)
// Im Zweifel raus: ein verpasster Remote-Job kostet nichts, eine Bewerbung an eine
// Stelle, die gar nicht aus Österreich geht, kostet einen Brief und eine Absage.

export interface RemoteConfig {
  regionErlaubt: string[];
  regionNeutral: string[];
  ausschluss: string[];
  ausschlussTitel: string[];
  hybrid: string[];
  vorOrt: string[];
  rollen: string[];
  titelAus: string[];
}

export type RemoteUrteil = { ok: true } | { ok: false; grund: string };

export function loadRemoteConfig(configDir: string = config.configDir): RemoteConfig {
  return loadJsonConfig<RemoteConfig>(configDir, 'remote.json');
}

interface Muster {
  erlaubt: RegExp;
  neutral: RegExp;
  ausschluss: RegExp[];
  ausschlussTitel: RegExp[];
  hybrid: RegExp[];
  vorOrt: RegExp[];
  rollen: RegExp[];
  titelAus: RegExp[];
}

// Region-Wörter nur als ganze Wörter: "eu" darf nicht in "Neuseeland" treffen.
const wort = (m: string) => `(?<![\\p{L}\\p{N}])(?:${m})(?![\\p{L}\\p{N}])`;
const liste = (l: string[]) => l.map(m => new RegExp(m, 'iu'));

const cache = new WeakMap<RemoteConfig, Muster>();
function muster(cfg: RemoteConfig): Muster {
  let m = cache.get(cfg);
  if (!m) {
    m = {
      erlaubt: new RegExp(cfg.regionErlaubt.map(wort).join('|'), 'iu'),
      neutral: new RegExp(cfg.regionNeutral.map(wort).join('|'), 'giu'),
      ausschluss: liste(cfg.ausschluss),
      ausschlussTitel: liste(cfg.ausschlussTitel),
      hybrid: liste(cfg.hybrid),
      vorOrt: liste(cfg.vorOrt),
      rollen: liste(cfg.rollen),
      titelAus: liste(cfg.titelAus),
    };
    cache.set(cfg, m);
  }
  return m;
}

const treffer = (l: RegExp[], text: string) => l.map(r => r.exec(text)?.[0]).find(Boolean);

export function regionPasst(location: string, cfg: RemoteConfig): boolean {
  const m = muster(cfg);
  if (m.erlaubt.test(location)) return true;
  return location.replace(m.neutral, ' ').replace(/[\s,;/|+()\-–:.]+/g, '') === '';
}

let standard: RemoteConfig | null = null;

export function remoteUrteil(job: Pick<ScrapedJob, 'title' | 'location' | 'description'>, cfg?: RemoteConfig): RemoteUrteil {
  cfg ??= standard ??= loadRemoteConfig();
  const m = muster(cfg);
  const titel = job.title;
  const ort = job.location ?? '';

  if (!treffer(m.rollen, titel)) return { ok: false, grund: 'Rolle: kein IT-Support/Dev/DB-Titel' };
  const senior = checkTitle(titel);
  if (senior.excluded) return { ok: false, grund: `Titel: ${senior.term}` };
  const aus = treffer(m.titelAus, titel);
  if (aus) return { ok: false, grund: `Titel: ${aus}` };

  if (!regionPasst(ort, cfg)) return { ok: false, grund: `Region: ${ort}` };
  const text = `${titel}\n${job.description}`;
  const land = treffer(m.ausschluss, text) ?? treffer(m.ausschlussTitel, titel);
  if (land) return { ok: false, grund: `Region laut Text: "${land}"` };

  const hybrid = treffer(m.hybrid, `${titel}\n${ort}\n${job.description}`) ?? treffer(m.vorOrt, `${titel}\n${ort}`);
  if (hybrid) return { ok: false, grund: `nicht 100 % remote: "${hybrid}"` };
  return { ok: true };
}

export const remotePasst = (job: Pick<ScrapedJob, 'title' | 'location' | 'description'>, cfg?: RemoteConfig) => remoteUrteil(job, cfg).ok;
