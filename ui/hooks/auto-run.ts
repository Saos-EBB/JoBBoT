import { useCallback, useEffect, useRef, useState } from 'react';
import type { AutoModus, AutoStartBody, AutoStatusResponse } from '../../scripts/routes/auto.ts';
import type { MailWahl } from '../../lib/auto-entwurf.ts';
import type { FolderId } from '../../lib/folders.ts';
import { konfliktMeldung } from './run-conflict.ts';
import { ramFrage } from './ram-frage.ts';

// Eingabe neben jedem roten Knopf: positive ganze Zahl oder "x" (= alle); sonst null.
export function parseAnzahl(text: string): number | 'alle' | null {
  const t = text.trim().toLowerCase();
  if (t === 'x') return 'alle';
  return /^[1-9]\d*$/.test(t) ? Number(t) : null;
}

// Der eingebaute rote Knopf (Server: EINGEBAUT in scripts/routes/auto.ts).
export interface Knopf { modus: AutoModus; label: string; vorlauf: boolean; hilfe: string; confirm: (wie: string) => string }
export const KNOEPFE: Knopf[] = [
  {
    modus: 'entwurf', label: 'draftAlleX', vorlauf: false,
    hilfe: 'Ohne Scrape/Filter: neueste X passende IT- und Büro-Jobs laut Auswahl → Anschreiben → Gmail-Entwürfe (nichts wird gesendet)',
    confirm: wie => `Kein Scrape, kein Filter: nimmt aus den vorhandenen passenden IT- und Büro-Jobs (nicht brutal; JEV stuft noch nicht eingestufte ein) die neuesten ${wie}, schreibt Anschreiben und legt Gmail-Entwürfe an. Gesendet wird nichts.`,
  },
];
export const MAIL_SUCHE: Omit<Knopf, 'confirm'> = { modus: 'mailsuche', label: 'mailSucheX', vorlauf: false, hilfe: 'Nur Mailadressen: sucht und prüft für die neuesten X passenden, noch ungeprüften Jobs (kein LLM, keine Briefe)' };
export const MAIL_WAHL: { wert: MailWahl; label: string; hilfe: string }[] = [
  { wert: 'mit', label: 'mit Mail', hilfe: 'Nur Jobs mit brauchbarer Adresse' },
  { wert: 'ohne', label: 'ohne Mail', hilfe: 'Nur Jobs ohne brauchbare Adresse: nur der Brief, kein Entwurf, kein Versand' },
  { wert: 'egal', label: 'egal', hilfe: 'Alle Jobs: Entwurf bzw. Versand nur, wo eine Adresse da ist' },
];
const knopfName = (st: AutoStatusResponse, modus: AutoModus) =>
  [...KNOEPFE, MAIL_SUCHE].find(k => k.modus === modus)?.label ?? st.extraModi.find(m => m.modus === modus)?.label ?? modus;
const ohneVorlauf = (st: AutoStatusResponse, modus: AutoModus) =>
  [...KNOEPFE, MAIL_SUCHE].find(k => k.modus === modus)?.vorlauf === false || st.extraModi.find(m => m.modus === modus)?.vorlauf === false;

const wahlText = (mail: MailWahl | undefined) => MAIL_WAHL.find(w => w.wert === mail)?.hilfe ?? MAIL_WAHL[0].hilfe;

function bestaetigung(k: Knopf, anzahl: number | 'alle', mail: MailWahl | undefined): string {
  const wie = anzahl === 'alle' ? 'ALLE' : String(anzahl);
  return `${k.label} starten?\n\n${k.confirm(wie)}\n\nAuswahl: ${wahlText(mail)}`;
}

// Auto-Entwurf (rote Knöpfe, siehe KNOEPFE): eigener Poll statt Teil von useRunStatusPoll — der Lauf
// dauert Minuten und braucht nur Phase + Ergebnis, kein Lade-Grid.
export function useAutoRun(
  say: (msg: string, kind?: 'ok' | 'err') => void,
  refetchJobs: () => void,
  setHighlightFolders: (fn: (prev: Set<FolderId>) => Set<FolderId>) => void,
) {
  const [autoStatus, setAutoStatus] = useState<AutoStatusResponse | null>(null);
  // null = noch kein Poll; beim ersten Poll wird ein schon fertiger Lauf als gesehen
  // markiert, damit ein Seiten-Neuladen nicht das alte Ergebnis erneut meldet.
  const lastSeenRunId = useRef<string | null | undefined>(undefined);

  const poll = useCallback(async () => {
    const st = await (await fetch('/api/auto/status')).json() as AutoStatusResponse;
    if (lastSeenRunId.current === undefined) lastSeenRunId.current = st.status === 'running' ? null : st.runId;
    setAutoStatus(st);
  }, []);

  useEffect(() => { void poll(); }, [poll]);
  useEffect(() => {
    if (autoStatus?.status !== 'running') return;
    const t = setTimeout(() => void poll(), 2000);
    return () => clearTimeout(t);
  }, [autoStatus, poll]);

  useEffect(() => {
    const st = autoStatus;
    if (!st || st.status === 'running' || st.status === 'idle' || st.runId === lastSeenRunId.current) return;
    lastSeenRunId.current = st.runId;
    refetchJobs();
    const name = knopfName(st, st.modus ?? 'entwurf');
    const gesendet = st.weg === 'senden';
    if (st.status === 'error') { say(`${name} fehlgeschlagen: ${st.error}`, 'err'); return; }
    const r = st.result!;
    if (st.modus === 'mailsuche' && r.kandidaten === 0) {
      say(`${name}: nichts zu suchen — alle passenden Jobs sind schon geprüft (neue kommen mit dem nächsten Scrape)`, 'ok');
      return;
    }
    if (st.modus === 'mailsuche') {
      say(`${name}${st.status === 'stopped' ? ' abgebrochen' : ''}: ${r.mitMail} von ${r.kandidaten} Jobs mit Adresse` + (r.fehler.length ? ` — ${r.fehler[0]}` : ''), r.fehler.length ? 'err' : 'ok');
      return;
    }
    const ohneScrape = ohneVorlauf(st, st.modus ?? 'entwurf');
    const bilanz = (ohneScrape ? `${r.kandidaten} Kandidaten` : `${r.neu} neu, ${r.kandidaten} Kandidaten`)
      + `, ${r.mitMail} mit Mail, ${r.generiert} Anschreiben, ${r.entwuerfe} ${gesendet ? 'gesendet' : 'Gmail-Entwürfe'}`;
    const msg = st.status === 'stopped' ? `${name} abgebrochen: ${bilanz}`
      : !ohneScrape && r.neu === 0 && r.kandidaten === 0 ? `${name}: keine neuen Jobs — nichts zu tun`
      : `${name}: ${bilanz}` + (r.fehler.length ? ` — ${r.fehler.length} ${gesendet ? 'Versand' : 'Entwurf/Entwürfe'} fehlgeschlagen` : '');
    say(msg, r.fehler.length ? 'err' : 'ok');
    if (r.entwuerfe > 0) setHighlightFolders(prev => new Set(prev).add(gesendet ? 'log/gesendet' : 'mail/postausgang'));
  }, [autoStatus, refetchJobs, say, setHighlightFolders]);

  async function startAuto(body: AutoStartBody) {
    // Die Mailsuche schreibt und verschickt nichts und weckt kein Modell.
    if (body.modus !== MAIL_SUCHE.modus) {
      const extra = autoStatus?.extraModi.find(m => m.modus === body.modus);
      const knopf = KNOEPFE.find(k => k.modus === body.modus);
      const anzahl = body.anzahl ?? 10;
      const text = extra ? `${extra.confirm}\n\nAnzahl: ${anzahl === 'alle' ? 'ALLE' : anzahl}\nAuswahl: ${wahlText(body.mail)}`
        : bestaetigung(knopf ?? KNOEPFE[0], anzahl, body.mail);
      if (!window.confirm(text)) return;
      // JEV stuft IT/Büro ein, Gemma schreibt die Briefe — beide können aufwachen.
      if (!(await ramFrage(['filter', 'writer'], extra?.label ?? knopf?.label ?? 'Der Auto-Lauf'))) return;
    }
    const res = await fetch('/api/auto', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (res.status === 409) say(await konfliktMeldung(res, 'auto'), 'err');
    await poll();
  }

  // Abbruch lebt serverseitig (scripts/routes/auto.ts); Ergebnis-Toast kommt über den Poll.
  async function stopAuto() {
    const res = await fetch('/api/auto/stop', { method: 'POST' });
    if (res.status === 409) say('Kein Auto-Entwurf aktiv', 'err');
    await poll();
  }

  return { autoStatus, startAuto, stopAuto };
}
