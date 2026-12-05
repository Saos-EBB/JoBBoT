import { JsonStore } from '../storage/json-store.ts';
import { loadProfile } from '../lib/profile.ts';
import { runAutoLauf } from '../lib/auto-lauf.ts';
import { setStartFrage } from '../lib/llm/local-server.ts';
import { frageJa, parseAnzahl, stoppMitStrgC, uiLaufAktiv } from '../lib/cli-lauf.ts';
import type { MailWahl } from '../lib/auto-entwurf.ts';

// npm run remote -10 (x = alle): die Remote-Pipeline (früher auch UI-Knopf remotePipeLineX) —
// Remote-Portale scrapen → Regex-Filter → Remote-Prüfung → JEV: IT? → Anschreiben in
// der Sprache des Inserats → Gmail-Entwurf, wo eine passende Adresse da ist. Sendet nie.
// --mail=mit|ohne|egal wie die Auswahl über den Knöpfen (Default egal: Remote-Inserate
// nennen selten eine Adresse, die übrigen bekommen den Brief fürs Formular-Panel).

const anzahl = parseAnzahl();
const mailArg = process.argv.find(a => a.startsWith('--mail='))?.split('=')[1] ?? 'egal';
if (anzahl === null || !['mit', 'ohne', 'egal'].includes(mailArg)) {
  console.error('Aufruf: npm run remote -10  (Zahl größer 0, oder -x für alle; optional -- --mail=mit|ohne|egal)');
  process.exit(1);
}
if (await uiLaufAktiv()) {
  console.error('In der UI läuft gerade ein Auto-Lauf — erst dort stoppen.');
  process.exit(1);
}

const wie = Number.isFinite(anzahl) ? String(anzahl) : 'ALLE';
console.log(`remote: scrapt die Remote-Portale, filtert neu (Regex) und schreibt bis zu ${wie} Anschreiben für Remote-IT-Jobs (Auswahl: ${mailArg}) — nur Gmail-Entwürfe, gesendet wird nichts.`);
if (!(await frageJa('Starten?'))) {
  console.log('Abgebrochen, nichts passiert.');
  process.exit(0);
}
setStartFrage(async () => true);
const abort = stoppMitStrgC();

const r = await runAutoLauf({
  storage: new JsonStore(), profile: loadProfile(), anzahl, bereich: 'remote', mail: mailArg as MailWahl, vorlauf: true, weg: 'entwurf',
  signal: abort.signal,
  onPhase: (_, detail) => console.log(detail),
});
console.log(`${abort.signal.aborted ? 'Abgebrochen: ' : ''}${r.neu} neu, ${r.kandidaten} Kandidaten, ${r.mitMail} mit Mail, ${r.generiert} Anschreiben, ${r.entwuerfe} Gmail-Entwürfe`);
for (const f of r.fehler) console.error(`Fehler: ${f}`);
process.exit(r.fehler.length ? 1 : 0);
