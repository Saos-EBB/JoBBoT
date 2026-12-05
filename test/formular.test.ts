import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { formularPaket, sucheJobs } from '../lib/formular.ts';
import { handleFormularRoutes } from '../scripts/routes/formular.ts';
import { JsonStore } from '../storage/json-store.ts';
import { toJob } from '../lib/normalize.ts';
import { tmpDir, rmTmp } from './helpers.ts';
import type { Lebenslauf } from '../lib/lebenslauf.ts';
import type { ProfileData } from '../lib/profile.ts';
import type { Ctx } from '../scripts/routes/context.ts';

const cv: Lebenslauf = {
  name: 'Anna Maria Muster', titel: 'Dev', kurzprofil: 'k',
  kontakt: { 'E-Mail': 'anna@example.com', Telefon: '+43 1 23', Adresse: 'Hauptstraße 1, 4020 Linz', Geburtsdatum: '01.01.2000' },
  kenntnisse: {}, projekte: [{ name: 'Alpha', punkte: ['p'], tech: ['React', 'Docker'] }],
  berufserfahrung: [], ausbildung: [], sprachkenntnisse: [], zertifikate: [],
};
const profile = {
  name: 'Anna Maria Muster', job_title: 'Junior Dev',
  links: { website: 'anna.example.com', github: 'https://github.com/anna', projekte: 'TODO später' },
  buero: { job_title: 'Bürokraft', kenntnisse: [], erfahrung: [] },
} as unknown as ProfileData;
const job = (title = 'Frontend Dev', company = 'Firma', description = 'React und Docker') =>
  ({ ...toJob({ source: 'karriere.at', url: 'https://example.com/job', title, company, description }), bereich: 'it' as const });

const wert = (p: ReturnType<typeof formularPaket>, key: string) => p.felder.find(f => f.key === key)?.wert;

test('Felder: Name geteilt, Adresse zerlegt, Links mit https, TODO-Links fehlen', () => {
  const p = formularPaket(job(), profile, cv, 'Absatz eins.\n\nAbsatz zwei.');
  assert.equal(wert(p, 'vorname'), 'Anna Maria');
  assert.equal(wert(p, 'nachname'), 'Muster');
  assert.equal(wert(p, 'strasse'), 'Hauptstraße 1');
  assert.equal(wert(p, 'plz'), '4020');
  assert.equal(wert(p, 'ort'), 'Linz');
  assert.equal(wert(p, 'website'), 'https://anna.example.com');
  assert.equal(wert(p, 'projekte'), undefined);
  assert.equal(wert(p, 'betreff'), 'Bewerbung als Frontend Dev');
  assert.equal(wert(p, 'staatsangehoerigkeit'), undefined, 'leere Felder fallen weg');
});

test('Anschreiben: voll mit Anrede und Gruß, kurz = erster Absatz + Stack-Satz', () => {
  const p = formularPaket(job(), profile, cv, 'Absatz eins.\n\nAbsatz zwei.');
  assert.match(p.anschreiben!.voll, /^Sehr geehrte Damen und Herren,\n\nAbsatz eins\.\n\nAbsatz zwei\.\n\nMit freundlichen Grüßen\nAnna Maria Muster$/);
  assert.match(p.anschreiben!.kurz, /^Absatz eins\. React und Docker habe ich in meinem Projekt Alpha eingesetzt\.$/);
  assert.deepEqual(p.anhaenge, ['anschreiben', 'lebenslauf', 'tech']);
});

test('ohne Brief kein Anschreiben und kein Anschreiben-PDF; ohne Lebenslauf-Daten nur der Lebenslauf', () => {
  const p = formularPaket(job('Dev', 'Firma', 'Excel'), profile, cv, null);
  assert.equal(p.anschreiben, null);
  assert.deepEqual(p.anhaenge, ['lebenslauf']);
  assert.deepEqual(formularPaket(job(), profile, null, 'Brief.').anhaenge, ['lebenslauf']);
});

test('Büro-Job: Berufsbezeichnung aus dem buero-Block', () => {
  const p = formularPaket({ ...job(), bereich: 'buero' }, profile, cv, null);
  assert.equal(wert(p, 'berufsbezeichnung'), 'Bürokraft');
});

test('Suche: alle Wörter in Titel oder Firma, gelöschte nicht', () => {
  const jobs = [job('Java Dev', 'Alpha GmbH'), job('React Dev', 'Alpha GmbH'), { ...job('Java Dev', 'Beta'), status: 'geloescht' as const }];
  assert.deepEqual(sucheJobs(jobs, 'alpha java').map(j => j.title), ['Java Dev']);
  assert.equal(sucheJobs(jobs, 'java').length, 1);
  assert.deepEqual(sucheJobs(jobs, '  '), []);
});

async function server(t: { after: (fn: () => unknown) => void }) {
  const dir = await tmpDir();
  const storage = new JsonStore(dir, dir);
  const ctx: Ctx = { storage, profile };
  const s = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    if (!(await handleFormularRoutes(req, res, url, ctx))) res.writeHead(404).end();
  });
  await new Promise<void>(r => s.listen(0, '127.0.0.1', r));
  t.after(() => { s.close(); return rmTmp(dir); });
  const base = `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
  const call = (path: string, init: RequestInit = {}, header = true) =>
    fetch(base + path, { ...init, headers: { 'Content-Type': 'application/json', ...(header ? { 'X-Jobbot-Formular': '1' } : {}) } });
  return { storage, call };
}

test('Route: ohne Header 403', async t => {
  const { call } = await server(t);
  assert.equal((await call('/api/formular/aktiv', {}, false)).status, 403);
});

test('Route: aktiven Job setzen, lesen, als abgeschickt markieren', async t => {
  const { storage, call } = await server(t);
  const j = job();
  await storage.save(j);

  assert.equal((await call('/api/formular/aktiv')).status, 404);
  const gesetzt = await call('/api/formular/aktiv', { method: 'POST', body: JSON.stringify({ id: j.id }) });
  assert.equal(gesetzt.status, 200);
  assert.equal((await (await call('/api/formular/aktiv')).json()).job.id, j.id);

  const suche = await (await call('/api/formular/suche?q=firma')).json();
  assert.deepEqual(suche.map((x: { id: string }) => x.id), [j.id]);

  const ab = await call(`/api/formular/${j.id}/abgeschickt`, { method: 'POST' });
  assert.equal(ab.status, 200);
  const gespeichert = await storage.get(j.id);
  assert.equal(gespeichert?.status, 'gesendet');
  assert.equal(gespeichert?.sentVia, 'formular');
  assert.ok(gespeichert?.sentAt);
  assert.equal((await call(`/api/formular/${j.id}/abgeschickt`, { method: 'POST' })).status, 409);
});

test('Route: unbekannte Anhang-Art 404', async t => {
  const { storage, call } = await server(t);
  const j = job();
  await storage.save(j);
  assert.equal((await call(`/api/formular/${j.id}/anhang/foto`)).status, 404);
});
