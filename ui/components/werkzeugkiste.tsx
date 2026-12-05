import React from 'react';

// Wartezeit beim Modellwechsel (~30 s): Tschobbo kramt in seiner Werkzeugkiste und holt
// nacheinander Lupe, Brief, Stift und Schraubenschlüssel heraus. Tschobbo selbst sind die
// Schräg-Bilder aus tschobbo-sheet.png (Zeile "quarter"), Kiste und Werkzeuge sind SVG.
// Läuft rein über CSS (.kiste* in ui/styles.ts); bei prefers-reduced-motion steht alles still.

const LILA = '#7A2FC0';
const KONTUR = '#3B1260';

function Lupe() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="10" cy="10" r="6" fill="#E9DDF8" stroke={KONTUR} strokeWidth="2" />
      <path d="M14.5 14.5 21 21" stroke={KONTUR} strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

function Brief() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="3" y="6" width="18" height="13" rx="2" fill="#FFF7E8" stroke={KONTUR} strokeWidth="2" />
      <path d="M3.5 7 12 13.5 20.5 7" fill="none" stroke={KONTUR} strokeWidth="2" strokeLinejoin="round" />
    </svg>
  );
}

function Stift() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 19 6 14 16 4l4 4-10 10z" fill="#F4C04E" stroke={KONTUR} strokeWidth="2" strokeLinejoin="round" />
      <path d="M5 19l1-5 4 4z" fill="#F7E3C2" stroke={KONTUR} strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}

function Schluessel() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M14.5 3.5a5 5 0 0 0-4.8 6.5L3.5 16.2V20.5h4.3l6.2-6.2a5 5 0 0 0 6.5-4.8l-3 1-2.5-2.5 1-3z" fill="#B8C2D6" stroke={KONTUR} strokeWidth="2" strokeLinejoin="round" />
    </svg>
  );
}

export function Werkzeugkiste({ text }: { text: string }) {
  return (
    <div className="kiste" role="status">
      <div className="kiste__buehne" aria-hidden="true">
        <div className="kiste__werkzeuge">
          <span className="kiste__werkzeug kiste__werkzeug--1"><Lupe /></span>
          <span className="kiste__werkzeug kiste__werkzeug--2"><Brief /></span>
          <span className="kiste__werkzeug kiste__werkzeug--3"><Stift /></span>
          <span className="kiste__werkzeug kiste__werkzeug--4"><Schluessel /></span>
        </div>
        <div className="kiste__tschobbo" />
        <svg className="kiste__box" viewBox="0 0 120 56">
          <path d="M8 14 L112 14 L104 54 L16 54 Z" fill={LILA} stroke={KONTUR} strokeWidth="3" strokeLinejoin="round" />
          <path d="M8 14 L112 14" stroke="#B57BEA" strokeWidth="3" strokeLinecap="round" />
          <rect x="48" y="26" width="24" height="9" rx="3" fill={KONTUR} />
          <path d="M8 14 L-2 2 L58 2 L60 14" fill="#5E2296" stroke={KONTUR} strokeWidth="3" strokeLinejoin="round" />
        </svg>
      </div>
      <div className="kiste__text">{text}</div>
    </div>
  );
}
