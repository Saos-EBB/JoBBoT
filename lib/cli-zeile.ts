// Terminal-Zeilen im Stil von dnf5:
//
//   [ 3/48] karriere.at                                 12 neu |  30 dedup | 00m42s
//
// Zähler rechtsbündig, Label links auf feste Breite aufgefüllt (zu lang → mit "…"
// gekürzt), danach rechtsbündige Spalten, getrennt durch " | ". Die Gesamtbreite
// richtet sich nach dem Terminal, ohne Terminal (Pipe, Logdatei) fest 100 Zeichen —
// dann kommen auch keine \r-Spielereien vor, das bleibt Sache von lib/progress.ts.
// Nur für die CLI-Skripte: die UI bekommt strukturierte Daten, nicht diese Texte.

export interface Spalte {
  text: string;
  // Mindestbreite; der Text wird links mit Leerzeichen aufgefüllt (rechtsbündig).
  breite: number;
}

export interface ZeileOptionen {
  n?: number;
  N?: number;
  label: string;
  spalten?: (string | Spalte)[];
  // Gesamtbreite der Zeile; Default terminalBreite().
  breite?: number;
}

const TRENNER = ' | ';
const MIN_LABEL = 12;

export function terminalBreite(): number {
  if (process.stdout.isTTY !== true) return 100;
  // Eine Spalte Luft: eine Zeile, die genau die Terminalbreite füllt, bricht in
  // manchen Terminals schon um.
  return Math.min((process.stdout.columns || 80) - 1, 140);
}

export function zaehler(n: number, N: number): string {
  const w = String(N).length;
  return `[${String(n).padStart(w)}/${N}]`;
}

// 68_000 → "01m08s", wie dnf.
export function dauer(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}m${String(s % 60).padStart(2, '0')}s`;
}

function kuerze(text: string, breite: number): string {
  if (text.length <= breite) return text.padEnd(breite);
  return breite <= 1 ? text.slice(0, breite) : text.slice(0, breite - 1) + '…';
}

export function zeile(o: ZeileOptionen): string {
  const breite = o.breite ?? terminalBreite();
  const prefix = o.n !== undefined && o.N !== undefined ? `${zaehler(o.n, o.N)} ` : '';
  const spalten = (o.spalten ?? []).map(s => (typeof s === 'string' ? s : s.text.padStart(s.breite)));
  const rechts = spalten.length ? ' ' + spalten.join(TRENNER) : '';
  const labelBreite = Math.max(MIN_LABEL, breite - prefix.length - rechts.length);
  return `${prefix}${kuerze(o.label, labelBreite)}${rechts}`.trimEnd();
}

// Eingerückte Zusatzzeile unter einer zeile() (Grund, URL, Hinweis), bündig mit dem
// Label. `N` ist der Zähler-Gesamtwert der Hauptzeile, damit die Einrückung passt.
export function unterzeile(text: string, N?: number): string {
  const einzug = N !== undefined ? zaehler(N, N).length + 1 : 0;
  return `${' '.repeat(einzug + 2)}${text}`;
}

// Trennlinie + Summenzeile am Ende eines Laufs.
export function summe(text: string, breite = terminalBreite()): string {
  return `${'─'.repeat(Math.min(breite, 60))}\n${text}`;
}
