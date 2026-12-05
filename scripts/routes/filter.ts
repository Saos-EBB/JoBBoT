import type { IncomingMessage, ServerResponse } from 'node:http';
import { loadSettings, type FilterMode } from '../../lib/settings.ts';
import { runFilter } from '../../lib/filter-runner.ts';
import { createBatcher } from '../../lib/grid-batch.ts';
import { desktopNotify } from '../../lib/desktop-notify.ts';
import { createSseChannel, attachSseClient, type GridSquare, type GridUnitEvent } from './sse-channel.ts';
import { respondJson, readJsonBody } from './http.ts';
import { createRunState } from './run-state.ts';
import { registerPipelineRun } from './pipeline-lock.ts';
import { beginRun, finishRun, parseBodyOrDefault } from './runnable-route.ts';
import type { RunSnapshot } from './run-state.ts';
import type { Ctx } from './context.ts';
import { istBereichWahl, type BereichWahl } from '../../lib/bereich-wahl.ts';
import { streitfaelle, entscheide } from '../../lib/filter-streit.ts';
import type { Fit } from '../../scrapers/interface.ts';

export type FilterResult = { matched: number; offstack: number; brutal: number };
export type FilterStatusResponse = RunSnapshot<FilterResult> & { current?: { i: number; total: number; title: string } };
export type SettingsResponse = { filterMode: FilterMode };
const filterRun = createRunState<FilterResult>();
registerPipelineRun('filter', filterRun);
let filterCurrent: { i: number; total: number; title: string } | undefined;
const filterSse = createSseChannel<GridUnitEvent>();
let filterRowCounters = { matched: 0, offstack: 0, brutal: 0 };

// Wie createBatcher, meldet aber nach JEDEM Punkt die aktuelle (noch unvolle) Zeile —
// mit fester Zeilennummer, die UI ersetzt sie dann (GridUnitEvent.live).
function liveZeile(size: number, melde: (items: GridSquare[], nr: number) => void) {
  let nr = 1;
  let zeile: GridSquare[] = [];
  return {
    push(item: GridSquare) {
      zeile = [...zeile, item];
      melde(zeile, nr);
      if (zeile.length >= size) { nr++; zeile = []; }
    },
    flush() {},
  };
}

export async function handleFilterRoutes(req: IncomingMessage, res: ServerResponse, url: URL, ctx: Ctx): Promise<boolean> {
  if (req.method === 'GET' && url.pathname === '/api/settings') {
    const response: SettingsResponse = { filterMode: loadSettings().filterMode };
    respondJson(res, 200, response);
    return true;
  }

  if (req.method === 'GET' && url.pathname === '/api/filter/status') {
    const response: FilterStatusResponse = { ...filterRun.get(), current: filterCurrent };
    respondJson(res, 200, response);
    return true;
  }

  if (req.method === 'GET' && url.pathname === '/api/filter/stream') {
    attachSseClient(req, res, filterSse);
    return true;
  }

  // Streitfälle Regex ↔ JEV (lib/filter-streit.ts): Liste und Kevins Entscheidung.
  if (req.method === 'GET' && url.pathname === '/api/filter/streit') {
    respondJson(res, 200, await streitfaelle(ctx.storage));
    return true;
  }
  const streit = /^\/api\/filter\/streit\/([0-9a-f]{16})$/.exec(url.pathname);
  if (req.method === 'POST' && streit) {
    const { fit } = await readJsonBody<{ fit?: string }>(req);
    if (fit !== 'matched' && fit !== 'offstack' && fit !== 'brutal') {
      respondJson(res, 400, { error: `Ungültiges fit "${String(fit)}" — matched, offstack oder brutal` });
      return true;
    }
    await entscheide(streit[1], fit as Fit, ctx.storage);
    respondJson(res, 200, { ok: true });
    return true;
  }

  if (req.method === 'POST' && url.pathname === '/api/filter') {
    const runId = beginRun(res, filterRun, () => { filterCurrent = undefined; }, 'filter');
    if (!runId) return true;

    const parsed = await parseBodyOrDefault(() => readJsonBody<{ mode?: FilterMode; scope?: 'new' | 'all'; bereich?: BereichWahl }>(req), {});
    const mode = parsed.mode; // undefined -> filterJob fällt auf config/settings.json zurück
    const scope: 'new' | 'all' = parsed.scope === 'all' ? 'all' : 'new';
    // it | buero | remote | alle (lib/bereich-wahl.ts); Unbekanntes zählt als alle.
    const bereich: BereichWahl = istBereichWahl(parsed.bereich) ? parsed.bereich : 'alle';

    filterRowCounters = { matched: 0, offstack: 0, brutal: 0 };
    // Ein Batcher pro Ergebnis-Kategorie (nicht einer über den ganzen Lauf) — sonst
    // würden Match/Offstack/Brutal wild gemischt in derselben Zeile landen, statt eigene
    // Abschnitte im Grid zu bilden (siehe ui/app.tsx LoadGrid). Kategorien und Farben
    // sind dieselben wie das Fit-Urteil überall sonst in der UI (siehe ui/app.tsx FIT).
    // JEV braucht ~7 s pro Job — bis 10 einer Kategorie beisammen sind, vergehen
    // Minuten ohne Anzeige. Dort wächst die Zeile deshalb live Punkt für Punkt.
    const live = (mode ?? loadSettings().filterMode) === 'nimble';
    const zeile = (section: keyof typeof filterRowCounters, sectionLabel: string) => live
      ? liveZeile(10, (items, nr) => filterSse.broadcast({ section, sectionLabel, row: `${section}-${nr}`, items, live: true }))
      : createBatcher<GridSquare>(10, items => filterSse.broadcast({ section, sectionLabel, row: `${section}-${++filterRowCounters[section]}`, items }));
    const filterBatchers = {
      matched: zeile('matched', 'Match'),
      uncertain: zeile('offstack', 'Offstack'),
      filtered_out: zeile('brutal', 'Brutal'),
    };

    await finishRun(filterRun, async () => {
      // Dieselbe Schleife wie das CLI (lib/filter-runner.ts) — der Runner schreibt dabei
      // auch data/filter-log.md, was dieser Pfad vorher als einziger nicht tat.
      const { matched, offstack, brutal } = await runFilter({
        storage: ctx.storage,
        scope,
        mode,
        bereich,
        onEinstufung: (i, total, job) => {
          filterCurrent = { i, total, title: `JEV: IT oder Büro? ${job.title}` };
        },
        onProgress: (i, total, job) => {
          filterCurrent = { i, total, title: job.title };
        },
        onDecision: d => {
          const ergebnis = d.status === 'matched' ? 'Match' : d.status === 'uncertain' ? 'Offstack' : 'Brutal';
          const square: GridSquare = {
            id: d.job.id,
            tooltip: `${d.job.title} — ${d.job.company} — ${ergebnis}`,
            state: d.status === 'matched' ? 'matched' : d.status === 'uncertain' ? 'offstack' : 'brutal',
            url: d.job.url,
            preview: { title: d.job.title, company: d.job.company, location: d.job.location, salary: d.job.salary },
          };
          if (d.status === 'matched') filterBatchers.matched.push(square);
          else if (d.status === 'uncertain') filterBatchers.uncertain.push(square);
          else filterBatchers.filtered_out.push(square);
        },
      });
      filterBatchers.matched.flush();
      filterBatchers.uncertain.flush();
      filterBatchers.filtered_out.flush();
      return { result: { matched, offstack, brutal } };
    });
    const snap = filterRun.get();
    desktopNotify('JoBBoT — Filter fertig', snap.status === 'error'
      ? `Fehlgeschlagen: ${snap.error ?? ''}`
      : `${snap.result?.matched ?? 0} Match, ${snap.result?.offstack ?? 0} Offstack, ${snap.result?.brutal ?? 0} Brutal`);
    return true;
  }

  return false;
}
