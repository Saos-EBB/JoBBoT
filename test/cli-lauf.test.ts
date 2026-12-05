import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAnzahl, parseSkip } from '../lib/cli-lauf.ts';

test('parseAnzahl: -10, -x, npm_config_*, andere Schalter zählen nicht', () => {
  assert.equal(parseAnzahl(['-10'], {}), 10);
  assert.equal(parseAnzahl(['-x'], {}), Infinity);
  assert.equal(parseAnzahl(['--remote', '-3'], {}), 3);
  assert.equal(parseAnzahl(['--mail=egal'], { npm_config_5: 'true' }), 5);
  assert.equal(parseAnzahl([], {}), null);
  assert.equal(parseAnzahl(['-0'], {}), null);
  assert.equal(parseAnzahl(['-2', '-3'], {}), null);
});

test('parseAnzahl: -!schalter zählen nicht als Anzahl', () => {
  assert.equal(parseAnzahl(['-x', '-!scrape'], {}), Infinity);
  assert.equal(parseAnzahl([], { npm_config_x: 'true', 'npm_config_!filter': 'true' }), Infinity);
});

test('parseSkip: aus argv und npm_config_!*, unbekannte gemeldet', () => {
  const a = parseSkip(['-10', '-!scrape', '-!Filter'], {});
  assert.deepEqual([...a.skip].sort(), ['filter', 'scrape']);
  assert.deepEqual(a.unbekannt, []);
  const b = parseSkip([], { 'npm_config_!senden': 'true', 'npm_config_!remote': 'true', 'npm_config_!jev': 'true', npm_config_x: 'true' });
  assert.deepEqual([...b.skip].sort(), ['remote', 'senden']);
  assert.deepEqual(b.unbekannt, ['jev']);
});
