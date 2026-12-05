import type { PipelineLauf } from '../../scripts/routes/pipeline-lock.ts';

// 409 eines Lauf-Starts in Klartext: entweder läuft derselbe Lauf schon, oder die
// Pipeline-Sperre (scripts/routes/pipeline-lock.ts) hält ihn wegen eines anderen an.
const NAME: Record<PipelineLauf, string> = { auto: 'Auto-Entwurf', scrape: 'Scrape', filter: 'Filter', anschreiben: 'Anschreiben-Lauf' };

export async function konfliktMeldung(res: Response, lauf: PipelineLauf): Promise<string> {
  let body: { reason?: string; by?: PipelineLauf } = {};
  try { body = await res.json(); } catch { /* kein/kaputter Body → "läuft bereits" */ }
  if (body.reason === 'blocked' && body.by) return `${NAME[lauf]} gesperrt — ${NAME[body.by]} läuft gerade`;
  return `${NAME[lauf]} läuft bereits`;
}
