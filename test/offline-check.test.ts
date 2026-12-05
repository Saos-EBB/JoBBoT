import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkOnline, pruefeAlleOnline, type PageFetcher, type PageResult } from '../lib/offline-check.ts';

// Fake statt Netz: die Prüfung selbst ist eine Regelentscheidung über eine
// HTTP-Antwort, das echte Portal trägt zur Aussage nichts bei.
function antwort(res: Partial<PageResult> & { finalUrl?: string }): PageFetcher {
  return async (url: string) => ({
    ok: res.ok ?? false,
    status: res.status ?? 0,
    html: res.html ?? '',
    finalUrl: res.finalUrl ?? url,
  });
}

const karriere = { source: 'karriere.at', url: 'https://www.karriere.at/jobs/10024392' };
const linkedin = { source: 'linkedin', url: 'https://at.linkedin.com/jobs/view/irgendwas-4441961604' };

// ── Was auf jeder Quelle gilt ────────────────────────────────────────────────

test('404 → offline, egal welche Quelle', async () => {
  assert.equal(await checkOnline(karriere, antwort({ status: 404 })), 'offline');
  assert.equal(await checkOnline(linkedin, antwort({ status: 404 })), 'offline');
});

test('410 Gone → offline', async () => {
  assert.equal(await checkOnline(linkedin, antwort({ status: 410 })), 'offline');
});

// Der teuerste denkbare Fehler: devjobs.at hat beim Nachmessen auf den ERSTEN
// Request mit 429 geantwortet. Würde das als "offline" gelesen, archivierte ein
// einziger gedrosselter Lauf reihenweise lebende Jobs.
test('429 Rate-Limit → unbekannt, niemals offline', async () => {
  const devjobs = { source: 'devjobs.at', url: 'https://www.devjobs.at/job/abc' };
  assert.equal(await checkOnline(devjobs, antwort({ status: 429 })), 'unbekannt');
});

test('Timeout/Netzfehler (status 0) → unbekannt', async () => {
  assert.equal(await checkOnline(karriere, antwort({ status: 0 })), 'unbekannt');
});

test('500 und 403 → unbekannt (Serverfehler bzw. Bot-Schutz, kein gelöschtes Inserat)', async () => {
  assert.equal(await checkOnline(linkedin, antwort({ status: 500 })), 'unbekannt');
  assert.equal(await checkOnline(linkedin, antwort({ status: 403 })), 'unbekannt');
});

// ── karriere.at: der einzige nachgemessene Marker ────────────────────────────

test('karriere.at: 200 auf derselben Inserats-URL → online', async () => {
  const v = await checkOnline(karriere, antwort({ ok: true, status: 200 }));
  assert.equal(v, 'online');
});

// Der real gemessene Fall: /jobs/10024392 antwortet mit 200, landet aber auf der
// Suchseite /jobs/wels. Ohne finalUrl wäre das von einem lebenden Inserat nicht
// zu unterscheiden.
test('karriere.at: 200, aber auf die Suchseite umgeleitet → offline', async () => {
  const v = await checkOnline(karriere, antwort({
    ok: true, status: 200, finalUrl: 'https://www.karriere.at/jobs/wels',
  }));
  assert.equal(v, 'offline');
});

test('karriere.at: angehängte Query macht ein lebendes Inserat nicht offline', async () => {
  const v = await checkOnline(karriere, antwort({
    ok: true, status: 200, finalUrl: 'https://www.karriere.at/jobs/10024392?utm_source=x',
  }));
  assert.equal(v, 'online');
});

test('karriere.at: URL ohne Job-Nummer → unbekannt statt geraten', async () => {
  const v = await checkOnline(
    { source: 'karriere.at', url: 'https://www.karriere.at/jobs/wels' },
    antwort({ ok: true, status: 200 }),
  );
  assert.equal(v, 'unbekannt');
});

// ── Quellen ohne nachgemessenen Marker ───────────────────────────────────────

// Ehrlich statt bequem: ein 200 von linkedin/jobs.at/devjobs.at heisst nur, dass die
// URL antwortet. Ob die Seite "nimmt keine Bewerbungen mehr an" sagt, wurde nie
// gemessen — also gibt es dafür keine Regel und keine Aussage.
test('Quelle ohne geprüften Marker: 200 → unbekannt, nicht "online"', async () => {
  assert.equal(await checkOnline(linkedin, antwort({ ok: true, status: 200 })), 'unbekannt');
});

test('unbekannte Quelle → unbekannt', async () => {
  const v = await checkOnline(
    { source: 'irgendwas-neues', url: 'https://example.com/job/1' },
    antwort({ ok: true, status: 200 }),
  );
  assert.equal(v, 'unbekannt');
});

test('die geprüfte URL ist die des Jobs', async () => {
  let gerufen: string | null = null;
  await checkOnline(karriere, async url => {
    gerufen = url;
    return { ok: true, status: 200, html: '', finalUrl: url };
  });
  assert.equal(gerufen, karriere.url);
});

// ── pruefeAlleOnline (Knopf im Ordner Offline) ───────────────────────────────

test('pruefeAlleOnline: prüft nur new/triaged, älteste zuerst; nur "offline" verschiebt', async () => {
  const jobs = [
    { id: 'neu', status: 'triaged', source: 'karriere.at', url: 'u1', scrapedAt: '2026-11-02' },
    { id: 'alt', status: 'new', source: 'linkedin', url: 'u2', scrapedAt: '2026-11-01' },
    { id: 'fragl', status: 'triaged', source: 'jobs.at', url: 'u3', scrapedAt: '2026-11-03' },
  ] as unknown as import('../scrapers/interface.ts').Job[];
  const geprueft: string[] = [];
  const pausen: string[] = [];
  const updates: [string, unknown][] = [];
  const out = await pruefeAlleOnline({
    storage: {
      list: async f => jobs.filter(j => j.status === f?.status),
      update: async (id, p) => { updates.push([id, p]); return jobs[0]; },
    },
    check: async j => { geprueft.push(j.url); return j.url === 'u2' ? 'offline' : j.url === 'u1' ? 'online' : 'unbekannt'; },
    pause: async s => { pausen.push(s); },
  });
  assert.deepEqual(geprueft.sort(), ['u1', 'u2', 'u3']);
  assert.deepEqual(updates, [['alt', { status: 'offline' }]]);
  assert.deepEqual(pausen, [], 'keine Pause nach dem letzten seiner Reihe');
  assert.deepEqual(out, { geprueft: 3, total: 3, offline: 1, online: 1, unbekannt: 1 });
});

test('pruefeAlleOnline: Stopp bricht vor dem nächsten Job ab', async () => {
  const jobs = [1, 2, 3].map(i => ({ id: `j${i}`, status: 'triaged', source: 'x', url: `u${i}`, scrapedAt: `2026-11-0${i}` })) as unknown as import('../scrapers/interface.ts').Job[];
  const ctrl = new AbortController();
  const out = await pruefeAlleOnline({
    storage: { list: async f => jobs.filter(j => j.status === f?.status), update: async () => jobs[0] },
    check: async () => { ctrl.abort(); return 'unbekannt'; },
    pause: async () => {},
    signal: ctrl.signal,
  });
  assert.equal(out.geprueft, 1);
});

test('pruefeAlleOnline: höchstens 10 gleichzeitig, LinkedIn nie doppelt, älteste zuerst', async () => {
  const jobs = Array.from({ length: 40 }, (_, i) => ({
    id: `j${i}`, status: 'triaged', source: i % 4 === 0 ? 'linkedin' : 'karriere.at', url: `u${i}`,
    scrapedAt: `2026-11-${String(10 + (i % 20)).padStart(2, '0')}T${String(i).padStart(2, '0')}`,
  })) as unknown as import('../scrapers/interface.ts').Job[];
  let laufend = 0, max = 0, linkedin = 0, maxLinkedin = 0;
  const reihe: string[] = [];
  const out = await pruefeAlleOnline({
    storage: { list: async f => jobs.filter(j => j.status === f?.status), update: async () => jobs[0] },
    check: async j => {
      laufend++; max = Math.max(max, laufend);
      if (j.source === 'linkedin') { linkedin++; maxLinkedin = Math.max(maxLinkedin, linkedin); }
      reihe.push(j.url);
      await new Promise(r => setTimeout(r, 2));
      laufend--; if (j.source === 'linkedin') linkedin--;
      return 'online';
    },
    pause: async () => {},
  });
  assert.equal(out.geprueft, 40);
  assert.equal(max, 10);
  assert.equal(maxLinkedin, 1);
  const li = reihe.filter(u => jobs.find(j => j.url === u)!.source === 'linkedin');
  assert.deepEqual(li, jobs.filter(j => j.source === 'linkedin').sort((a, b) => a.scrapedAt.localeCompare(b.scrapedAt)).map(j => j.url));
});
