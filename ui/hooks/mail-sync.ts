import { useRef, useState } from 'react';
import { ramFrage } from './ram-frage.ts';
import type { Job } from '../../scrapers/interface.ts';
import type { CalendarEvent } from '../components/calendar.tsx';
import { HISTORY_START } from '../../lib/calendar.ts';
import type { RepliesFetchResponse } from '../../scripts/routes/gmail.ts';
import type { GmailSyncResult, AmbiguousReplyView } from '../../lib/gmail-sync.ts';
import type { ErrorResponse } from '../../scripts/routes/http.ts';

// patch/setDetailOpen sind Kern-State aus app.tsx (die lokale jobs-Liste bzw. die
// Detailansicht), hier nur geschrieben — dieser Hook besitzt weder die Job-Liste noch
// die Ansicht, nur die Mail-Sync-eigenen Zustände und Aktionen.
export function useMailSync(
  say: (msg: string, kind?: 'ok' | 'err') => void,
  refetchJobs: () => void,
  setCalendarEvents: (events: CalendarEvent[]) => void,
  patch: (id: string, p: { status?: Job['status']; followUps?: Job['followUps']; inseratOffline?: Job['inseratOffline'] }) => void,
  setDetailOpen: (open: boolean) => void,
) {
  const [replyOnly, setReplyOnly] = useState(false);
  const [repliesFetching, setRepliesFetching] = useState(false);
  const [gmailSyncing, setGmailSyncing] = useState(false);
  // Antworten, die zu einer Firma passen, aber nicht eindeutig einem Job — der Nutzer
  // ordnet sie manuell zu (siehe classifyReplies ambiguous). Kommt aus fetchReplies().
  const [ambiguousReplies, setAmbiguousReplies] = useState<AmbiguousReplyView[]>([]);
  // Eigene Auswahl statt selectedJobIds: die hängt am Ordner und wird bei jedem
  // Ordnerwechsel geleert — der Nachfass-Tab ist kein Ordner.
  const [followUpSelection, setFollowUpSelection] = useState<Set<string>>(new Set());
  const [followUpBusy, setFollowUpBusy] = useState(false);
  // Ids mit laufendem Entwurf/Versand. Ref statt State: setState wirkt erst beim
  // nächsten Render, ein schneller Doppelklick liefe sonst durch. sendingIds spiegelt
  // das nur für die UI (Button disabled).
  const inFlight = useRef(new Set<string>());
  const [sendingIds, setSendingIds] = useState<Set<string>>(new Set());
  async function einmalig(id: string, fn: () => Promise<void>) {
    if (inFlight.current.has(id)) return;
    inFlight.current.add(id);
    setSendingIds(new Set(inFlight.current));
    try { await fn(); } finally {
      inFlight.current.delete(id);
      setSendingIds(new Set(inFlight.current));
    }
  }

  async function fetchReplies() {
    setRepliesFetching(true);
    try {
      // Abgelehnt → trotzdem abrufen, nur ohne Antwort-Art (JEV bleibt schlafen).
      const jev = await ramFrage(['filter'], 'Die Antwort-Art (JEV)');
      const res = await fetch(`/api/mail/replies/fetch${jev ? '' : '?jev=0'}`, { method: 'POST' });
      const data = await res.json() as RepliesFetchResponse | ErrorResponse;
      if (!res.ok) { say(`Antworten-Abruf fehlgeschlagen: ${(data as ErrorResponse).error}`, 'err'); return; }
      const ok = data as RepliesFetchResponse;
      const ambiguous = ok.ambiguous ?? [];
      setAmbiguousReplies(ambiguous);
      say(
        `Antworten-Abruf: ${ok.matched} von ${ok.checked} zugeordnet`
        + (ok.absagen ? `, ${ok.absagen} neue Absage(n)` : '')
        + (ok.ohneArt ? `, ${ok.ohneArt} ohne Einstufung (JEV nicht erreichbar?)` : '')
        + (ambiguous.length ? `, ${ambiguous.length} zum manuellen Zuordnen` : ''),
        'ok',
      );
      if (ok.matched > 0 || ok.artGesetzt > 0) refetchJobs();
    } catch (err) {
      say(`Antworten-Abruf fehlgeschlagen: ${err instanceof Error ? err.message : String(err)}`, 'err');
    } finally {
      setRepliesFetching(false);
    }
  }

  // Legt eine mehrdeutige Antwort auf EINEN gewählten Job (setzt dessen replyReceivedAt
  // serverseitig). Danach fällt der Eintrag aus der Liste und die Jobs werden neu geladen,
  // damit der zugeordnete Job nicht mehr als "nachfassen" auftaucht.
  async function assignReply(item: AmbiguousReplyView, jobId: string) {
    const res = await fetch('/api/mail/replies/assign', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jobId, date: item.reply.date }),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => null) as ErrorResponse | null;
      say(body?.error ?? 'Zuordnen fehlgeschlagen', 'err');
      return;
    }
    setAmbiguousReplies(prev => prev.filter(a => a !== item));
    refetchJobs();
    say('Antwort zugeordnet');
  }

  // Trägt sentAt/replyReceivedAt nach, die im Job-JSON fehlen — read-only gegenüber
  // Gmail, füllt nur Lücken (siehe POST /api/gmail-sync). Läuft synchron durch zwei
  // IMAP-Ordner, kann bei großem Postfach also dauern; deshalb der Fetching-Zustand.
  // mitJev false (eigener Knopf): gar keine RAM-Frage, die Antwort-Art bleibt offen.
  async function syncGmail(mitJev = true) {
    setGmailSyncing(true);
    try {
      // Abgelehnt → trotzdem abgleichen, nur ohne Antwort-Art (JEV bleibt schlafen).
      const jev = mitJev && await ramFrage(['filter'], 'Der Gmail-Sync (Antwort-Art per JEV)');
      const res = await fetch(`/api/gmail-sync${jev ? '' : '?jev=0'}`, { method: 'POST' });
      const data = await res.json() as GmailSyncResult | ErrorResponse;
      if (!res.ok) { say(`Gmail-Sync fehlgeschlagen: ${(data as ErrorResponse).error}`, 'err'); return; }
      const ok = data as GmailSyncResult;
      // Jede Stufe einzeln melden (gelesen → markiert → zugeordnet): ein blankes
      // "0 ergänzt" ließe offen, ob das Postfach leer war, das Label fehlt oder die
      // Zuordnung nichts fand — drei völlig verschiedene Ursachen.
      say(
        `Gmail-Sync ab ${ok.seit ?? HISTORY_START}: ${ok.sentGescannt} gesendet gelesen, `
        + (ok.postausgangGesendet ? `${ok.postausgangGesendet} aus dem Postausgang abgeschickt, ` : '')
        + `${ok.markiert} als Bewerbung markiert → ${ok.sentGefuellt} Jobs verknüpft, `
        + `${ok.ohneJob} nur Mail · ${ok.replyGefuellt} Antworten`
        + (ok.absagen ? `, ${ok.absagen} neue Absage(n)` : '')
        + (ok.ohneArt ? `, ${ok.ohneArt} ohne Einstufung${jev ? ' (JEV nicht erreichbar?)' : ' (ohne JEV)'}` : ''),
        'ok'
      );
      if (ok.sentGefuellt > 0 || ok.replyGefuellt > 0 || ok.postausgangGesendet > 0 || ok.artGesetzt > 0) {
        refetchJobs();
        fetch('/api/calendar').then(r => r.json()).then(setCalendarEvents);
      }
    } catch (err) {
      say(`Gmail-Sync fehlgeschlagen: ${err instanceof Error ? err.message : String(err)}`, 'err');
    } finally {
      setGmailSyncing(false);
    }
  }

  // Sammelaktion, ausdrücklich so gewollt: "all masse nicht alles einzeln klicken".
  // Sequentiell statt Promise.all — anders als beim Statuspatch geht hier je Job eine
  // echte IMAP/SMTP-Verbindung raus, die parallel zu Rate-Limits bei Gmail führt.
  async function runFollowUps(via: 'draft' | 'sent') {
    const ids = [...followUpSelection];
    if (ids.length === 0) return;
    setFollowUpBusy(true);
    let ok = 0;
    let offline = 0;
    let letzterFehler = '';
    for (const id of ids) {
      try {
        const res = await fetch(`/api/jobs/${id}/followup`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ via }),
        });
        if (!res.ok) {
          const body = (await res.json()) as ErrorResponse & { offline?: boolean };
          // Inserat offline: kein Nachfass, Job fällt aus der Liste (lib/followup.ts).
          if (body.offline) { patch(id, { inseratOffline: new Date().toISOString() }); offline++; continue; }
          letzterFehler = body.error ?? 'Fehler';
          continue;
        }
        const updated = (await res.json()) as Job;
        patch(id, { followUps: updated.followUps });
        ok++;
      } catch (err) {
        letzterFehler = err instanceof Error ? err.message : String(err);
      }
    }
    setFollowUpBusy(false);
    setFollowUpSelection(new Set());
    const verb = via === 'sent' ? 'gesendet' : 'als Entwurf angelegt';
    const offlineText = offline ? ` · ${offline} Inserat${offline === 1 ? '' : 'e'} offline, übersprungen` : '';
    if (ok + offline === ids.length) say(`${ok} Nachfass ${verb}${offlineText}`);
    else say(`${ok} von ${ids.length} ${verb}${offlineText} — ${letzterFehler}`, 'err');
  }

  // "Entwurf erzeugen" heißt: echten Gmail-Entwurf per IMAP anlegen
  // (POST /api/jobs/:id/draft), nicht bloß den Status umbiegen — sonst würde die UI
  // "postausgang" behaupten, ohne dass in Gmail je ein Entwurf liegt. Status kommt
  // hier von der Server-Antwort, nicht optimistisch gesetzt.
  const createDraft = (id: string, email: string) => einmalig(id, async () => {
    const res = await fetch(`/api/jobs/${id}/draft`, { method: 'POST' });
    if (res.ok) {
      patch(id, { status: 'postausgang' });
      say(`Entwurf für ${email} erstellt`);
      setDetailOpen(false);
    } else {
      const body = await res.json().catch(() => null) as ErrorResponse | null;
      say(body?.error ?? 'Entwurf fehlgeschlagen', 'err');
    }
  });

  return {
    replyOnly, setReplyOnly, repliesFetching, gmailSyncing,
    followUpSelection, setFollowUpSelection, followUpBusy,
    ambiguousReplies, assignReply,
    fetchReplies, syncGmail, runFollowUps, createDraft, sendingIds,
  };
}
