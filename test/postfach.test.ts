import { test } from 'node:test';
import assert from 'node:assert/strict';
import { request, createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpDir, rmTmp } from './helpers.ts';
import { JsonStore } from '../storage/json-store.ts';
import { toJob } from '../lib/normalize.ts';
import { ordneEin, zaehle, proTag, baueAntwort, antwortBetreff, type PostfachMail } from '../lib/postfach.ts';
import { parseHeader } from '../mail/postfach.ts';
import { createPostfachRoutes, type PostfachDeps } from '../scripts/routes/postfach.ts';
import type { ComposedEmail } from '../mail/transport.ts';
import type { Job } from '../scrapers/interface.ts';

function mail(o: Partial<Omit<PostfachMail, 'von'>> & { von?: string } = {}): PostfachMail {
  const { von, ...rest } = o;
  return {
    uid: 1, messageId: '<orig@acme.at>', references: [], von: { name: 'Acme HR', adresse: von ?? 'hr@acme.at' },
    antwortAn: null, betreff: 'Hallo', datum: '2026-11-10T09:00:00.000Z', gelesen: false, beantwortet: false,
    ...rest,
  };
}

function gesendet(): Job {
  const job = toJob({ source: 'karriere.at', url: 'https://x', title: 'Junior Developer', company: 'Acme', description: 'TypeScript' });
  return { ...job, status: 'gesendet', email: 'office@acme.at', sentAt: '2026-11-01T00:00:00.000Z', replyKind: 'absage' };
}

const SEIT = { since: new Date('2026-10-01T00:00:00.000Z') };

test('ordneEin: Antwort zu gesendetem Job → antwort mit Job und Art, auch von noreply; Bewerbung selbst als gesendet', () => {
  const job = gesendet();
  const e = ordneEin([mail({ von: 'noreply@acme.at', betreff: 'AW: Bewerbung als Junior Developer bei Acme' })], [job], SEIT);
  assert.deepEqual(e.map(x => x.typ), ['antwort', 'gesendet'], 'neueste zuerst');
  const [a, g] = e;
  assert.ok(a.typ === 'antwort' && g.typ === 'gesendet');
  assert.equal(a.jobId, job.id);
  assert.equal(a.replyKind, 'absage');
  assert.equal(a.kategorie, 'absage');
  assert.equal(g.kategorie, 'absage', 'gesendete mit Antwort hat deren Art');
  assert.equal(g.an, 'office@acme.at');
});

test('ordneEin: gesendet ohne Antwort → keine; vor since nicht dabei; Art pro Mail schlägt job.replyKind', () => {
  const ohne = { ...gesendet(), id: 'ohne', company: 'Beta', email: 'jobs@beta.at', replyKind: null, sentAt: '2026-11-05T08:00:00.000Z' };
  const alt = { ...ohne, id: 'alt', sentAt: '2026-09-01T00:00:00.000Z' };
  const job = gesendet();
  const e = ordneEin([mail({ uid: 4, von: 'hr@acme.at' })], [job, ohne, alt], { ...SEIT, artDerMail: () => 'datenschutz' });
  const g = e.filter(x => x.typ === 'gesendet');
  assert.deepEqual(g.map(x => [x.jobId, x.kategorie]), [['ohne', 'keine'], [job.id, 'absage']]);
  const a = e.find(x => x.typ === 'antwort');
  assert.equal(a?.kategorie, 'datenschutz');
});

test('ordneEin: Jobbörsen, AMS, Newsletter und Persönliches fliegen raus; Bewerbungsbetreff bleibt', () => {
  const e = ordneEin([
    mail({ uid: 1, von: 'info@ams.at', betreff: 'Ihre Bewerbung' }),
    mail({ uid: 2, von: 'jobalerts-noreply@linkedin.com' }),
    mail({ uid: 3, von: 'news@shop.at', betreff: 'Black Friday' }),
    mail({ uid: 4, von: 'mama@gmx.at' }),
    mail({ uid: 5, von: 'jobs@firma.at', betreff: 'Einladung zum Vorstellungsgespräch', gelesen: true }),
    mail({ uid: 6, von: 'jobs@zweite.at', betreff: 'Ihre Bewerbung' }),
  ], [], SEIT);
  assert.deepEqual(e.map(x => x.typ === 'antwort' && [x.uid, x.kategorie]), [[5, 'sonstige'], [6, 'sonstige']]);
  const z = zaehle(e);
  assert.deepEqual(z.kategorien.sonstige, { gesamt: 2, neu: 1 });
  assert.equal(z.neu, 1);
});

test('proTag: gruppiert nach Kalendertag mit Zählern gesendet und Antwort-Arten', () => {
  const job = gesendet();
  const e = ordneEin([
    mail({ uid: 1, von: 'hr@acme.at', datum: '2026-11-10T09:00:00.000Z' }),
    mail({ uid: 2, von: 'hr@acme.at', datum: '2026-11-10T10:00:00.000Z', gelesen: true }),
  ], [job], SEIT);
  const tage = proTag(e);
  assert.equal(tage.length, 2);
  assert.deepEqual(tage[0].antworten, { absage: 2 });
  assert.equal(tage[0].neu, 1);
  assert.equal(tage[1].gesendet, 1);
});

test('baueAntwort: Reply-To, Re:-Betreff, Thread-Header, Zitat', () => {
  const m = mail({ antwortAn: 'jobs@acme.at', references: ['<a@x>'], betreff: 'Ihre Bewerbung' });
  const a = baueAntwort(m, 'Danke!\n', 'Zeile 1\nZeile 2');
  assert.equal(a.to, 'jobs@acme.at');
  assert.equal(a.subject, 'Re: Ihre Bewerbung');
  assert.equal(a.inReplyTo, '<orig@acme.at>');
  assert.deepEqual(a.references, ['<a@x>', '<orig@acme.at>']);
  assert.match(a.text, /^Danke!\n\nAm .+ schrieb Acme HR <hr@acme.at>:\n> Zeile 1\n> Zeile 2$/);
  assert.equal(antwortBetreff('AW: x'), 'AW: x');
  assert.throws(() => baueAntwort(m, '  '));
});

test('parseHeader: gefaltete Zeilen, Namen klein', () => {
  const h = parseHeader('References: <a@x>\r\n <b@x>\r\nList-Unsubscribe: <mailto:u@x>\r\n');
  assert.equal(h.references, '<a@x> <b@x>');
  assert.equal(h['list-unsubscribe'], '<mailto:u@x>');
});

async function mitServer(deps: PostfachDeps, fn: (port: number) => Promise<void>) {
  const dir = await tmpDir();
  const handler = createPostfachRoutes(deps);
  const ctx = { storage: new JsonStore(dir, dir), profile: {} as never };
  const server: Server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    if (!(await handler(req, res, url, ctx))) res.writeHead(404).end();
  });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  try { await fn((server.address() as AddressInfo).port); } finally { server.close(); await rmTmp(dir); }
}

function call(port: number, method: string, path: string, body?: unknown): Promise<{ status: number; json: any }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, method, path, headers: { 'Content-Type': 'application/json' } }, res => {
      let s = '';
      res.on('data', c => (s += c));
      res.on('end', () => resolve({ status: res.statusCode!, json: JSON.parse(s) }));
    });
    req.on('error', reject);
    req.end(body ? JSON.stringify(body) : undefined);
  });
}

test('Route: Liste laden, dann antworten → Transport sendet, Flags gesetzt, Log geschrieben', async () => {
  const gesendetMails: ComposedEmail[] = [];
  const markiert: number[] = [];
  const logs: string[] = [];
  const deps: PostfachDeps = {
    fetchPostfach: async () => [mail({ uid: 7, von: 'hr@firma.at', betreff: 'Ihre Bewerbung' }), mail({ uid: 8, von: 'mama@gmx.at' })],
    fetchText: async () => 'Original',
    markiere: async uid => { markiert.push(uid); },
    markiereGelesen: async () => {},
    transport: () => ({ name: 'test', entwurf: async () => {}, sende: async e => { gesendetMails.push(e); } }),
    log: async z => { logs.push(z); },
    replyKinds: async () => ({}),
    vorschlag: async () => 'Vorschlag',
  };
  await mitServer(deps, async port => {
    const vorher = await call(port, 'POST', '/api/postfach/antwort', { uid: 7, text: 'x', weg: 'senden' });
    assert.equal(vorher.status, 409, 'ohne geladene Liste unbekannt');

    const liste = await call(port, 'GET', '/api/postfach?tage=7');
    assert.equal(liste.json.eintraege.length, 1, 'Persönliches fliegt raus');
    assert.equal(liste.json.zaehlung.kategorien.sonstige.gesamt, 1);

    const r = await call(port, 'POST', '/api/postfach/antwort', { uid: 7, text: 'Hallo zurück', zitieren: true, weg: 'senden' });
    assert.equal(r.status, 200);
    assert.equal(r.json.markiert, true);
    assert.equal(gesendetMails[0].subject, 'Re: Ihre Bewerbung');
    assert.match(gesendetMails[0].text, /> Original/);
    assert.deepEqual(markiert, [7]);
    assert.match(logs[0], /postfach-sent — Re: Ihre Bewerbung — hr@firma.at/);

    const leer = await call(port, 'POST', '/api/postfach/antwort', { uid: 7, text: ' ', weg: 'senden' });
    assert.equal(leer.status, 400);
  });
});

test('Route: Entwurf und Trockenlauf setzen keine Flags', async () => {
  const markiert: number[] = [];
  const deps = (name: string): PostfachDeps => ({
    fetchPostfach: async () => [mail({ uid: 3 })],
    fetchText: async () => null,
    markiere: async uid => { markiert.push(uid); },
    markiereGelesen: async () => {},
    transport: () => ({ name, entwurf: async () => {}, sende: async () => {} }),
    log: async () => {},
    replyKinds: async () => ({}),
    vorschlag: async () => 'Vorschlag',
  });
  await mitServer(deps('gmail'), async port => {
    await call(port, 'GET', '/api/postfach');
    const r = await call(port, 'POST', '/api/postfach/antwort', { uid: 3, text: 'x', weg: 'entwurf' });
    assert.equal(r.json.markiert, false);
  });
  await mitServer(deps('trocken'), async port => {
    await call(port, 'GET', '/api/postfach');
    const r = await call(port, 'POST', '/api/postfach/antwort', { uid: 3, text: 'x', weg: 'senden' });
    assert.equal(r.json.markiert, false);
  });
  assert.deepEqual(markiert, []);
});

test('Route: Öffnen markiert nur ungelesene Absagen in Gmail als gelesen', async () => {
  const gelesen: number[] = [];
  const deps: PostfachDeps = {
    fetchPostfach: async () => [
      mail({ uid: 1, von: 'hr@acme.at', betreff: 'Ihre Bewerbung' }),
      mail({ uid: 2, von: 'hr@beta.at', betreff: 'Ihre Bewerbung' }),
      mail({ uid: 3, von: 'hr@gamma.at', betreff: 'Ihre Bewerbung', gelesen: true }),
    ],
    fetchText: async () => 'Text',
    markiere: async () => {},
    markiereGelesen: async uid => { gelesen.push(uid); },
    transport: () => ({ name: 'test', entwurf: async () => {}, sende: async () => {} }),
    log: async () => {},
    replyKinds: async () => ({}),
    vorschlag: async () => 'Vorschlag',
  };
  const kinds: Record<string, 'absage' | 'datenschutz'> = {};
  const key = (von: string) => `2026-11-10T09:00:00.000Z|${von}|Ihre Bewerbung`;
  kinds[key('hr@acme.at')] = 'absage';
  kinds[key('hr@beta.at')] = 'datenschutz';
  kinds[key('hr@gamma.at')] = 'absage';
  deps.replyKinds = async () => kinds;
  await mitServer(deps, async port => {
    const vorher = await call(port, 'GET', '/api/postfach/text?uid=1');
    assert.equal(vorher.json.gelesen, false, 'ohne geladene Liste nichts markieren');
    await call(port, 'GET', '/api/postfach');
    for (const uid of [1, 2, 3]) await call(port, 'GET', `/api/postfach/text?uid=${uid}`);
    const nochmal = await call(port, 'GET', '/api/postfach/text?uid=1');
    assert.equal(nochmal.json.gelesen, false, 'schon gelesen');
    assert.deepEqual(gelesen, [1]);
  });
});

test('ordneEin: ohne JEV-Urteil gilt ein Datenschutz-Betreff als Datenschutz; JEV-Urteil geht vor', () => {
  const [a, b] = ordneEin([
    mail({ uid: 1, von: 'candidate@dvinci.firma.at', betreff: 'Ihre Bewerbung - Datenschutz' }),
    mail({ uid: 2, von: 'noreply@join.com', betreff: 'Einwilligungsanfrage – Bewerbungsprozess', datum: '2026-11-09T09:00:00.000Z' }),
  ], [], SEIT);
  assert.equal(a.kategorie, 'datenschutz');
  assert.equal(b.kategorie, 'datenschutz');
  const [c] = ordneEin([mail({ von: 'x@firma.at', betreff: 'Ihre Bewerbung - Datenschutz' })], [], { ...SEIT, artDerMail: () => 'absage' });
  assert.equal(c.kategorie, 'absage');
});

test('ordneEin: Zusage landet unter "positiv"', () => {
  const e = ordneEin([mail({ uid: 9, von: 'hr@firma.at', betreff: 'Ihre Bewerbung' })], [], { ...SEIT, artDerMail: () => 'zusage' });
  assert.equal(e[0].typ === 'antwort' && e[0].kategorie, 'positiv');
  assert.deepEqual(zaehle(e).kategorien.positiv, { gesamt: 1, neu: 1 });
});

test('Route: Antwort-Vorschlag bekommt Betreff, Mailtext und Job; unbekannte Mail → 409', async () => {
  const bekommen: { betreff: string; text: string; job: { title: string } | null }[] = [];
  const deps: PostfachDeps = {
    fetchPostfach: async () => [mail({ uid: 4, von: 'hr@firma.at', betreff: 'Einladung zum Videocall' })],
    fetchText: async () => 'Hätten Sie Zeit für einen kurzen Call?',
    markiere: async () => {},
    markiereGelesen: async () => {},
    transport: () => ({ name: 'test', entwurf: async () => {}, sende: async () => {} }),
    log: async () => {},
    replyKinds: async () => ({}),
    vorschlag: async o => { bekommen.push(o); return 'Gerne! [TERMINVORSCHLAG]'; },
  };
  await mitServer(deps, async port => {
    const vorher = await call(port, 'POST', '/api/postfach/antwort-vorschlag', { uid: 4 });
    assert.equal(vorher.status, 409);
    await call(port, 'GET', '/api/postfach');
    const r = await call(port, 'POST', '/api/postfach/antwort-vorschlag', { uid: 4, jobId: null });
    assert.equal(r.status, 200);
    assert.equal(r.json.text, 'Gerne! [TERMINVORSCHLAG]');
  });
  assert.deepEqual(bekommen.map(b => [b.betreff, b.text, b.job]), [['Einladung zum Videocall', 'Hätten Sie Zeit für einen kurzen Call?', null]]);
});
