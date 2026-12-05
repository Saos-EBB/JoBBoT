import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sucheKette, sucheInStufen, type KettenQuellen, type Fund } from '../lib/mail-kette.ts';

function quellen(o: Partial<{ abc: string | null; herold: { name: string; mail: string | null; web: string | null } | null; imp: Record<string, string> }>, log: string[]): KettenQuellen {
  return {
    firmenabc: async c => { log.push(`abc:${c}`); return o.abc ?? null; },
    herold: async c => { log.push(`herold:${c}`); return o.herold ?? null; },
    impressum: async d => { log.push(`imp:${d}`); return o.imp?.[d] ?? null; },
  };
}

test('Kette Standort: ohne Website im Text Herold vor firmenabc, firmenabc zuletzt', async () => {
  const log: string[] = [];
  assert.deepEqual(await sucheKette({ company: 'Alpha GmbH', description: '' }, quellen({ abc: 'office@alpha.at' }, log)), { email: 'office@alpha.at', quelle: 'firmenabc' });
  assert.deepEqual(log, ['herold:Alpha GmbH', 'abc:Alpha GmbH']);
});

test('Kette Standort: Herold nur mit passender Domain, sonst Impressum über Herolds Website, noch vor firmenabc', async () => {
  const log: string[] = [];
  const f = await sucheKette({ company: 'Alpha GmbH', description: '' }, quellen({
    herold: { name: 'Alpha GmbH', mail: 'office@fremd.at', web: 'https://www.alpha.at/' },
    imp: { 'alpha.at': 'jobs@alpha.at' },
  }, log));
  assert.deepEqual(f, { email: 'jobs@alpha.at', quelle: 'impressum' });
  assert.deepEqual(log, ['herold:Alpha GmbH', 'imp:alpha.at']);
});

test('Kette Remote: nie firmenabc oder Herold; fremde Adresse im Text → Impressum der Firmen-Website', async () => {
  const log: string[] = [];
  const f = await sucheKette(
    { company: 'Acme', remote: true, description: 'Apply via recruiter@talents.io — more on acme.io and greenhouse.io' },
    quellen({ abc: 'falsch@x.at', imp: { 'acme.io': 'jobs@acme.io' } }, log),
  );
  assert.deepEqual(f, { email: 'jobs@acme.io', quelle: 'impressum' });
  assert.deepEqual(log, ['imp:acme.io']);
});

test('Kette: Adresse aus der Beschreibung zuerst, jobs.at-Entity im Namen dekodiert', async () => {
  const log: string[] = [];
  assert.deepEqual(await sucheKette({ company: 'X', description: 'Bewerbung an hr@x.at' }, quellen({}, log)), { email: 'hr@x.at', quelle: 'beschreibung' });
  await sucheKette({ company: 'S&amp;T AG', description: '' }, quellen({}, log));
  assert.ok(log.includes('abc:S&T AG'));
});

test('Kette Standort: Impressum der Website aus dem Text vor firmenabc', async () => {
  const log: string[] = [];
  const f = await sucheKette({ company: 'Alpha GmbH', description: 'Mehr auf www.alpha.at' }, quellen({ abc: 'x@alpha.at', imp: { 'alpha.at': 'office@alpha.at' } }, log));
  assert.deepEqual(f, { email: 'office@alpha.at', quelle: 'impressum' });
  assert.deepEqual(log, ['imp:alpha.at']);
});

test('Kette Standort: Herold-Adresse ohne Bewerbungspostfach zählt nicht, gleiche Website nicht doppelt', async () => {
  const log: string[] = [];
  const f = await sucheKette({ company: 'Jysk GmbH', description: 'Infos auf jysk.at' }, quellen({
    herold: { name: 'Jysk GmbH', mail: 'kundenservice-at@jysk.at', web: 'https://www.jysk.at/' },
  }, log));
  assert.equal(f, null);
  assert.deepEqual(log, ['imp:jysk.at', 'herold:Jysk GmbH', 'abc:Jysk GmbH']);
});

// Zählt gleichzeitige Aufrufe je Quelle mit (jede Abfrage dauert ein paar ms).
function messQuellen(antwort: Partial<Record<'abc' | 'herold' | 'imp', (x: string) => unknown>>) {
  const jetzt = { abc: 0, herold: 0, imp: 0 };
  const max = { abc: 0, herold: 0, imp: 0 };
  let ueberlappt = false;
  const quelle = (k: keyof typeof jetzt) => async (x: string) => {
    jetzt[k]++;
    max[k] = Math.max(max[k], jetzt[k]);
    if (jetzt.abc > 0 && jetzt.herold > 0) ueberlappt = true;
    await new Promise(r => setTimeout(r, 5));
    jetzt[k]--;
    const a = antwort[k]?.(x) ?? null;
    if (a instanceof Error) throw a;
    return a;
  };
  const q = { firmenabc: quelle('abc'), herold: quelle('herold'), impressum: quelle('imp') } as KettenQuellen;
  return { q, max, ueberlappt: () => ueberlappt };
}

test('sucheInStufen: firmenabc und Herold je 1, Impressum bis 4, Verzeichnisse laufen gleichzeitig', async () => {
  const jobs = Array.from({ length: 8 }, (_, i) => ({ company: `Firma${i} GmbH`, description: i < 6 ? `Web: www.firma${i}.at` : '' }));
  const m = messQuellen({});
  const ergebnisse: (Fund | null | Error)[] = [];
  await sucheInStufen(jobs, m.q, { onErgebnis: async (_j, e) => { ergebnisse.push(e); } });
  assert.equal(ergebnisse.length, 8);
  assert.ok(ergebnisse.every(e => e === null));
  assert.deepEqual(m.max, { abc: 1, herold: 1, imp: 4 });
  assert.ok(m.ueberlappt(), 'Herold sucht, während firmenabc die nächste Firma hat');
});

test('sucheInStufen: Treffer mit Quelle, Fehler eines Verzeichnisses als Error, Stopp startet nichts', async () => {
  const m = messQuellen({
    abc: c => (c === 'Kaputt GmbH' ? new Error('timeout') : c === 'Abc GmbH' ? 'office@abc.at' : null),
    imp: d => (d === 'web.at' ? 'office@web.at' : null),
  });
  const jobs = [
    { company: 'Abc GmbH', description: '' },
    { company: 'Kaputt GmbH', description: '' },
    { company: 'Web GmbH', description: 'www.web.at' },
  ];
  const r = new Map<string, Fund | null | Error>();
  await sucheInStufen(jobs, m.q, { onErgebnis: async (j, e) => { r.set(j.company, e); } });
  assert.deepEqual(r.get('Abc GmbH'), { email: 'office@abc.at', quelle: 'firmenabc' });
  assert.ok(r.get('Kaputt GmbH') instanceof Error);
  assert.deepEqual(r.get('Web GmbH'), { email: 'office@web.at', quelle: 'impressum' });

  const ac = new AbortController();
  ac.abort();
  const nach: string[] = [];
  await sucheInStufen(jobs, m.q, { signal: ac.signal, onErgebnis: async j => { nach.push(j.company); } });
  assert.deepEqual(nach, []);
});

test('Kette: gescheitertes Impressum hält Herold nicht auf, wirft nur ohne späteren Treffer', async () => {
  const kaputt = (o: Parameters<typeof quellen>[0]): KettenQuellen => ({ ...quellen(o, []), impressum: async () => { throw new Error('timeout'); } });
  const job = { company: 'Alpha GmbH', description: 'www.alpha.at' };
  assert.deepEqual(await sucheKette(job, kaputt({ herold: { name: 'Alpha GmbH', mail: 'office@alpha.at', web: null } })), { email: 'office@alpha.at', quelle: 'herold' });
  await assert.rejects(sucheKette(job, kaputt({})), /timeout/);
  await assert.rejects(sucheKette({ ...job, remote: true }, kaputt({})), /timeout/);
});
