import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { merkeJevUrteile, streitfaelle, entscheide } from '../lib/filter-streit.ts';
import { decide } from '../lib/filter-decide.ts';
import { regexStrategy } from '../lib/filter-regex.ts';
import { JsonStore } from '../storage/json-store.ts';
import { toJob } from '../lib/normalize.ts';
import { tmpDir, rmTmp } from './helpers.ts';

const job = (title: string, extra: object = {}) => ({
  ...toJob({ source: 'karriere.at', url: `https://x/${encodeURIComponent(title)}`, title, company: 'Test GmbH', description: '<p>Wir suchen Verstärkung.</p>' }),
  status: 'triaged' as const, ...extra,
});

test('streitfaelle: nur Abweichung Regex ↔ JEV, ohne Entschiedene und ohne Büro; entscheide schreibt Label und fit', async t => {
  const dir = await tmpDir();
  t.after(() => rmTmp(dir));
  const storage = new JsonStore(join(dir, 'jobs'));
  const a = job('IT Support Techniker'), b = job('Systemadministrator'), c = job('Office Assistenz', { bereich: 'buero' as const });
  for (const j of [a, b, c]) await storage.save(j);
  const regexFit = async (j: typeof a) => ({ matched: 'matched', uncertain: 'offstack', filtered_out: 'brutal' } as const)[(await decide(j, { strategy: regexStrategy })).status];
  const ra = await regexFit(a), rb = await regexFit(b);
  const anders = (f: string): 'matched' | 'brutal' => (f === 'brutal' ? 'matched' : 'brutal');
  const statusVon = { matched: 'matched', offstack: 'uncertain', brutal: 'filtered_out' } as const;

  await merkeJevUrteile([
    { id: a.id, status: statusVon[anders(ra)], grund: 'IT-Rolle' },
    { id: b.id, status: statusVon[rb] },
    { id: c.id, status: 'filtered_out', grund: 'IT-Rolle' },
  ], dir);

  const faelle = await streitfaelle(storage, dir);
  assert.deepEqual(faelle.map(f => f.id), [a.id]);
  assert.deepEqual(faelle[0].jev, { fit: anders(ra), grund: 'IT-Rolle' });
  assert.equal(faelle[0].regex.fit, ra);
  assert.equal(faelle[0].auszug, 'Wir suchen Verstärkung.');

  await entscheide(a.id, 'offstack', storage, dir);
  assert.equal(JSON.parse(await readFile(join(dir, 'labels.json'), 'utf8'))[a.id], 'offstack');
  assert.equal((await storage.get(a.id))?.fit, 'offstack');
  assert.deepEqual(await streitfaelle(storage, dir), []);
});

test('streitfaelle: Büro-Job zählt, wenn JEV ihn mit der Büro-Prüfung beurteilt hat', async t => {
  const dir = await tmpDir();
  t.after(() => rmTmp(dir));
  const storage = new JsonStore(join(dir, 'jobs'));
  const b = job('Office Assistenz', { bereich: 'buero' as const });
  await storage.save(b);
  const r = (await decide(b, { strategy: regexStrategy })).status;
  const anders = r === 'filtered_out' ? 'matched' as const : 'filtered_out' as const;
  await merkeJevUrteile([{ id: b.id, status: anders, pruefung: 'buero' }], dir);
  const f = await streitfaelle(storage, dir);
  assert.deepEqual(f.map(x => [x.id, x.jev.pruefung]), [[b.id, 'buero']]);
});
