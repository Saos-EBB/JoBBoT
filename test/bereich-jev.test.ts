import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildBereichPrompt, createBereichClassifier } from '../lib/bereich-jev.ts';
import { toJob } from '../lib/normalize.ts';

const job = toJob({ source: 'karriere.at', url: 'https://x/1', title: 'Büroassistenz (m/w/d)', company: 'Firma', description: '<p>Ablage, Telefon, Termine</p>' });

test('bereich-jev: Prompt endet mit dem Feld, Kontext ohne HTML', () => {
  const p = buildBereichPrompt(job);
  assert.ok(p.includes('Titel: Büroassistenz (m/w/d)\nAblage, Telefon, Termine'));
  assert.ok(p.endsWith('Field: bereich'));
});

test('bereich-jev: Buchstabe → Bereich, Müll zweimal → null', async () => {
  const antworten = ['', 'B'];
  const buero = createBereichClassifier({ ask: async () => antworten.shift() ?? '' });
  assert.equal(await buero(job), 'buero');
  const muell = createBereichClassifier({ ask: async () => 'Z' });
  assert.equal(await muell(job), null);
});
