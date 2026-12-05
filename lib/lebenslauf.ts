import { join } from 'node:path';
import { config } from '../config.ts';
import { loadJsonConfig } from './load-json-config.ts';
import { slugify } from './slugify.ts';
import { kommtVor, treffer, trefferZuerst } from './stack-treffer.ts';
import type { Job, Sprache } from '../scrapers/interface.ts';
import { TEXTE, type Texte } from './sprache.ts';

// Lebenslauf als Daten (config/lebenslauf.json) statt als fertiges HTML: so kann jeder
// Job seine eigene Fassung bekommen. Pro Job wird nur umsortiert und ausgewählt, nie
// etwas dazugeschrieben — jeder Satz im PDF steht wörtlich in der JSON-Datei.
//
// Layout bewusst schlicht und einspaltig: Bewerber-Software liest das PDF als Text.
// Die alte Fassung mit Seitenleiste, Monogramm und gesperrten Überschriften kam bei
// pdftotext als "KS" vor dem Namen und "K O N TA K T" heraus.

export interface Eintrag { titel: string; zeit?: string; ort?: string; punkte?: string[] }
export interface Projekt { name: string; untertitel?: string; kontext?: string; punkte: string[]; tech: string[] }

export interface Lebenslauf {
  name: string;
  titel: string;
  kurzprofil: string;
  kontakt: Record<string, string>;
  kenntnisse: Record<string, string[]>;
  projekte: Projekt[];
  berufserfahrung: Eintrag[];
  ausbildung: Eintrag[];
  sprachkenntnisse: string[];
  zertifikate: string[];
}

export const LEBENSLAUF_DIR = 'data/lebenslauf';

// Englische Inserate (job.sprache 'en') bekommen config/lebenslauf.en.json — dieselben
// Fakten, übersetzt. Fehlt die Datei, bleibt es beim deutschen Lebenslauf (mit Warnung),
// statt die Bewerbung ganz ohne CV zu lassen.
export function loadLebenslauf(configDir: string = config.configDir, sprache: Sprache = 'de'): Lebenslauf {
  const opts = { onMissing: (path: string) => `${path} fehlt oder ist kein gültiges JSON`, wrapParseErrors: true };
  if (sprache === 'en') {
    try {
      return loadJsonConfig<Lebenslauf>(configDir, 'lebenslauf.en.json', opts);
    } catch (err) {
      console.warn(`[lebenslauf] englische Fassung nicht lesbar, nehme die deutsche: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return loadJsonConfig<Lebenslauf>(configDir, 'lebenslauf.json', opts);
}

export function lebenslaufPfad(job: Pick<Job, 'id' | 'title' | 'company'>, art: 'cv' | 'tech', dir = LEBENSLAUF_DIR): string {
  return join(dir, `${art}_${slugify(`${job.title} ${job.company}`).slice(0, 70)}_${job.id.slice(0, 8)}.pdf`);
}

// Alle Tech-/Skill-Begriffe des Lebenslaufs, außer "Persönlich"/"Personal" (keine Stack-Wörter).
const PERSOENLICH = new Set(['Persönlich', 'Personal']);
export function alleBegriffe(cv: Lebenslauf): string[] {
  const kenntnisse = Object.entries(cv.kenntnisse).filter(([g]) => !PERSOENLICH.has(g)).flatMap(([, l]) => l);
  return [...new Set([...kenntnisse, ...cv.projekte.flatMap(p => p.tech)])];
}

// Ein Projekt gilt erst ab zwei Stack-Treffern als passend: ein einzelnes Wort ("Java"
// in einer Sysadmin-Stelle) schob sonst die Java-Grundlagen vor das Hauptprojekt.
export const MIN_PROJEKT_TREFFER = 2;

export function projektTreffer(p: Projekt, hits: readonly string[]): number {
  const n = p.tech.filter(t => hits.includes(t)).length;
  return n >= MIN_PROJEKT_TREFFER ? n : 0;
}

export interface JobFassung {
  cv: Lebenslauf;
  // Begriffe aus dem Lebenslauf, die im Inserat stehen (Reihenfolge wie im Lebenslauf).
  treffer: string[];
  bewerbungAls?: string;
  bueroZuerst: boolean;
}

// Die Fassung für einen Job: Kenntnisse je Gruppe und Projekte nach Treffern im Inserat
// sortiert, Jobtitel als eigene Zeile unter dem Kopf (exakter Wortlaut aus dem Inserat).
// Büro-Jobs bekommen die Berufserfahrung vor die Projekte.
export function fassungFuerJob(cv: Lebenslauf, job: Pick<Job, 'title' | 'description' | 'bereich'>): JobFassung {
  const text = `${job.title} ${job.description}`;
  const hits = treffer(alleBegriffe(cv), text);
  const istTreffer = (b: string) => hits.includes(b);
  const kenntnisse = Object.fromEntries(
    Object.entries(cv.kenntnisse).map(([g, l]) => [g, trefferZuerst(l, b => (istTreffer(b) ? 1 : 0))]),
  );
  const projekte = trefferZuerst(cv.projekte, p => projektTreffer(p, hits));
  return {
    cv: { ...cv, kenntnisse, projekte },
    treffer: hits,
    bewerbungAls: job.title,
    bueroZuerst: job.bereich === 'buero',
  };
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const LINK_FELDER = new Set(['Website', 'GitHub']);

function eintragHtml(e: Eintrag): string {
  const kopf = `<div class="kopf"><b>${esc(e.titel)}</b>${e.zeit ? `<span>${esc(e.zeit)}</span>` : ''}</div>`;
  const ort = e.ort ? `<div class="ort">${esc(e.ort)}</div>` : '';
  const punkte = e.punkte?.length ? `<ul>${e.punkte.map(p => `<li>${esc(p)}</li>`).join('')}</ul>` : '';
  return `<div class="eintrag">${kopf}${ort}${punkte}</div>`;
}

function projektHtml(p: Projekt, t: Texte = TEXTE.de): string {
  const titel = p.untertitel ? `${p.name} – ${p.untertitel}` : p.name;
  return eintragHtml({ titel, ort: p.kontext, punkte: p.punkte })
    .replace(/<\/div>$/, `<div class="tech">${t.cv.technologien}: ${esc(p.tech.join(', '))}</div></div>`);
}

const STIL = `@page { size: A4; margin: 13mm 16mm; }
body { margin: 0; font-family: 'Liberation Sans', Arial, sans-serif; font-size: 9.5pt; line-height: 1.33; color: #111; }
h1 { font-size: 20pt; margin: 0; }
.titel { font-size: 11pt; font-weight: bold; margin-top: 1mm; }
.kontakt { margin-top: 2mm; font-size: 9.5pt; }
h2 { font-size: 11pt; margin: 3.5mm 0 1.2mm; padding-bottom: 0.8mm; border-bottom: 0.6pt solid #888; break-after: avoid; }
p { margin: 0 0 1.5mm; }
ul { margin: 0.8mm 0 0; padding-left: 5mm; }
li { margin-bottom: 0.5mm; }
.eintrag { margin-bottom: 2.2mm; break-inside: avoid; }
.kopf { display: flex; justify-content: space-between; gap: 4mm; }
.kopf span, .ort, .tech { color: #333; font-size: 9pt; }
a { color: inherit; text-decoration: none; }`;

function kontaktHtml(k: Record<string, string>): string {
  return Object.entries(k)
    .map(([feld, wert]) => `${esc(feld)}: ${LINK_FELDER.has(feld) ? `<a href="https://${esc(wert)}">${esc(wert)}</a>` : esc(wert)}`)
    .join(' · ');
}

export function lebenslaufHtml(f: JobFassung | Lebenslauf, t: Texte = TEXTE.de): string {
  const fassung: JobFassung = 'cv' in f ? f : { cv: f, treffer: [], bueroZuerst: false };
  const { cv } = fassung;
  const h = t.cv;
  const kenntnisse = Object.entries(cv.kenntnisse).map(([g, l]) => `<p><b>${esc(g)}:</b> ${esc(l.join(', '))}</p>`).join('');
  const projekte = `<h2>${h.projekte}</h2>${cv.projekte.map(p => projektHtml(p, t)).join('')}`;
  const beruf = `<h2>${h.beruf}</h2>${cv.berufserfahrung.map(eintragHtml).join('')}`;
  return `<!doctype html><html lang="${t === TEXTE.en ? 'en' : 'de'}"><head><meta charset="utf-8"><title>${h.titel} ${esc(cv.name)}</title><style>${STIL}</style></head><body>
<h1>${esc(cv.name)}</h1>
<div class="titel">${esc(cv.titel)}</div>
${fassung.bewerbungAls ? `<div>${esc(t.bewerbungAls(fassung.bewerbungAls))}</div>` : ''}
<div class="kontakt">${kontaktHtml(cv.kontakt)}</div>
<h2>${h.profil}</h2><p>${esc(cv.kurzprofil)}</p>
<h2>${h.kenntnisse}</h2>${kenntnisse}
${fassung.bueroZuerst ? beruf + projekte : projekte + beruf}
<h2>${h.ausbildung}</h2>${cv.ausbildung.map(eintragHtml).join('')}
<h2>${h.sprachen}</h2><ul>${cv.sprachkenntnisse.map(s => `<li>${esc(s)}</li>`).join('')}</ul>
<h2>${h.zertifikate}</h2><ul>${cv.zertifikate.map(z => `<li>${esc(z)}</li>`).join('')}</ul>
</body></html>`;
}

// Tech-Infos (nur IT-Jobs, eine Seite): wo jeder Treffer aus dem Inserat konkret
// eingesetzt wurde, dazu die höchstens zwei passenden Projekte (projektTreffer) im Detail.
// Ohne einen einzigen Treffer gibt es keine Tech-Infos — ein Blatt ohne Bezug zur
// Stelle ist nur eine Datei mehr zum Öffnen.
export function techInfosHtml(f: JobFassung, links: string[] = [], t: Texte = TEXTE.de): string | null {
  const { cv } = f;
  const mitTreffer = cv.projekte.filter(p => projektTreffer(p, f.treffer) > 0);
  if (!mitTreffer.length) return null;
  const wo = f.treffer.map(t => {
    const projekte = cv.projekte.filter(p => p.tech.some(x => x === t) || p.punkte.some(x => kommtVor(t, x))).map(p => p.name);
    return `<li><b>${esc(t)}</b>${projekte.length ? `: ${esc(projekte.join(', '))}` : ''}</li>`;
  }).join('');
  const h = t.cv;
  return `<!doctype html><html lang="${t === TEXTE.en ? 'en' : 'de'}"><head><meta charset="utf-8"><title>${h.techTitel} ${esc(cv.name)}</title><style>${STIL}</style></head><body>
<h1>${h.techTitel}</h1>
<div class="titel">${esc(cv.name)}${f.bewerbungAls ? ` – ${esc(t.bewerbungAls(f.bewerbungAls))}` : ''}</div>
<h2>${h.techGefordert}</h2><ul>${wo}</ul>
<h2>${h.techProjekte}</h2>${mitTreffer.slice(0, 2).map(p => projektHtml(p, t)).join('')}
${links.length ? `<h2>${h.techLinks}</h2><ul>${links.map(l => `<li>${esc(l)}</li>`).join('')}</ul>` : ''}
</body></html>`;
}

// Ob ein Job Tech-Infos bekommt: nur IT (nicht Büro) und nur mit Stack-Treffern.
export function mitTechInfos(f: JobFassung, job: Pick<Job, 'bereich'>): boolean {
  return job.bereich !== 'buero' && techInfosHtml(f) !== null;
}

// Ein Satz für den Mail-Text: welche Treffer aus dem Inserat in welchem Projekt
// eingesetzt wurden — das Projekt mit den meisten Treffern, höchstens drei Begriffe.
// Ohne Treffer kein Satz, statt einen allgemeinen zu erfinden.
export function stackSatz(f: JobFassung, t: Texte = TEXTE.de): string | null {
  const projekt = f.cv.projekte.find(p => projektTreffer(p, f.treffer) > 0);
  if (!projekt) return null;
  const begriffe = projekt.tech.filter(t => f.treffer.includes(t)).slice(0, 3);
  const liste = begriffe.length > 1 ? `${begriffe.slice(0, -1).join(', ')} ${t.und} ${begriffe.at(-1)}` : begriffe[0];
  return t.stackSatz(liste, `${projekt.name}${projekt.untertitel ? ` (${projekt.untertitel.split(',')[0]})` : ''}`);
}

export const dateiname = (art: 'Lebenslauf' | 'Anschreiben' | 'Tech-Infos', name: string, t: Texte = TEXTE.de) =>
  `${t.datei[art]}_${name.trim().replace(/\s+/g, '_')}.pdf`;
