import { test } from 'node:test';
import assert from 'node:assert/strict';
import { anzeigeText, stichprobe, type Labels } from '../scripts/label-fit.ts';
import type { Job } from '../scrapers/interface.ts';

const job = (id: string, fit: Job['fit'], extra: Partial<Job> = {}) =>
  ({ id, fit, status: 'triaged', title: id, company: 'F', description: 'x'.repeat(300), ...extra }) as Job;

test('stichprobe: reihum über die fits, ohne gelabelte, kurze und gelöschte', () => {
  const jobs = [
    job('m2', 'matched'), job('m1', 'matched'), job('o1', 'offstack'), job('b1', 'brutal'),
    job('m3', 'matched', { status: 'geloescht' }), job('m4', 'matched', { description: 'kurz' }), job('o0', 'offstack'),
  ];
  const labels: Labels = { o0: { label: 'nein', titel: '', firma: '', at: '' } };
  assert.deepEqual(stichprobe(jobs, labels, 10).map(j => j.id), ['m1', 'o1', 'b1', 'm2']);
  assert.deepEqual(stichprobe(jobs, labels, 2).map(j => j.id), ['m1', 'o1']);
});

test('anzeigeText: HTML zu Text, Umlaut-Entities, gekürzt mit Hinweis', () => {
  assert.equal(anzeigeText('<p>Gr&uuml;n &amp; Stra&szlig;e</p>'), 'Grün & Straße');
  assert.match(anzeigeText('a'.repeat(50), 10), /^a{10}\n… \(40 Zeichen mehr\)$/);
});
