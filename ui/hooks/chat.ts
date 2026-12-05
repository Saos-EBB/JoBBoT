import { useState, useCallback, useEffect } from 'react';
import type { Pending, Step } from '../../lib/chat/agent.ts';
import { ramFrage } from './ram-frage.ts';

// Zustand des Tschobbo-Chats (scripts/routes/chat.ts). Der Verlauf lebt nur hier im
// Browser und in der Protokolldatei des Servers; nach einem Reload beginnt der Chat leer.

export type Vorschlag = Pending & { stand: 'offen' | 'laeuft' | 'ja' | 'nein'; ergebnis?: string; ok?: boolean };

export type ChatEintrag =
  | { von: 'du'; text: string }
  | { von: 'tschobbo'; text: string; steps: Step[]; vorschlaege: Vorschlag[] }
  | { von: 'fehler'; text: string };

// Wo Tschobbo gerade arbeitet: Werkzeug → Stelle in der Seitenleiste (data-tschobbo-ziel).
// ui/tschobbo.js lässt die Stelle leuchten und fliegt hin, wenn Tschobbo an ist.
export const TOOL_ZIEL: Record<string, string> = {
  list_jobs: 'jobs', count_jobs: 'jobs', get_job: 'jobs', set_job: 'jobs',
  calendar_summary: 'kalender', gmail_sync: 'kalender',
  run_status: 'scrape', start_scrape: 'scrape',
  start_filter: 'filter',
  start_anschreiben: 'anschreiben', make_pdf: 'anschreiben',
  get_search_config: 'suche', change_search: 'suche', change_location: 'suche', undo_config: 'suche',
  check_cv: 'anhang',
};

function zeigeArbeit(tools: string[]): void {
  if (typeof window === 'undefined') return; // Hook-Tests laufen unter Node, ohne window
  const ziele = [...new Set(tools.map(t => TOOL_ZIEL[t]).filter(Boolean))];
  ziele.forEach((ziel, i) => setTimeout(() => window.dispatchEvent(new CustomEvent('tschobbo:arbeitet', { detail: { ziel } })), i * 1500));
}

export function useChat(onChanged: () => void) {
  const [eintraege, setEintraege] = useState<ChatEintrag[]>([]);
  const [denkt, setDenkt] = useState(false);

  const send = useCallback(async (text: string) => {
    const t = text.trim();
    if (!t || denkt) return;
    if (!(await ramFrage(['writer'], 'Tschobbo'))) return;
    setEintraege(e => [...e, { von: 'du', text: t }]);
    setDenkt(true);
    try {
      const res = await fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: t }) });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setEintraege(e => [...e, { von: 'fehler', text: body?.error ?? `Fehler ${res.status}` }]);
        return;
      }
      const vorschlaege: Vorschlag[] = (body.pending as Pending[]).map(p => ({ ...p, stand: 'offen' }));
      setEintraege(e => [...e, { von: 'tschobbo', text: body.reply, steps: body.steps, vorschlaege }]);
      zeigeArbeit((body.steps as Step[]).filter(s => s.status === 'ok').map(s => s.tool));
    } catch (err) {
      setEintraege(e => [...e, { von: 'fehler', text: `Server nicht erreichbar: ${err instanceof Error ? err.message : String(err)}` }]);
    } finally {
      setDenkt(false);
    }
  }, [denkt]);

  const setVorschlag = (id: string, patch: Partial<Vorschlag>) =>
    setEintraege(e => e.map(x => (x.von === 'tschobbo' ? { ...x, vorschlaege: x.vorschlaege.map(v => (v.id === id ? { ...v, ...patch } : v)) } : x)));

  const antworte = useCallback(async (id: string, ja: boolean) => {
    const vorschlag = eintraege.flatMap(x => (x.von === 'tschobbo' ? x.vorschlaege : [])).find(v => v.id === id);
    const tool = vorschlag?.tool;
    // Werkzeuge, die JEV wecken (Filter im JEV-Modus, Gmail-Sync): vorher fragen.
    const weckt = tool === 'gmail_sync' || (tool === 'start_filter' && vorschlag?.args.mode === 'nimble');
    if (ja && weckt && !(await ramFrage(['filter'], tool === 'gmail_sync' ? 'Der Gmail-Sync (Antwort-Art per JEV)' : 'Der JEV-Filter'))) return;
    setVorschlag(id, { stand: 'laeuft' });
    if (ja && tool) zeigeArbeit([tool]);
    try {
      const res = await fetch('/api/chat/confirm', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, ja }) });
      const body = await res.json().catch(() => null) as { ok?: boolean; detail?: string; error?: string } | null;
      setVorschlag(id, { stand: ja ? 'ja' : 'nein', ok: res.ok && body?.ok === true, ergebnis: body?.detail ?? body?.error ?? `Fehler ${res.status}` });
      if (ja && res.ok && body?.ok) onChanged();
    } catch (err) {
      setVorschlag(id, { stand: ja ? 'ja' : 'nein', ok: false, ergebnis: err instanceof Error ? err.message : String(err) });
    }
  }, [onChanged, eintraege]);

  const neu = useCallback(async () => {
    await fetch('/api/chat/new', { method: 'POST' }).catch(() => {});
    setEintraege([]);
  }, []);

  return { eintraege, denkt, send, antworte, neu };
}

export interface ChatStatus { modell: 'loaded' | 'loading' | 'unloaded' | 'down'; anderes: string | null; antwortet: boolean; wissenTokens?: number; wissenMax?: number }

// Solange der Chat offen ist: alle 3 s den Modellzustand holen. Vorgeladen wird nur,
// wenn das Modell schon wach ist (hält den Cache warm) — ein schlafendes oder ein aus-
// geschalteter Server weckt erst die erste Frage, nach der RAM-Rückfrage (ram-frage.ts).
export function useChatStatus(offen: boolean): ChatStatus | null {
  const [status, setStatus] = useState<ChatStatus | null>(null);
  useEffect(() => {
    if (!offen) return;
    let aktiv = true;
    const hole = () => fetch('/api/chat/status').then(r => r.json() as Promise<ChatStatus>).then(s => { if (aktiv) setStatus(s); return s; });
    void hole().then(s => {
      if (aktiv && s.modell === 'loaded' && !s.anderes) return fetch('/api/chat/warmup', { method: 'POST' }).then(hole);
    }).catch(() => {});
    const timer = setInterval(hole, 3000);
    return () => { aktiv = false; clearInterval(timer); };
  }, [offen]);
  return status;
}

// Ein Satz für die Zeile unter dem Chat-Kopf; null = alles bereit, nichts anzeigen.
export function statusZeile(s: ChatStatus | null): string | null {
  if (!s) return null;
  if (s.modell === 'down') return 'Der Modell-Server ist aus, er startet mit der ersten Frage (nach Rückfrage wegen RAM).';
  if (s.modell === 'loading') return 'Tschobbo wird wach, das Modell lädt (~30 s).';
  if (s.anderes) return `Gerade ist ${s.anderes.startsWith('nimble') ? 'JEV' : s.anderes} geladen (Filter oder Gmail-Sync). Danach lädt Tschobbo neu (~30 s).`;
  if (s.modell === 'unloaded') return 'Das Modell schläft, die nächste Antwort dauert etwas länger.';
  return null;
}

// Eigene Zeile, unabhängig vom Modellzustand: das Info-Sheet ist zu groß geworden.
export function wissenWarnung(s: ChatStatus | null): string | null {
  if (!s?.wissenTokens || !s.wissenMax || s.wissenTokens <= s.wissenMax) return null;
  return `Das Info-Sheet (config/tschobbo/wissen.md) hat ~${s.wissenTokens} Tokens, mehr als ${s.wissenMax}. Jeder kalte Start dauert dadurch länger; kürz es am besten.`;
}
