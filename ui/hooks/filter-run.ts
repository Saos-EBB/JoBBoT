import { useEffect, useRef, useState } from 'react';
import { useGridStream, type LoadGridSection } from '../components/grid.tsx';
import type { FilterRunStatus } from './run-status-poll.ts';
import type { FilterMode } from '../../lib/settings.ts';
import type { SettingsResponse } from '../../scripts/routes/filter.ts';
import { konfliktMeldung } from './run-conflict.ts';
import { ramFrage } from './ram-frage.ts';
import type { BereichWahl } from '../bereich.ts';

// status/wake kommen aus useRunStatusPoll (gemeinsamer Poll-Tick für alle drei Läufe).
export function useFilterRun(
  status: FilterRunStatus | null,
  wake: () => void,
  say: (msg: string, kind?: 'ok' | 'err') => void,
  refetchJobs: () => void,
) {
  const [filterMode, setFilterMode] = useState<FilterMode>('regex');
  const [filterScope, setFilterScope] = useState<'new' | 'all'>('new');
  const [filterBereich, setFilterBereich] = useState<BereichWahl>('alle');
  const [filterStarting, setFilterStarting] = useState(false);
  const [filterSections, setFilterSections] = useState<LoadGridSection[]>([]);
  // Verhindert Toast/Refetch-Spam: der Server hält 'done' so lange, bis der nächste
  // Lauf startet — ohne diesen Merker würde jeder Poll-Tick (alle 1.5s) erneut feiern.
  const lastSeenRunId = useRef<string | null>(null);

  useEffect(() => {
    fetch('/api/settings').then(r => r.json()).then((s: SettingsResponse) => setFilterMode(s.filterMode));
  }, []);

  // SSE fürs Lade-Grid — ein Event pro fertigem 10er-Batch je Ergebnis-Kategorie
  // (Match/Offstack/Brutal, siehe scripts/routes/filter.ts).
  useGridStream('/api/filter/stream', setFilterSections);

  useEffect(() => {
    if (!status) return;
    if ((status.status === 'done' || status.status === 'error') && status.runId && status.runId !== lastSeenRunId.current) {
      lastSeenRunId.current = status.runId;
      refetchJobs();
      const msg = status.status === 'error'
        ? `Filter fehlgeschlagen: ${status.error}`
        : `Filter: ${status.result?.matched ?? 0} Match, ${status.result?.offstack ?? 0} Offstack, ${status.result?.brutal ?? 0} Brutal`;
      say(msg, status.status === 'error' ? 'err' : 'ok');
    }
  }, [status, refetchJobs, say]);

  // einstufungOffen: Jobs im gewählten Bereich, die JEV erst als IT/Büro einstufen muss —
  // dann weckt auch der Regex-Filter das JEV-Modell.
  async function runFilterNow(einstufungOffen = 0) {
    if ((filterMode === 'nimble' || einstufungOffen > 0)
      && !(await ramFrage(['filter'], filterMode === 'nimble' ? 'Der JEV-Filter' : 'Die JEV-Einstufung (IT oder Büro?)'))) return;
    setFilterStarting(true);
    setFilterSections([]);
    try {
      const res = await fetch('/api/filter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: filterMode, scope: filterScope, bereich: filterBereich }),
      });
      if (res.status === 409) say(await konfliktMeldung(res, 'filter'), 'err');
      wake();
    } finally {
      setFilterStarting(false);
    }
  }

  return {
    filterMode, setFilterMode, filterScope, setFilterScope, filterBereich, setFilterBereich,
    filterStarting, filterSections, setFilterSections, runFilterNow,
  };
}
