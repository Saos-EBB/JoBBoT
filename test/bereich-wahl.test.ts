import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bekannterBereich, nachStapel, waehleNachBereich } from '../lib/bereich-wahl.ts';
import { JsonStore } from '../storage/json-store.ts';
import { toJob } from '../lib/normalize.ts';
import { tmpDir, rmTmp } from './helpers.ts';
import type { Job } from '../scrapers/interface.ts';

let n = 0;
const job = (o: Partial<Job> = {}): Job => ({ ...toJob({ source: 'x', url: `https://x/${++n}`, title: `Job ${n}`, company: `F${n}`, description: '' }), ...o });

test('bekannterBereich: alle, remote, it/buero mit und ohne Einstufung', () => {
  assert.equal(bekannterBereich(job(), 'alle'), true);
  assert.equal(bekannterBereich(job({ remote: true }), 'remote'), true);
  assert.equal(bekannterBereich(job(), 'remote'), false);
  assert.equal(bekannterBereich(job({ remote: true, bereich: 'it' }), 'it'), false, 'Remote gehört nicht zu IT/Büro');
  assert.equal(bekannterBereich(job({ bereich: 'buero' }), 'buero'), true);
  assert.equal(bekannterBereich(job({ bereich: 'buero' }), 'it'), false);
  assert.equal(bekannterBereich(job(), 'it'), null);
});

test('waehleNachBereich: JEV nur für Uneingestufte, Urteil gespeichert, Limit zählt Treffer', async (t) => {
  const dir = await tmpDir();
  t.after(() => rmTmp(dir));
  const storage = new JsonStore(dir);
  const jobs = [job({ bereich: 'it' }), job(), job(), job({ bereich: 'buero' }), job()];
  for (const j of jobs) await storage.save(j);
  const gefragt: string[] = [];
  const urteile: Record<string, 'it' | 'buero' | null> = { [jobs[1].id]: 'buero', [jobs[2].id]: 'it', [jobs[4].id]: 'it' };

  const auswahl = await waehleNachBereich(jobs, 'it', {
    storage, limit: 2, klassifiziere: async j => { gefragt.push(j.id); return urteile[j.id]; },
  });

  assert.deepEqual(auswahl.map(j => j.id), [jobs[0].id, jobs[2].id]);
  assert.deepEqual(gefragt, [jobs[1].id, jobs[2].id], 'nach dem Limit wird nicht mehr gefragt');
  assert.equal((await storage.get(jobs[1].id))?.bereich, 'buero');
});

test('waehleNachBereich: ohne Klassifizierer passen Uneingestufte nicht, kein Urteil wird nicht gespeichert', async (t) => {
  const dir = await tmpDir();
  t.after(() => rmTmp(dir));
  const storage = new JsonStore(dir);
  const j = job();
  await storage.save(j);
  assert.deepEqual(await waehleNachBereich([j], 'it', { storage }), []);
  assert.deepEqual(await waehleNachBereich([j], 'it', { storage, klassifiziere: async () => null }), []);
  assert.equal((await storage.get(j.id))?.bereich, undefined);
});

test('nachStapel: IT (auch anderes/uneingestuft) → Remote → Büro, stabil', () => {
  const j = (id: string, o: { remote?: boolean; bereich?: 'it' | 'buero' | 'anderes' }) => ({ id, ...o });
  const r = nachStapel([j('b1', { bereich: 'buero' }), j('r1', { remote: true }), j('i1', { bereich: 'it' }), j('x', {}), j('b2', { bereich: 'buero' }), j('a', { bereich: 'anderes' })]);
  assert.deepEqual(r.map(x => x.id), ['i1', 'x', 'a', 'r1', 'b1', 'b2']);
});
