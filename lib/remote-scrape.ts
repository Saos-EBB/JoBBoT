import type { QueryField, ScrapedJob, ScrapeOptions, ScraperAdapter, SourceQuery } from '../scrapers/interface.ts';
import { hinweisKanal, fehlerText } from './scrape-detail.ts';
import { usableQueries } from './query-schema.ts';
import { finalizeResults } from './finalize-results.ts';
import { sleep } from './fetch-page.ts';

// Gemeinsamer Rahmen der Remote-Portale (RemoteOK, Remotive, We Work Remotely, Jobicy,
// Himalayas, Arbeitnow): alle liefern Titel, Firma, Region und die volle Beschreibung
// schon in der Liste (JSON-API oder RSS) — kein Browser, keine Detail-Phase. Der
// Adapter bringt nur noch "eine Anfrage → Jobs" mit; Schleife, Pause, Fortschritt,
// URL-Dedup und das keep-Gate (lib/remote.ts über lib/scrape-setup.ts) stehen hier.

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36';
const TIMEOUT_MS = 20_000;
// Die APIs bitten um Zurückhaltung (Remotive: höchstens 4 Abrufe am Tag); eine Sekunde
// zwischen zwei Anfragen desselben Portals reicht für die paar Anfragen pro Lauf.
const PAUSE_MS = 1000;

async function abruf(url: string, accept: string): Promise<Response> {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, Accept: accept, 'Accept-Language': 'en,de;q=0.8' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${url}`);
  return res;
}

export async function fetchJson<T = unknown>(url: string): Promise<T> {
  return (await abruf(url, 'application/json')).json() as Promise<T>;
}

export async function fetchText(url: string): Promise<string> {
  return (await abruf(url, 'application/rss+xml, application/xml, text/xml, */*')).text();
}

// Unix-Sekunden oder ISO-String → ISO, sonst null.
export function isoDatum(v: unknown): string | null {
  if (typeof v === 'number' && Number.isFinite(v)) return new Date(v * 1000).toISOString();
  if (typeof v === 'string' && v.trim()) {
    const t = Date.parse(v);
    return Number.isNaN(t) ? null : new Date(t).toISOString();
  }
  return null;
}

export const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

export interface RemoteAdapterDef {
  name: string;
  querySchema: QueryField[];
  // Eine Anfrage aus config/sources.json → die Jobs dieser Anfrage (ohne remote-Flag,
  // das setzt der Rahmen). Wirft bei HTTP-Fehlern; der Rahmen loggt und macht weiter.
  holen: (query: SourceQuery) => Promise<ScrapedJob[]>;
}

export function remoteAdapter(def: RemoteAdapterDef): ScraperAdapter {
  const adapter: ScraperAdapter = {
    name: def.name,
    kind: 'fetch',
    remote: true,
    querySchema: def.querySchema,
    async scrape({ queries, keep, onProgress, onUnitDone, onHinweis }: ScrapeOptions) {
      const found: ScrapedJob[] = [];
      const nutzbar = usableQueries(adapter, queries);
      for (let i = 0; i < nutzbar.length; i++) {
        onProgress?.(i + 1, nutzbar.length);
        try {
          const jobs = (await def.holen(nutzbar[i])).map(j => ({ ...j, source: def.name, remote: true }));
          found.push(...jobs);
          onUnitDone?.(jobs);
        } catch (err) {
          hinweisKanal(def.name, onHinweis)(`Anfrage fehlgeschlagen: ${JSON.stringify(nutzbar[i])} (${fehlerText(err)})`);
        }
        if (i < nutzbar.length - 1) await sleep(PAUSE_MS);
      }
      return finalizeResults(def.name, found, keep);
    },
  };
  return adapter;
}
