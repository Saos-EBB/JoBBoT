import { useEffect, useRef, useState } from 'react';
import type { OfflineCheckStatusResponse } from '../../scripts/routes/offline-check.ts';

// Knopf "Online prüfen" im Ordner Offline (scripts/routes/offline-check.ts). Eigener
// Poll wie der Auto-Lauf: läuft nur, solange der Lauf läuft; beim Laden der App einmal
// nachsehen, damit ein laufender Lauf nach einem Reload weiter angezeigt wird.
export function useOfflineCheck(say: (msg: string, kind?: 'ok' | 'err') => void, refetchJobs: () => void) {
  const [status, setStatus] = useState<OfflineCheckStatusResponse | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  async function tick(meldeEnde: boolean) {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    try {
      const s = await fetch('/api/offline-check/status').then(r => r.json()) as OfflineCheckStatusResponse;
      setStatus(s);
      if (s.status === 'running') { timer.current = setTimeout(() => tick(true), 1500); return; }
      if (!meldeEnde) return;
      if (s.status === 'error') { say(`Online-Prüfung fehlgeschlagen: ${s.error ?? ''}`, 'err'); return; }
      const r = s.result;
      if (r) say(`Online-Prüfung${s.status === 'stopped' ? ' gestoppt' : ''}: ${r.geprueft}/${r.total} geprüft, ${r.offline} offline verschoben, ${r.unbekannt} ohne Aussage`, 'ok');
      if (r?.offline) refetchJobs();
    } catch {
      timer.current = setTimeout(() => tick(meldeEnde), 1500);
    }
  }

  useEffect(() => {
    tick(false);
    return () => { if (timer.current) clearTimeout(timer.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function starte() {
    const res = await fetch('/api/offline-check', { method: 'POST' });
    if (!res.ok) { say('Online-Prüfung läuft schon', 'err'); return; }
    tick(true);
  }

  async function stoppe() {
    await fetch('/api/offline-check/stop', { method: 'POST' });
  }

  return { offlineCheck: status, laeuft: status?.status === 'running', starte, stoppe };
}
