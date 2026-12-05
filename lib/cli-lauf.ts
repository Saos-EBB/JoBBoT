import { createInterface } from 'node:readline/promises';

// Gemeinsam für die Auto-Lauf-CLIs (npm run remote, lokal npm run fullSend):
// Anzahl aus "-10"/"-x", Sperre gegen einen gleichzeitigen UI-Lauf, Rückfrage j/N.

// npm schluckt "-10" und "-x" als eigene Optionen und reicht sie als npm_config_10 bzw.
// npm_config_x durch — darum auch dort nachsehen. Andere Schalter (--remote, -!scrape)
// zählen nicht.
export function parseAnzahl(argv = process.argv.slice(2), env = process.env): number | null {
  const roh = [
    ...argv.filter(a => !a.startsWith('--') && !a.startsWith('-!') && a !== '-regex').map(a => a.replace(/^-+/, '')),
    ...Object.keys(env).filter(k => /^npm_config_(\d+|x)$/i.test(k) && env[k] === 'true').map(k => k.slice('npm_config_'.length)),
  ];
  if (roh.length !== 1) return null;
  if (roh[0].toLowerCase() === 'x') return Infinity;
  return /^[1-9]\d*$/.test(roh[0]) ? Number(roh[0]) : null;
}

// Schritte, die ein CLI-Lauf überspringen kann: -!scrape -!filter … (npm macht daraus
// npm_config_!scrape=true). In bash/zsh ggf. quoten: '-!scrape' (History-Ersetzung).
export const SKIP_SCHRITTE = ['scrape', 'filter', 'mailcheck', 'remote', 'senden'] as const;
export type SkipSchritt = typeof SKIP_SCHRITTE[number];

export function parseSkip(argv = process.argv.slice(2), env = process.env): { skip: Set<SkipSchritt>; unbekannt: string[] } {
  const namen = [
    ...argv.filter(a => a.startsWith('-!')).map(a => a.slice(2)),
    ...Object.keys(env).filter(k => k.startsWith('npm_config_!') && env[k] === 'true').map(k => k.slice('npm_config_!'.length)),
  ].map(n => n.toLowerCase());
  const istSchritt = (n: string): n is SkipSchritt => (SKIP_SCHRITTE as readonly string[]).includes(n);
  return { skip: new Set(namen.filter(istSchritt)), unbekannt: namen.filter(n => !istSchritt(n)) };
}

// Zwei Läufe gleichzeitig könnten dieselben Jobs anschreiben. Die Sperre des UI-Servers
// lebt in dessen Prozess, also dort nachfragen.
export async function uiLaufAktiv(): Promise<boolean> {
  for (const port of new Set([process.env.UI_PORT, '4030', '3000'].filter(Boolean))) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/auto/status`, { signal: AbortSignal.timeout(1000) });
      if (res.ok && (await res.json() as { status?: string }).status === 'running') return true;
    } catch { /* läuft dort nicht */ }
  }
  return false;
}

// Ohne Terminal (stdin zu) kommt keine Antwort: zählt als Nein.
export async function frageJa(frage: string): Promise<boolean> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const antwort = await new Promise<string>(resolve => {
    rl.once('close', () => resolve(''));
    void rl.question(`${frage} [j/N] `).then(resolve);
  });
  rl.close();
  return antwort.trim().toLowerCase() === 'j';
}

// Strg+C: erst sanft (nach dem aktuellen Schritt), beim zweiten Mal sofort.
export function stoppMitStrgC(): AbortController {
  const abort = new AbortController();
  process.on('SIGINT', () => {
    if (abort.signal.aborted) process.exit(130);
    console.log('\nStoppt nach dem aktuellen Schritt… (nochmal Strg+C: sofort)');
    abort.abort();
  });
  return abort;
}
