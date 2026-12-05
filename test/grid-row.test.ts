import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendGridRow, type LoadGridSquare } from '../ui/components/grid.tsx';

const sq = (id: string): LoadGridSquare => ({ id, tooltip: id, state: 'matched' });

test('appendGridRow: live-Zeile mit gleicher row wird ersetzt, neue row angehängt', () => {
  let s = appendGridRow([], { section: 'matched', sectionLabel: 'Match', row: 'matched-1', items: [sq('a')], live: true });
  s = appendGridRow(s, { section: 'matched', sectionLabel: 'Match', row: 'matched-1', items: [sq('a'), sq('b')], live: true });
  assert.equal(s[0].rows.length, 1);
  assert.deepEqual(s[0].rows[0].squares.map(q => q.id), ['a', 'b']);
  assert.equal(s[0].rows[0].live, true);
  s = appendGridRow(s, { section: 'matched', sectionLabel: 'Match', row: 'matched-2', items: [sq('c')], live: true });
  assert.equal(s[0].rows.length, 2);
});
