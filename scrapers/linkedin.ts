import { fetchPage, sleep } from '../lib/fetch-page.ts';
import { normalizeDescription } from '../lib/normalize-description.ts';
import { runDetailPhase, RateLimitedError, hinweisKanal, fehlerText } from '../lib/scrape-detail.ts';
import type { ScrapedJob, ScrapeOptions, ScraperAdapter } from './interface.ts';
import { usableQueries } from '../lib/query-schema.ts';
import { finalizeResults } from '../lib/finalize-results.ts';

const SEARCH_BASE = 'https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search';
// Die Guest-API liefert 10 Karten pro Seite (nachgemessen 2026-11-24: start=0 und
// start=10 teilen keinen Job, start=20 und start=25 schon fünf). Mit den alten
// Schritten 0/25/50 fielen die Plätze 10–24 und 35–49 still unter den Tisch.
const SEITE = 10;
const MAX_SEITEN = 5;
// Pause zwischen Suchseiten, mit Streuung — im Sekundentakt kam jede dritte Seite
// als 429 zurück.
const PAUSE_MS = 2000;
const PAUSE_STREUUNG_MS = 1000;
// Einmal warten und neu versuchen, bevor eine 429 die restliche Suche beendet.
const RETRY_MS = 8000;

function decodeEntities(s: string): string {
  return s.replace(/&amp;/g, '&').replace(/&#x27;/g, "'").replace(/&quot;/g, '"');
}

export function parseSearchResults(html: string): ScrapedJob[] {
  if (!html) return [];
  const cards = html.split('<li>').slice(1);
  const results: ScrapedJob[] = [];
  for (const card of cards) {
    const urlMatch = card.match(/class="base-card__full-link[^"]*"[^>]*href="([^"]+)"/);
    const titleMatch = card.match(/<h3 class="base-search-card__title">\s*([\s\S]*?)\s*<\/h3>/);
    const companyMatch = card.match(/<h4 class="base-search-card__subtitle">[\s\S]*?>\s*([^<]+?)\s*<\/a>/);
    const locationMatch = card.match(/<span class="job-search-card__location">\s*([^<]+?)\s*<\/span>/);
    const dateMatch = card.match(/<time class="job-search-card__listdate"[^>]*datetime="([^"]+)"/);
    if (!urlMatch || !titleMatch || !companyMatch) continue;
    results.push({
      source: 'linkedin',
      url: decodeEntities(urlMatch[1]).split('?')[0],
      title: decodeEntities(titleMatch[1].trim()),
      company: decodeEntities(companyMatch[1].trim()),
      location: locationMatch ? decodeEntities(locationMatch[1].trim()) : undefined,
      description: '',
      postedAt: dateMatch ? dateMatch[1] : null,
    });
  }
  return results;
}

export function parseDetailPage(html: string, baseJob: ScrapedJob): ScrapedJob {
  if (!html) return baseJob;
  const match = html.match(/show-more-less-html__markup[^>]*>([\s\S]*?)<button/);
  if (!match) return baseJob;
  return { ...baseJob, description: normalizeDescription(match[1].trim()) };
}

// f_WT=2 ist LinkedIns Filter "Remote" (1 = vor Ort, 3 = hybrid).
export function searchUrl(keyword: string, location: string, start: number, remote = false): string {
  return `${SEARCH_BASE}?keywords=${encodeURIComponent(keyword)}&location=${encodeURIComponent(location)}${remote ? '&f_WT=2' : ''}&start=${start}`;
}

type Fetcher = (url: string) => Promise<{ ok: boolean; status: number; html: string }>;

async function fetchSearchPage(fetcher: Fetcher, url: string, keyword: string, start: number): Promise<string> {
  const r = await fetcher(url);
  if (r.status === 429) throw new RateLimitedError(`linkedin search 429: ${keyword}@${start}`);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.html;
}

async function fetchDetailPage(fetcher: Fetcher, pause: (ms: number) => Promise<unknown>, url: string): Promise<string> {
  await pause(2000);
  const r = await fetcher(url);
  if (r.status === 429) throw new RateLimitedError(`linkedin detail 429: ${url}`);
  if (!r.ok) throw new Error(`linkedin detail ${r.status}: ${url}`);
  return r.html;
}

// Zwei Adapter aus demselben Parser: "linkedin" (Standort-Suche, Linz-Umkreis) und
// "linkedin-remote" (nur Remote-Stellen, f_WT=2). Den Remote-Adapter nimmt nur die
// Remote-Pipeline; Default-Suchgebiet ist dort "Austria" — mit "Österreich" fiel
// LinkedIn beim Nachmessen (2026-11-14) mit f_WT=2 auf US-Stellen zurück.
export interface LinkedinDeps {
  fetch?: Fetcher;
  pause?: (ms: number) => Promise<unknown>;
}

export function createLinkedinAdapter(name: 'linkedin' | 'linkedin-remote', deps: LinkedinDeps = {}): ScraperAdapter {
  const fetcher = deps.fetch ?? fetchPage;
  const pause = deps.pause ?? sleep;
  const remote = name === 'linkedin-remote';
  const defaultLocation = remote ? 'Austria' : 'Österreich';
  const adapter: ScraperAdapter = {
    name,
    kind: 'fetch', // nutzt fetchPage() (plain HTTP), kein Playwright-Browser
    ...(remote ? { remote: true } : {}),
    // format 'text', nicht 'slug': der Wert geht wörtlich in ?keywords= — ein hier
    // eingetragener Slug würde mit Bindestrichen gesucht.
    querySchema: [
      { key: 'keyword', label: 'Suchbegriff', required: true, format: 'text', placeholder: 'junior software developer' },
      { key: 'location', label: 'Suchgebiet', required: false, format: 'text', placeholder: remote ? 'Austria' : 'Oberösterreich, Österreich' },
    ],
    async scrape({ queries, keep, onProgress, onUnitDone, onHinweis }: ScrapeOptions) {
      const hinweis = hinweisKanal(name, onHinweis);
      const begriffe = usableQueries(adapter, queries);
      const found: ScrapedJob[] = [];
      let gedrosselt = false;
      let offeneBegriffe = 0;
      let fehlseiten = 0;
      let ersterFehler = '';
      let ersteAnfrage = true;
      const warte = () => pause(PAUSE_MS + Math.random() * PAUSE_STREUUNG_MS);

      for (let qi = 0; qi < begriffe.length && !gedrosselt; qi++) {
        const keyword = begriffe[qi].keyword;
        const location = begriffe[qi].location ?? defaultLocation;
        for (let pi = 0; pi < MAX_SEITEN; pi++) {
          const start = pi * SEITE;
          const url = searchUrl(keyword, location, start, remote);
          if (!ersteAnfrage) await warte();
          ersteAnfrage = false;
          onProgress?.(pi + 1, MAX_SEITEN);
          let html: string;
          try {
            try {
              html = await fetchSearchPage(fetcher, url, keyword, start);
            } catch (err) {
              if (!(err instanceof RateLimitedError)) throw err;
              await pause(RETRY_MS);
              html = await fetchSearchPage(fetcher, url, keyword, start);
            }
          } catch (err) {
            if (err instanceof RateLimitedError) {
              // Jeder weitere Request verlängert die Sperre nur (wie in der Detailphase).
              gedrosselt = true;
              offeneBegriffe = begriffe.length - qi;
              break;
            }
            fehlseiten++;
            ersterFehler ||= `${keyword}@${start}: ${fehlerText(err)}`;
            continue;
          }
          const pageJobs = parseSearchResults(html).map(j => (remote ? { ...j, source: name, remote: true } : j));
          found.push(...pageJobs);
          onUnitDone?.(pageJobs);
          // Kürzere Seite = Ende der Ergebnisse; weiterblättern liefert nur leere Seiten.
          if (pageJobs.length < SEITE) break;
        }
      }

      if (gedrosselt) hinweis(`Suche gedrosselt (429): ${offeneBegriffe}/${begriffe.length} Suchbegriffe nicht fertig durchsucht`);
      if (fehlseiten) hinweis(`${fehlseiten} Suchseite(n) fehlgeschlagen (z. B. ${ersterFehler})`);

      const candidates = finalizeResults(name, found, keep);
      // Kein batchSize/onUnitDone: linkedin meldet schon in der Suchphase pro Seite.
      return runDetailPhase(candidates, {
        source: name,
        fetchDetail: async job => parseDetailPage(await fetchDetailPage(fetcher, pause, job.url), job),
        onProgress,
        onHinweis: hinweis,
      });
    },
  };
  return adapter;
}

export const linkedinAdapter = createLinkedinAdapter('linkedin');
export const linkedinRemoteAdapter = createLinkedinAdapter('linkedin-remote');
