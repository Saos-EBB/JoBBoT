import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adresseZurFirma, cleanAddress, firmenWissen, offeneMailSuche, pruefeDomain, pruefeMailadressen, mailSucheNebenher, type DnsLookup } from '../lib/mail-check.ts';
import { extractFromDescription } from '../lib/find-email.ts';
import type { LaufQuellen } from '../lib/mail-kette.ts';
import { JsonStore } from '../storage/json-store.ts';
import { toJob } from '../lib/normalize.ts';
import { tmpDir, rmTmp } from './helpers.ts';

const fehler = (code: string) => Object.assign(new Error(code), { code });

// DNS-Fake: pro Domain Antworten oder Fehlercodes für MX / A / AAAA.
function fakeDns(zonen: Record<string, { mx?: string[] | string; a?: string[] | string; aaaa?: string[] | string }>): DnsLookup {
  const antwort = <T>(wert: string[] | string | undefined, map: (x: string) => T): Promise<T[]> => {
    if (wert === undefined) return Promise.reject(fehler('ENODATA'));
    if (typeof wert === 'string') return Promise.reject(fehler(wert));
    return Promise.resolve(wert.map(map));
  };
  const zone = (d: string) => zonen[d] ?? { mx: 'ENOTFOUND', a: 'ENOTFOUND', aaaa: 'ENOTFOUND' };
  return {
    resolveMx: d => antwort(zone(d).mx, exchange => ({ exchange, priority: 10 })),
    resolve4: d => antwort(zone(d).a, x => x),
    resolve6: d => antwort(zone(d).aaaa, x => x),
  };
}

test('cleanAddress: mailto, Query, URL-Encoding, Punkt am Ende, Großschreibung', () => {
  assert.equal(cleanAddress('mailto:Jobs%40Firma.at?subject=Bewerbung'), 'jobs@firma.at');
  assert.equal(cleanAddress(' bewerbung@firma.at. '), 'bewerbung@firma.at');
});

test('pruefeDomain: MX vorhanden → ok', async () => {
  assert.equal(await pruefeDomain('a@firma.at', fakeDns({ 'firma.at': { mx: ['mx.firma.at'] } })), 'ok');
});

test('pruefeDomain: kein MX, aber A-Eintrag → ok (RFC 5321)', async () => {
  assert.equal(await pruefeDomain('a@firma.at', fakeDns({ 'firma.at': { a: ['1.2.3.4'] } })), 'ok');
});

test('pruefeDomain: Domain existiert nicht → tot', async () => {
  assert.equal(await pruefeDomain('a@gibtsnicht.at', fakeDns({})), 'tot');
});

test('pruefeDomain: Null-MX → tot', async () => {
  assert.equal(await pruefeDomain('a@firma.at', fakeDns({ 'firma.at': { mx: [''], a: ['1.2.3.4'] } })), 'tot');
});

test('pruefeDomain: DNS-Timeout → unklar, nicht tot', async () => {
  assert.equal(await pruefeDomain('a@firma.at', fakeDns({ 'firma.at': { mx: 'ETIMEOUT' } })), 'unklar');
});

test('pruefeDomain: kaputte Syntax → tot ohne DNS-Abfrage', async () => {
  assert.equal(await pruefeDomain('keine-adresse', fakeDns({})), 'tot');
});

const job = (n: number, company: string, description = '') =>
  toJob({ source: 'test', url: `https://x/${n}`, title: `Job ${n}`, company, description });

// Fake-Quellen der Kette: firmenabc antwortet laut Tabelle, Herold und Impressum nie.
function fakeQuellen(antworten: Record<string, string | null | Error>, aufrufe: string[]): () => LaufQuellen {
  return () => ({
    firmenabc: async c => {
      aufrufe.push(c);
      const a = antworten[c];
      if (a instanceof Error) throw a;
      return a ?? null;
    },
    herold: async () => null,
    impressum: async d => { aufrufe.push(`imp:${d}`); return null; },
    close: async () => {},
  });
}

test('pruefeMailadressen: Beschreibung zuerst, firmenabc nur ohne Treffer, Ergebnis am Job', async t => {
  const dir = await tmpDir();
  t.after(() => rmTmp(dir));
  const storage = new JsonStore(dir);
  const a = job(1, 'Alpha', 'Bewerbung an jobs (at) alpha.at');
  const b = job(2, 'Beta');
  const c = job(3, 'Gamma');
  for (const j of [a, b, c]) await storage.save(j);

  const aufrufe: string[] = [];
  const out = await pruefeMailadressen([a.id, b.id, c.id], {
    storage,
    quellen: fakeQuellen({ Beta: 'mailto:hr@beta-tot.at', Gamma: null }, aufrufe),
    pruefe: async email => (email.endsWith('beta-tot.at') ? 'tot' : 'ok'),
  });

  assert.deepEqual(aufrufe, ['Beta', 'Gamma'], 'Alpha hat die Adresse in der Beschreibung');
  assert.deepEqual(out, { geprueft: 3, ok: 1, tot: 1, unklar: 0, keine: 1 });
  assert.equal((await storage.get(a.id))?.email, 'jobs@alpha.at');
  assert.equal((await storage.get(a.id))?.mailCheck, 'ok');
  assert.equal((await storage.get(b.id))?.email, 'hr@beta-tot.at');
  assert.equal((await storage.get(b.id))?.mailCheck, 'tot');
  assert.equal((await storage.get(c.id))?.mailCheck, 'keine');
});

test('pruefeMailadressen: gleiche Firma nur einmal gesucht', async t => {
  const dir = await tmpDir();
  t.after(() => rmTmp(dir));
  const storage = new JsonStore(dir);
  const a = job(1, 'Alpha');
  const b = { ...job(2, 'Alpha'), title: 'Anderer Job' };
  b.id = toJob(b).id;
  for (const j of [a, b]) await storage.save(j);

  const aufrufe: string[] = [];
  await pruefeMailadressen([a.id, b.id], {
    storage, quellen: fakeQuellen({ Alpha: 'hr@alpha.at' }, aufrufe), pruefe: async () => 'ok',
  });
  assert.deepEqual(aufrufe, ['Alpha']);
  assert.equal((await storage.get(b.id))?.email, 'hr@alpha.at');
});

test('pruefeMailadressen: Suche wirft → Job bleibt ungeprüft, Lauf geht weiter', async t => {
  const dir = await tmpDir();
  t.after(() => rmTmp(dir));
  const storage = new JsonStore(dir);
  const a = job(1, 'Alpha');
  const b = job(2, 'Beta');
  for (const j of [a, b]) await storage.save(j);

  const out = await pruefeMailadressen([a.id, b.id], {
    storage,
    quellen: fakeQuellen({ Alpha: new Error('timeout'), Beta: 'hr@beta.at' }, []),
    pruefe: async () => 'ok',
  });
  assert.equal((await storage.get(a.id))?.mailCheck, undefined);
  assert.equal((await storage.get(b.id))?.mailCheck, 'ok');
  assert.equal(out.geprueft, 1);
});

test('pruefeMailadressen: keine firmenabc-Suche nötig → kein Browser', async t => {
  const dir = await tmpDir();
  t.after(() => rmTmp(dir));
  const storage = new JsonStore(dir);
  const a = job(1, 'Alpha', 'Mail: hr@alpha.at');
  await storage.save(a);
  let gestartet = false;
  await pruefeMailadressen([a.id], {
    storage,
    quellen: () => { gestartet = true; throw new Error('kein Browser erwartet'); },
    pruefe: async () => 'ok',
  });
  assert.equal(gestartet, false);
});

test('pruefeMailadressen: Firma aus früheren Läufen wird nicht neu gesucht', async t => {
  const dir = await tmpDir();
  t.after(() => rmTmp(dir));
  const storage = new JsonStore(dir);
  const altMail = { ...job(1, 'Alpha'), email: 'hr@alpha.at', mailCheck: 'ok' as const };
  const altKeine = { ...job(2, 'Beta'), mailCheck: 'keine' as const };
  const neuA = { ...job(3, 'Alpha'), title: 'Neu A' };
  neuA.id = toJob(neuA).id;
  const neuB = { ...job(4, 'Beta'), title: 'Neu B' };
  neuB.id = toJob(neuB).id;
  for (const j of [altMail, altKeine, neuA, neuB]) await storage.save(j);

  const aufrufe: string[] = [];
  await pruefeMailadressen([neuA.id, neuB.id], {
    storage, quellen: fakeQuellen({}, aufrufe), pruefe: async () => 'ok',
  });
  assert.deepEqual(aufrufe, []);
  assert.equal((await storage.get(neuA.id))?.email, 'hr@alpha.at');
  assert.equal((await storage.get(neuB.id))?.mailCheck, 'keine');
});

test('offeneMailSuche: nur passende, ungeprüfte Jobs, neueste zuerst, bis X', async t => {
  const dir = await tmpDir();
  t.after(() => rmTmp(dir));
  const storage = new JsonStore(dir);
  const basis = { status: 'triaged' as const, fit: 'matched' as const };
  const alt = { ...job(1, 'Alt'), ...basis, postedAt: '2026-10-01T00:00:00Z' };
  const neu = { ...job(2, 'Neu'), ...basis, postedAt: '2026-10-20T00:00:00Z' };
  const mitte = { ...job(3, 'Mitte'), ...basis, postedAt: '2026-10-10T00:00:00Z' };
  const geprueft = { ...job(4, 'Geprueft'), ...basis, mailCheck: 'keine' as const };
  const brutal = { ...job(5, 'Brutal'), ...basis, fit: 'brutal' as const };
  for (const j of [alt, neu, mitte, geprueft, brutal]) await storage.save(j);
  assert.deepEqual(await offeneMailSuche(storage, 2), [neu.id, mitte.id]);
  assert.deepEqual(await offeneMailSuche(storage, Infinity), [neu.id, mitte.id, alt.id]);
});

test('pruefeMailadressen: Stopp → keine weiteren Jobs', async t => {
  const dir = await tmpDir();
  t.after(() => rmTmp(dir));
  const storage = new JsonStore(dir);
  const a = job(1, 'Alpha');
  await storage.save(a);
  const ac = new AbortController();
  ac.abort();
  const out = await pruefeMailadressen([a.id], { storage, quellen: fakeQuellen({}, []), pruefe: async () => 'ok', signal: ac.signal });
  assert.equal(out.geprueft, 0);
});

// ---- Remote-Jobs (lib/remote.ts): nur Adresse aus der Beschreibung, passend zur Firma ----

test('extractFromDescription: Datenschutz-/Accommodations-Postfächer übersprungen', () => {
  assert.equal(extractFromDescription('Questions: privacy@wayflyer.com'), null);
  assert.equal(extractFromDescription('Need help? reasonableaccommodations@airbnb.com'), null);
  assert.equal(extractFromDescription('Scam warning: candidateprotection@oneimaging.com. Apply: jobs@oneimaging.com'), 'jobs@oneimaging.com');
  assert.equal(extractFromDescription('Bewerbung an office@digibon.at'), 'office@digibon.at');
});

test('adresseZurFirma: Domain trägt den Firmennamen', () => {
  for (const [email, firma] of [
    ['techjobs@fluencetraining.com', 'Fluence International, Inc.'], ['office@digibon.at', 'digibon Datentechnik GmbH'],
    ['job@sepa.at', 'SEPA Engineering GmbH'], ['bewerbung@avus-group.com', 'AVUS'], ['hrbp@pke.at', 'PKE'],
    ['worldline@jobs.worldline.com', 'Worldline'], ['gerhard.soellradl@soellradl.com', 'Söllradl Software GmbH'],
  ]) assert.ok(adresseZurFirma(email, firma), `${email} ↔ ${firma}`);
  for (const [email, firma] of [
    ['office@gebr-haider.at', 'ÖBB'], ['office@bexity.com', 'Raben Logistics Austria'], ['jobs@himalayas.app', 'Acme'], ['a@b.com', 'Acme'],
  ]) assert.ok(!adresseZurFirma(email, firma), `${email} ↔ ${firma}`);
});

test('pruefeMailadressen: Remote-Job ohne passende Adresse → Kette, sonst keine', async t => {
  const dir = await tmpDir();
  t.after(() => rmTmp(dir));
  const storage = new JsonStore(dir);
  const fremd = { ...job(1, 'Acme Remote', 'Apply via recruiter@talentagency.io'), remote: true };
  const passt = { ...job(2, 'Acme Remote', 'Apply: jobs@acmeremote.io'), remote: true };
  const ohne = { ...job(3, 'Beta Remote'), remote: true };
  for (const j of [fremd, passt, ohne]) await storage.save(j);
  const aufrufe: string[] = [];
  const warn = console.warn; console.warn = () => {};
  t.after(() => { console.warn = warn; });

  const out = await pruefeMailadressen([fremd.id, passt.id, ohne.id], {
    storage, quellen: fakeQuellen({}, aufrufe), pruefe: async () => 'ok',
  });

  // Passende Adresse im Text → keine Suche; sonst die Kette, bei Remote nie firmenabc
  // (ohne Website im Text also gar keine Abfrage), nie über firmenWissen.
  assert.deepEqual(aufrufe, []);
  assert.deepEqual(out, { geprueft: 3, ok: 1, tot: 0, unklar: 0, keine: 2 });
  assert.equal((await storage.get(fremd.id))?.mailCheck, 'keine');
  assert.equal((await storage.get(passt.id))?.email, 'jobs@acmeremote.io');
});

test('firmenWissen: Remote-Jobs zählen nicht mit', async t => {
  const dir = await tmpDir();
  t.after(() => rmTmp(dir));
  const storage = new JsonStore(dir);
  await storage.save({ ...job(1, 'Acme'), remote: true, email: 'jobs@acme.io', mailCheck: 'ok' });
  assert.equal((await firmenWissen(storage)).has('Acme'), false);
});

test('mailSucheNebenher: Portale nacheinander, Fortschritt und Ergebnis über alle zusammen', async t => {
  const dir = await tmpDir();
  t.after(() => rmTmp(dir));
  const storage = new JsonStore(dir);
  const a = job(1, 'Alpha'), b = job(2, 'Beta'), c = job(3, 'Gamma', 'Mail: hr@gamma.at');
  for (const j of [a, b, c]) await storage.save(j);
  let gleichzeitig = 0, max = 0;
  const fortschritt: string[] = [];
  const m = mailSucheNebenher({
    storage,
    quellen: () => ({
      firmenabc: async co => { gleichzeitig++; max = Math.max(max, gleichzeitig); await new Promise(r => setTimeout(r, 10)); gleichzeitig--; return co === 'Alpha' ? 'hr@alpha.at' : null; },
      herold: async () => null, impressum: async () => null, close: async () => {},
    }),
    pruefe: async () => 'ok',
    onProgress: (i, n) => fortschritt.push(`${i}/${n}`),
  });
  m.neu([a.id]);
  m.neu([b.id, c.id]);
  assert.deepEqual(await m.fertig(), { geprueft: 3, ok: 2, tot: 0, unklar: 0, keine: 1 });
  assert.equal(max, 1, 'zwei Portale suchen nie gleichzeitig');
  assert.deepEqual(fortschritt, ['1/3', '2/3', '3/3']);
});
