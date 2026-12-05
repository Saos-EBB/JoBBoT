import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { loadLebenslauf, lebenslaufHtml } from '../lib/lebenslauf.ts';
import { TEXTE } from '../lib/sprache.ts';
import { FASSUNGEN, lebenslaufInFassung, loadFassungen, pruefeFassungen } from '../lib/cv-fassung.ts';
import { renderPdf } from '../lib/anschreiben-pdf.ts';
import { config } from '../config.ts';

// Baut den allgemeinen Lebenslauf (ohne Job-Bezug) aus config/lebenslauf.json neu:
// data/attachments/lebenslauf.{html,pdf}. Das PDF ist der Fallback-Anhang, wenn die
// Fassung pro Job nicht gebaut werden kann (lib/versand-anhaenge.ts).
// Dazu die festen Fassungen (config/lebenslauf-fassungen.json, lib/cv-fassung.ts) als
// data/attachments/lebenslauf-<fassung>.pdf, englisch als lebenslauf-en-<fassung>.pdf.
const cv = loadLebenslauf();
const html = lebenslaufHtml(cv);
await writeFile(join(config.attachmentsDir, 'lebenslauf.html'), html, 'utf8');
await renderPdf(html, join(config.attachmentsDir, 'lebenslauf.pdf'));
console.log(`${config.attachmentsDir}/lebenslauf.{html,pdf} neu gebaut`);

for (const sprache of ['de', 'en'] as const) {
  const quelle = loadLebenslauf(undefined, sprache);
  const fassungen = loadFassungen(undefined, sprache);
  const fehler = pruefeFassungen(quelle, fassungen);
  if (fehler.length) {
    console.error(`Fassungen (${sprache}) passen nicht zum Lebenslauf:\n  ${fehler.join('\n  ')}`);
    process.exit(1);
  }
  const vor = sprache === 'en' ? 'lebenslauf-en-' : 'lebenslauf-';
  const t = sprache === 'en' ? TEXTE.en : TEXTE.de;
  for (const name of FASSUNGEN) await renderPdf(lebenslaufHtml(lebenslaufInFassung(quelle, fassungen[name]), t), join(config.attachmentsDir, `${vor}${name}.pdf`));
  console.log(`${config.attachmentsDir}/${vor}{${FASSUNGEN.join(',')}}.pdf neu gebaut`);
}
