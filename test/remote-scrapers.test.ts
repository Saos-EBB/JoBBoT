import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseRemoteOk } from '../scrapers/remoteok.ts';
import { parseRemotive } from '../scrapers/remotive.ts';
import { parseWwrRss } from '../scrapers/weworkremotely.ts';
import { parseJobicy } from '../scrapers/jobicy.ts';
import { parseHimalayas } from '../scrapers/himalayas.ts';
import { parseArbeitnow } from '../scrapers/arbeitnow.ts';
import { isoDatum, remoteAdapter } from '../lib/remote-scrape.ts';
import type { ScrapedJob } from '../scrapers/interface.ts';

const json = (p: string) => JSON.parse(readFileSync(`test/fixtures/${p}`, 'utf8'));

function pflichtfelder(jobs: ScrapedJob[], source: string) {
  assert.ok(jobs.length >= 1, `${source}: keine Jobs`);
  for (const j of jobs) {
    assert.equal(j.source, source);
    assert.ok(j.title && j.company, `${source}: Titel/Firma leer`);
    assert.match(j.url, /^https:\/\//);
    assert.equal(typeof j.location, 'string');
    assert.ok(!/<[a-z][^>]*>/i.test(j.description), `${source}: HTML in der Beschreibung`);
  }
}

test('remoteok: Rechtshinweis übersprungen, Stellen geparst', () => {
  const roh = json('remoteok/api.json');
  const jobs = parseRemoteOk(roh);
  pflichtfelder(jobs, 'remoteok');
  assert.equal(jobs.length, roh.length - 1);
  assert.ok(jobs[0].postedAt?.startsWith('2026-'));
});

test('remotive: Region aus candidate_required_location', () => {
  const jobs = parseRemotive(json('remotive/api.json'));
  pflichtfelder(jobs, 'remotive');
  assert.ok(jobs.some(j => j.location === 'Worldwide'));
});

test('weworkremotely: "Firma: Stelle" getrennt, Beschreibung entschlüsselt', () => {
  const jobs = parseWwrRss(readFileSync('test/fixtures/weworkremotely/programming.rss', 'utf8'));
  pflichtfelder(jobs, 'weworkremotely');
  assert.equal(jobs[0].company, 'Celonis');
  assert.ok(!jobs[0].title.includes('Celonis:'));
  assert.equal(jobs[0].location, 'Anywhere in the World');
  assert.ok(!jobs[0].description.includes('&lt;'));
});

test('jobicy: jobGeo als Region, Leerzeichen geglättet', () => {
  const jobs = parseJobicy(json('jobicy/api.json'));
  pflichtfelder(jobs, 'jobicy');
  assert.ok(jobs.every(j => !/,\s{2,}/.test(j.location ?? '')));
});

test('himalayas: leere Beschränkung = Worldwide, lange Listen gekürzt', () => {
  const jobs = parseHimalayas(json('himalayas/search.json'));
  pflichtfelder(jobs, 'himalayas');
  assert.ok(jobs.some(j => j.location === 'Worldwide'));
  assert.ok(jobs.some(j => /^Austria \+ \d+ weitere Länder$/.test(j.location ?? '')));
  assert.ok(jobs.every(j => !j.url.includes('utm_')));
});

test('arbeitnow: nur Stellen mit remote: true', () => {
  const roh = json('arbeitnow/api.json');
  const jobs = parseArbeitnow(roh);
  pflichtfelder(jobs, 'arbeitnow');
  assert.equal(jobs.length, roh.data.filter((j: { remote: boolean }) => j.remote).length);
});

test('Parser: Müll → []', () => {
  for (const p of [parseRemoteOk, parseRemotive, parseJobicy, parseHimalayas, parseArbeitnow]) {
    assert.deepEqual(p(null), []);
    assert.deepEqual(p({}), []);
  }
  assert.deepEqual(parseWwrRss(''), []);
});

test('isoDatum: Unix-Sekunden, ISO, Müll', () => {
  assert.equal(isoDatum(1794646852), new Date(1794646852_000).toISOString());
  assert.equal(isoDatum('2026-11-11T20:17:48'), new Date('2026-11-11T20:17:48').toISOString());
  assert.equal(isoDatum('kein datum'), null);
  assert.equal(isoDatum(undefined), null);
});

test('remoteAdapter: setzt source + remote, keep filtert, eine kaputte Anfrage stoppt nicht', async () => {
  const job = (t: string): ScrapedJob => ({ source: 'x', url: `https://x/${t}`, title: t, company: 'C', description: '' });
  const a = remoteAdapter({
    name: 'testportal',
    querySchema: [{ key: 'q', label: 'q', required: true, format: 'text' }],
    holen: async q => { if (q.q === 'kaputt') throw new Error('HTTP 500'); return [job(q.q), job('weg')]; },
  });
  assert.equal(a.remote, true);
  const warn = console.warn; console.warn = () => {};
  try {
    const jobs = await a.scrape({ queries: [{ q: 'kaputt' }, { q: 'gut' }], keep: j => j.title !== 'weg' });
    assert.deepEqual(jobs.map(j => [j.title, j.source, j.remote]), [['gut', 'testportal', true]]);
  } finally { console.warn = warn; }
});
