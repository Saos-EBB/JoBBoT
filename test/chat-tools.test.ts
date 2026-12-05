import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createReadTools, createWriteTools, createChatTools, httpApi } from '../lib/chat/tools.ts';
import type { Api } from '../lib/chat/tools.ts';
import { toJob } from '../lib/normalize.ts';

function job(title: string, company: string, extra: Record<string, unknown> = {}) {
  return { ...toJob({ source: 'karriere.at', url: `https://x/${title}`, title, company, description: 'Inserat-Text' }), ...extra };
}

const JOBS = [
  job('IT-Support', 'Alpha', { status: 'triaged', fit: 'matched', scrapedAt: '2026-10-01T00:00:00Z' }),
  job('Senior Dev', 'Beta', { status: 'triaged', fit: 'brutal', scrapedAt: '2026-10-02T00:00:00Z' }),
  job('Helpdesk', 'Gamma Linz', { status: 'gesendet', fit: 'matched', replyKind: 'absage', sentAt: '2026-10-05T10:00:00Z', scrapedAt: '2026-10-03T00:00:00Z', brief: 'Sehr geehrte …' }),
];

function fakeApi(calls: string[] = []): Api {
  return async path => {
    calls.push(path);
    if (path === '/api/jobs') return JOBS;
    if (path.startsWith('/api/jobs/')) return JOBS.find(j => j.id === path.split('/').pop());
    if (path === '/api/calendar') return [{ date: '2026-10-05', type: 'sent' }, { date: '2026-10-09', type: 'absage' }, { date: '2026-09-01', type: 'sent' }];
    if (path.endsWith('/status')) return { status: 'idle', runId: null };
    throw new Error(`unerwartet: ${path}`);
  };
}
const byName = (api: Api) => Object.fromEntries(createReadTools(api).map(t => [t.spec.name, t]));

test('Lese-Tools sind alle Art "lesen"', () => {
  assert.ok(createReadTools(fakeApi()).every(t => t.kind === 'lesen'));
});

test('list_jobs: Filter nach Urteil, Ordner und Suche, neueste zuerst', async () => {
  const t = byName(fakeApi());
  const matched = await t.list_jobs.run({ urteil: 'matched' }) as any;
  assert.equal(matched.gesamt, 2);
  assert.deepEqual(matched.jobs.map((j: any) => j.titel), ['Helpdesk', 'IT-Support']);
  assert.equal((await t.list_jobs.run({ ordner: 'aussortiert' }) as any).jobs[0].titel, 'Senior Dev');
  assert.equal((await t.list_jobs.run({ suche: 'linz' }) as any).jobs[0].firma, 'Gamma Linz');
});

test('count_jobs: pro Ordner, Urteil und Antwort-Art', async () => {
  const r = await byName(fakeApi()).count_jobs.run({}) as any;
  assert.equal(r.gesamt, 3);
  assert.deepEqual(r.proOrdner, { jobs: 1, aussortiert: 1, gesendet: 1 });
  assert.deepEqual(r.proAntwortArt, { absage: 1 });
  assert.deepEqual(r.proOrdnerUndUrteil, { jobs: { matched: 1 }, aussortiert: { brutal: 1 }, gesendet: { matched: 1 } });
});

test('get_job: Details mit Inserat und Anschreiben; ungültige id wirft', async () => {
  const t = byName(fakeApi());
  const r = await t.get_job.run({ id: JOBS[2].id }) as any;
  assert.equal(r.anschreiben, 'Sehr geehrte …');
  assert.equal(r.inserat, 'Inserat-Text');
  await assert.rejects(t.get_job.run({ id: '../x' }), /ungültig/);
});

test('calendar_summary: pro Monat, optional ein Monat', async () => {
  const t = byName(fakeApi());
  assert.deepEqual((await t.calendar_summary.run({ monat: '2026-10' }) as any).proMonat, { '2026-10': { sent: 1, absage: 1 } });
  assert.equal(Object.keys((await t.calendar_summary.run({}) as any).proMonat).length, 2);
});

test('run_status: fragt alle drei Läufe', async () => {
  const calls: string[] = [];
  await byName(fakeApi(calls)).run_status.run({});
  assert.deepEqual(calls.sort(), ['/api/anschreiben/status', '/api/filter/status', '/api/scrape/status']);
});

// ---------- Ändernde Werkzeuge ----------

function writeApi(calls: { path: string; method?: string; body?: any }[]) {
  const sources = {
    'karriere.at': { enabled: true, queries: [{ keyword: 'junior-entwickler' }, { keyword: 'java-junior' }] },
    linkedin: { enabled: true, queries: [{ keyword: 'junior developer', location: 'Oberösterreich' }] },
    'devjobs.at': { enabled: true, queries: [{ params: 'jobLevel=junior' }] },
  };
  const location = { cities: ['Linz', 'Wels'], regions: ['OÖ'], remote: ['remote'] };
  return (async (path: string, init: { method?: string; body?: unknown } = {}) => {
    calls.push({ path, method: init.method, body: init.body });
    if (path === '/api/config/sources') return { data: sources };
    if (path === '/api/config/location') return { data: location };
    if (path === '/api/scrape/sources') return ['karriere.at', 'linkedin'];
    if (path === '/api/jobs') return JOBS;
    if (path.startsWith('/api/jobs/')) return { ...JOBS[0], ...(init.body as object) };
    return { ok: true };
  }) as Api;
}
const writeByName = (calls: any[]) => Object.fromEntries(createWriteTools(writeApi(calls)).map(t => [t.spec.name, t]));

test('Schreib-Tools sind alle "aendern" und haben eine Beschreibung fürs Zustimmungsfenster', () => {
  const tools = createWriteTools(writeApi([]));
  assert.ok(tools.every(t => t.kind === 'aendern' && typeof t.describe === 'function'));
  const namen = createChatTools(writeApi([])).map(t => t.spec.name);
  assert.equal(new Set(namen).size, namen.length);
});

test('start_scrape ohne Portale: alle aktiven; start_filter mit JEV', async () => {
  const calls: any[] = [];
  const t = writeByName(calls);
  await t.start_scrape.run({});
  assert.deepEqual(calls.at(-1), { path: '/api/scrape', method: 'POST', body: { sources: ['karriere.at', 'linkedin'] } });
  assert.equal(t.start_filter.describe!({ mode: 'nimble', scope: 'all' }), 'Filterlauf mit JEV für alle Jobs starten');
  await t.start_filter.run({ mode: 'nimble', scope: 'all' });
  assert.deepEqual(calls.at(-1).body, { mode: 'nimble', scope: 'all' });
});

test('start_anschreiben: neueste passende triaged-Jobs als jobIds', async () => {
  const calls: any[] = [];
  await writeByName(calls).start_anschreiben.run({ anzahl: 3 });
  assert.deepEqual(calls.at(-1), { path: '/api/anschreiben', method: 'POST', body: { jobIds: [JOBS[0].id] } });
});

test('change_search: Slug-Form für karriere.at, Ort bleibt bei linkedin, devjobs lehnt Begriffe ab', async () => {
  const calls: any[] = [];
  const t = writeByName(calls);
  assert.equal(t.change_search.describe!({ portal: 'karriere.at', hinzufuegen: ['IT Support'], entfernen: ['java-junior'] }), 'Suche karriere.at: + „IT Support“ − „java-junior“');
  await t.change_search.run({ portal: 'karriere.at', hinzufuegen: ['IT Support'], entfernen: ['java-junior'] });
  assert.deepEqual(calls.at(-1).body['karriere.at'].queries, [{ keyword: 'junior-entwickler' }, { keyword: 'it-support' }]);
  await t.change_search.run({ portal: 'linkedin', hinzufuegen: ['helpdesk'] });
  assert.deepEqual(calls.at(-1).body.linkedin.queries.at(-1), { keyword: 'helpdesk', location: 'Oberösterreich' });
  await assert.rejects(t.change_search.run({ portal: 'devjobs.at', hinzufuegen: ['x'] }), /ohne Suchbegriffe/);
  await assert.rejects(t.change_search.run({ portal: 'monster' }), /Unbekanntes Portal/);
});

test('change_location und undo_config', async () => {
  const calls: any[] = [];
  const t = writeByName(calls);
  await t.change_location.run({ hinzufuegen: ['Steyr'], entfernen: ['wels'] });
  assert.deepEqual(calls.at(-1).body.cities, ['Linz', 'Steyr']);
  await t.undo_config.run({ name: 'location' });
  assert.deepEqual(calls.at(-1), { path: '/api/config/location/restore', method: 'POST', body: undefined });
});

test('set_job: setzt Urteil, ohne Angaben oder mit falscher id wirft', async () => {
  const calls: any[] = [];
  const t = writeByName(calls);
  await t.set_job.run({ id: JOBS[0].id, urteil: 'offstack' });
  assert.deepEqual(calls.at(-1).body, { fit: 'offstack' });
  await assert.rejects(t.set_job.run({ id: JOBS[0].id }), /Weder/);
  await assert.rejects(t.set_job.run({ id: 'x/y' }), /ungültig/);
});

test('check_cv: Lebenslauf, Profil, optional Inserat und die Checkliste', async () => {
  const profil = () => ({ name: 'Kevin', job_title: 'Junior Dev', quereinstieg: { bootcamp: 'b', abschluss: 'a', hintergrund: 'h' }, skills: { sprachen: ['TS'], frontend: [], backend: [], datenbanken: [], tools: [] }, sprachkenntnisse: ['DE'], projekte: [{ name: 'JobBot', beschreibung: 'x' }] });
  const t = Object.fromEntries(createReadTools(fakeApi(), { lebenslauf: async () => 'LEBENSLAUF TEXT', profil }).map(x => [x.spec.name, x]));
  const ohne = await t.check_cv.run({}) as any;
  assert.equal(ohne.lebenslauf, 'LEBENSLAUF TEXT');
  assert.equal(ohne.inserat, null);
  assert.deepEqual(ohne.profil.projekte, ['JobBot']);
  assert.match(ohne.aufgabe, /Lücken/);
  const mit = await t.check_cv.run({ jobId: JOBS[2].id }) as any;
  assert.equal(mit.inserat.titel, 'Helpdesk');
});

test('httpApi: GET/POST mit JSON, Fehlerstatus wirft mit Pfad und Text', async (t) => {
  const { createServer } = await import('node:http');
  const seen: { method?: string; url?: string; body: string }[] = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, body });
      if (req.url === '/kaputt') { res.writeHead(500).end('nope'); return; }
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ok: true, echo: body ? JSON.parse(body) : null }));
    });
  });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', () => r()));
  t.after(() => server.close());
  const api = httpApi(`http://127.0.0.1:${(server.address() as { port: number }).port}`);
  assert.deepEqual(await api('/api/x'), { ok: true, echo: null });
  assert.deepEqual(await api('/api/y', { method: 'POST', body: { ä: 1 } }), { ok: true, echo: { ä: 1 } });
  assert.equal(seen[1].method, 'POST');
  await assert.rejects(api('/kaputt'), /\/kaputt: 500 nope/);
});
