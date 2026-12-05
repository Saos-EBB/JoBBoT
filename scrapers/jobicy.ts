import { normalizeDescription } from '../lib/normalize-description.ts';
import { fetchJson, isoDatum, remoteAdapter, text } from '../lib/remote-scrape.ts';
import type { ScrapedJob } from './interface.ts';

// Jobicy, öffentliche API v2 (jobicy.com/api/v2/remote-jobs). geo=austria liefert
// Stellen, die auch aus Österreich gehen (jobGeo z. B. "Anywhere", "Europe", "EMEA",
// "Austria, Germany, …") — nachgemessen am 2026-11-14.
const BASE = 'https://jobicy.com/api/v2/remote-jobs';

export function parseJobicy(data: unknown): ScrapedJob[] {
  const jobs = (data as { jobs?: unknown })?.jobs;
  if (!Array.isArray(jobs)) return [];
  const out: ScrapedJob[] = [];
  for (const j of jobs as Record<string, unknown>[]) {
    const title = text(j?.jobTitle);
    const company = text(j?.companyName);
    const url = text(j?.url);
    if (!title || !company || !url) continue;
    const min = Number(j.salaryMin) || 0, max = Number(j.salaryMax) || 0;
    out.push({
      source: 'jobicy',
      url,
      title,
      company,
      location: text(j.jobGeo).replace(/,\s+/g, ', '),
      description: normalizeDescription(text(j.jobDescription) || text(j.jobExcerpt)),
      postedAt: isoDatum(j.pubDate),
      salary: min && max ? `${min}–${max} ${text(j.salaryCurrency) || 'USD'}` : null,
    });
  }
  return out;
}

export const jobicyAdapter = remoteAdapter({
  name: 'jobicy',
  querySchema: [
    { key: 'industry', label: 'Branche', required: false, format: 'slug', placeholder: 'dev' },
    { key: 'geo', label: 'Region', required: false, format: 'slug', placeholder: 'austria' },
  ],
  holen: async q => {
    const p = new URLSearchParams({ count: '50', geo: q.geo || 'austria' });
    if (q.industry) p.set('industry', q.industry);
    return parseJobicy(await fetchJson(`${BASE}?${p}`));
  },
});
