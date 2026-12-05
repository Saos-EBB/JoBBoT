import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseSearchResults, parseDetailPage, createLinkedinAdapter } from '../scrapers/linkedin.ts';
import type { ScrapedJob } from '../scrapers/interface.ts';

const FIXTURES = 'test/fixtures/linkedin';
const searchHtml = readFileSync(`${FIXTURES}/search.html`, 'utf8');
const detailHtml = readFileSync(`${FIXTURES}/detail.html`, 'utf8');

const baseJob: ScrapedJob = {
  source: 'linkedin',
  url: 'https://at.linkedin.com/jobs/view/software-engineer-m-f-x-at-anyline-4417618340',
  title: 'Software Engineer (m/f/x)',
  company: 'Anyline',
  description: 'fallback',
};

test('parseSearchResults: ≥1 job, pflichtfelder gesetzt', () => {
  const jobs = parseSearchResults(searchHtml);
  assert.ok(jobs.length >= 1, `expected ≥1 job, got ${jobs.length}`);
  for (const j of jobs) {
    assert.ok(j.title.length > 0, 'title empty');
    assert.ok(j.company.length > 0, 'company empty');
    assert.ok(j.url.startsWith('https://'), `url invalid: ${j.url}`);
    assert.ok(!j.url.includes('?'), `url has tracking params: ${j.url}`);
    assert.strictEqual(j.source, 'linkedin');
  }
});

test('parseSearchResults: "" → []', () => {
  assert.deepStrictEqual(parseSearchResults(''), []);
});

test('parseDetailPage: description aus show-more-less-html__markup', () => {
  const result = parseDetailPage(detailHtml, baseJob);
  assert.ok(result.description.length > 50, 'description too short');
  assert.ok(!result.description.includes('Show less'), 'button text leaked into description');
});

test('parseDetailPage: "" → baseJob unverändert', () => {
  assert.deepStrictEqual(parseDetailPage('', baseJob), baseJob);
});

// --- Suchphase mit gefälschtem Fetch: kein Netz, keine echten Pausen ---

function karten(von: number, anzahl: number): string {
  let html = '';
  for (let k = von; k < von + anzahl; k++) {
    html += `<li><a class="base-card__full-link" href="https://at.linkedin.com/jobs/view/j-${k}?trk=x"></a>`
      + `<h3 class="base-search-card__title">Titel ${k}</h3>`
      + `<h4 class="base-search-card__subtitle"><a href="#">Firma ${k}</a></h4></li>`;
  }
  return html;
}

type Antwort = { ok: boolean; status: number; html: string };
function fakeFetch(suche: (keyword: string, start: number) => Antwort) {
  const urls: string[] = [];
  const fetch = async (url: string): Promise<Antwort> => {
    urls.push(url);
    if (!url.includes('/search?')) return { ok: true, status: 200, html: '' }; // Detailseite
    const u = new URL(url);
    return suche(u.searchParams.get('keywords')!, Number(u.searchParams.get('start')));
  };
  return { fetch, urls, suchen: () => urls.filter(u => u.includes('/search?')) };
}
const ok = (html: string): Antwort => ({ ok: true, status: 200, html });
const r429: Antwort = { ok: false, status: 429, html: '' };
const keinePause = async () => {};

test('linkedin: blättert in 10er-Schritten und hört bei einer kurzen Seite auf', async () => {
  const f = fakeFetch((_k, start) => ok(karten(start, start < 20 ? 10 : 4)));
  const adapter = createLinkedinAdapter('linkedin', { fetch: f.fetch, pause: keinePause });
  const hinweise: string[] = [];
  const jobs = await adapter.scrape({ queries: [{ keyword: 'dev' }], onHinweis: h => hinweise.push(h) });
  assert.deepEqual(f.suchen().map(u => new URL(u).searchParams.get('start')), ['0', '10', '20']);
  assert.equal(jobs.length, 24);
  assert.deepEqual(hinweise, []);
});

test('linkedin: 429 → einmal warten und neu versuchen, dann geht es weiter', async () => {
  let erstesMal = true;
  const f = fakeFetch((_k, start) => {
    if (start === 10 && erstesMal) { erstesMal = false; return r429; }
    return ok(karten(start, start < 20 ? 10 : 0));
  });
  const pausen: number[] = [];
  const adapter = createLinkedinAdapter('linkedin', { fetch: f.fetch, pause: async ms => { pausen.push(ms); } });
  const hinweise: string[] = [];
  const jobs = await adapter.scrape({ queries: [{ keyword: 'dev' }], onHinweis: h => hinweise.push(h) });
  assert.equal(jobs.length, 20);
  assert.ok(pausen.includes(8000), 'Retry-Pause fehlt');
  assert.deepEqual(hinweise, []);
});

test('linkedin: 429 auch beim Retry → restliche Suche abgebrochen, EIN Hinweis', async () => {
  const f = fakeFetch((k, start) => (k === 'zwei' && start === 10 ? r429 : ok(karten(start + (k === 'zwei' ? 100 : 0), 10))));
  const adapter = createLinkedinAdapter('linkedin', { fetch: f.fetch, pause: keinePause });
  const hinweise: string[] = [];
  const jobs = await adapter.scrape({
    queries: [{ keyword: 'eins' }, { keyword: 'zwei' }, { keyword: 'drei' }],
    onHinweis: h => hinweise.push(h),
  });
  const gesucht = f.suchen().map(u => new URL(u).searchParams.get('keywords'));
  assert.ok(!gesucht.includes('drei'), 'nach der Drosselung keine weitere Suche');
  assert.equal(jobs.length, 60); // eins: 5 Seiten à 10, zwei: Seite 0
  assert.deepEqual(hinweise, ['Suche gedrosselt (429): 2/3 Suchbegriffe nicht fertig durchsucht']);
});

test('linkedin: andere HTTP-Fehler → Seite übersprungen, zusammengefasst, kein Abbruch', async () => {
  const f = fakeFetch((_k, start) => (start === 0 ? { ok: false, status: 500, html: '' } : ok(karten(start, start < 20 ? 10 : 0))));
  const adapter = createLinkedinAdapter('linkedin', { fetch: f.fetch, pause: keinePause });
  const hinweise: string[] = [];
  const jobs = await adapter.scrape({ queries: [{ keyword: 'dev' }], onHinweis: h => hinweise.push(h) });
  assert.equal(jobs.length, 10);
  assert.deepEqual(hinweise, ['1 Suchseite(n) fehlgeschlagen (z. B. dev@0: HTTP 500)']);
});
