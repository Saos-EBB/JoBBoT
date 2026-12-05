import { normalizeDescription } from '../lib/normalize-description.ts';
import { fetchJson, isoDatum, remoteAdapter, text } from '../lib/remote-scrape.ts';
import type { ScrapedJob } from './interface.ts';

// Himalayas, öffentliche Such-API (himalayas.app/jobs/api/search). country=AT liefert
// nur Stellen, die Österreich zulassen oder gar keine Länderbeschränkung haben
// (locationRestrictions leer = weltweit) — nachgemessen am 2026-11-14. 20 pro Seite.
const BASE = 'https://himalayas.app/jobs/api/search';
const SEITEN = 3;
const PRO_SEITE = 20;

export function parseHimalayas(data: unknown): ScrapedJob[] {
  const jobs = (data as { jobs?: unknown })?.jobs;
  if (!Array.isArray(jobs)) return [];
  const out: ScrapedJob[] = [];
  for (const j of jobs as Record<string, unknown>[]) {
    const title = text(j?.title);
    const company = text(j?.companyName);
    const url = text(j?.guid) || text(j?.applicationLink).split('?')[0];
    if (!title || !company || !url) continue;
    const laender = Array.isArray(j.locationRestrictions) ? (j.locationRestrictions as unknown[]).map(text).filter(Boolean) : [];
    // Lange Länderlisten (ganz Europa, halbe Welt) würden nur den Job aufblähen: enthält
    // die Liste Österreich, reicht das als Aussage.
    const location = laender.length === 0 ? 'Worldwide'
      : laender.length > 8 ? (laender.includes('Austria') ? `Austria + ${laender.length - 1} weitere Länder` : `${laender.length} andere Länder (ohne AT)`)
      : laender.join(', ');
    const min = Number(j.minSalary) || 0, max = Number(j.maxSalary) || 0;
    out.push({
      source: 'himalayas',
      url,
      title,
      company,
      location,
      description: normalizeDescription(text(j.description) || text(j.excerpt)),
      postedAt: isoDatum(j.pubDate),
      salary: min && max ? `${min}–${max} ${text(j.currency) || 'USD'}` : null,
    });
  }
  return out;
}

export const himalayasAdapter = remoteAdapter({
  name: 'himalayas',
  querySchema: [
    { key: 'keyword', label: 'Suchbegriff', required: true, format: 'text', placeholder: 'junior developer' },
    { key: 'country', label: 'Land (ISO)', required: false, format: 'text', placeholder: 'AT' },
  ],
  holen: async q => {
    const jobs: ScrapedJob[] = [];
    for (let s = 0; s < SEITEN; s++) {
      const p = new URLSearchParams({ q: q.keyword, country: q.country || 'AT', offset: String(s * PRO_SEITE) });
      const seite = parseHimalayas(await fetchJson(`${BASE}?${p}`));
      jobs.push(...seite);
      if (seite.length < PRO_SEITE) break;
    }
    return jobs;
  },
});
