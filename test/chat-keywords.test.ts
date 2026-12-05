import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchKeyword } from '../lib/chat/keywords.ts';

test('matchKeyword: klare Befehle → Tool + Argumente', () => {
  assert.deepEqual(matchKeyword('scrape mal'), { tool: 'start_scrape', args: {} });
  assert.deepEqual(matchKeyword('Filter mit JEV'), { tool: 'start_filter', args: { mode: 'nimble', scope: 'new' } });
  assert.deepEqual(matchKeyword('filter alle neu mit regex'), { tool: 'start_filter', args: { mode: 'regex', scope: 'all' } });
  assert.deepEqual(matchKeyword('sync mal gmail'), { tool: 'gmail_sync', args: {} });
  assert.deepEqual(matchKeyword('Anschreiben starten'), { tool: 'start_anschreiben', args: {} });
});

test('matchKeyword: Fragen, Verneinungen, lange Sätze und Unbekanntes → null (an Gemma)', () => {
  assert.equal(matchKeyword('wann lief der letzte sync?'), null);
  assert.equal(matchKeyword('bitte nicht scrapen'), null);
  assert.equal(matchKeyword('kannst du mir sagen, welche Jobs ich nach dem letzten Filterlauf noch anschauen sollte'), null);
  assert.equal(matchKeyword('wie viele absagen hatte ich'), null);
  assert.equal(matchKeyword('   '), null);
});
