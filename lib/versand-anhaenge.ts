import { anschreibenHtml, pdfPfad, renderPdf } from './anschreiben-pdf.ts';
import { createHash } from 'node:crypto';
import { access } from 'node:fs/promises';
import { join } from 'node:path';
import { dateiname, fassungFuerJob, lebenslaufHtml, lebenslaufPfad, mitTechInfos, techInfosHtml, LEBENSLAUF_DIR, type JobFassung, type Lebenslauf } from './lebenslauf.ts';
import { lebenslaufInFassung, loadFassungen, pruefeFassungen, werteFassung, type CvFassungName } from './cv-fassung.ts';
import type { Anhang } from './attachment.ts';
import type { ProfileData } from './profile.ts';
import type { Job } from '../scrapers/interface.ts';
import { config } from '../config.ts';
import { texteFuer } from './sprache.ts';

export type AnhangArt = 'anschreiben' | 'lebenslauf' | 'tech';

// Feste Lebenslauf-Fassung für diesen Job (lib/cv-fassung.ts): job.cvFassung, sonst per
// Regex gewählt; englische Briefe die englischen Fassungen (cv ist dann schon
// lebenslauf.en.json). null = alter Weg (Fassung pro Job): Fassungen, die nicht zum
// Lebenslauf passen.
function festeFassung(job: Job, cv: Lebenslauf): { name: string; fassung: JobFassung } | null {
  const sprache = job.sprache === 'en' ? 'en' : 'de';
  let fassungen;
  try { fassungen = loadFassungen(undefined, sprache); } catch { return null; }
  const fehler = pruefeFassungen(cv, fassungen);
  if (fehler.length) {
    console.warn(`[lebenslauf] Fassungen passen nicht zum Lebenslauf, nehme die Fassung pro Job: ${fehler[0]}`);
    return null;
  }
  const name: CvFassungName = job.cvFassung ?? werteFassung(job).fassung;
  return { name: sprache === 'en' ? `en-${name}` : name, fassung: lebenslaufInFassung(cv, fassungen[name]) };
}

const gibtEs = (path: string) => access(path).then(() => true, () => false);

// Welche Anhänge dieser Job bekommt — Tech-Infos nur bei IT-Jobs mit Stack-Treffern.
export function anhangArten(job: Job, cv: Lebenslauf): AnhangArt[] {
  return mitTechInfos(fassungFuerJob(cv, job), job) ? ['anschreiben', 'lebenslauf', 'tech'] : ['anschreiben', 'lebenslauf'];
}

// Ein einzelner Anhang, frisch gebaut. Einzeln, damit das Formular-Panel (lib/formular.ts)
// nur das PDF rendert, das gerade gebraucht wird; null = Tech-Infos ohne Treffer.
export async function baueAnhang(
  art: AnhangArt,
  job: Job,
  profile: ProfileData,
  brief: string,
  cv: Lebenslauf,
  render: (html: string, path: string) => Promise<void> = renderPdf,
): Promise<Anhang | null> {
  const f = fassungFuerJob(cv, job);
  // Englische Briefe: englische Vorlagen und Dateinamen; der cv kommt schon in der
  // passenden Fassung (lib/versand.ts lädt lebenslauf.en.json).
  const t = texteFuer(job);
  if (art === 'anschreiben') {
    const path = pdfPfad(job);
    await render(anschreibenHtml(job, brief, profile, { datum: new Date(), email: config.gmailUser }), path);
    return { filename: dateiname('Anschreiben', cv.name, t), path };
  }
  if (art === 'lebenslauf') {
    // Feste Fassung: ein PDF pro Fassung und Inhalt, nicht pro Job. Der Hash im Namen
    // sorgt dafür, dass ein geänderter Lebenslauf ein neues PDF bekommt.
    const fest = festeFassung(job, cv);
    if (fest) {
      const html = lebenslaufHtml(fest.fassung, t);
      const path = join(LEBENSLAUF_DIR, `fassung-${fest.name}-${createHash('sha256').update(html).digest('hex').slice(0, 8)}.pdf`);
      if (!(await gibtEs(path))) await render(html, path);
      return { filename: dateiname('Lebenslauf', cv.name, t), path };
    }
    const path = lebenslaufPfad(job, 'cv');
    await render(lebenslaufHtml(f, t), path);
    return { filename: dateiname('Lebenslauf', cv.name, t), path };
  }
  if (!mitTechInfos(f, job)) return null;
  const links = Object.values(profile.links ?? {}).filter((l): l is string => !!l && !l.startsWith('TODO'));
  const path = lebenslaufPfad(job, 'tech');
  await render(techInfosHtml(f, links, t)!, path);
  return { filename: dateiname('Tech-Infos', cv.name, t), path };
}

// Die Anhänge einer Bewerbung: Anschreiben (Motivation) als PDF, Lebenslauf in der
// festen Fassung für diesen Job (einmal gebaut, danach wiederverwendet), bei IT-Jobs mit Stack-Treffern die
// Tech-Infos. Der Mail-Text selbst ist nur noch der Einstieg (mail/gmail.ts composeEmail).
// Schlägt ein PDF fehl, schlägt der Versand fehl — lieber keine Mail als eine ohne
// Anschreiben, denn der Brief steht nicht mehr vollständig im Mail-Text.
export async function bewerbungsAnhaenge(
  job: Job,
  profile: ProfileData,
  brief: string,
  cv: Lebenslauf,
  render: (html: string, path: string) => Promise<void> = renderPdf,
): Promise<Anhang[]> {
  const anhaenge: Anhang[] = [];
  for (const art of anhangArten(job, cv)) {
    const a = await baueAnhang(art, job, profile, brief, cv, render);
    if (a) anhaenge.push(a);
  }
  return anhaenge;
}
