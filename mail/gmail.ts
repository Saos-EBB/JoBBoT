import { readFile, appendFile } from 'node:fs/promises';
import { ImapFlow, type MessageStructureObject } from 'imapflow';
import nodemailer from 'nodemailer';
import MailComposer from 'nodemailer/lib/mail-composer/index.js';
import type { Job, Sprache } from '../scrapers/interface.ts';
import { bewerbungsBetreff, TEXTE, texteFuer, type Texte } from '../lib/sprache.ts';
import type { ProfileData } from '../lib/profile.ts';
import { findAnschreiben } from '../lib/anschreiben-datei.ts';
import { fassungFuerJob, mitTechInfos, stackSatz, type Lebenslauf } from '../lib/lebenslauf.ts';
import { logTimestamp } from '../lib/log-timestamp.ts';
import { config } from '../config.ts';
import type { ComposedEmail, MailTransport } from './transport.ts';
import { lastContactAt } from '../lib/followup.ts';
import { newsletterZeilen, standardNewsletter, type NewsletterQuelle } from '../lib/neuigkeiten.ts';

// Re-Export statt zweiter Definition: der Typ gehört jetzt zum Transport-Seam
// (mail/transport.ts), die Aufrufer sollen ihn aber weiter von hier bekommen können.
export type { ComposedEmail } from './transport.ts';

export const MAIL_LOG_PATH = 'data/mail-log.md';

export async function logMailAction(job: Job, action: 'drafted' | 'sent' | 'followup-drafted' | 'followup-sent', logPath = MAIL_LOG_PATH): Promise<void> {
  const ts = logTimestamp();
  await appendFile(logPath, `\n- ${ts}: ${action} — ${job.title} — ${job.company} — ${job.email}\n`);
}

function requireGmailCredentials(): { user: string; pass: string } {
  const { gmailUser, gmailAppPassword } = config;
  if (!gmailUser || !gmailAppPassword) {
    throw new Error('GMAIL_USER / GMAIL_APP_PASSWORD fehlen in .env');
  }
  return { user: gmailUser, pass: gmailAppPassword };
}

// Ein IMAP-Zugang für alle drei Stellen, die einen brauchen (entwurf, fetchSentMails,
// fetchInboxReplies) — vorher baute jede ihn sich einzeln zusammen. connect()/logout()
// sitzen jetzt genau einmal, logout() garantiert per finally auch wenn fn() wirft.
export async function withImapClient<T>(fn: (client: ImapFlow) => Promise<T>): Promise<T> {
  const { user, pass } = requireGmailCredentials();
  const client = new ImapFlow({ host: 'imap.gmail.com', port: 993, secure: true, auth: { user, pass }, logger: false });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.logout();
  }
}

// Nach "Sehr geehrte Damen und Herren," geht es klein weiter (DIN 5008 / ÖNORM A 1080).
// Der Brief kommt vom LLM aber als eigenständiger Text mit großem Satzanfang. Nur
// Funktionswörter werden kleingeschrieben — ein Substantiv oder Firmenname am Anfang
// bliebe sonst falsch klein.
const KLEIN_NACH_ANREDE = /^(Die|Der|Das|Den|Dem|Des|Ein|Eine|Einen|Einem|Einer|Mit|Als|An|Auf|Bei|Für|In|Im|Seit|Nach|Durch|Um|Von|Vom|Zu|Zur|Zum|Über|Unter|Gerade|Schon|Bereits|Nachdem|Da|Weil|Wenn|Ob|Besonders|Gerne|Gern|Meine|Mein|Meinem|Meinen|Meiner)\b/;

// Nur Deutsch: nach "Dear Hiring Team," geht es im Englischen groß weiter.
export function kleinNachAnrede(text: string, sprache: Sprache = 'de'): string {
  if (sprache !== 'de') return text;
  return text.replace(KLEIN_NACH_ANREDE, w => w.toLowerCase());
}

const echterLink = (l: string | undefined): l is string => !!l && !l.startsWith('TODO');

// Signatur aus dem Profil; Platzhalter ("TODO …") bleiben draußen. In der Bewerbung
// stehen Website und Projekte schon im Text (linkZeilen) — dort nur noch GitHub; der
// Nachfass hat keine Link-Zeilen und führt sie deshalb in der Signatur.
function signatur(profile: ProfileData, mitSeiten = false): string {
  const { website, projekte, github } = profile.links ?? {};
  return [profile.name, ...(mitSeiten ? [website, projekte] : []), github].filter(echterLink).join('\n');
}

// Zwei Seiten mit verschiedenem Zweck (Kevin): die Website als kurzer, hübscher
// Überblick, die Projektseite geht im Folien-Stil ins Detail.
function linkZeilen(profile: ProfileData, t: Texte = TEXTE.de): string[] {
  const { website, projekte } = profile.links ?? {};
  return [
    echterLink(website) ? `${t.ueberblick} ${website}` : null,
    echterLink(projekte) ? `${t.projekteLink} ${projekte}` : null,
  ].filter((z): z is string => z !== null);
}

// Mit Lebenslauf-Daten (cv) ist die Mail nur der Einstieg: erster Absatz des Anschreibens,
// ein Stack-Satz und der Hinweis auf die Anhänge (Anschreiben, Lebenslauf, Tech-Infos;
// gebaut in lib/versand-anhaenge.ts). Der Mail-Text ist das, was sicher gelesen wird —
// darum der stärkste Absatz und der konkrete Stack-Beleg, nicht der ganze Brief.
// Ohne cv (null) wie früher: der ganze Brief im Text, Lebenslauf im Anhang.
// Erster Absatz des Anschreibens plus Stack-Satz (nicht bei Büro-Jobs) — der Text der
// Bewerbungsmail und zugleich die Kurzfassung fürs Formular-Panel (lib/formular.ts).
export function briefEinstieg(brief: string, job: Pick<Job, 'title' | 'description' | 'bereich' | 'sprache'>, cv: Lebenslauf): string {
  const satz = stackSatz(fassungFuerJob(cv, job), texteFuer(job));
  return [brief.split(/\n\s*\n/)[0].trim(), ...(satz && job.bereich !== 'buero' ? [satz] : [])].join(' ');
}

// job.email kommt aus gescrapten Daten (Inserat, firmenabc, herold) oder Handeingabe und
// geht roh als "to" an nodemailer. nodemailer liest daraus eine Adressliste: Komma,
// Semikolon, Gruppen ("Team: a@x, b@y;"), Display-Namen ("a@gut.at <b@boese.at>"),
// Kommentare und Quotes ergeben andere oder zusätzliche Empfänger — und bis 10.1.3
// sogar eine andere Domain als im Header (GHSA-85x2-q946-cp5h, GHSA-cc9r-2j5m-2m83).
// Darum nur genau EINE nackte Adresse; alles andere wird abgelehnt statt "repariert".
const EINZELADRESSE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;

export function pruefeEmpfaenger(email: string): string {
  if (!EINZELADRESSE.test(email)) {
    throw new Error(`Ungültige Empfängeradresse ${JSON.stringify(email)} — erlaubt ist genau eine Adresse ohne Namen, Kommentar oder Liste`);
  }
  return email;
}

export async function composeEmail(job: Job, profile: ProfileData, cv: Lebenslauf | null = null): Promise<ComposedEmail> {
  if (!job.email) throw new Error(`Job ${job.id} hat keine E-Mail-Adresse`);
  pruefeEmpfaenger(job.email);

  const letterPath = await findAnschreiben(job);
  if (!letterPath) throw new Error(`Job ${job.id} hat kein Anschreiben in ${config.anschreibenDir}`);
  // Sprache des Briefs (job.sprache, gesetzt beim Schreiben) bestimmt alle festen Texte.
  const t = texteFuer(job);
  const brief = kleinNachAnrede((await readFile(letterPath, 'utf8')).trim(), job.sprache);

  let body = brief;
  let anhangZeile: string = t.anhangAlt;
  if (cv) {
    const f = fassungFuerJob(cv, job);
    body = briefEinstieg(brief, job, cv);
    anhangZeile = mitTechInfos(f, job) ? t.anhangMitTech : t.anhang;
  }

  return {
    to: job.email,
    subject: bewerbungsBetreff(job),
    text: [
      t.anrede,
      '',
      body,
      '',
      anhangZeile,
      ...linkZeilen(profile, t),
      '',
      t.gruss,
      signatur(profile),
    ].join('\n'),
  };
}

// Nachfass zur schon abgeschickten Bewerbung. Der Betreff ist ABSICHTLICH identisch mit
// dem der Bewerbung: zum einen landet die Mail so im selben Gmail-Thread, zum anderen
// rekonstruiert lib/mail-match.ts genau diesen Betreff, um eingehende Antworten einem Job
// zuzuordnen ("Re: Bewerbung als X bei Y"). Ein eigener Nachfass-Betreff würde eine Antwort
// darauf am Betreff-Tiebreaker vorbeilaufen lassen.
//
// Kein Anschreiben-Text, keine "warum keine Antwort"-Nachfrage: der Nachfass ist ein kleiner
// Newsletter (Kevin, 2026-11-17) — was seit dem letzten Kontakt neu gebaut wurde
// (config/neuigkeiten.json) plus die Commits seither. Gibt es seit dem letzten Kontakt
// nichts Neues, wirft er: ein Newsletter ohne Neuigkeit ist nur die alte Nachfrage.
export async function composeFollowUp(job: Job, profile: ProfileData, newsletter: NewsletterQuelle = standardNewsletter): Promise<ComposedEmail> {
  if (!job.email) throw new Error(`Job ${job.id} hat keine E-Mail-Adresse`);
  pruefeEmpfaenger(job.email);

  const t = texteFuer(job);
  const sprache = job.sprache ?? 'de';
  // Ohne Kontaktdatum (Altbestand) bleibt der Satz datumslos, statt ein Datum zu erfinden;
  // als Stichtag zählt dann alles.
  const letzter = lastContactAt(job);
  const datum = letzter
    ? new Date(letzter).toLocaleDateString(t.locale, { day: 'numeric', month: 'long', year: 'numeric' })
    : null;
  const news = await newsletter(letzter ? new Date(letzter) : new Date(0));
  if (news.eintraege.length === 0) throw new Error('Seit dem letzten Kontakt gibt es nichts Neues (config/neuigkeiten.json)');

  return {
    to: job.email,
    subject: bewerbungsBetreff(job),
    text: [
      t.anrede,
      '',
      t.nachfass(job.title, datum),
      '',
      ...newsletterZeilen(news, sprache),
      '',
      t.nachfassBitte,
      '',
      t.gruss,
      signatur(profile, true),
    ].join('\n'),
  };
}

// nodemailers eigene (undokumentierte, aber öffentlich importierbare) MailComposer-Klasse
// statt Handgebautem — nötig, sobald ein Anhang dazukommt (multipart/mixed statt einteiliger
// Nachricht), und die Klasse baut den einteiligen Text-Fall identisch, siehe SESSION-LOG.
function buildRawMessage(from: string, email: ComposedEmail): Promise<Buffer> {
  const mail = new MailComposer({
    from,
    to: email.to,
    cc: email.cc ?? undefined,
    subject: email.subject,
    text: email.text,
    attachments: email.attachments ?? [],
    inReplyTo: email.inReplyTo,
    references: email.references,
  });
  return mail.compile().build();
}

// Der echte Adapter am Transport-Seam. Kein MAIL_DRY_RUN-Zweig mehr: welcher Weg
// genommen wird, entscheidet lib/versand.ts beim Auswählen des Transports — hier
// wird ausschliesslich zugestellt.
export const gmailTransport: MailTransport = {
  name: 'gmail',

  async entwurf(email) {
    const { user } = requireGmailCredentials();
    await withImapClient(async client => {
      await client.append('[Gmail]/Drafts', await buildRawMessage(user, email), ['\\Draft']);
    });
  },

  async sende(email) {
    const { user, pass } = requireGmailCredentials();
    const transporter = nodemailer.createTransport({ service: 'gmail', auth: { user, pass } });
    await transporter.sendMail({
      from: user,
      to: email.to,
      cc: email.cc ?? undefined,
      subject: email.subject,
      text: email.text,
      attachments: email.attachments ?? [],
      inReplyTo: email.inReplyTo,
      references: email.references,
    });
  },
};

export interface InboxReply {
  from: string;
  subject: string;
  date: Date;
  // IMAP-UID in der INBOX — damit der Text nur für zugeordnete Antworten nachgeladen
  // wird (fetchReplyTexts), nicht für das ganze Postfach.
  uid?: number;
}

export interface SentMail {
  to: string[];
  subject: string;
  date: Date;
  labels: string[];
}

// Was im Gesendet-Ordner eine Bewerbung ist — automatisch, ohne Handarbeit in Gmail:
//  - "Bewerbung" im Betreff (der Bot schreibt "Bewerbung als <Titel> bei <Firma>",
//    bei englischen Briefen "Application for <Titel> at <Firma>", lib/sprache.ts),
//    aber keine Antwort/Weiterleitung (Re:/AW:/WG:/Fwd:): die gehören zu einer
//    bestehenden Bewerbung und stünden sonst als zweite im Kalender und Nachweis;
//  - oder eins der Labels, auch als Unterlabel ("Bewerbungen/Beworben").
// Bis Oktober 2026 zählte NUR das Label, exakt verglichen — das Unterlabel
// "Bewerbungen/Beworben" passte nie, der Sync erkannte keine einzige Bewerbung.
export const BEWERBUNGS_LABELS = ['Bewerbung', 'Beworben'];

const ANTWORT_PRAEFIX = /^\s*(re|aw|wg|fw|fwd)\s*:/i;

export function istBewerbung(mail: SentMail): boolean {
  const label = mail.labels.some(l => {
    const name = l.toLowerCase().split('/').pop()!;
    return BEWERBUNGS_LABELS.some(b => name === b.toLowerCase());
  });
  return label || (/bewerbung|^\s*application for\b/i.test(mail.subject) && !ANTWORT_PRAEFIX.test(mail.subject));
}

// Gmail lokalisiert den Gesendet-Ordner ("[Gmail]/Sent Mail" vs. "[Gmail]/Gesendet"),
// der Name ist also nicht hartkodierbar. Das IMAP-SPECIAL-USE-Flag "\Sent" ist
// sprachunabhängig; der hartkodierte Name bleibt nur als Notnagel für Server, die
// kein SPECIAL-USE melden.
async function sentMailboxPath(client: ImapFlow): Promise<string> {
  const boxes = await client.list();
  return boxes.find(b => b.specialUse === '\\Sent')?.path ?? '[Gmail]/Sent Mail';
}

// imapflow 2 typisiert envelope.date als string | Date. Fehlt das Datum oder ist es
// nicht lesbar, gilt wie bisher "jetzt" (das Postfach liefert immer ein Datum, die
// Mail soll nicht wegen eines kaputten Headers verschwinden).
export function alsDate(v: string | Date | null | undefined, fallback: () => Date = () => new Date()): Date {
  if (v === null || v === undefined || v === '') return fallback();
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? fallback() : d;
}

// Inhalt eines download()-Ergebnisses als UTF-8. imapflow 2 liefert bei "nichts
// gefunden" (keine Mailbox, Teil fehlt) ein Ergebnis ohne content statt zu werfen -> null.
export async function leseDownload(res: { content?: AsyncIterable<unknown> }): Promise<string | null> {
  if (!res.content) return null;
  const chunks: Buffer[] = [];
  for await (const c of res.content) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

// readOnly:true ist Absicht und keine Optimierung: der Sync darf nichts senden,
// löschen, verschieben oder auch nur als gelesen markieren.
export async function fetchSentMails(since: Date): Promise<SentMail[]> {
  return withImapClient(async client => {
    await client.mailboxOpen(await sentMailboxPath(client), { readOnly: true });
    const mails: SentMail[] = [];
    // labels:true liefert die Gmail-Labels mit (X-GM-EXT-1). Server ohne die Erweiterung
    // lassen msg.labels weg — dann bleibt die Liste leer und istBewerbung() filtert alles
    // weg, statt stillschweigend das ganze Postfach als Bewerbungen zu behandeln.
    for await (const msg of client.fetch({ since }, { envelope: true, labels: true })) {
      const to = (msg.envelope?.to ?? []).map(a => a.address).filter((a): a is string => !!a);
      if (to.length === 0) continue;
      mails.push({
        to,
        subject: msg.envelope?.subject ?? '',
        date: alsDate(msg.envelope?.date),
        labels: [...(msg.labels ?? [])],
      });
    }
    return mails;
  });
}

export async function fetchInboxReplies(since: Date): Promise<InboxReply[]> {
  return withImapClient(async client => {
    await client.mailboxOpen('INBOX', { readOnly: true });
    const replies: InboxReply[] = [];
    for await (const msg of client.fetch({ since }, { envelope: true, uid: true })) {
      const from = msg.envelope?.from?.[0]?.address;
      if (!from) continue;
      replies.push({ from, subject: msg.envelope?.subject ?? '', date: alsDate(msg.envelope?.date), uid: msg.uid });
    }
    return replies;
  });
}

// Erster Text-Teil einer Mail: text/plain bevorzugt, sonst text/html (Anhänge
// übersprungen). Einteilige Mails haben keine part-Nummer, dort ist der Body Teil "1".
function textTeil(node: MessageStructureObject | undefined, typ: string): string | null {
  if (!node) return null;
  if (node.childNodes?.length) {
    for (const kind of node.childNodes) {
      const treffer = textTeil(kind, typ);
      if (treffer) return treffer;
    }
    return null;
  }
  return node.type === typ && node.disposition !== 'attachment' ? node.part ?? '1' : null;
}

// Mailtexte zu INBOX-UIDs, read-only wie fetchInboxReplies. Text-Teile liefert imapflow
// bereits dekodiert und nach UTF-8 gewandelt. HTML bleibt HTML (der Aufrufer reduziert).
// Eine Mail, deren Text nicht lesbar ist, fehlt einfach in der Map.
export async function fetchReplyTexts(uids: number[]): Promise<Map<number, { text: string; html: boolean }>> {
  const texte = new Map<number, { text: string; html: boolean }>();
  if (uids.length === 0) return texte;
  return withImapClient(async client => {
    await client.mailboxOpen('INBOX', { readOnly: true });
    const strukturen: { uid: number; bs?: MessageStructureObject }[] = [];
    for await (const msg of client.fetch(uids.join(','), { bodyStructure: true, uid: true }, { uid: true })) {
      strukturen.push({ uid: msg.uid, bs: msg.bodyStructure });
    }
    for (const { uid, bs } of strukturen) {
      const plain = textTeil(bs, 'text/plain');
      const part = plain ?? textTeil(bs, 'text/html');
      if (!part) continue;
      try {
        const text = await leseDownload(await client.download(String(uid), part, { uid: true, maxBytes: 200_000 }));
        if (text !== null) texte.set(uid, { text, html: !plain });
      } catch {
        // Einzelne kaputte Mail soll den Sync nicht kippen.
      }
    }
    return texte;
  });
}

