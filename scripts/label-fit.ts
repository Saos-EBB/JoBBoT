import { readFile, writeFile, rename } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { stdin, stdout } from 'node:process';
import { JsonStore } from '../storage/json-store.ts';
import { normalizeDescription } from '../lib/normalize-description.ts';
import type { Job } from '../scrapers/interface.ts';

// Handlabels für den Fit-Score (Plan Teil 2, Schritt 8): pro Job EINE Frage aus
// Recruiter-Sicht — würde ein Recruiter diese Bewerbung weitergeben? Nicht: will ich
// den Job. Der Score wird später gegen diese Labels geprüft; darum zeigt das Skript
// weder fit noch Score an, damit das Urteil nicht vom Filter abgeschrieben wird.
//
//   npm run label            (40 Jobs, gleichmäßig über matched/offstack/brutal)
//   npm run label -- --n=60
//
// Antworten: e = einladen, v = vielleicht, n = nein, s = überspringen, z = zurück, q = Ende.
// Jede Antwort wird sofort gespeichert (data/fit-labels.json); ein neuer Start macht dort
// weiter, schon gelabelte Jobs kommen nicht wieder.

export const LABEL_PATH = 'data/fit-labels.json';
export type FitLabel = 'einladen' | 'vielleicht' | 'nein';
export type Labels = Record<string, { label: FitLabel; titel: string; firma: string; at: string }>;

const TASTEN: Record<string, FitLabel> = { e: 'einladen', v: 'vielleicht', n: 'nein' };

// Deterministische Stichprobe: je fit eine nach id sortierte Liste (id = Hash, also
// zufällig verteilt), reihum gezogen, bis n erreicht ist. Gleiche Daten → gleiche Auswahl.
export function stichprobe(jobs: Job[], labels: Labels, n: number): Job[] {
  const offen = jobs
    .filter(j => !labels[j.id] && j.status !== 'geloescht' && j.description.length >= 200)
    .sort((a, b) => a.id.localeCompare(b.id));
  const toepfe = ['matched', 'offstack', 'brutal'].map(f => offen.filter(j => j.fit === f));
  const rest = offen.filter(j => !['matched', 'offstack', 'brutal'].includes(j.fit ?? ''));
  toepfe.push(rest);
  const out: Job[] = [];
  for (let i = 0; out.length < n && toepfe.some(t => i < t.length); i++) {
    for (const t of toepfe) if (i < t.length && out.length < n) out.push(t[i]);
  }
  return out;
}

const UMLAUTE: Record<string, string> = { Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü', auml: 'ä', ouml: 'ö', uuml: 'ü', szlig: 'ß' };

export function anzeigeText(description: string, max = 3000): string {
  const text = normalizeDescription(description)
    .replace(/&(Auml|Ouml|Uuml|auml|ouml|uuml|szlig);/g, (_, e: string) => UMLAUTE[e])
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return text.length > max ? `${text.slice(0, max)}\n… (${text.length - max} Zeichen mehr)` : text;
}

async function ladeLabels(): Promise<Labels> {
  try { return JSON.parse(await readFile(LABEL_PATH, 'utf8')); } catch { return {}; }
}

async function speichere(labels: Labels): Promise<void> {
  await writeFile(`${LABEL_PATH}.tmp`, `${JSON.stringify(labels, null, 2)}\n`, 'utf8');
  await rename(`${LABEL_PATH}.tmp`, LABEL_PATH);
}

async function main(): Promise<void> {
  const n = Number(process.argv.find(a => a.startsWith('--n='))?.slice(4) ?? 40);
  const labels = await ladeLabels();
  const jobs = stichprobe(await new JsonStore().list(), labels, n);
  if (!jobs.length) { console.log('Nichts mehr zu labeln.'); return; }

  // Zeilen-Iterator statt rl.question(): bei gepipeter Eingabe gingen sonst Zeilen
  // verloren, die vor der Frage ankamen. Ende der Eingabe (Strg+D) = q.
  const rl = createInterface({ input: stdin, terminal: false });
  const zeilen = rl[Symbol.asyncIterator]();
  const frage = async (text: string) => {
    stdout.write(text);
    const { value, done } = await zeilen.next();
    return done ? 'q' : String(value);
  };
  const verlauf: string[] = [];
  try {
    for (let i = 0; i < jobs.length; i++) {
      const j = jobs[i];
      console.log(`\n${'═'.repeat(78)}\n[${i + 1}/${jobs.length}]  ${j.title}\n${j.company}${j.location ? ` · ${j.location}` : ''}\n${'─'.repeat(78)}`);
      console.log(anzeigeText(j.description));
      console.log('─'.repeat(78));
      const antwort = (await frage('Würde ein Recruiter dich weitergeben?  e einladen · v vielleicht · n nein · s skip · z zurück · q Ende > ')).trim().toLowerCase();
      if (antwort === 'q') break;
      if (antwort === 's') continue;
      if (antwort === 'z') {
        const letzte = verlauf.pop();
        if (letzte) { delete labels[letzte]; await speichere(labels); i = jobs.findIndex(x => x.id === letzte) - 1; }
        else i--;
        continue;
      }
      const label = TASTEN[antwort];
      if (!label) { console.log('Bitte e, v, n, s, z oder q.'); i--; continue; }
      labels[j.id] = { label, titel: j.title, firma: j.company, at: new Date().toISOString() };
      verlauf.push(j.id);
      await speichere(labels);
    }
  } finally {
    rl.close();
  }
  const zahl = (l: FitLabel) => Object.values(labels).filter(x => x.label === l).length;
  console.log(`\n${Object.keys(labels).length} gelabelt (einladen ${zahl('einladen')}, vielleicht ${zahl('vielleicht')}, nein ${zahl('nein')}) → ${LABEL_PATH}`);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
