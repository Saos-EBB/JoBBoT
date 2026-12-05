import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { FLOSKELN, stackTreffer } from '../../lib/anschreiben.ts';
import { findAnschreiben } from '../../lib/anschreiben-datei.ts';
import { kommtVor } from '../../lib/stack-treffer.ts';
import { loadProfile } from '../../lib/profile.ts';
import { config } from '../../config.ts';
import type { Job } from '../../scrapers/interface.ts';

// Prüft alle gespeicherten Briefe gegen die Regeln aus lib/anschreiben.ts, ohne LLM:
// Floskel drin? Menge aus dem Hintergrund (2.000 m²)? Mind. 2 Stack-Treffer aus dem
// Inserat genannt? Vorher/Nachher-Vergleich: vor dem Neu-Generieren laufen lassen,
// danach noch einmal.
//
//   tsx scripts/one-off/bewerbung-check.ts [--nach=2026-10-28]   (nur Briefe ab Datum)

const nach = process.argv.find(a => a.startsWith('--nach='))?.slice(7);
const profile = loadProfile();
const ZAHL = /\d[\d.,]*\s*(m²|m2|Quadratmeter|Rollläden|Klienten)/i;

let briefe = 0, floskel = 0, zahl = 0, stackOk = 0, stackPflicht = 0;
const floskelZaehler = new Map<string, number>();
for (const datei of await readdir(config.dataDir)) {
  let job: Job;
  try { job = JSON.parse(await readFile(join(config.dataDir, datei), 'utf8')); } catch { continue; }
  const pfad = await findAnschreiben(job);
  if (!pfad) continue;
  const { mtime } = await import('node:fs').then(fs => fs.statSync(pfad));
  if (nach && mtime < new Date(nach)) continue;
  const text = await readFile(pfad, 'utf8');
  briefe++;
  const treffer = FLOSKELN.filter(f => f.test(text));
  if (treffer.length) floskel++;
  for (const f of treffer) floskelZaehler.set(f.source, (floskelZaehler.get(f.source) ?? 0) + 1);
  if (ZAHL.test(text)) zahl++;
  if (job.bereich !== 'buero') {
    const stack = stackTreffer(job, profile);
    const pflicht = Math.min(2, stack.length);
    if (pflicht) {
      stackPflicht++;
      if (stack.filter(s => kommtVor(s, text)).length >= pflicht) stackOk++;
    }
  }
}
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)} %` : '–');
console.log(`Briefe: ${briefe}${nach ? ` (ab ${nach})` : ''}`);
console.log(`mit Floskel:          ${floskel} (${pct(floskel, briefe)})`);
console.log(`mit Hintergrund-Zahl: ${zahl} (${pct(zahl, briefe)})`);
console.log(`Stack-Treffer ok:     ${stackOk} von ${stackPflicht} (${pct(stackOk, stackPflicht)})`);
for (const [f, n] of [...floskelZaehler].sort((a, b) => b[1] - a[1])) console.log(`  ${String(n).padStart(4)}  ${f}`);
