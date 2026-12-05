import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { merkeZeile, vergissZeile, findeGelernt, schaetzeTokens } from '../lib/chat/wissen.ts';
import { createWriteTools } from '../lib/chat/tools.ts';
import { tmpDir, rmTmp } from './helpers.ts';

const SHEET = '# Wissen\n\n## Regeln\n- Support nie brutal\n\n## Gelernt\n- Wels ist zu weit (gemerkt 2026-10-01)\n\n## Später\n- bleibt\n';
const tag = new Date('2026-10-20T12:00:00Z');

async function setup(t: { after: (fn: () => Promise<void>) => void }, inhalt = SHEET) {
  const dir = await tmpDir();
  t.after(() => rmTmp(dir));
  await writeFile(join(dir, 'wissen.md'), inhalt);
  return { dir, lies: () => readFile(join(dir, 'wissen.md'), 'utf8') };
}

test('merkeZeile: hängt unter "Gelernt" an, andere Abschnitte bleiben unverändert', async (t) => {
  const { dir, lies } = await setup(t);
  assert.equal(merkeZeile('  Keine   Zeitarbeitsfirmen ', tag, dir), '- Keine Zeitarbeitsfirmen (gemerkt 2026-10-20)');
  assert.equal(await lies(), '# Wissen\n\n## Regeln\n- Support nie brutal\n\n## Gelernt\n- Wels ist zu weit (gemerkt 2026-10-01)\n- Keine Zeitarbeitsfirmen (gemerkt 2026-10-20)\n\n## Später\n- bleibt\n');
});

test('merkeZeile: legt "Gelernt" an, wenn es fehlt; lehnt leer, zu lang und doppelt ab', async (t) => {
  const { dir, lies } = await setup(t, '# Wissen\n- x\n');
  merkeZeile('Neu', tag, dir);
  assert.match(await lies(), /## Gelernt\n- Neu \(gemerkt 2026-10-20\)\n$/);
  assert.throws(() => merkeZeile('   ', tag, dir), /Leere/);
  assert.throws(() => merkeZeile('x'.repeat(201), tag, dir), /Zu lang/);
  assert.throws(() => merkeZeile('neu', tag, dir), /schon/);
});

test('vergissZeile: nur im Abschnitt Gelernt, eindeutig oder Fehler', async (t) => {
  const { dir, lies } = await setup(t);
  merkeZeile('Wels-Jobs nur mit Homeoffice', tag, dir);
  assert.throws(() => findeGelernt('wels', dir), /Mehrere/);
  assert.throws(() => findeGelernt('Support', dir), /steht nichts/);
  vergissZeile('zu weit', dir);
  assert.equal(await lies(), '# Wissen\n\n## Regeln\n- Support nie brutal\n\n## Gelernt\n- Wels-Jobs nur mit Homeoffice (gemerkt 2026-10-20)\n\n## Später\n- bleibt\n');
});

test('Tools merke/vergiss: ändernd, Karte zeigt den genauen Text', async (t) => {
  const { dir } = await setup(t);
  const tools = Object.fromEntries(createWriteTools(async () => null, dir).map(x => [x.spec.name, x]));
  assert.equal(tools.merke.kind, 'aendern');
  assert.equal(await tools.merke.describe!({ zeile: 'Keine Nachtschicht' }), 'Ins Info-Sheet schreiben: „Keine Nachtschicht“');
  assert.equal(await tools.vergiss.describe!({ suche: 'zu weit' }), 'Aus dem Info-Sheet löschen: „Wels ist zu weit (gemerkt 2026-10-01)“');
  assert.match(String(await tools.vergiss.describe!({ suche: 'gibts nicht' })), /steht nichts/);
});

test('schaetzeTokens: grob Zeichen / 3,5', () => {
  assert.equal(schaetzeTokens('x'.repeat(700)), 200);
});
