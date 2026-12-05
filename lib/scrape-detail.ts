import type { ScrapedJob } from '../scrapers/interface.ts';
import { createBatcher } from './grid-batch.ts';

// Wirft fetchDetail diesen Fehler, hat das Portal gedrosselt (HTTP 429). Jeder weitere
// Request verlängert die Sperre nur — der Durchlauf hört deshalb sofort auf, Details
// zu holen, und behält für den Rest die Basis-Jobs. Nachgemessen bei LinkedIn: nach dem
// ersten 429 kam auf jede weitere Detailseite ebenfalls 429.
export class RateLimitedError extends Error {}

export interface DetailPhaseOptions {
  source: string;
  // Holt und parst die Detailseite EINES Kandidaten. Wirft der Fetch/Parse, behält der
  // Durchlauf den Basis-Job und läuft weiter — ein kaputtes Inserat kostet nicht den Lauf.
  fetchDetail: (job: ScrapedJob) => Promise<ScrapedJob>;
  onProgress?: (current: number, total: number) => void;
  onUnitDone?: (items: ScrapedJob[]) => void;
  // Gesetzt → onUnitDone wird in festen Blöcken dieser Größe gemeldet (karriere.at,
  // jobs.at: keine echte Suchergebnis-Pagination, deshalb Detail-Phase gebündelt).
  // Weggelassen → in dieser Phase kein onUnitDone (linkedin, devjobs melden schon in
  // der Suchphase pro Seite).
  batchSize?: number;
  // Eine Zusammenfassung pro Ursache am Ende statt einer Warnung pro Job (siehe
  // ScrapeOptions.onHinweis). Ohne Callback: console.warn, ebenfalls ohne Stack.
  onHinweis?: (text: string) => void;
}

export function fehlerText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

// Wohin ein Adapter seine Hinweise schickt: an den Runner, sonst an console.warn —
// in beiden Fällen nur die Meldung, nie der Stack (der zerschoss die Fortschrittszeile).
export function hinweisKanal(source: string, onHinweis?: (text: string) => void): (text: string) => void {
  return onHinweis ?? (text => console.warn(`[${source}] ${text}`));
}

// Der Detail-Fetch-Durchlauf, den karriere-at/jobs-at/linkedin/devjobs Zeile für Zeile
// gleich nachbauten: pro Kandidat onProgress, Detail holen+parsen, bei Fehler den
// Basis-Job behalten und weiterlaufen, optional gebündelt an onUnitDone melden. Lebt
// jetzt an einer Stelle statt viermal — Fehlerverhalten und Batching einmal testbar.
export async function runDetailPhase(candidates: ScrapedJob[], opts: DetailPhaseOptions): Promise<ScrapedJob[]> {
  const { source, fetchDetail, onProgress, onUnitDone, batchSize } = opts;
  const hinweis = hinweisKanal(source, opts.onHinweis);
  const total = candidates.length;
  const results: ScrapedJob[] = [];
  const batcher = batchSize ? createBatcher(batchSize, onUnitDone) : null;

  let throttled = false;
  let uebersprungen = 0;
  let fehlgeschlagen = 0;
  let ersterFehler = '';

  for (let i = 0; i < total; i++) {
    const job = candidates[i];
    onProgress?.(i + 1, total);
    let result = job;
    if (!throttled) {
      try {
        result = await fetchDetail(job);
      } catch (err) {
        if (err instanceof RateLimitedError) {
          throttled = true;
          uebersprungen = total - i;
        } else {
          fehlgeschlagen++;
          ersterFehler ||= fehlerText(err);
        }
      }
    }
    results.push(result);
    batcher?.push(result);
  }
  batcher?.flush();
  if (uebersprungen) hinweis(`Details gedrosselt (429): ${uebersprungen}/${total} ohne Beschreibung`);
  if (fehlgeschlagen) hinweis(`${fehlgeschlagen}/${total} Details fehlgeschlagen (z. B. ${ersterFehler})`);
  return results;
}
