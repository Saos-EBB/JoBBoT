import { normalizeDescription } from '../lib/normalize-description.ts';
import { fetchJson, isoDatum, remoteAdapter, text } from '../lib/remote-scrape.ts';
import type { ScrapedJob } from './interface.ts';

// Arbeitnow, öffentliche API (arbeitnow.com/api/job-board-api, 300 Stellen pro Seite,
// neueste zuerst). Viele DACH-Stellen, oft auf Deutsch. Ein Filter-Parameter für
// remote wirkt nicht (nachgemessen am 2026-11-14) — darum wird hier nach dem Feld
// "remote" gefiltert; nur rund 5 % der Stellen tragen es.
const BASE = 'https://www.arbeitnow.com/api/job-board-api';

export function parseArbeitnow(data: unknown): ScrapedJob[] {
  const jobs = (data as { data?: unknown })?.data;
  if (!Array.isArray(jobs)) return [];
  const out: ScrapedJob[] = [];
  for (const j of jobs as Record<string, unknown>[]) {
    if (j?.remote !== true) continue;
    const title = text(j.title);
    const company = text(j.company_name);
    const url = text(j.url);
    if (!title || !company || !url) continue;
    out.push({
      source: 'arbeitnow',
      url,
      title,
      company,
      location: text(j.location),
      description: normalizeDescription(text(j.description)),
      postedAt: isoDatum(j.created_at),
    });
  }
  return out;
}

export const arbeitnowAdapter = remoteAdapter({
  name: 'arbeitnow',
  querySchema: [{ key: 'pages', label: 'Seiten (je 300)', required: false, format: 'number', placeholder: '3' }],
  holen: async q => {
    const seiten = Math.min(Math.max(Number(q.pages) || 3, 1), 10);
    const jobs: ScrapedJob[] = [];
    for (let s = 1; s <= seiten; s++) jobs.push(...parseArbeitnow(await fetchJson(`${BASE}?page=${s}`)));
    return jobs;
  },
});
