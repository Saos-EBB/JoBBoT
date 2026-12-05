import { test } from 'node:test';
import assert from 'node:assert/strict';
import { erkenneSprache, spracheVon } from '../lib/sprache.ts';

test('erkenneSprache: englisches Inserat → en', () => {
  assert.equal(erkenneSprache({ title: 'Junior Backend Developer', description: 'We are looking for a developer to join our team. You will work with Node.js and PostgreSQL and help us build the future of our platform.' }), 'en');
});

test('erkenneSprache: deutsches Inserat mit englischen Fachwörtern → de', () => {
  assert.equal(erkenneSprache({ title: 'Junior Developer (m/w/d)', description: 'Wir suchen dich als Junior Developer für unser Team. Du arbeitest mit React und Node.js, dein Skillset umfasst TypeScript und erste Erfahrung mit Cloud-Services.' }), 'de');
});

test('erkenneSprache: leer → de, gespeicherte Sprache gewinnt', () => {
  assert.equal(erkenneSprache({ title: '', description: '' }), 'de');
  assert.equal(spracheVon({ title: 'x', description: 'We are the team and you are our developer.', sprache: 'de' }), 'de');
});
