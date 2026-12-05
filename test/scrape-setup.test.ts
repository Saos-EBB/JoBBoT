import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adapterRegistry, aktivePortale, buildScrapeSetup } from '../lib/scrape-setup.ts';

test('aktivePortale: Standort und Remote getrennt, nur aktivierte', () => {
  const sources = {
    'karriere.at': { enabled: true, queries: [] },
    'linkedin': { enabled: false, queries: [] },
    'himalayas': { enabled: true, queries: [] },
    'linkedin-remote': { enabled: true, queries: [] },
    'remoteok': { enabled: false, queries: [] },
  };
  assert.deepEqual(aktivePortale(sources, 'standort'), ['karriere.at']);
  assert.deepEqual(aktivePortale(sources, 'remote'), ['himalayas', 'linkedin-remote']);
});

test('Registry: jedes Remote-Portal ist als remote markiert, die alten nicht', () => {
  const remote = Object.keys(adapterRegistry).filter(n => adapterRegistry[n].remote);
  assert.deepEqual(remote.sort(), ['arbeitnow', 'himalayas', 'jobicy', 'linkedin-remote', 'remoteok', 'remotive', 'weworkremotely']);
});

test('keep: Remote-Jobs über lib/remote.ts, nicht über den Linz-Umkreis', () => {
  const { keep } = buildScrapeSetup();
  const base = { source: 'himalayas', url: 'https://x', company: 'C', description: 'We build software.' };
  assert.equal(keep({ ...base, remote: true, title: 'Junior Backend Developer', location: 'Worldwide' }), true);
  assert.equal(keep({ ...base, remote: true, title: 'Junior Backend Developer', location: 'USA' }), false);
  // Ohne remote-Flag zählt der Standort: "Worldwide" liegt nicht im Umkreis.
  assert.equal(keep({ ...base, title: 'Junior Backend Developer', location: 'Worldwide' }), false);
});

test('Scrape-Auswahl: IT/Büro filtern Suchbegriffe, Remote nur Remote-Portale, Alle alles', async () => {
  const { portaleFuerBereich, queriesFuerBereich } = await import('../lib/scrape-setup.ts');
  const sources: import('../lib/sources.ts').SourcesConfig = {
    'karriere.at': { enabled: true, queries: [{ keyword: 'dev', bereich: 'it' }, { keyword: 'buero', bereich: 'buero' }, { keyword: 'beides' }] },
    'devjobs.at': { enabled: true, queries: [{ params: 'x', bereich: 'it' }] },
    'himalayas': { enabled: true, queries: [{ keyword: 'support' }] },
  };
  assert.deepEqual(queriesFuerBereich(sources['karriere.at'].queries, 'it').map(q => q.keyword), ['dev', 'beides']);
  assert.deepEqual(queriesFuerBereich(sources['karriere.at'].queries, 'buero').map(q => q.keyword), ['buero', 'beides']);
  assert.equal(queriesFuerBereich(sources['karriere.at'].queries, 'alle').length, 3);
  assert.deepEqual(portaleFuerBereich(sources, 'it'), ['karriere.at', 'devjobs.at']);
  assert.deepEqual(portaleFuerBereich(sources, 'buero'), ['karriere.at'], 'devjobs.at hat keinen Büro-Begriff');
  assert.deepEqual(portaleFuerBereich(sources, 'remote'), ['himalayas']);
  assert.deepEqual(portaleFuerBereich(sources, 'alle'), ['karriere.at', 'devjobs.at', 'himalayas']);
});
