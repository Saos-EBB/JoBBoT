import { appendFile } from 'node:fs/promises';
import { JsonStore } from '../storage/json-store.ts';
import { ANSCHREIBEN_LOG_PATH } from '../lib/anschreiben.ts';
import { logTimestamp } from '../lib/log-timestamp.ts';
import { runAnschreiben } from '../lib/anschreiben-runner.ts';
import { loadProfile } from '../lib/profile.ts';
import { createProgress } from '../lib/progress.ts';
import { zeile, dauer, terminalBreite } from '../lib/cli-zeile.ts';
import { getProvider } from '../lib/llm/index.ts';
import { config } from '../config.ts';
import { BEREICH_WAHLEN, istBereichWahl, waehleNachBereich } from '../lib/bereich-wahl.ts';
import { createBereichClassifier } from '../lib/bereich-jev.ts';

const profile = loadProfile();
const storage = new JsonStore();

// --data=save    -> nur data/jobs/matched/  (fit "matched")
// --data=unsave  -> nur data/jobs/offstack/ (fit "offstack")
// ohne --data    -> beide, wie bisher
const dataArg = process.argv.find(a => a.startsWith('--data='));
const dataFilter = dataArg?.slice('--data='.length);
if (dataFilter && dataFilter !== 'save' && dataFilter !== 'unsave') {
  console.error(`Unbekannter --data Wert: "${dataFilter}" (erwartet: save | unsave)`);
  process.exit(1);
}

const triaged = await storage.list({ status: 'triaged' });
let jobs = dataFilter === 'save'
  ? triaged.filter(j => j.fit === 'matched')
  : dataFilter === 'unsave'
  ? triaged.filter(j => j.fit === 'offstack')
  : triaged.filter(j => j.fit !== 'brutal');

// --bereich=it|buero|remote|alle (lib/bereich-wahl.ts): Uneingestufte stuft JEV ein.
const bereich = process.argv.find(a => a.startsWith('--bereich='))?.slice('--bereich='.length) ?? 'alle';
if (!istBereichWahl(bereich)) {
  console.error(`Unbekannter --bereich Wert: "${bereich}" (erwartet: ${BEREICH_WAHLEN.join(' | ')})`);
  process.exit(1);
}

const limitArg = process.argv.find(a => a.startsWith('--limit'));
const limitN = limitArg ? Number(limitArg.includes('=') ? limitArg.split('=')[1] : process.argv[process.argv.indexOf(limitArg) + 1]) : NaN;
const limit = Number.isFinite(limitN) && limitN > 0 ? limitN : undefined;
if (bereich !== 'alle') {
  const jev = createBereichClassifier();
  let bereit: Promise<void> | null = null;
  jobs = await waehleNachBereich(jobs, bereich, {
    storage, limit,
    klassifiziere: async job => { bereit ??= getProvider().ensureReady(); await bereit; return jev(job); },
    onEinstufung: (i, total) => { if (i === 0) console.log(`JEV stuft ${total} Job(s) ein (IT oder Büro?)...`); },
  });
} else if (limit) jobs = jobs.slice(0, limit);

const sourceArg = process.argv.find(a => a.startsWith('--source='));
const model = sourceArg ? sourceArg.slice('--source='.length) : getProvider().resolveModels().writer;

if (jobs.length === 0) {
  console.log('Keine gematchten Jobs zum Verarbeiten.');
  process.exit(0);
}

await getProvider().ensureReady();
console.log(`Modell: ${model}`);
const prog = createProgress(`Anschreiben — 0/${jobs.length}...`);
const laufStart = Date.now();

const { generated, skipped, emailsFound } = await runAnschreiben({
  jobs,
  storage,
  profile,
  model,
  // 2 Zeichen weniger: der Spinner setzt sein Zeichen davor.
  onProgress: (i, total, title) => prog.update(zeile({ n: i + 1, N: total, label: title, spalten: [dauer(Date.now() - laufStart)], breite: terminalBreite() - 2 })),
});

prog.succeed(`${generated} Anschreiben generiert, ${skipped} übersprungen, ${emailsFound} E-Mail-Adressen gefunden · ${dauer(Date.now() - laufStart)}`);

const ts = logTimestamp();
await appendFile(ANSCHREIBEN_LOG_PATH, `\n## Anschreiben-Lauf ${ts} — Modell: ${model}${dataFilter ? `, --data=${dataFilter}` : ''}\n${generated} generiert, ${skipped} übersprungen, ${emailsFound} E-Mail-Adressen gefunden (${jobs.length} gesamt)\n`);
