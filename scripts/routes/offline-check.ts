import type { IncomingMessage, ServerResponse } from 'node:http';
import { respondJson } from './http.ts';
import { createRunState, type RunSnapshot } from './run-state.ts';
import { beginRun, finishRun } from './runnable-route.ts';
import { pruefeAlleOnline, type OnlinePruefung, type OnlineVerdict } from '../../lib/offline-check.ts';
import type { Ctx, RouteHandler } from './context.ts';

// Knopf "Online prüfen" im Ordner Offline: prüft alle aktiven Jobs nacheinander
// (lib/offline-check.ts pruefeAlleOnline), läuft im Hintergrund, Fire-and-Poll wie
// Scrape/Filter. Bei ~550 Jobs dauert das 10+ Minuten, darum stoppbar.

export type OfflineCheckStatusResponse = RunSnapshot<OnlinePruefung> & { stand?: OnlinePruefung; titel?: string };

// Injizierbar für Tests (kein Netz, keine Pausen); ohne Angabe die echten.
export interface OfflineCheckDeps {
  check?: (job: { source: string; url: string }) => Promise<OnlineVerdict>;
  pause?: (source: string) => Promise<void>;
}

export function createOfflineCheckRoutes(deps: OfflineCheckDeps = {}): RouteHandler {
  const run = createRunState<OnlinePruefung>();
  let stand: OnlinePruefung | undefined;
  let titel: string | undefined;
  let abort: AbortController | null = null;

  return async (req: IncomingMessage, res: ServerResponse, url: URL, ctx: Ctx): Promise<boolean> => {
    if (req.method === 'GET' && url.pathname === '/api/offline-check/status') {
      respondJson(res, 200, { ...run.get(), stand, titel } satisfies OfflineCheckStatusResponse);
      return true;
    }

    if (req.method === 'POST' && url.pathname === '/api/offline-check/stop') {
      abort?.abort();
      respondJson(res, 200, { ok: true });
      return true;
    }

    if (req.method === 'POST' && url.pathname === '/api/offline-check') {
      const runId = beginRun(res, run, () => { stand = undefined; titel = undefined; });
      if (!runId) return true;
      abort = new AbortController();
      const signal = abort.signal;
      await finishRun(run, async () => {
        const result = await pruefeAlleOnline({
          storage: ctx.storage,
          ...deps,
          signal,
          onProgress: (s, job) => { stand = { ...s }; titel = `${job.title} — ${job.company}`; },
        });
        stand = result;
        return { result, status: signal.aborted ? 'stopped' : 'done' };
      });
      return true;
    }

    return false;
  };
}

export const handleOfflineCheckRoutes = createOfflineCheckRoutes();
