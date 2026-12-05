import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { kleinNachAnrede } from '../mail/gmail.ts';
import { slugify } from './slugify.ts';
import type { ProfileData } from './profile.ts';
import type { Job } from '../scrapers/interface.ts';
import { texteFuer } from './sprache.ts';

// Anschreiben als PDF, Vorlage "klassisch": Briefaufbau nach DIN 5008 (Absender oben,
// Empfänger, Datum rechts, fetter Betreff, Anrede, Text, Gruß), A4, Chromium druckt.
// Der Text ist das vorhandene Anschreiben — hier wird nichts neu geschrieben.

export const PDF_DIR = 'data/anschreiben/pdf';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function pdfPfad(job: Pick<Job, 'id' | 'title' | 'company'>, dir = PDF_DIR): string {
  return join(dir, `${slugify(`${job.title} ${job.company}`).slice(0, 80)}_${job.id.slice(0, 8)}.pdf`);
}

// Sprache aus job.sprache (lib/sprache.ts): Datum, Betreff, Anrede und Gruß.
export function anschreibenHtml(job: Pick<Job, 'title' | 'company' | 'location' | 'sprache'>, brief: string, profile: ProfileData, opts: { datum: Date; email?: string }): string {
  const t = texteFuer(job);
  const datum = opts.datum.toLocaleDateString(t.locale, { day: 'numeric', month: 'long', year: 'numeric' });
  // Alle Links aus dem Profil (Website(s), GitHub); TODO-Platzhalter bleiben draußen.
  const links = Object.values(profile.links ?? {}).filter((l): l is string => typeof l === 'string' && !!l && !l.startsWith('TODO'));
  const absender = [profile.name, profile.job_title, opts.email, ...links].filter(Boolean).map(z => esc(String(z)));
  const absaetze = kleinNachAnrede(brief.trim(), job.sprache).split(/\n\s*\n/).map(a => `<p>${esc(a).replace(/\n/g, '<br>')}</p>`).join('');
  return `<!doctype html><html lang="${job.sprache ?? 'de'}"><head><meta charset="utf-8"><style>
@page { size: A4; margin: 0; }
body { margin: 0; font-family: 'Liberation Serif', 'Times New Roman', serif; font-size: 11.5pt; line-height: 1.45; color: #111; }
.seite { padding: 20mm 22mm 20mm 25mm; }
.absender { font-size: 9.5pt; color: #333; border-bottom: 0.4pt solid #999; padding-bottom: 3mm; }
.absender b { font-size: 13pt; color: #111; }
.empfaenger { margin-top: 18mm; min-height: 27mm; }
.datum { text-align: right; margin-top: 6mm; }
.betreff { font-weight: bold; margin-top: 10mm; }
.text { margin-top: 8mm; }
p { margin: 0 0 3.5mm; text-align: justify; hyphens: auto; }
.gruss { margin-top: 8mm; }
</style></head><body><div class="seite">
<div class="absender"><b>${absender[0] ?? ''}</b><br>${absender.slice(1).join(' · ')}</div>
<div class="empfaenger">${esc(job.company)}${job.location ? `<br>${esc(job.location)}` : ''}</div>
<div class="datum">${esc(datum)}</div>
<div class="betreff">${esc(t.bewerbungAls(job.title))}</div>
<div class="text"><p>${t.anrede}</p>${absaetze}</div>
<div class="gruss">${t.gruss}<br><br>${absender[0] ?? ''}</div>
</div></body></html>`;
}

export async function renderPdf(html: string, path: string): Promise<void> {
  await mkdir(join(path, '..'), { recursive: true });
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: 'load' });
    await page.pdf({ path, format: 'A4', printBackground: true, preferCSSPageSize: true });
  } finally {
    await browser.close();
  }
}
