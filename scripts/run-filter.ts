import { JsonStore } from '../storage/json-store.ts';
import { runFilter } from '../lib/filter-runner.ts';
import type { FilterScope } from '../lib/filter-runner.ts';
import { createProgress } from '../lib/progress.ts';
import type { Progress } from '../lib/progress.ts';
import { zeile, unterzeile, summe, dauer, terminalBreite } from '../lib/cli-zeile.ts';
import type { TriagedDecision } from '../lib/filter.ts';
import { FILTER_MODES, isFilterMode, loadSettings } from '../lib/settings.ts';
import { getProvider } from '../lib/llm/index.ts';
import type { FilterMode } from '../lib/settings.ts';
import { BEREICH_WAHLEN, istBereichWahl, type BereichWahl } from '../lib/bereich-wahl.ts';

function parseModeOverride(argv: string[]): FilterMode | undefined {
  const arg = argv.find(a => a.startsWith('--source='));
  if (!arg) return undefined;
  const value = arg.slice('--source='.length);
  if (!isFilterMode(value)) {
    throw new Error(`Ungültiger --source Wert: "${value}". Gültige Werte: ${FILTER_MODES.join(', ')}`);
  }
  return value;
}

function parseScope(argv: string[]): FilterScope {
  const arg = argv.find(a => a.startsWith('--scope='));
  if (!arg) return 'new';
  const value = arg.slice('--scope='.length);
  if (value !== 'new' && value !== 'all') {
    throw new Error(`Ungültiger --scope Wert: "${value}". Gültige Werte: new, all`);
  }
  return value;
}

// --bereich=it|buero|remote|alle (lib/bereich-wahl.ts), ohne Angabe alle.
function parseBereich(argv: string[]): BereichWahl {
  const value = argv.find(a => a.startsWith('--bereich='))?.slice('--bereich='.length) ?? 'alle';
  if (!istBereichWahl(value)) throw new Error(`Ungültiger --bereich Wert: "${value}". Gültige Werte: ${BEREICH_WAHLEN.join(', ')}`);
  return value;
}

const mode = parseModeOverride(process.argv.slice(2)) ?? loadSettings().filterMode;
const bereich = parseBereich(process.argv.slice(2));
const scope = parseScope(process.argv.slice(2));
const storage = new JsonStore();

const URTEIL: Record<TriagedDecision['status'], string> = { matched: 'sicher', uncertain: 'unsicher', filtered_out: 'raus' };

// Pro Job eine Zeile im dnf-Look (lib/cli-zeile.ts), Grund bzw. URL eingerückt darunter.
function logLine(d: TriagedDecision, n: number, N: number, ms?: number): void {
  const spalten = [{ text: URTEIL[d.status], breite: 8 }, ...(ms !== undefined ? [dauer(ms)] : [])];
  console.log(zeile({ n, N, label: `${d.job.title} — ${d.job.company}`, spalten }));
  if (d.status === 'uncertain') console.log(unterzeile(d.job.url, N));
  else if (d.status === 'filtered_out') console.log(unterzeile(`Grund: ${d.rejectedBy}`, N));
}

// Der Spinner gehört dem Terminal, nicht dem Lauf — deshalb hängt er hier an den
// Callbacks und nicht im Runner (die UI setzt an derselben Stelle ihr Lade-Grid).
let progress: Progress | null = null;
let start = 0;
let llmMs = 0;
let llmCalls = 0;
let aktuell = 0;
let gesamt = 0;

// Die Kopfzeile braucht die Gesamtzahl, und die kennt erst der Runner (er liest die
// Liste). Deshalb beim ersten Fortschritt statt vor dem Aufruf.
const outcome = await runFilter({
  storage,
  scope,
  mode,
  bereich,
  onEinstufung: (i, total) => { if (i === 0) console.log(`JEV stuft ${total} Job(s) ein (IT oder Büro?)...`); },
  onProgress: (i, total, job) => {
    if (i === 0) console.log(`Filtere ${total} Job(s)... (Modus: ${mode}, Scope: ${scope}, Bereich: ${bereich})\n`);
    aktuell = i + 1;
    gesamt = total;
    // Regex-Modus ist offline und quasi instant — kein Spinner nötig, Zeilen-Logs reichen.
    if (mode !== 'regex') {
      // 2 Zeichen weniger: der Spinner setzt sein Zeichen davor.
      progress = createProgress(zeile({ n: aktuell, N: total, label: `${job.title} — ${job.company}`, spalten: [{ text: 'prüft…', breite: 8 }], breite: terminalBreite() - 2 }));
      start = performance.now();
    }
  },
  onDecision: d => {
    const laufend = progress;
    if (!laufend) { logLine(d, aktuell, gesamt); return; }
    const ms = performance.now() - start;
    llmMs += ms;
    llmCalls++;
    progress = null;
    laufend.stop();
    logLine(d, aktuell, gesamt, ms);
  },
});

if (outcome.decisions.length === 0) {
  console.log(scope === 'all' ? 'Keine Jobs vorhanden.' : 'Keine neuen Jobs zu filtern.');
  process.exit(0);
}

console.log(summe(`Filter: ${outcome.matched} sicher, ${outcome.offstack} unsicher, ${outcome.brutal} raus`));

if (llmCalls > 0) {
  const model = getProvider().resolveModels().filter;
  console.log(`Ø ${model}: ${(llmMs / llmCalls).toFixed(0)}ms/Job, Gesamt ${(llmMs / 1000).toFixed(1)}s für ${llmCalls} Jobs`);
}
