import { stripHtml } from './job-text.ts';

// Welche Begriffe aus einer Liste (Skills, Tech) im Inserat vorkommen — reiner Regex,
// kein LLM. Gemeinsame Grundlage für Lebenslauf pro Job, Tech-Infos, Mail-Text und die
// Keyword-Prüfung im Anschreiben, damit alle vier dieselbe Schnittmenge sehen.
//
// Wortgrenzen aus Buchstaben/Ziffern statt \b: "Java" soll nicht in "JavaScript"
// treffen, "SQL" nicht in "MySQL", "Node.js" aber auch "NodeJS" und "Node js".
// Ein Klammerzusatz ("Lokale LLMs (llama.cpp)") zählt nicht mit.
export function begriffRegex(begriff: string): RegExp {
  const kern = begriff.replace(/\s*\(.*\)\s*$/, '').trim();
  const muster = kern
    .split(/[\s.\-]+/)
    .filter(Boolean)
    .map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('[\\s.\\-]?');
  return new RegExp(`(?<![\\p{L}\\p{N}])${muster}(?![\\p{L}\\p{N}])`, 'iu');
}

export function kommtVor(begriff: string, text: string): boolean {
  return begriffRegex(begriff).test(text);
}

// Reihenfolge der Eingabeliste bleibt erhalten, Dubletten fallen raus.
export function treffer(begriffe: readonly string[], text: string): string[] {
  const klar = stripHtml(text);
  return [...new Set(begriffe)].filter(b => kommtVor(b, klar));
}

// Stabil sortiert: Treffer zuerst, sonst die ursprüngliche Reihenfolge.
export function trefferZuerst<T>(liste: readonly T[], anzahl: (x: T) => number): T[] {
  return liste
    .map((x, i) => ({ x, i, n: anzahl(x) }))
    .sort((a, b) => b.n - a.n || a.i - b.i)
    .map(e => e.x);
}
