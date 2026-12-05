import { normalizeDescription } from '../lib/normalize-description.ts';
import { fetchJson, isoDatum, remoteAdapter, text } from '../lib/remote-scrape.ts';
import type { ScrapedJob } from './interface.ts';

// RemoteOK, öffentliche JSON-API (remoteok.com/api, optional ?tag=). Das erste Element
// ist ein Rechtshinweis ohne Stelle. "location" ist die Region, aus der die Firma
// einstellt — oft aber auch nur der Firmensitz; lib/remote.ts nimmt nur, was
// ausdrücklich weltweit/Europa/Österreich sagt.
const BASE = 'https://remoteok.com/api';

export function parseRemoteOk(data: unknown): ScrapedJob[] {
  if (!Array.isArray(data)) return [];
  const out: ScrapedJob[] = [];
  for (const j of data as Record<string, unknown>[]) {
    const title = text(j?.position);
    const company = text(j?.company);
    const url = text(j?.url);
    if (!title || !company || !url) continue;
    const min = Number(j.salary_min) || 0, max = Number(j.salary_max) || 0;
    out.push({
      source: 'remoteok',
      url,
      title,
      company,
      location: text(j.location),
      description: normalizeDescription(text(j.description)),
      postedAt: isoDatum(j.date),
      salary: min && max ? `${min}–${max} USD/Jahr` : null,
    });
  }
  return out;
}

export const remoteOkAdapter = remoteAdapter({
  name: 'remoteok',
  querySchema: [{ key: 'tag', label: 'Tag', required: false, format: 'text', placeholder: 'dev' }],
  holen: async q => parseRemoteOk(await fetchJson(q.tag ? `${BASE}?tag=${encodeURIComponent(q.tag)}` : BASE)),
});
