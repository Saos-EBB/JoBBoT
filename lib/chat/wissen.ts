import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Tschobbos Dateien in config/tschobbo/ — du bearbeitest sie selbst, sie kommen bei jeder
// Runde frisch in den System-Prompt (geändert = ab der nächsten Nachricht wirksam).
//   persoenlichkeit.md  Ton und Charakter
//   wissen.md           Info-Sheet: Abläufe, Regeln, Begriffe — was Tschobbo sonst jedes
//                       Mal erfragen oder raten müsste
export const TSCHOBBO_DIR = join('config', 'tschobbo');

// Fehlende Datei = leer: der Chat läuft dann nur mit den festen Regeln aus dem Code.
export function leseDatei(name: string, dir = TSCHOBBO_DIR): string {
  try {
    return readFileSync(join(dir, name), 'utf8').trim();
  } catch {
    return '';
  }
}

// Das Info-Sheet läuft bei jedem kalten Start mit durchs Modell (~36 Tokens/s auf der CPU):
// 2000 Tokens ≈ eine Minute mehr Warten. Deutsch hat grob 3,5 Zeichen pro Token.
export const WISSEN_MAX_TOKENS = 2000;
export const schaetzeTokens = (text: string) => Math.ceil(text.length / 3.5);

// ---------- Info-Sheet erweitern (Tools merke / vergiss, nur nach Bestätigung) ----------
// Geschrieben wird nur in den Abschnitt "## Gelernt"; deine eigenen Abschnitte fasst der
// Chat nie an.

const GELERNT = '## Gelernt';
const MAX_ZEILE = 200;

function gelerntBereich(text: string): { kopf: string; zeilen: string[]; rest: string } {
  const i = text.indexOf(GELERNT);
  if (i < 0) return { kopf: `${text.trimEnd()}\n\n${GELERNT}`, zeilen: [], rest: '' };
  const nachKopf = text.slice(i + GELERNT.length);
  const naechster = nachKopf.search(/\n## /);
  const bereich = naechster < 0 ? nachKopf : nachKopf.slice(0, naechster);
  return {
    kopf: text.slice(0, i + GELERNT.length),
    zeilen: bereich.split('\n').filter(z => z.trim().startsWith('- ')),
    rest: naechster < 0 ? '' : nachKopf.slice(naechster),
  };
}

const zusammen = (b: ReturnType<typeof gelerntBereich>, zeilen: string[]) =>
  `${b.kopf}\n${zeilen.join('\n')}${zeilen.length ? '\n' : ''}${b.rest}`.trimEnd() + '\n';

export function merkeZeile(zeile: string, datum: Date, dir = TSCHOBBO_DIR): string {
  const text = zeile.replace(/\s+/g, ' ').trim();
  if (!text) throw new Error('Leere Zeile');
  if (text.length > MAX_ZEILE) throw new Error(`Zu lang (${text.length} Zeichen, max ${MAX_ZEILE}) — kürzer fassen`);
  const b = gelerntBereich(leseDatei('wissen.md', dir));
  if (b.zeilen.some(z => z.toLowerCase().includes(text.toLowerCase()))) throw new Error('Steht schon im Info-Sheet');
  const neu = `- ${text} (gemerkt ${datum.toISOString().slice(0, 10)})`;
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'wissen.md'), zusammen(b, [...b.zeilen, neu]));
  return neu;
}

// Die eine Zeile unter "Gelernt", die `suche` enthält; keine oder mehrere → Fehler mit Liste.
export function findeGelernt(suche: string, dir = TSCHOBBO_DIR): string {
  const s = suche.trim().toLowerCase();
  const b = gelerntBereich(leseDatei('wissen.md', dir));
  const treffer = s ? b.zeilen.filter(z => z.toLowerCase().includes(s)) : [];
  if (treffer.length === 1) return treffer[0];
  if (treffer.length === 0) throw new Error(`Unter "Gelernt" steht nichts mit „${suche}“. Vorhanden: ${b.zeilen.join(' | ') || 'nichts'}`);
  throw new Error(`Mehrere Zeilen passen, genauer bitte: ${treffer.join(' | ')}`);
}

export function vergissZeile(suche: string, dir = TSCHOBBO_DIR): string {
  const zeile = findeGelernt(suche, dir);
  const b = gelerntBereich(leseDatei('wissen.md', dir));
  writeFileSync(join(dir, 'wissen.md'), zusammen(b, b.zeilen.filter(z => z !== zeile)));
  return zeile;
}
