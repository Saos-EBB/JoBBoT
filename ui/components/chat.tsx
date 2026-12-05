import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Lightbulb, Maximize2, Minimize2, RotateCcw, Send, Wrench, X } from 'lucide-react';
import { useChat, useChatStatus, statusZeile, wissenWarnung, type ChatEintrag, type Vorschlag } from '../hooks/chat.ts';
import { Werkzeugkiste } from './werkzeugkiste.tsx';

// Tschobbo-Chat: Knopf unten rechts, Popup mit Vollbild-Schalter. Antworten zeigen jeden
// Tool-Aufruf; Vorschläge zum Ändern kommen als Karte mit "Ja, mach" / "Nein".

// Knopf "Was soll ich mir merken?": Tschobbo liest das Gespräch und schlägt Notizen fürs
// Info-Sheet vor — jede einzeln als Karte, nichts landet ohne "Ja, mach" in der Datei.
const MERKEN_FRAGE = 'Was solltest du dir aus diesem Gespräch fürs Info-Sheet merken? Höchstens 3 dauerhafte Punkte (Vorlieben, Abläufe, Begriffe), nichts Einmaliges und nichts, was schon im Info-Sheet steht. Ruf für jeden Punkt direkt das Tool merke auf, nicht nur auflisten. Wenn nichts taugt, sag das einfach.';

const KIND_LABEL: Record<Vorschlag['kind'], string> = { lesen: 'lesen', aendern: 'ändert etwas', aussen: 'geht nach außen' };

// Nur das, was Gemma tatsächlich schreibt: Zeilenumbrüche und **fett**.
function Text({ text }: { text: string }) {
  return (
    <>
      {text.split('\n').map((zeile, i) => (
        <p key={i}>{zeile.split(/(\*\*[^*]+\*\*)/).map((teil, j) => (teil.startsWith('**') && teil.endsWith('**') ? <b key={j}>{teil.slice(2, -2)}</b> : teil))}</p>
      ))}
    </>
  );
}

// Liefert ein Werkzeug einen Link auf eine eigene Datei (z. B. das PDF), wird er klickbar.
function eigenerLink(ergebnis: string | undefined): string | null {
  const m = ergebnis?.match(/"link":"(\/api\/[^"]+)"/);
  return m ? m[1] : null;
}

function VorschlagKarte({ v, antworte }: { v: Vorschlag; antworte: (id: string, ja: boolean) => void }) {
  const link = v.stand === 'ja' && v.ok ? eigenerLink(v.ergebnis) : null;
  return (
    <div className={`chat__vorschlag chat__vorschlag--${v.kind}`}>
      <div className="chat__vorschlag-kopf">{KIND_LABEL[v.kind]}</div>
      <div className="chat__vorschlag-text">{v.summary}</div>
      {v.stand === 'offen' && (
        <div className="chat__vorschlag-knoepfe">
          <button className="btn btn--primary" onClick={() => antworte(v.id, true)}>Ja, mach</button>
          <button className="btn" onClick={() => antworte(v.id, false)}>Nein</button>
        </div>
      )}
      {v.stand === 'laeuft' && <div className="chat__vorschlag-ergebnis">läuft…</div>}
      {v.stand === 'nein' && <div className="chat__vorschlag-ergebnis">abgelehnt</div>}
      {v.stand === 'ja' && (link
        ? <div className="chat__vorschlag-ergebnis">erledigt: <a href={link} target="_blank" rel="noreferrer">öffnen</a></div>
        : <div className={`chat__vorschlag-ergebnis${v.ok ? '' : ' chat__vorschlag-ergebnis--err'}`}>{v.ok ? 'erledigt' : 'Fehler'}: {v.ergebnis}</div>)}
    </div>
  );
}

function Eintrag({ e, antworte }: { e: ChatEintrag; antworte: (id: string, ja: boolean) => void }) {
  if (e.von === 'du') return <div className="chat__msg chat__msg--du"><Text text={e.text} /></div>;
  if (e.von === 'fehler') return <div className="chat__msg chat__msg--fehler"><Text text={e.text} /></div>;
  return (
    <div className="chat__msg chat__msg--tschobbo">
      {e.steps.filter(s => s.status !== 'wartet').map((s, i) => (
        <div key={i} className={`chat__step chat__step--${s.status}`} title={s.detail}>
          <Wrench /> {s.tool}{s.status === 'fehler' ? ` — ${s.detail}` : ''}
        </div>
      ))}
      <Text text={e.text} />
      {e.vorschlaege.map(v => <VorschlagKarte key={v.id} v={v} antworte={antworte} />)}
    </div>
  );
}

// Per Portal am <body>: Tschobbo hängt dort mit z-index 40, die App (.jb) ist ein eigener
// Stapelkontext darunter — ohne Portal schwebte Tschobbo über dem Chat.
export function ChatWidget(props: { onChanged: () => void }) {
  return createPortal(<div className="chatroot"><ChatInhalt {...props} /></div>, document.body);
}

function ChatInhalt({ onChanged }: { onChanged: () => void }) {
  const [offen, setOffen] = useState(false);
  const [voll, setVoll] = useState(false);
  const [entwurf, setEntwurf] = useState('');
  const { eintraege, denkt, send, antworte, neu } = useChat(onChanged);
  const liste = useRef<HTMLDivElement>(null);
  const status = useChatStatus(offen);
  const zeile = statusZeile(status);
  const warnung = wissenWarnung(status);
  // Modellwechsel (Gemma lädt, oder JEV belegt gerade den Server): Werkzeugkiste statt Textzeile.
  const wechsel = !!status && (status.modell === 'loading' || !!status.anderes);

  useEffect(() => { liste.current?.scrollTo({ top: liste.current.scrollHeight }); }, [eintraege, denkt]);

  const abschicken = () => {
    if (!entwurf.trim() || denkt) return;
    void send(entwurf);
    setEntwurf('');
  };

  if (!offen) {
    return (
      <button className="chatfab" onClick={() => setOffen(true)} aria-label="Chat mit Tschobbo öffnen">
        <img src="/favicon.png" alt="" /> Tschobbo
      </button>
    );
  }

  return (
    <div className={`chat${voll ? ' chat--voll' : ''}`} role="dialog" aria-label="Chat mit Tschobbo">
      <header className="chat__kopf">
        <img src="/favicon.png" alt="" />
        <span className="chat__name">Tschobbo</span>
        <button className="chat__icon" onClick={() => void send(MERKEN_FRAGE)} disabled={denkt || !eintraege.some(e => e.von === 'du')} title="Was soll ich mir merken?"><Lightbulb /></button>
        <button className="chat__icon" onClick={() => void neu()} title="Neues Gespräch"><RotateCcw /></button>
        <button className="chat__icon" onClick={() => setVoll(v => !v)} title={voll ? 'Verkleinern' : 'Vollbild'}>{voll ? <Minimize2 /> : <Maximize2 />}</button>
        <button className="chat__icon" onClick={() => setOffen(false)} title="Schließen"><X /></button>
      </header>
      {zeile && (wechsel ? <Werkzeugkiste text={zeile} /> : <div className="chat__status">{zeile}</div>)}
      {warnung && <div className="chat__status">{warnung}</div>}
      <div className="chat__liste" ref={liste}>
        <div className="chat__msg chat__msg--tschobbo">
          <p>Hi, ich bin Tschobbo. Ich schau für dich in deine Jobs, zähle Absagen, zeig dir Details und starte Läufe, wenn du mich lässt.</p>
          <p className="chat__leise">Ich bin kein Alleskönner, nur ein kleiner Helfer. Was etwas ändert, fragt dich vorher.</p>
        </div>
        {eintraege.map((e, i) => <Eintrag key={i} e={e} antworte={antworte} />)}
        {denkt && (
          <div className="chat__msg chat__msg--tschobbo chat__denkt">
            Tschobbo denkt nach…
          </div>
        )}
      </div>
      <footer className="chat__fuss">
        <textarea
          value={entwurf}
          onChange={e => setEntwurf(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); abschicken(); } }}
          placeholder="Frag mich was, z. B. „wie viele Absagen im Oktober?“"
          rows={2}
          aria-label="Nachricht an Tschobbo"
        />
        <button className="chat__send" onClick={abschicken} disabled={denkt || !entwurf.trim()} aria-label="Senden"><Send /></button>
      </footer>
    </div>
  );
}
