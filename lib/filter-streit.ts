import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { config } from '../config.ts';
import { decide } from './filter-decide.ts';
import { regexStrategy } from './filter-regex.ts';
import type { Decision } from './filter-types.ts';
import type { Fit, Job } from '../scrapers/interface.ts';
import type { Storage } from '../storage/json-store.ts';
import type { Pruefung } from './filter-nimble.ts';

// Streitfälle Regex ↔ JEV (Kevin, 2026-11-14): die Regex soll Schritt für Schritt an
// JEV heranwachsen, aber Kevin entscheidet jeden Fall, in dem beide uneins sind — JEV ist
// keine Wahrheit. Ablauf:
//   1. Jeder JEV-Filterlauf merkt sich sein Urteil pro Job (jev-urteile.json).
//   2. streitfaelle() fällt das Regex-Urteil frisch (nur lesend) und listet alle Jobs,
//      bei denen es vom JEV-Urteil abweicht und die Kevin noch nicht entschieden hat.
//   3. entscheide() schreibt Kevins Urteil nach labels.json (die Referenz des
//      Filter-Bench, scripts/one-off/filter-model-bench.ts) und setzt es als fit am Job.
// Büro-Jobs zählen nur, wenn JEV sie mit der Büro-Prüfung beurteilt hat (seit
// 2026-11-15). Ältere Urteile kamen aus der IT-Prüfung, die jeden Büro-Job als
// "IT-Rolle" rauswarf — das ist kein Streit, nur die falsche Frage.

export const BENCH_DIR = join(config.dataDir, '..', 'filter-bench');
const STATUS_FIT: Record<Decision['status'], Fit> = { matched: 'matched', uncertain: 'offstack', filtered_out: 'brutal' };

export interface JevUrteil { fit: Fit; grund?: string; am: string; pruefung?: Pruefung }
export type Labels = Record<string, Fit | Fit[]>;
export interface Streitfall {
  id: string;
  title: string;
  company: string;
  url: string;
  source: string;
  location?: string;
  auszug: string;
  regex: { fit: Fit; grund?: string };
  jev: { fit: Fit; grund?: string; pruefung?: Pruefung };
}

const lies = async <T>(datei: string, leer: T): Promise<T> => {
  try { return JSON.parse(await readFile(datei, 'utf8')) as T; } catch { return leer; }
};
const schreibe = async (dir: string, datei: string, daten: unknown) => {
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, datei), JSON.stringify(daten, null, 2) + '\n');
};

export async function merkeJevUrteile(urteile: { id: string; status: Decision['status']; grund?: string; pruefung?: Pruefung }[], dir = BENCH_DIR): Promise<void> {
  if (urteile.length === 0) return;
  const alle = await lies<Record<string, JevUrteil>>(join(dir, 'jev-urteile.json'), {});
  const am = new Date().toISOString();
  for (const u of urteile) alle[u.id] = { fit: STATUS_FIT[u.status], grund: u.grund, am, ...(u.pruefung ? { pruefung: u.pruefung } : {}) };
  await schreibe(dir, 'jev-urteile.json', alle);
}

const ohneHtml = (s: string) => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

export async function streitfaelle(storage: Storage, dir = BENCH_DIR): Promise<Streitfall[]> {
  const urteile = await lies<Record<string, JevUrteil>>(join(dir, 'jev-urteile.json'), {});
  const labels = await lies<Labels>(join(dir, 'labels.json'), {});
  const faelle: (Streitfall & { datum: number })[] = [];
  for (const [id, jev] of Object.entries(urteile)) {
    if (labels[id]) continue;
    const job: Job | null = await storage.get(id);
    if (!job || job.status === 'geloescht' || (job.bereich === 'buero' && jev.pruefung !== 'buero')) continue;
    const r = await decide(job, { strategy: regexStrategy });
    const regexFit = STATUS_FIT[r.status];
    if (regexFit === jev.fit) continue;
    faelle.push({
      id, title: job.title, company: job.company, url: job.url, source: job.source, location: job.location,
      auszug: ohneHtml(job.description).slice(0, 600),
      regex: { fit: regexFit, grund: r.rejectedBy },
      jev: { fit: jev.fit, grund: jev.grund, ...(jev.pruefung ? { pruefung: jev.pruefung } : {}) },
      datum: Date.parse(job.postedAt ?? job.scrapedAt) || 0,
    });
  }
  return faelle.sort((a, b) => b.datum - a.datum).map(({ datum: _, ...f }) => f);
}

export async function entscheide(id: string, fit: Fit, storage: Storage, dir = BENCH_DIR): Promise<void> {
  const labels = await lies<Labels>(join(dir, 'labels.json'), {});
  labels[id] = fit;
  await schreibe(dir, 'labels.json', labels);
  if (await storage.get(id)) await storage.update(id, { fit });
}
