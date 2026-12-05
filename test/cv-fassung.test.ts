import { test } from 'node:test';
import { existsSync } from 'node:fs';
const fehlt = (pfade: string[]) => pfade.some(p => !existsSync(p));
import assert from 'node:assert/strict';
import { FASSUNGEN, lebenslaufInFassung, loadFassungen, pruefeFassungen } from '../lib/cv-fassung.ts';
import { loadLebenslauf, lebenslaufHtml } from '../lib/lebenslauf.ts';

// Gegen die echten Dateien: jede Fassung darf nur auswählen, was in lebenslauf.json steht.
test('Fassungen passen zu config/lebenslauf.json', (t) => {
  // Prüft die echten, persönlichen Dateien (gitignored) — ohne sie gibt es nichts zu prüfen.
  if (fehlt(['config/lebenslauf.json', 'config/lebenslauf.en.json', 'config/lebenslauf-fassungen.json', 'config/lebenslauf-fassungen.en.json'])) return t.skip('persönliche config-Dateien fehlen');
  assert.deepEqual(pruefeFassungen(loadLebenslauf(), loadFassungen()), []);
  assert.deepEqual(pruefeFassungen(loadLebenslauf(undefined, 'en'), loadFassungen(undefined, 'en')), [], 'englische Fassungen passen zu lebenslauf.en.json');
});

test('lebenslaufInFassung: nur ausgewählt und umsortiert, jeder Punkt wörtlich aus dem Lebenslauf', (t) => {
  // Prüft die echten, persönlichen Dateien (gitignored) — ohne sie gibt es nichts zu prüfen.
  if (fehlt(['config/lebenslauf.json', 'config/lebenslauf.en.json', 'config/lebenslauf-fassungen.json', 'config/lebenslauf-fassungen.en.json'])) return t.skip('persönliche config-Dateien fehlen');
  const cv = loadLebenslauf();
  const fassungen = loadFassungen();
  const allePunkte = new Set([...cv.berufserfahrung, ...cv.projekte].flatMap(e => e.punkte ?? []));
  for (const name of FASSUNGEN) {
    const { cv: f, bueroZuerst } = lebenslaufInFassung(cv, fassungen[name]);
    assert.equal(f.titel, fassungen[name].titel);
    assert.equal(bueroZuerst, fassungen[name].berufZuerst);
    for (const p of [...f.berufserfahrung, ...f.projekte].flatMap(e => e.punkte ?? [])) assert.ok(allePunkte.has(p), `${name}: ${p}`);
    for (const [g, l] of Object.entries(f.kenntnisse)) assert.deepEqual([...l].sort(), [...cv.kenntnisse[g]].sort(), `${name}/${g}: gleiche Begriffe`);
    assert.equal(f.berufserfahrung.length, cv.berufserfahrung.length, `${name}: keine Station fällt weg (Lücken im Lebenslauf)`);
    assert.ok(lebenslaufHtml({ cv: f, treffer: [], bueroZuerst }).includes(fassungen[name].kurzprofil.slice(0, 30)));
  }
});

test('pruefeFassungen: unbekannte Gruppe, Projekt, Punkt werden gemeldet', (t) => {
  // Prüft die echten, persönlichen Dateien (gitignored) — ohne sie gibt es nichts zu prüfen.
  if (fehlt(['config/lebenslauf.json', 'config/lebenslauf.en.json', 'config/lebenslauf-fassungen.json', 'config/lebenslauf-fassungen.en.json'])) return t.skip('persönliche config-Dateien fehlen');
  const cv = loadLebenslauf();
  const f = loadFassungen();
  const kaputt = { ...f, web: { ...f.web, gruppen: ['Gibtsnicht'], projekte: ['Phantom'], punkte: { Administrator: [99] } } };
  assert.deepEqual(pruefeFassungen(cv, kaputt), [
    'web: Kenntnis-Gruppe "Gibtsnicht" gibt es nicht', 'web: Projekt "Phantom" gibt es nicht', 'web: Administrator hat keinen Punkt 99',
  ]);
});

const job = (title: string, description = '', bereich?: 'it' | 'buero') => ({ title, description, bereich, id: 'x' } as never);

test('werteFassung: Titel entscheidet, Büro aus bereich, nichts → Fullstack, Web+Backend → Fullstack', async () => {
  const { werteFassung } = await import('../lib/cv-fassung.ts');
  assert.equal(werteFassung(job('2nd Level IT-Support (m/w/d)')).fassung, 'support');
  assert.equal(werteFassung(job('Junior Frontend Developer React')).fassung, 'web');
  assert.equal(werteFassung(job('Java Backend Entwickler')).fassung, 'backend');
  assert.equal(werteFassung(job('Datenbank-Administrator SQL')).fassung, 'db');
  assert.equal(werteFassung(job('Junior Fullstack Developer')).fassung, 'fullstack');
  assert.equal(werteFassung(job('Office Assistenz', '', 'buero')).fassung, 'buero');
  assert.equal(werteFassung(job('Softwareentwickler')).fassung, 'fullstack');
  assert.equal(werteFassung(job('Web & Backend Developer')).fassung, 'fullstack');
  const z = werteFassung(job('SQL Support Specialist'));
  assert.deepEqual([z.fassung, [...z.zweifel].sort()], ['db', ['db', 'support']]);
});

test('createFassungsWahl: JEV nur bei Zweifel, nur unter den Zweifelsfällen, sonst Regex', async () => {
  const { createFassungsWahl } = await import('../lib/cv-fassung.ts');
  const fragen: string[] = [];
  const ask = async (p: string) => { if (p.includes('Field: ')) fragen.push(p); return p.includes('Field: ') ? 'A' : ''; };
  const wahl = createFassungsWahl(ask);
  assert.equal(await wahl(job('Junior Frontend Developer')), 'web');
  assert.equal(fragen.length, 0);
  assert.equal(await wahl(job('SQL Support Specialist')), 'support');
  assert.equal(fragen.length, 1);
  const kaputt = createFassungsWahl(async () => { throw new Error('down'); });
  assert.equal(await kaputt(job('SQL Support Specialist')), 'db');
});
