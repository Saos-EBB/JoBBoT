import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { JsonStore } from '../../storage/json-store.ts';
import { cleanAddress } from '../../lib/mail-check.ts';
import {
  extractFromDescription, firmenabcKandidaten, firmenabcMail, isMatch, mitWiederholung, FIRMENABC_USER_AGENT,
} from '../../lib/find-email.ts';
import { decodeEntitiesOnce } from '../../lib/normalize-description.ts';

// Nachprüfung (Audit 31.10.): Stammen gespeicherte Adressen aus einem falschen
// firmenabc-Treffer? Bis 2026-11-14 reichte "ein Name steckt im anderen" (lib/find-email.ts
// isMatch). Für jede Firma, deren Adresse NICHT aus der eigenen Beschreibung kommt,
// wird firmenabc mit dem strengen Abgleich neu gefragt und verglichen. NUR LESEND —
// kein Job wird geändert. Bericht nach data/mail-nachpruefung/ (gitignored).
//
//   tsx scripts/one-off/mail-nachpruefung.ts

const PAUSE_MS = 1500;
const lockerAlt = (a: string, b: string) => {
  const n = (s: string) => s.toLowerCase().replace(/ges\.?\s*m\.?\s*b\.?\s*h\.?/g, 'gmbh')
    .replace(/\b(gmbh|ag|kg|e\.?u\.?|co|group|holding|beteiligungs|engineering)\b/g, '').replace(/[^a-z0-9]/g, '');
  const x = n(a), y = n(b);
  return !!x && !!y && (x.includes(y) || y.includes(x));
};

const jobs = (await new JsonStore().list()).filter(j => !j.remote && j.email && j.status !== 'geloescht');
const proFirma = new Map<string, { adressen: Set<string>; status: Set<string> }>();
for (const j of jobs) {
  const ausText = extractFromDescription(j.description);
  if (ausText && cleanAddress(ausText) === cleanAddress(j.email!)) continue;
  const e = proFirma.get(j.company) ?? { adressen: new Set(), status: new Set() };
  e.adressen.add(cleanAddress(j.email!));
  e.status.add(j.status);
  proFirma.set(j.company, e);
}

type Urteil = 'gleich' | 'anders' | 'kein-treffer' | 'fehler';
interface Zeile { firma: string; gespeichert: string[]; status: string[]; urteil: Urteil; strengName?: string; strengMail?: string | null; alterTreffer?: string; fehler?: string }
const zeilen: Zeile[] = [];

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ userAgent: FIRMENABC_USER_AGENT });
const suche = mitWiederholung((firma: string) => firmenabcKandidaten(page, firma));
let i = 0;
try {
  for (const [rohFirma, e] of proFirma) {
    i++;
    const firma = decodeEntitiesOnce(rohFirma);
    const basis = { firma: rohFirma, gespeichert: [...e.adressen], status: [...e.status] };
    try {
      const kandidaten = await suche(firma);
      const streng = kandidaten.find(c => isMatch(firma, c.text));
      const alt = kandidaten.find(c => lockerAlt(firma, c.text));
      if (!streng) {
        zeilen.push({ ...basis, urteil: 'kein-treffer', alterTreffer: alt?.text });
      } else {
        const mail = await firmenabcMail(page, streng.href);
        const gleich = !!mail && e.adressen.has(cleanAddress(mail));
        zeilen.push({ ...basis, urteil: gleich ? 'gleich' : 'anders', strengName: streng.text, strengMail: mail, alterTreffer: alt?.text });
      }
    } catch (err) {
      zeilen.push({ ...basis, urteil: 'fehler', fehler: String(err).split('\n')[0] });
    }
    console.log(`${i}/${proFirma.size} ${zeilen.at(-1)!.urteil.padEnd(12)} ${rohFirma}`);
    await new Promise(r => setTimeout(r, PAUSE_MS));
  }
} finally {
  await browser.close();
}

// Verdächtig zuerst, darin schon gesendete zuerst.
const rang: Record<Urteil, number> = { anders: 0, 'kein-treffer': 1, fehler: 2, gleich: 3 };
zeilen.sort((a, b) => rang[a.urteil] - rang[b.urteil] || Number(b.status.includes('gesendet')) - Number(a.status.includes('gesendet')));
const zahl = (u: Urteil) => zeilen.filter(z => z.urteil === u).length;
const md = [
  `# Mail-Nachprüfung ${new Date().toISOString().slice(0, 16)}`,
  '',
  `${zeilen.length} Firmen mit Adresse nicht aus der eigenen Beschreibung: ${zahl('gleich')} gleich, ${zahl('anders')} anders, ${zahl('kein-treffer')} ohne strengen Treffer, ${zahl('fehler')} Fehler.`,
  '',
  '- **anders**: streng gefundene Firma hat eine andere (oder keine) Adresse als gespeichert',
  '- **kein-treffer**: firmenabc hat die Firma streng nicht; die Adresse kam aus einem lockeren Treffer (Spalte „alter Treffer“), von Hand oder aus einer anderen Quelle',
  '',
  '| Urteil | Firma | Status | gespeichert | streng gefunden | alter Treffer |',
  '|---|---|---|---|---|---|',
  ...zeilen.map(z => `| ${z.urteil} | ${z.firma} | ${z.status.join(', ')} | ${z.gespeichert.join(', ')} | ${z.strengName ? `${z.strengName}: ${z.strengMail ?? '–'}` : z.fehler ?? '–'} | ${z.alterTreffer ?? '–'} |`),
].join('\n');
await mkdir('data/mail-nachpruefung', { recursive: true });
const pfad = `data/mail-nachpruefung/bericht-${new Date().toISOString().slice(0, 10)}.md`;
await writeFile(pfad, md + '\n');
console.log(`\n${md.split('\n')[2]}\nBericht: ${pfad}`);
