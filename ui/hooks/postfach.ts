import { useEffect, useRef, useState } from 'react';
import type { PostfachResponse, PostfachTextResponse, PostfachAntwortResponse, PostfachVorschlagResponse } from '../../scripts/routes/postfach.ts';
import { PLATZHALTER, type PostfachEintrag, type Kategorie, type Zaehlung } from '../../lib/postfach.ts';
import { ramFrage } from './ram-frage.ts';
import type { ErrorResponse } from '../../scripts/routes/http.ts';

// Zustand der Postfach-Ansicht (scripts/routes/postfach.ts). Lädt beim Öffnen der Ansicht,
// danach nur auf Knopfdruck — jedes Laden ist ein IMAP-Login.
export function usePostfach(say: (msg: string, kind?: 'ok' | 'err') => void) {
  const [eintraege, setEintraege] = useState<PostfachEintrag[] | null>(null);
  const [zaehlung, setZaehlung] = useState<Zaehlung | null>(null);
  const [tage, setTage] = useState(30);
  const [laedt, setLaedt] = useState(false);
  const [kategorie, setKategorie] = useState<Kategorie | 'alle'>('alle');
  const [gewaehlt, setGewaehlt] = useState<string | null>(null);
  const [uid, setUid] = useState<number | null>(null);
  // Die gerade offene Mail, für Antworten, die erst nach einem Wechsel zurückkommen.
  const offeneUid = useRef<number | null>(null);
  offeneUid.current = uid;
  const [text, setText] = useState<string | null>(null);
  const [textLaedt, setTextLaedt] = useState(false);
  const [antwort, setAntwort] = useState('');
  const [zitieren, setZitieren] = useState(true);
  const [sendet, setSendet] = useState(false);
  const [schreibt, setSchreibt] = useState(false);

  async function laden(t = tage) {
    setLaedt(true);
    try {
      const r = await fetch(`/api/postfach?tage=${t}`);
      const data = await r.json() as PostfachResponse | ErrorResponse;
      if ('error' in data) throw new Error(data.error);
      setEintraege(data.eintraege);
      setZaehlung(data.zaehlung);
    } catch (err) {
      say(`Postfach: ${err instanceof Error ? err.message : String(err)}`, 'err');
    } finally {
      setLaedt(false);
    }
  }

  useEffect(() => { laden(); }, []);

  // Gesendete Bewerbung: nur auswählen, Text gibt es dazu nicht aus dem INBOX.
  function waehleGesendet(key: string) {
    setGewaehlt(key);
    setUid(null);
    setText(null);
    setAntwort('');
  }

  async function oeffne(neu: number) {
    setGewaehlt(`a${neu}`);
    setUid(neu);
    // Geöffnet = in der Ansicht gelesen. In Gmail markiert der Server nur Absagen.
    setEintraege(es => es?.map(e => (e.typ === 'antwort' && e.uid === neu ? { ...e, gelesen: true } : e)) ?? null);
    setText(null);
    setAntwort('');
    setTextLaedt(true);
    try {
      const data = await (await fetch(`/api/postfach/text?uid=${neu}`)).json() as PostfachTextResponse | ErrorResponse;
      if ('error' in data) throw new Error(data.error);
      setText(data.text ?? '');
    } catch (err) {
      say(`Mailtext: ${err instanceof Error ? err.message : String(err)}`, 'err');
    } finally {
      setTextLaedt(false);
    }
  }

  // Antwort-Vorschlag für eine positive Rückmeldung: Gemma schreibt den Entwurf ins
  // Antwortfeld, gesendet wird erst über antworten(). Ein vorhandener Text wird nur nach
  // Nachfrage überschrieben.
  async function vorschlagen() {
    const mail = eintraege?.find(e => e.typ === 'antwort' && e.uid === uid);
    if (mail?.typ !== 'antwort' || schreibt) return;
    if (antwort.trim() && !window.confirm('Antwortfeld ist nicht leer — durch den Vorschlag ersetzen?')) return;
    if (!(await ramFrage(['writer'], 'Antwort-Vorschlag'))) return;
    setSchreibt(true);
    try {
      const r = await fetch('/api/postfach/antwort-vorschlag', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uid: mail.uid, jobId: mail.jobId }),
      });
      const data = await r.json() as PostfachVorschlagResponse | ErrorResponse;
      if ('error' in data) throw new Error(data.error);
      // Nur übernehmen, wenn noch dieselbe Mail offen ist.
      if (offeneUid.current === mail.uid) setAntwort(data.text);
      say(PLATZHALTER.test(data.text) ? 'Vorschlag da — Platzhalter in [ ] noch ausfüllen' : 'Vorschlag da — bitte prüfen', 'ok');
    } catch (err) {
      say(`Vorschlag: ${err instanceof Error ? err.message : String(err)}`, 'err');
    } finally {
      setSchreibt(false);
    }
  }

  async function antworten(weg: 'senden' | 'entwurf') {
    const mail = eintraege?.find(e => e.typ === 'antwort' && e.uid === uid);
    if (mail?.typ !== 'antwort') return;
    if (!antwort.trim() || sendet) return;
    if (PLATZHALTER.test(antwort)) { say('Erst die Platzhalter in [ ] ausfüllen (Termin, Telefon)', 'err'); return; }
    if (weg === 'senden' && !window.confirm(`Antwort jetzt an ${mail.antwortAn ?? mail.von.adresse} senden?`)) return;
    setSendet(true);
    try {
      const r = await fetch('/api/postfach/antwort', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uid: mail.uid, text: antwort, zitieren, weg }),
      });
      const data = await r.json() as PostfachAntwortResponse | ErrorResponse;
      if ('error' in data) throw new Error(data.error);
      say(weg === 'senden' ? `Gesendet an ${data.an}` : `Entwurf an ${data.an} in Gmail abgelegt`, 'ok');
      setAntwort('');
      if (data.markiert) setEintraege(es => es?.map(e => (e.typ === 'antwort' && e.uid === mail.uid ? { ...e, gelesen: true, beantwortet: true } : e)) ?? null);
    } catch (err) {
      say(`Antwort: ${err instanceof Error ? err.message : String(err)}`, 'err');
    } finally {
      setSendet(false);
    }
  }

  return {
    eintraege, zaehlung, tage, setTage, laedt, laden,
    kategorie, setKategorie, gewaehlt, waehleGesendet, uid, oeffne, text, textLaedt,
    antwort, setAntwort, zitieren, setZitieren, sendet, antworten, schreibt, vorschlagen,
  };
}
