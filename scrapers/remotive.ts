import { normalizeDescription } from '../lib/normalize-description.ts';
import { fetchJson, isoDatum, remoteAdapter, text } from '../lib/remote-scrape.ts';
import type { ScrapedJob } from './interface.ts';

// Remotive, öffentliche API (remotive.com/api/remote-jobs). Die Region steht in
// candidate_required_location ("Worldwide", "Europe, USA", "USA"). Die API liefert
// Stellen 24 h verzögert und bittet um höchstens 4 Abrufe am Tag.
const BASE = 'https://remotive.com/api/remote-jobs';

export function parseRemotive(data: unknown): ScrapedJob[] {
  const jobs = (data as { jobs?: unknown })?.jobs;
  if (!Array.isArray(jobs)) return [];
  const out: ScrapedJob[] = [];
  for (const j of jobs as Record<string, unknown>[]) {
    const title = text(j?.title);
    const company = text(j?.company_name);
    const url = text(j?.url);
    if (!title || !company || !url) continue;
    out.push({
      source: 'remotive',
      url,
      title,
      company,
      location: text(j.candidate_required_location),
      description: normalizeDescription(text(j.description)),
      postedAt: isoDatum(j.publication_date),
      salary: text(j.salary) || null,
    });
  }
  return out;
}

export const remotiveAdapter = remoteAdapter({
  name: 'remotive',
  querySchema: [
    { key: 'category', label: 'Kategorie', required: false, format: 'slug', placeholder: 'software-development' },
    { key: 'search', label: 'Suchbegriff', required: false, format: 'text', placeholder: 'support' },
  ],
  holen: async q => {
    const p = new URLSearchParams();
    if (q.category) p.set('category', q.category);
    if (q.search) p.set('search', q.search);
    return parseRemotive(await fetchJson(`${BASE}${p.size ? `?${p}` : ''}`));
  },
});
