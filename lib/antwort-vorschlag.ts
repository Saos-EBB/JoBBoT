import type { Job } from '../scrapers/interface.ts';
import type { ProfileData } from './profile.ts';
import type { ChatMessage } from './llm/types.ts';
import { getProvider } from './llm/index.ts';
import { loadSettings } from './settings.ts';
import { stripQuoted } from './reply-kind-jev.ts';

// Antwort-Vorschlag auf eine positive Rückmeldung (Postfach, Reiter "Positiv"): die Firma
// will ein Kennenlernen, einen Videocall, ein Telefonat o. ä. Gemma (Writer) schreibt einen
// kurzen Entwurf ins Antwortfeld — gesendet wird erst, wenn Kevin ihn geprüft hat.
//
// Was das Modell nicht wissen kann (freie Termine, eine fehlende Telefonnummer), schreibt
// es als Platzhalter in eckigen Klammern; die UI lässt nicht senden, solange einer drinsteht.

const MAIL_CHARS = 3000;

export function buildAntwortPrompt(o: {
  betreff: string;
  text: string;
  job: Pick<Job, 'title' | 'company'> | null;
  profile: Pick<ProfileData, 'name' | 'telefon'>;
}): ChatMessage[] {
  const telefon = o.profile.telefon?.trim();
  const system = [
    `Du schreibst für ${o.profile.name} eine kurze Antwort auf eine positive Rückmeldung zu seiner Bewerbung: die Firma möchte ein Kennenlernen, einen Videocall, ein Telefonat, ein Gespräch oder einen Test.`,
    'Regeln:',
    '- Antworte in derselben Sprache wie die Mail. Siezt die Mail, siezt du; duzt sie, duzt du.',
    '- Bedanke dich kurz und sag klar und freundlich zu. Keine Floskeln, keine Übertreibungen.',
    '- Schlägt die Mail konkrete Termine vor: nimm den ersten an und wiederhole Datum und Uhrzeit genau so, wie sie in der Mail stehen.',
    '- Bittet die Mail um eigene Terminvorschläge oder nennt keinen Termin: erfinde KEINE Tage oder Uhrzeiten. Schreib, dass du flexibel bist, und setze genau an die Stelle den Platzhalter [TERMINVORSCHLAG].',
    '- Gibt es einen Link (Kalender, Buchungstool): schreib, dass du darüber einen Termin buchst.',
    '- Videocall: Teams, Zoom oder Google Meet passen alle.',
    telefon
      ? `- Telefonnummer nur nennen, wenn ein Telefonat gewünscht ist: ${telefon}`
      : '- Wird eine Telefonnummer gebraucht, setze den Platzhalter [TELEFON]. Nie eine Nummer erfinden.',
    '- Keine neuen Fakten über den Bewerber, keine Gehaltsangaben, keine Fragen, die die Mail schon beantwortet.',
    '- Anrede mit dem Namen der Person, die unterschrieben hat; sonst eine neutrale Anrede.',
    `- 50 bis 120 Wörter. Schluss: Gruß und darunter "${o.profile.name}".`,
    '- Gib nur den Mailtext aus, ohne Betreff, ohne Erklärung, ohne Markdown.',
  ].join('\n');
  const stelle = o.job ? `Stelle: ${o.job.title} bei ${o.job.company}\n` : '';
  const user = `${stelle}Betreff: ${o.betreff}\n\nMail der Firma:\n${stripQuoted(o.text).slice(0, MAIL_CHARS)}`;
  return [{ role: 'system', content: system }, { role: 'user', content: user }];
}

// Code-Zäune und Betreffzeilen abschneiden, die das Modell manchmal davorsetzt.
export function bereinige(roh: string): string {
  return roh
    .replace(/^```[a-z]*\n?|```$/gim, '')
    .replace(/^\s*(Betreff|Subject):.*\n+/i, '')
    .trim();
}

export async function schreibeAntwortVorschlag(o: {
  betreff: string;
  text: string;
  job: Pick<Job, 'title' | 'company'> | null;
  profile: ProfileData;
  host?: string;
  signal?: AbortSignal;
}): Promise<string> {
  const llm = getProvider();
  await llm.ensureReady(o.host);
  const { inference } = loadSettings();
  const roh = await llm.chat({
    host: o.host,
    model: llm.resolveModels().writer,
    messages: buildAntwortPrompt(o),
    stream: true,
    think: inference.think,
    temperature: inference.writerTemperature,
    signal: o.signal,
  });
  const text = bereinige(roh);
  if (!text) throw new Error('Modell hat keinen Text geliefert');
  return text;
}
