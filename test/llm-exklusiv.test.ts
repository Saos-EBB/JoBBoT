import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createExklusiv } from '../lib/llm/exklusiv.ts';

// Fake-Server: `geladen` ist, was der Router meldet; eine Anfrage "lädt" ihr Modell.
function fakeServer(o: { haengt?: string[]; tot?: string[] } = {}) {
  const geladen = new Set<string>();
  const log: string[] = [];
  let maxZugleich = 0;
  return {
    geladen, log, max: () => maxZugleich,
    deps: {
      geladene: async () => [...geladen],
      entlade: async (m: string) => { log.push(`entlade ${m}`); if (!o.haengt?.includes(m)) geladen.delete(m); },
      toete: async (m: string) => { log.push(`toete ${m}`); if (!o.tot?.includes(m)) geladen.delete(m); },
      timeoutMs: 30, pollMs: 2,
    },
    anfrage: (m: string, ms = 5) => async () => {
      geladen.add(m);
      maxZugleich = Math.max(maxZugleich, geladen.size);
      log.push(`start ${m}`);
      await new Promise(r => setTimeout(r, ms));
      log.push(`ende ${m}`);
      return m;
    },
  };
}

test('exklusiv (max 1): Wechsel entlädt erst das andere Modell, nie zwei zugleich geladen', async () => {
  const s = fakeServer();
  const ex = createExklusiv({ ...s.deps, maxModelle: 1 });
  await Promise.all([
    ex('gemma', s.anfrage('gemma', 10)),
    ex('jev', s.anfrage('jev')),
    ex('gemma', s.anfrage('gemma')),
  ]);
  assert.equal(s.max(), 1);
  // jev startet erst, nachdem gemma fertig UND entladen ist.
  const i = s.log.indexOf('start jev');
  assert.ok(s.log.indexOf('ende gemma') < i && s.log.indexOf('entlade gemma') < i);
});

test('exklusiv: Anfragen an dasselbe Modell laufen parallel', async () => {
  const s = fakeServer();
  const ex = createExklusiv({ ...s.deps, maxModelle: 1 });
  await Promise.all([ex('gemma', s.anfrage('gemma', 10)), ex('gemma', s.anfrage('gemma', 10))]);
  assert.deepEqual(s.log.slice(0, 2), ['start gemma', 'start gemma']);
});

test('exklusiv: hängendes Modell wird hart beendet', async () => {
  const s = fakeServer({ haengt: ['gemma'] });
  s.geladen.add('gemma');
  const ex = createExklusiv({ ...s.deps, maxModelle: 1 });
  await ex('jev', s.anfrage('jev'));
  assert.ok(s.log.includes('toete gemma'));
  assert.equal(s.max(), 1);
});

test('exklusiv: lässt sich das andere gar nicht beenden → Anfrage abgebrochen, nichts geladen', async () => {
  const s = fakeServer({ haengt: ['gemma'], tot: ['gemma'] });
  s.geladen.add('gemma');
  const ex = createExklusiv({ ...s.deps, maxModelle: 1 });
  await assert.rejects(ex('jev', s.anfrage('jev')), /NICHT geladen/);
  assert.ok(!s.log.includes('start jev'));
  // Danach blockiert der Schalter nicht: dasselbe Modell geht weiter.
  assert.equal(await ex('gemma', s.anfrage('gemma')), 'gemma');
});

test('exklusiv (max 2): zwei Modelle dürfen zugleich, das dritte verdrängt eins', async () => {
  const s = fakeServer();
  const ex = createExklusiv({ ...s.deps, maxModelle: 2 });
  await Promise.all([ex('a', s.anfrage('a', 10)), ex('b', s.anfrage('b', 10))]);
  assert.equal(s.max(), 2);
  await ex('c', s.anfrage('c'));
  assert.equal(s.max(), 2);
  assert.ok(s.log.some(l => l.startsWith('entlade ')));
});
