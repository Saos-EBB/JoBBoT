import type { Job } from '../scrapers/interface.ts';
import type { ComposedEmail } from '../mail/transport.ts';
import type { ReplyKind } from './reply-kind.ts';
import { classifyReplies } from './mail-match.ts';

// Postfach-Modul: nur was zur Jobsuche gehört — gesendete Bewerbungen (aus den Jobs) und
// die Antworten darauf (aus dem INBOX), pro Tag gruppiert, mit Antwortfenster. Newsletter,
// Jobbörsen, AMS und Persönliches fliegen raus. Einordnung rein per Regeln (kein LLM, also
// keine RAM-Frage). Die Antwort-Art kommt aus dem JEV-Urteil des Gmail-Syncs.

export interface PostfachMail {
  uid: number;
  messageId: string | null;
  references: string[];
  von: { name: string; adresse: string };
  antwortAn: string | null;
  betreff: string;
  datum: string; // ISO
  gelesen: boolean;
  beantwortet: boolean;
}

// Reiter der Ansicht. "keine" sind gesendete Bewerbungen ohne Antwort, die übrigen sind
// Antworten nach Art; "positiv" ist die Zusage (Einladung zu Kennenlernen, Call, Test —
// dort gibt es den Antwort-Vorschlag, lib/antwort-vorschlag.ts). Eingangsbestätigung,
// Rückfrage und noch nicht eingestufte landen unter "sonstige" (die Zeile zeigt die Art).
export const KATEGORIEN = ['keine', 'positiv', 'absage', 'datenschutz', 'plattform', 'sonstige'] as const;
export type Kategorie = typeof KATEGORIEN[number];

export const KATEGORIE_LABEL: Record<Kategorie, string> = {
  keine: 'Keine Antwort',
  positiv: 'Positiv',
  absage: 'Absage',
  datenschutz: 'Datenschutz-Zustimmung',
  plattform: 'Verweis auf Portal',
  sonstige: 'Sonstige Antwort',
};

export function kategorieVon(kind: ReplyKind | null | undefined): Exclude<Kategorie, 'keine'> {
  if (kind === 'zusage') return 'positiv';
  return kind === 'absage' || kind === 'datenschutz' || kind === 'plattform' ? kind : 'sonstige';
}

// Eine Antwort aus dem INBOX, zugeordnet zu einer Bewerbung (oder per Betreff als solche erkannt).
export interface AntwortEintrag extends PostfachMail {
  typ: 'antwort';
  kategorie: Exclude<Kategorie, 'keine'>;
  jobId: string | null;
  jobTitel: string | null;
  firma: string | null;
  replyKind: ReplyKind | null;
}

// Eine abgeschickte Bewerbung (aus den Jobs, sentAt). kategorie = Art der Antwort darauf,
// "keine" solange nichts zurückkam.
export interface GesendetEintrag {
  typ: 'gesendet';
  jobId: string;
  jobTitel: string;
  firma: string;
  an: string | null;
  via: 'mail' | 'formular';
  datum: string; // ISO, sentAt
  kategorie: Kategorie;
  replyKind: ReplyKind | null;
}

export type PostfachEintrag = AntwortEintrag | GesendetEintrag;

// Platzhalter, die der Antwort-Vorschlag (lib/antwort-vorschlag.ts) für Unbekanntes setzt
// ([TERMINVORSCHLAG], [TELEFON]). Hier, weil die UI ihn braucht, um das Senden zu sperren.
export const PLATZHALTER = /\[(TERMIN|TELEFON)[^\]]*\]/;

export const eintragKey = (e: PostfachEintrag) => (e.typ === 'antwort' ? `a${e.uid}` : `g${e.jobId}`);

// Jobbörsen und AMS: deren eigene Mails (Job-Alerts, "Bewerbung erfolgreich versendet")
// fliegen raus. Eine Antwort, die zu einem Job passt, bleibt auch von dort drin.
const BOERSEN_DOMAINS = [
  'ams.at', 'ams.or.at',
  'karriere.at', 'linkedin.com', 'xing.com', 'stepstone.at', 'stepstone.de', 'indeed.com', 'indeed.at',
  'devjobs.at', 'jobs.at', 'willhaben.at', 'monster.at', 'monster.de', 'glassdoor.com', 'hokify.at',
  'remoteok.com', 'remotive.com', 'weworkremotely.com', 'himalayas.app', 'jobicy.com', 'arbeitnow.com',
];
// Bewerbungsbezug im Betreff, auch wenn kein Job dazu passt (Altbestand, Formular-Bewerbung).
// "application" nur mit Bewerbungs-Kontext — "OAuth application has been added" ist keine.
const BEWERBUNGS_BETREFF = /bewerbung|\b(your|job) application\b|\bapplication (for|to|at|received)\b|vorstellungsgespr|bewerbungsgespr|interview/i;
// Notnagel, solange JEV eine Antwort noch nicht eingestuft hat: der Betreff sagt es schon.
const DATENSCHUTZ_BETREFF = /datenschutz|einwilligung|dsgvo|gdpr|privacy|consent/i;

function domainVon(adresse: string): string {
  return adresse.slice(adresse.indexOf('@') + 1).toLowerCase();
}

function passt(domain: string, liste: string[]): boolean {
  return liste.some(d => domain === d || domain.endsWith('.' + d));
}

// Ohne Job-Zuordnung: gehört diese Mail trotzdem ins Postfach? Auch der Gmail-Sync fragt
// das, damit JEV genau diese Mails einstuft (lib/gmail-sync.ts).
export function istBewerbungsMail(von: string, betreff: string): boolean {
  return !passt(domainVon(von), BOERSEN_DOMAINS) && BEWERBUNGS_BETREFF.test(betreff);
}

export interface EinordnenOptionen {
  since: Date;
  // Art pro Mail (Cache des JEV-Urteils im Gmail-Sync); sonst gilt job.replyKind.
  artDerMail?: (m: PostfachMail) => ReplyKind | null;
}

// Gesendete Bewerbungen seit since plus die Antworten darauf, neueste zuerst.
// Alles andere im INBOX (Newsletter, Jobbörsen, Persönliches) ist nicht dabei.
export function ordneEin(mails: PostfachMail[], jobs: Job[], opt: EinordnenOptionen): PostfachEintrag[] {
  const { matched, ambiguous } = classifyReplies(
    mails.map(m => ({ from: m.von.adresse, subject: m.betreff, date: new Date(m.datum), uid: m.uid })),
    jobs,
  );
  const jobZu = new Map(matched.map(m => [m.reply.uid!, m.job]));
  const mehrdeutig = new Set(ambiguous.map(a => a.reply.uid!));

  const antworten: AntwortEintrag[] = mails.flatMap(m => {
    const job = jobZu.get(m.uid) ?? null;
    const relevant = job || mehrdeutig.has(m.uid) || istBewerbungsMail(m.von.adresse, m.betreff);
    if (!relevant) return [];
    const replyKind = opt.artDerMail?.(m) ?? job?.replyKind
      ?? (DATENSCHUTZ_BETREFF.test(m.betreff) ? 'datenschutz' : null);
    return [{
      ...m,
      typ: 'antwort' as const,
      kategorie: kategorieVon(replyKind),
      jobId: job?.id ?? null,
      jobTitel: job?.title ?? null,
      firma: job?.company ?? null,
      replyKind,
    }];
  });

  const beantwortet = new Set(antworten.map(a => a.jobId).filter(Boolean));
  const gesendet: GesendetEintrag[] = jobs
    .filter((j): j is Job & { sentAt: string } => !!j.sentAt && new Date(j.sentAt) >= opt.since)
    .map(j => {
      const hatAntwort = !!j.replyReceivedAt || beantwortet.has(j.id);
      return {
        typ: 'gesendet' as const,
        jobId: j.id,
        jobTitel: j.title,
        firma: j.company,
        an: j.email ?? null,
        via: j.sentVia === 'formular' ? 'formular' as const : 'mail' as const,
        datum: j.sentAt,
        kategorie: hatAntwort ? kategorieVon(j.replyKind) : 'keine' as const,
        replyKind: hatAntwort ? j.replyKind ?? null : null,
      };
    });

  return [...antworten, ...gesendet].sort((a, b) => b.datum.localeCompare(a.datum));
}

// Reiter-Zähler: "keine" zählt gesendete ohne Antwort, die Antwort-Arten zählen Antwort-Mails.
export interface Zaehlung {
  gesendet: number;
  antworten: number;
  neu: number;
  kategorien: Record<Kategorie, { gesamt: number; neu: number }>;
}

export function zaehle(eintraege: PostfachEintrag[]): Zaehlung {
  const kategorien = Object.fromEntries(KATEGORIEN.map(k => [k, { gesamt: 0, neu: 0 }])) as Zaehlung['kategorien'];
  const z: Zaehlung = { gesendet: 0, antworten: 0, neu: 0, kategorien };
  for (const e of eintraege) {
    if (e.typ === 'gesendet') {
      z.gesendet++;
      if (e.kategorie === 'keine') kategorien.keine.gesamt++;
      continue;
    }
    z.antworten++;
    kategorien[e.kategorie].gesamt++;
    if (!e.gelesen) { z.neu++; kategorien[e.kategorie].neu++; }
  }
  return z;
}

// Kalendertag in lokaler Zeit (YYYY-MM-DD) — die Gruppierung der Liste.
export function tagVon(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export interface Tag {
  tag: string;
  eintraege: PostfachEintrag[];
  gesendet: number;
  // Antworten dieses Tages nach Art (ohne "keine").
  antworten: Partial<Record<Exclude<Kategorie, 'keine'>, number>>;
  neu: number;
}

// Eingabe neueste zuerst → Tage neueste zuerst, Reihenfolge innerhalb bleibt.
export function proTag(eintraege: PostfachEintrag[]): Tag[] {
  const tage = new Map<string, Tag>();
  for (const e of eintraege) {
    const key = tagVon(e.datum);
    let t = tage.get(key);
    if (!t) { t = { tag: key, eintraege: [], gesendet: 0, antworten: {}, neu: 0 }; tage.set(key, t); }
    t.eintraege.push(e);
    if (e.typ === 'gesendet') { t.gesendet++; continue; }
    t.antworten[e.kategorie] = (t.antworten[e.kategorie] ?? 0) + 1;
    if (!e.gelesen) t.neu++;
  }
  return [...tage.values()];
}

export function antwortBetreff(betreff: string): string {
  return /^\s*(re|aw)\s*:/i.test(betreff) ? betreff.trim() : `Re: ${betreff.trim()}`;
}

// Zitat im Stil von Gmail: Kopfzeile, dann jede Zeile mit "> ".
export function zitat(mail: Pick<PostfachMail, 'von' | 'datum'>, original: string): string {
  const wann = new Date(mail.datum).toLocaleString('de-AT', { dateStyle: 'medium', timeStyle: 'short' });
  const wer = mail.von.name ? `${mail.von.name} <${mail.von.adresse}>` : mail.von.adresse;
  return [`Am ${wann} schrieb ${wer}:`, ...original.split('\n').map(z => `> ${z}`)].join('\n');
}

// Antwort an Reply-To (sonst Absender), im Thread der Originalmail. Mit original wird
// die Mail darunter zitiert.
export function baueAntwort(mail: PostfachMail, text: string, original: string | null = null): ComposedEmail {
  if (!text.trim()) throw new Error('Antworttext ist leer');
  const references = mail.messageId ? [...mail.references, mail.messageId] : mail.references;
  return {
    to: mail.antwortAn ?? mail.von.adresse,
    subject: antwortBetreff(mail.betreff),
    text: original ? `${text.trimEnd()}\n\n${zitat(mail, original)}` : text.trimEnd(),
    inReplyTo: mail.messageId ?? undefined,
    references: references.length ? references : undefined,
  };
}
