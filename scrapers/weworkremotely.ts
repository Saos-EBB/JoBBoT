import { normalizeDescription } from '../lib/normalize-description.ts';
import { fetchText, isoDatum, remoteAdapter } from '../lib/remote-scrape.ts';
import type { ScrapedJob } from './interface.ts';

// We Work Remotely, RSS je Kategorie (weworkremotely.com/categories/<slug>.rss).
// Titel kommt als "Firma: Stelle", die Region in <region>, die Beschreibung als
// HTML-escaptes HTML in <description>.
const BASE = 'https://weworkremotely.com/categories';

function feld(item: string, tag: string): string {
  const m = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(item);
  if (!m) return '';
  return m[1].replace(/^<!\[CDATA\[([\s\S]*)\]\]>$/, '$1').trim();
}

// Eine Ebene XML-Escaping zurücknehmen; die HTML-Entities darunter löst
// normalizeDescription auf.
function xmlDecode(s: string): string {
  return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}

export function parseWwrRss(xml: string): ScrapedJob[] {
  const out: ScrapedJob[] = [];
  for (const item of xml.split('<item>').slice(1)) {
    const roh = xmlDecode(feld(item, 'title'));
    const trenn = roh.indexOf(': ');
    const url = feld(item, 'link');
    if (trenn < 1 || !url) continue;
    const company = roh.slice(0, trenn).trim();
    const title = roh.slice(trenn + 2).trim();
    if (!company || !title) continue;
    out.push({
      source: 'weworkremotely',
      url,
      title,
      company,
      location: xmlDecode(feld(item, 'region')),
      description: normalizeDescription(xmlDecode(feld(item, 'description'))),
      postedAt: isoDatum(feld(item, 'pubDate')),
    });
  }
  return out;
}

export const weWorkRemotelyAdapter = remoteAdapter({
  name: 'weworkremotely',
  querySchema: [{ key: 'category', label: 'Kategorie (RSS)', required: true, format: 'slug', placeholder: 'remote-programming-jobs' }],
  holen: async q => parseWwrRss(await fetchText(`${BASE}/${encodeURIComponent(q.category)}.rss`)),
});
