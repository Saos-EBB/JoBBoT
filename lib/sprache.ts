import { stripHtml } from './job-text.ts';
import type { Job, Sprache } from '../scrapers/interface.ts';

// Sprache eines Inserats (Kevin: "wie das Inserat — deutsch → deutsch, englisch →
// englisch"), für Anschreiben, Mail, PDF und Lebenslauf. Ohne LLM: gezählt werden
// häufige Funktionswörter beider Sprachen, die in Stellentexten fast immer stehen.
// Im Zweifel Deutsch — das ist der Weg, den es schon gibt.

const DE = new Set(['und', 'der', 'die', 'das', 'mit', 'für', 'wir', 'sie', 'du', 'dein', 'deine', 'ihr', 'ihre', 'bei', 'von', 'zu', 'auf', 'ist', 'sind', 'eine', 'einen', 'ein', 'unser', 'unsere', 'im', 'den', 'dem', 'oder', 'auch', 'als', 'nicht', 'werden', 'kenntnisse', 'erfahrung']);
const EN = new Set(['and', 'the', 'with', 'for', 'we', 'you', 'your', 'our', 'of', 'to', 'is', 'are', 'a', 'an', 'on', 'or', 'will', 'be', 'as', 'this', 'that', 'from', 'experience', 'skills', 'team', 'work']);

// Wörter, die beide Sprachen gleich oft benutzen ("in"), stehen in keiner Liste.
// Englisch erst ab deutlichem Überhang: deutsche Inserate sind voller englischer
// Fachwörter ("Team", "Skills"), umgekehrt kaum.
const VERHAELTNIS = 1.5;

export function erkenneSprache(job: Pick<Job, 'title' | 'description'>): Sprache {
  const woerter = `${job.title} ${stripHtml(job.description)}`.toLowerCase().split(/[^a-zäöüß]+/).filter(Boolean);
  let de = 0, en = 0;
  for (const w of woerter) {
    if (DE.has(w)) de++;
    if (EN.has(w)) en++;
  }
  return en > de * VERHAELTNIS ? 'en' : 'de';
}

// Die Sprache, in der dieser Job angeschrieben wird: gespeichert oder erkannt.
export const spracheVon = (job: Pick<Job, 'title' | 'description' | 'sprache'>): Sprache => job.sprache ?? erkenneSprache(job);

// Die festen Texte rund um den Brief, je Sprache an einer Stelle: Betreff, Mail-Text,
// Nachfass, Anschreiben-PDF, Lebenslauf. Der Betreff ist mehr als Text: lib/mail-match.ts
// erkennt Antworten daran — darum nur hier gebaut (bewerbungsBetreff).
export const TEXTE = {
  de: {
    locale: 'de-AT',
    betreff: (titel: string, firma: string) => `Bewerbung als ${titel} bei ${firma}`,
    bewerbungAls: (titel: string) => `Bewerbung als ${titel}`,
    anrede: 'Sehr geehrte Damen und Herren,',
    gruss: 'Mit freundlichen Grüßen',
    anhangAlt: 'Meinen Lebenslauf finden Sie im Anhang.',
    anhang: 'Im Anhang finden Sie mein Anschreiben und meinen Lebenslauf.',
    anhangMitTech: 'Im Anhang finden Sie mein Anschreiben, meinen Lebenslauf und technische Details zu meinen Projekten.',
    ueberblick: 'Einen kurzen Überblick über mich:',
    projekteLink: 'Meine Projekte im Detail:',
    // Nachfass als Newsletter (lib/neuigkeiten.ts): was seit dem letzten Kontakt neu ist.
    nachfass: (titel: string, datum: string | null) => `seit meiner letzten Mail zu meiner Bewerbung als ${titel}${datum ? ` (${datum})` : ''} habe ich weitergebaut. Was seitdem dazugekommen ist:`,
    nachfassBitte: 'Ich bewerbe mich weiterhin für diese Stelle und zeige Ihnen das alles gern in einem kurzen Gespräch.',
    stackSatz: (liste: string, projekt: string) => `${liste} habe ich in meinem Projekt ${projekt} eingesetzt.`,
    und: 'und',
    datei: { Lebenslauf: 'Lebenslauf', Anschreiben: 'Anschreiben', 'Tech-Infos': 'Tech-Infos' },
    cv: {
      titel: 'Lebenslauf', profil: 'Profil', kenntnisse: 'Kenntnisse', projekte: 'Projekte', beruf: 'Berufserfahrung',
      ausbildung: 'Ausbildung', sprachen: 'Sprachkenntnisse', zertifikate: 'Zertifikate und Kurse', technologien: 'Technologien',
      techTitel: 'Technische Details', techGefordert: 'Gefordert und eingesetzt', techProjekte: 'Projekte im Detail', techLinks: 'Code und Demos',
    },
  },
  en: {
    locale: 'en-GB',
    betreff: (titel: string, firma: string) => `Application for ${titel} at ${firma}`,
    bewerbungAls: (titel: string) => `Application for ${titel}`,
    anrede: 'Dear Hiring Team,',
    gruss: 'Kind regards',
    anhangAlt: 'Please find my CV attached.',
    anhang: 'Please find my cover letter and CV attached.',
    anhangMitTech: 'Please find my cover letter, my CV and technical details on my projects attached.',
    ueberblick: 'A short overview of me:',
    projekteLink: 'My projects in detail:',
    nachfass: (titel: string, datum: string | null) => `Since my last mail about my application for ${titel}${datum ? ` (${datum})` : ''} I have kept building. Here is what is new:`,
    nachfassBitte: 'I am still very interested in this position and would be glad to show you all of this in a short call.',
    stackSatz: (liste: string, projekt: string) => `I have used ${liste} in my project ${projekt}.`,
    und: 'and',
    datei: { Lebenslauf: 'CV', Anschreiben: 'Cover_Letter', 'Tech-Infos': 'Tech_Details' },
    cv: {
      titel: 'CV', profil: 'Profile', kenntnisse: 'Skills', projekte: 'Projects', beruf: 'Work experience',
      ausbildung: 'Education', sprachen: 'Languages', zertifikate: 'Certificates and courses', technologien: 'Technologies',
      techTitel: 'Technical details', techGefordert: 'Required and used', techProjekte: 'Projects in detail', techLinks: 'Code and demos',
    },
  },
} as const;

export type Texte = (typeof TEXTE)[Sprache];
export const texteFuer = (job: Pick<Job, 'sprache'> | null | undefined): Texte => TEXTE[job?.sprache ?? 'de'];
export const bewerbungsBetreff = (job: Pick<Job, 'title' | 'company' | 'sprache'>) => texteFuer(job).betreff(job.title, job.company);
