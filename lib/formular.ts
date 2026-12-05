import { briefEinstieg, kleinNachAnrede } from '../mail/gmail.ts';
import { anhangArten, type AnhangArt } from './versand-anhaenge.ts';
import { profilFuer, type ProfileData } from './profile.ts';
import type { Lebenslauf } from './lebenslauf.ts';
import { texteFuer } from './sprache.ts';
import type { Job } from '../scrapers/interface.ts';

// Alles, was das Formular-Panel (userscript/jobbot-formular.user.js) zum Ausfüllen eines
// Online-Bewerbungsformulars braucht: Kontaktfelder, Anschreiben in zwei Längen und die
// Liste der Anhänge. Nur Lesen — abgeschickt wird im Browser von Hand.

export interface FormularFeld { key: string; label: string; wert: string }

export interface FormularPaket {
  job: Pick<Job, 'id' | 'title' | 'company' | 'url' | 'status' | 'source'>;
  felder: FormularFeld[];
  // voll = ganzer Brief mit Anrede und Gruß (Motivationsfeld), kurz = Einstieg wie in der
  // Mail (kurze Textfelder). null = noch kein Anschreiben.
  anschreiben: { voll: string; kurz: string } | null;
  anhaenge: AnhangArt[];
}

const LINK_LABEL: Record<string, string> = { website: 'Website', projekte: 'Projekte', github: 'GitHub' };
const url = (s: string) => (/^https?:\/\//.test(s) ? s : `https://${s}`);

// "Straße 7, 4100 Ort" → Straße, PLZ, Ort; passt das Muster nicht, bleibt nur die ganze Zeile.
function adressTeile(adresse: string): FormularFeld[] {
  const m = adresse.match(/^(.+?),\s*(\d{4,5})\s+(.+)$/);
  if (!m) return [];
  return [
    { key: 'strasse', label: 'Straße', wert: m[1].trim() },
    { key: 'plz', label: 'PLZ', wert: m[2] },
    { key: 'ort', label: 'Ort', wert: m[3].trim() },
  ];
}

export function formularFelder(job: Job, profile: ProfileData, cv: Lebenslauf | null, email?: string): FormularFeld[] {
  const p = profilFuer(job, profile);
  const k = cv?.kontakt ?? {};
  const name = (cv?.name ?? p.name).trim();
  const teile = name.split(/\s+/);
  const felder: FormularFeld[] = [
    { key: 'vorname', label: 'Vorname', wert: teile.slice(0, -1).join(' ') },
    { key: 'nachname', label: 'Nachname', wert: teile.at(-1) ?? '' },
    { key: 'email', label: 'E-Mail', wert: k['E-Mail'] ?? email ?? '' },
    { key: 'telefon', label: 'Telefon', wert: k['Telefon'] ?? '' },
    ...adressTeile(k['Adresse'] ?? ''),
    { key: 'adresse', label: 'Adresse', wert: k['Adresse'] ?? '' },
    { key: 'geburtsdatum', label: 'Geburtsdatum', wert: k['Geburtsdatum'] ?? '' },
    { key: 'staatsangehoerigkeit', label: 'Staatsangehörigkeit', wert: k['Staatsangehörigkeit'] ?? '' },
    { key: 'berufsbezeichnung', label: 'Berufsbezeichnung', wert: p.job_title },
    { key: 'betreff', label: 'Betreff', wert: texteFuer(job).bewerbungAls(job.title) },
  ];
  for (const [key, link] of Object.entries(p.links ?? {})) {
    if (link && !link.startsWith('TODO')) felder.push({ key, label: LINK_LABEL[key] ?? key, wert: url(link) });
  }
  return felder.filter(f => f.wert);
}

export function formularPaket(job: Job, profile: ProfileData, cv: Lebenslauf | null, brief: string | null, email?: string): FormularPaket {
  const p = profilFuer(job, profile);
  const t = texteFuer(job);
  const text = brief?.trim() ? kleinNachAnrede(brief.trim(), job.sprache) : null;
  return {
    job: { id: job.id, title: job.title, company: job.company, url: job.url, status: job.status, source: job.source },
    felder: formularFelder(job, profile, cv, email),
    anschreiben: text
      ? {
          voll: [t.anrede, '', text, '', t.gruss, p.name].join('\n'),
          kurz: cv ? briefEinstieg(text, job, cv) : text.split(/\n\s*\n/)[0].trim(),
        }
      : null,
    // Ohne Anschreiben gibt es kein Anschreiben-PDF; ohne Lebenslauf-Daten nur den
    // hochgeladenen Lebenslauf (lib/attachment.ts), falls vorhanden — das prüft die Route.
    anhaenge: cv ? anhangArten(job, cv).filter(a => a !== 'anschreiben' || text) : ['lebenslauf'],
  };
}

// Für das Suchfeld im Panel: Titel oder Firma enthalten alle Wörter der Suche.
export function sucheJobs(jobs: Job[], q: string, max = 10): Job[] {
  const woerter = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!woerter.length) return [];
  return jobs
    .filter(j => j.status !== 'geloescht')
    .filter(j => woerter.every(w => `${j.title} ${j.company}`.toLowerCase().includes(w)))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, max);
}
