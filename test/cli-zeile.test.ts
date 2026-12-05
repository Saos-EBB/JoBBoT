import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zeile, zaehler, dauer, unterzeile } from '../lib/cli-zeile.ts';

test('zaehler: rechtsbündig auf die Stellen von N', () => {
  assert.equal(zaehler(3, 48), '[ 3/48]');
  assert.equal(zaehler(48, 48), '[48/48]');
  assert.equal(zaehler(1, 5), '[1/5]');
});

test('dauer: mm"m"ss"s" wie dnf', () => {
  assert.equal(dauer(0), '00m00s');
  assert.equal(dauer(68_000), '01m08s');
  assert.equal(dauer(499), '00m00s');
  assert.equal(dauer(-5), '00m00s');
});

test('zeile: feste Breite, Spalten rechtsbündig mit " | "', () => {
  const z = zeile({ n: 3, N: 48, label: 'karriere.at', spalten: [{ text: '12 neu', breite: 7 }, '00m42s'], breite: 60 });
  assert.equal(z.length, 60);
  assert.ok(z.startsWith('[ 3/48] karriere.at '));
  assert.ok(z.endsWith('  12 neu | 00m42s'));
});

test('zeile: zu langes Label wird mit … gekürzt, Spalten bleiben', () => {
  const z = zeile({ n: 1, N: 9, label: 'x'.repeat(200), spalten: ['ok'], breite: 40 });
  assert.equal(z.length, 40);
  assert.ok(z.endsWith('… ok'));
});

test('zeile: gleiche Breite → Spalten stehen untereinander', () => {
  const a = zeile({ n: 1, N: 10, label: 'kurz', spalten: [{ text: 'sicher', breite: 8 }], breite: 50 });
  const b = zeile({ n: 10, N: 10, label: 'ein etwas längeres Label', spalten: [{ text: 'raus', breite: 8 }], breite: 50 });
  assert.equal(a.length, b.length);
  assert.equal(a.lastIndexOf(' '), a.length - 'sicher'.length - 1);
});

test('zeile: ohne Zähler und ohne Spalten kein Rest-Padding', () => {
  assert.equal(zeile({ label: 'Gesamt', breite: 40 }), 'Gesamt');
});

test('unterzeile: bündig unter dem Label', () => {
  assert.equal(unterzeile('Grund: x', 48), ' '.repeat(10) + 'Grund: x');
});
