import { stripHtml } from './job-text.ts';
import { askField, defaultAsk, primer } from './nimble-client.ts';
import type { Ask, Choice } from './nimble-client.ts';
import type { Bereich, Job } from '../scrapers/interface.ts';

// Berufsfeld per JEV (lib/nimble-client.ts): ein Aufruf pro Job, Antwort ein Buchstabe.
// Entscheidet, welche Auto-Pipeline den Job nimmt (IT oder Büro) und welcher
// Anschreiben-Prompt ihn schreibt. Kontext: Titel + Anfang der Beschreibung, dort
// stehen die Aufgaben (wie wanted_job in lib/filter-nimble.ts).

const INTRO_CHARS = 400;

const CHOICES: Choice<Bereich>[] = [
  { code: 'A', label: 'it', description: 'IT/Technik: Softwareentwicklung, Programmierung, IT-Support, Helpdesk, Systemadministration, Netzwerk, IT-Technik, Daten, ERP/SAP' },
  { code: 'B', label: 'buero', description: 'Büro/Administration: Büroassistenz, Office Management, Sachbearbeitung, Backoffice, Empfang, Verwaltung, Sekretariat, Assistenz der Geschäftsführung' },
  { code: 'C', label: 'anderes', description: 'keiner dieser Bereiche (z. B. Verkauf, Handwerk, Pflege, Gastronomie, Lager)' },
];

const SCHEMA = JSON.stringify({
  fields: [{ name: 'bereich', description: 'Zu welchem Berufsfeld gehört die Stelle?', choices: CHOICES }],
});
const PREFIX = `Schema:\n${SCHEMA}\n\nContext:\n`;

export function buildBereichPrompt(job: Pick<Job, 'title' | 'description'>): string {
  return `${PREFIX}Titel: ${job.title}\n${stripHtml(job.description).slice(0, INTRO_CHARS)}\n\nField: bereich`;
}

export type BereichClassifier = (job: Job) => Promise<Bereich | null>;

// null = kein Urteil (Müll oder Netzwerkfehler) — der Aufrufer speichert dann nichts,
// der nächste Lauf fragt neu.
export function createBereichClassifier(options: { ask?: Ask } = {}): BereichClassifier {
  const ask = options.ask ?? defaultAsk();
  const prime = primer(ask, () => PREFIX);
  return async job => {
    await prime();
    return askField(ask, buildBereichPrompt(job), CHOICES);
  };
}
