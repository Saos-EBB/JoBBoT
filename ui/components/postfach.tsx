import React from 'react';
import { RotateCw, Send, FileText, ExternalLink, Mail, Sparkles } from 'lucide-react';
import { KATEGORIEN, KATEGORIE_LABEL, eintragKey, proTag, zaehle, type PostfachEintrag, type Kategorie } from '../../lib/postfach.ts';
import { usePostfach } from '../hooks/postfach.ts';

const ART_LABEL: Record<string, string> = {
  absage: 'Absage', zusage: 'Zusage', datenschutz: 'Datenschutz-Zustimmung', plattform: 'Verweis auf Portal', eingang: 'Eingangsbestätigung', antwort: 'Antwort',
};

// Kurzform für die Tageszeile.
const KURZ: Record<Exclude<Kategorie, 'keine'>, string> = {
  positiv: 'Positiv', absage: 'Absage', datenschutz: 'Datenschutz', plattform: 'Portal', sonstige: 'Sonstige',
};

function uhrzeit(iso: string): string {
  return new Date(iso).toLocaleTimeString('de-AT', { hour: '2-digit', minute: '2-digit' });
}

function tagTitel(tag: string): string {
  const d = new Date(`${tag}T12:00:00`);
  const heute = new Date();
  const gestern = new Date(Date.now() - 86_400_000);
  if (d.toDateString() === heute.toDateString()) return 'Heute';
  if (d.toDateString() === gestern.toDateString()) return 'Gestern';
  return d.toLocaleDateString('de-AT', { weekday: 'short', day: 'numeric', month: 'short' });
}

function passtZuReiter(e: PostfachEintrag, k: Kategorie | 'alle'): boolean {
  if (k === 'alle') return true;
  if (k === 'keine') return e.typ === 'gesendet' && e.kategorie === 'keine';
  return e.typ === 'antwort' && e.kategorie === k;
}

// Vollbild-Ansicht "Postfach": nur Jobsuche — gesendete Bewerbungen und die Antworten
// darauf, pro Tag gruppiert. Reiter nach Antwort-Art, gelber Punkt = ungelesene Antwort.
// syncGmail ist derselbe Gmail-Sync wie im Kalender (ui/hooks/mail-sync.ts): er ordnet
// Antworten den Jobs zu und stuft sie ein — danach zeigen Postfach und Kalender dasselbe.
export function PostfachView({ say, onOpenJob, syncGmail, gmailSyncing }: {
  say: (msg: string, kind?: 'ok' | 'err') => void;
  onOpenJob: (id: string) => void;
  syncGmail: (mitJev: boolean) => Promise<void>;
  gmailSyncing: boolean;
}) {
  const p = usePostfach(say);
  const sync = async (mitJev: boolean) => { await syncGmail(mitJev); await p.laden(); };
  const alle = p.eintraege ?? [];
  const z = zaehle(alle);
  const tage = proTag(alle.filter(e => passtZuReiter(e, p.kategorie)));
  const auswahl = alle.find(e => eintragKey(e) === p.gewaehlt) ?? null;
  const mail = auswahl?.typ === 'antwort' ? auswahl : null;
  const gesendet = auswahl?.typ === 'gesendet' ? auswahl : null;
  // Antworten zur gewählten Bewerbung, damit man von dort hinspringen kann.
  const antwortenDazu = gesendet ? alle.filter(e => e.typ === 'antwort' && e.jobId === gesendet.jobId) : [];

  return (
    <section className="pf">
      <header className="dt__head pf__head">
        <div className="pf__reiter">
          <button className={'chip' + (p.kategorie === 'alle' ? ' chip--on' : '')} onClick={() => p.setKategorie('alle')}>
            Alle
            <span className="pf__n">{z.gesendet} gesendet · {z.antworten} Antworten</span>
            {z.neu > 0 && <span className="pf__neu"><span className="pf__punkt" />{z.neu}</span>}
          </button>
          {KATEGORIEN.map(k => (
            <button key={k} className={'chip' + (p.kategorie === k ? ' chip--on' : '')} onClick={() => p.setKategorie(k)}>
              {KATEGORIE_LABEL[k]}
              <span className="pf__n">{z.kategorien[k].gesamt}</span>
              {z.kategorien[k].neu > 0 && <span className="pf__neu"><span className="pf__punkt" />{z.kategorien[k].neu}</span>}
            </button>
          ))}
        </div>
        <div className="pf__steuer">
          <select value={p.tage} onChange={e => { const t = Number(e.target.value); p.setTage(t); p.laden(t); }} aria-label="Zeitraum">
            {[7, 30, 90].map(t => <option key={t} value={t}>letzte {t} Tage</option>)}
          </select>
          <button
            className="btn btn--ghost"
            disabled={gmailSyncing || p.laedt}
            onClick={() => sync(true)}
            title="Gmail-Sync: ordnet Antworten den Jobs zu und lässt JEV sie einstufen (Absage, Zusage …) — für Postfach und Kalender. Ändert in Gmail nichts."
          >
            <Mail /> {gmailSyncing ? 'Synct…' : 'Sync mit JEV'}
          </button>
          <button
            className="btn btn--ghost"
            disabled={gmailSyncing || p.laedt}
            onClick={() => sync(false)}
            title="Wie Sync mit JEV, aber ohne Modell: Antworten werden zugeordnet, ihre Art bleibt offen und wird beim nächsten Sync mit JEV nachgeholt."
          >
            <Mail /> Sync ohne JEV
          </button>
          <button className="btn" onClick={() => p.laden()} disabled={p.laedt}>
            <RotateCw /> {p.laedt ? 'Lädt…' : 'Neu laden'}
          </button>
        </div>
      </header>

      <div className="pf__body">
        <ul className="pf__liste">
          {p.eintraege === null && <li className="pf__leer">{p.laedt ? 'Postfach wird gelesen…' : 'Noch nicht geladen.'}</li>}
          {p.eintraege !== null && tage.length === 0 && <li className="pf__leer">Nichts in diesem Zeitraum.</li>}
          {tage.map(t => (
            <li key={t.tag} className="pf__tag">
              <div className="pf__taghead">
                <span className="pf__tagname">{tagTitel(t.tag)}</span>
                <span className="pf__tagzahl">
                  {[
                    t.gesendet ? `${t.gesendet} gesendet` : null,
                    ...(Object.entries(t.antworten) as [Exclude<Kategorie, 'keine'>, number][]).map(([k, n]) => `${n} ${KURZ[k]}`),
                  ].filter(Boolean).join(' · ')}
                </span>
              </div>
              <ul className="pf__tagliste">
                {t.eintraege.map(e => {
                  const key = eintragKey(e);
                  const neu = e.typ === 'antwort' && !e.gelesen;
                  return (
                    <li key={key}>
                      <button
                        className={'pf__zeile' + (key === p.gewaehlt ? ' pf__zeile--on' : '') + (neu ? ' pf__zeile--neu' : '')}
                        onClick={() => (e.typ === 'antwort' ? p.oeffne(e.uid) : p.waehleGesendet(key))}
                      >
                        <span className="pf__von">
                          {neu && <span className="pf__punkt" title="Neu (ungelesen)" />}
                          <span className={'pf__typ pf__typ--' + e.typ}>{e.typ === 'gesendet' ? '↗' : '↙'}</span>
                          {e.typ === 'gesendet' ? e.firma : (e.firma ?? e.von.name ?? e.von.adresse) || e.von.adresse}
                        </span>
                        <span className="pf__datum">{e.typ === 'antwort' && e.beantwortet ? '↩ ' : ''}{uhrzeit(e.datum)}</span>
                        <span className="pf__betreff">{e.typ === 'gesendet' ? e.jobTitel : e.betreff || '(kein Betreff)'}</span>
                        <span className={'pf__job pf__job--' + e.kategorie}>
                          {e.typ === 'gesendet'
                            ? (e.kategorie === 'keine' ? 'Keine Antwort' : `Antwort: ${ART_LABEL[e.replyKind ?? ''] ?? 'noch nicht eingestuft'}`)
                            : (ART_LABEL[e.replyKind ?? ''] ?? 'noch nicht eingestuft')}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </li>
          ))}
        </ul>

        <div className="pf__detail">
          {gesendet ? (
            <div className="pf__kopf">
              <div className="dt__firma">{gesendet.jobTitel} bei {gesendet.firma}</div>
              <div className="pf__meta">
                {gesendet.via === 'formular' ? 'über Online-Formular' : `an ${gesendet.an ?? '?'}`}
                {' · '}{new Date(gesendet.datum).toLocaleString('de-AT', { dateStyle: 'medium', timeStyle: 'short' })}
              </div>
              <div className="pf__an">
                {gesendet.kategorie === 'keine' ? 'Noch keine Antwort.' : `Antwort: ${ART_LABEL[gesendet.replyKind ?? ''] ?? 'noch nicht eingestuft'}`}
              </div>
              {antwortenDazu.map(a => a.typ === 'antwort' && (
                <button key={a.uid} className="btn btn--ghost pf__jobbtn" onClick={() => p.oeffne(a.uid)}>
                  ↙ {new Date(a.datum).toLocaleDateString('de-AT', { day: 'numeric', month: 'short' })} · {a.betreff || '(kein Betreff)'}
                </button>
              ))}
              <button className="btn btn--ghost pf__jobbtn" onClick={() => onOpenJob(gesendet.jobId)}>
                <ExternalLink /> Job öffnen
              </button>
            </div>
          ) : !mail ? (
            <div className="empty"><div className="empty__h">Eintrag auswählen</div>Links eine Bewerbung oder Antwort anklicken.</div>
          ) : (
            <>
              <div className="pf__kopf">
                <div className="dt__firma">{mail.betreff || '(kein Betreff)'}</div>
                <div className="pf__meta">
                  {mail.von.name ? `${mail.von.name} <${mail.von.adresse}>` : mail.von.adresse}
                  {' · '}{new Date(mail.datum).toLocaleString('de-AT', { dateStyle: 'medium', timeStyle: 'short' })}
                </div>
                {mail.jobId && (
                  <button className="btn btn--ghost pf__jobbtn" onClick={() => onOpenJob(mail.jobId!)}>
                    <ExternalLink /> {mail.jobTitel} bei {mail.firma}{mail.replyKind ? ` · ${ART_LABEL[mail.replyKind]}` : ''}
                  </button>
                )}
              </div>
              <div className="pf__text">{p.textLaedt ? 'Lädt…' : p.text === '' ? '(kein lesbarer Text)' : p.text}</div>

              <div className="pf__antwort">
                <div className="pf__an">Antwort an {mail.antwortAn ?? mail.von.adresse}</div>
                <textarea
                  value={p.antwort}
                  onChange={e => p.setAntwort(e.target.value)}
                  placeholder="Antwort schreiben…"
                  rows={7}
                />
                <div className="pf__aktionen">
                  {mail.kategorie === 'positiv' && (
                    <button
                      className="btn btn--ghost"
                      disabled={p.schreibt || p.sendet || p.textLaedt}
                      onClick={() => p.vorschlagen()}
                      title="Gemma schreibt eine Zusage-Antwort (Kennenlernen, Call, Telefonat) ins Feld. Termine und Telefonnummer, die es nicht kennt, stehen als [Platzhalter] drin — Senden geht erst, wenn sie ausgefüllt sind."
                    >
                      <Sparkles /> {p.schreibt ? 'Schreibt…' : 'Antwort vorschlagen'}
                    </button>
                  )}
                  <label className="pf__zitat">
                    <input type="checkbox" checked={p.zitieren} onChange={e => p.setZitieren(e.target.checked)} /> Original zitieren
                  </label>
                  <button className="btn" disabled={!p.antwort.trim() || p.sendet} onClick={() => p.antworten('entwurf')}>
                    <FileText /> Als Entwurf
                  </button>
                  <button className="btn btn--primary" disabled={!p.antwort.trim() || p.sendet} onClick={() => p.antworten('senden')}>
                    <Send /> {p.sendet ? 'Sendet…' : 'Senden'}
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
