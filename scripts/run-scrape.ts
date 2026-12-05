import { JsonStore } from '../storage/json-store.ts';
import { loadSources } from '../lib/sources.ts';
import { createAggregateProgress } from '../lib/progress.ts';
import { zeile, unterzeile, summe, dauer } from '../lib/cli-zeile.ts';
import { fehlerText } from '../lib/scrape-detail.ts';
import { runScrape } from '../lib/scrape-runner.ts';
import { buildScrapeSetup } from '../lib/scrape-setup.ts';
import { mailSucheNebenher } from '../lib/mail-check.ts';
import { createBrowserQuellen } from '../lib/anschreiben-runner.ts';
import { runFilter } from '../lib/filter-runner.ts';
import { getProvider } from '../lib/llm/index.ts';

const { registry, keep } = buildScrapeSetup();

const sourceArg = process.argv.find(a => a.startsWith('--source='))?.split('=')[1];
const ALIASES: Record<string, string> = { karriere: 'karriere.at', devjobs: 'devjobs.at', linkedin: 'linkedin', ams: 'ams', jobs: 'jobs.at', wwr: 'weworkremotely' };
// --remote: alle Remote-Portale statt der Standort-Portale (npm run scrape:remote).
const remote = process.argv.includes('--remote');

let selectedKeys: string[];
if (sourceArg) {
  const key = ALIASES[sourceArg] ?? sourceArg;
  if (!registry[key]) {
    console.error(`Unbekannte Quelle: "${sourceArg}". Gültig: ${Object.keys(ALIASES).join(', ')}`);
    process.exit(1);
  }
  selectedKeys = [key];
} else {
  selectedKeys = Object.keys(registry).filter(name => !!registry[name].remote === remote);
}

const sources = loadSources();
const storage = new JsonStore();

const activeNames = selectedKeys.filter(name => {
  if (!sources[name]?.enabled) { console.log(`[${name}] deaktiviert — übersprungen`); return false; }
  return true;
});

if (activeNames.length === 0) {
  console.log('Keine aktive Quelle.');
  process.exit(0);
}

// Jedes fertige Portal: erst filtern, dann die Mailsuche nur für die passenden Jobs —
// beides läuft, während die übrigen Portale noch scrapen. Filter ist JEV (Kevin,
// 2026-11-14), mit -regex die Regex (npm reicht "-regex" als npm_config_regex durch).
const mitRegex = process.env.npm_config_regex === 'true' || process.argv.some(a => a === '-regex' || a === '--regex');
const filterModus = mitRegex ? 'regex' as const : 'nimble' as const;
if (!mitRegex) {
  // Vor dem Fortschrittsbalken: startet llama-server bei Bedarf und fragt dafür [j/N].
  try { await getProvider().ensureReady(); } catch (err) {
    console.error(`JEV nicht bereit (${err instanceof Error ? err.message : String(err)}). Ohne JEV: npm run scrape -regex`);
    process.exit(1);
  }
}

// Kein eigener Fortschritt für Filter und Mailsuche: der würde den Balken der Portale
// zerschießen.
let mailStand = { fertig: 0, gesamt: 0 };
const mailSuche = mailSucheNebenher({
  storage,
  quellen: createBrowserQuellen,
  onProgress: (fertig, gesamt) => { mailStand = { fertig, gesamt }; },
});
const gefiltert = { matched: 0, offstack: 0, brutal: 0 };
let passendGesamt = 0;
let filterKette = Promise.resolve();
const filtereUndSuche = (ids: string[]) => {
  filterKette = filterKette.then(async () => {
    const r = await runFilter({ storage, ids, mode: filterModus });
    gefiltert.matched += r.matched; gefiltert.offstack += r.offstack; gefiltert.brutal += r.brutal;
    const passend = r.decisions.filter(d => d.status !== 'filtered_out').map(d => d.job.id);
    passendGesamt += passend.length;
    if (passend.length) mailSuche.neu(passend);
  }).catch(err => { console.warn(`[scrape] Filter gescheitert — diese Jobs bleiben "new": ${fehlerText(err)}`); });
};

const prog = createAggregateProgress(activeNames);
const laufStart = Date.now();
const outcomes = await runScrape({
  onNeu: (_name, ids) => filtereUndSuche(ids),
  names: activeNames,
  registry,
  queriesFor: name => sources[name].queries,
  keep,
  storage,
  onProgress: (name, current, total) => prog.report(name, current, total),
});
prog.stop();
const laufDauer = Date.now() - laufStart;

// Eine Zeile pro Portal im dnf-Look (lib/cli-zeile.ts); Archiv-Bewegungen und
// Teilausfälle (Drosselung …) als eingerückte Zeile darunter.
let newTotal = 0, skipTotal = 0, offlineTotal = 0, backTotal = 0;
const N = outcomes.length;
outcomes.forEach((o, i) => {
  if (!o.ok) {
    console.log(zeile({ n: i + 1, N, label: o.name, spalten: [{ text: 'Fehler', breite: 18 }, dauer(o.dauerMs)] }));
    console.log(unterzeile(`✗ ${fehlerText(o.error)}`, N));
  } else {
    console.log(zeile({
      n: i + 1, N, label: o.name,
      spalten: [{ text: `${o.newCount} neu`, breite: 7 }, { text: `${o.skipCount} dedup`, breite: 9 }, dauer(o.dauerMs)],
    }));
    // "offline" nur, wenn tatsächlich etwas archiviert wurde — der Regelfall ist null.
    if (o.offlineCount > 0) console.log(unterzeile(`${o.offlineCount} offline archiviert`, N));
    if (o.backCount > 0) console.log(unterzeile(`${o.backCount} aus dem Archiv zurückgeholt`, N));
    newTotal += o.newCount; skipTotal += o.skipCount; offlineTotal += o.offlineCount; backTotal += o.backCount;
  }
  for (const h of o.hinweise) console.log(unterzeile(`⚠ ${h}`, N));
});

const offGesamt = offlineTotal > 0 ? `, ${offlineTotal} offline archiviert` : '';
const backGesamt = backTotal > 0 ? `, ${backTotal} zurückgeholt` : '';
console.log(summe(`Gesamt: ${newTotal} neu, ${skipTotal} dedup${offGesamt}${backGesamt} · ${dauer(laufDauer)}`));

if (newTotal > 0) {
  console.log(`${mitRegex ? 'Regex' : 'JEV'} filtert die neuen Jobs…`);
  await filterKette;
  console.log(`Filter (${mitRegex ? 'Regex' : 'JEV'}): ${gefiltert.matched} passend, ${gefiltert.offstack} offstack, ${gefiltert.brutal} raus.`);
}
if (passendGesamt > 0) {
  console.log(`Mailsuche für ${passendGesamt} passende Jobs läuft noch (${mailStand.fertig} fertig)…`);
  const m = await mailSuche.fertig();
  const offen = passendGesamt - m.geprueft;
  console.log(`Mails: ${m.ok} ok, ${m.unklar} unklar, ${m.tot} tot, ${m.keine} keine${offen > 0 ? `, ${offen} ungeprüft (Suche gescheitert, mailSucheX holt sie nach)` : ''}.`);
}
