import { test } from 'node:test';
import assert from 'node:assert/strict';
import { frisch, FRISCH_MS } from '../lib/auto-lauf.ts';

test('frisch: unter 24 h ja, ab 24 h und ohne Eintrag nein', () => {
  const jetzt = Date.parse('2026-11-14T22:00:00Z');
  assert.equal(frisch('2026-11-14T11:29:04Z', jetzt), true);
  assert.equal(frisch(new Date(jetzt - FRISCH_MS).toISOString(), jetzt), false);
  assert.equal(frisch(undefined, jetzt), false);
  assert.equal(frisch('kaputt', jetzt), false);
});
