import { withImapClient, fetchReplyTexts, alsDate } from './gmail.ts';
import { htmlToText } from '../lib/reply-kind.ts';
import type { PostfachMail } from '../lib/postfach.ts';

// IMAP-Seite des Postfach-Moduls (lib/postfach.ts ordnet ein, scripts/routes/postfach.ts
// liefert an die UI). Lesen ist read-only wie beim Gmail-Sync; einzig nach einer
// abgeschickten Antwort setzt markiereBeantwortet() Flags an GENAU dieser einen Mail,
// und beim Öffnen einer Absage setzt markiereGelesen() dort \Seen.

// References bringt das Envelope nicht mit — nötig für den Thread der Antwort.
const EXTRA_HEADER = ['references'];

// Rohe Header-Zeilen (gefaltet, RFC 5322) → name → Wert, Namen klein.
export function parseHeader(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const zeile of raw.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) {
    const i = zeile.indexOf(':');
    if (i > 0) out[zeile.slice(0, i).trim().toLowerCase()] = zeile.slice(i + 1).trim();
  }
  return out;
}

// Alle Mails seit since, neueste zuerst. Gedeckelt wird erst nach dem Einordnen (Route),
// sonst verdrängen Newsletter die Job-Mails.
export async function fetchPostfach(since: Date): Promise<PostfachMail[]> {
  return withImapClient(async client => {
    await client.mailboxOpen('INBOX', { readOnly: true });
    const mails: PostfachMail[] = [];
    for await (const msg of client.fetch({ since }, { envelope: true, uid: true, flags: true, headers: EXTRA_HEADER })) {
      const env = msg.envelope;
      const von = env?.from?.[0];
      if (!von?.address) continue;
      const h = parseHeader(msg.headers?.toString('utf8') ?? '');
      mails.push({
        uid: msg.uid,
        messageId: env?.messageId ?? null,
        references: (h.references ?? '').split(/\s+/).filter(Boolean),
        von: { name: von.name ?? '', adresse: von.address },
        antwortAn: env?.replyTo?.[0]?.address ?? null,
        betreff: env?.subject ?? '',
        datum: alsDate(env?.date).toISOString(),
        gelesen: msg.flags?.has('\\Seen') ?? false,
        beantwortet: msg.flags?.has('\\Answered') ?? false,
      });
    }
    return mails.sort((a, b) => b.datum.localeCompare(a.datum));
  });
}

// Text einer Mail, beim Öffnen nachgeladen (nicht für die ganze Liste). HTML-Mails
// ohne Text-Teil werden grob auf Text reduziert — die UI zeigt nie fremdes HTML an.
export async function fetchPostfachText(uid: number): Promise<string | null> {
  const t = (await fetchReplyTexts([uid])).get(uid);
  if (!t) return null;
  return (t.html ? htmlToText(t.text) : t.text).replace(/[ \t\r]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

// Beim Öffnen einer Absage im Postfach: nur \Seen, sonst nichts (Kevin: nur Absagen,
// alle anderen Mails bleiben in Gmail ungelesen, bis er sie selbst liest).
export async function markiereGelesen(uid: number): Promise<void> {
  await withImapClient(async client => {
    await client.mailboxOpen('INBOX');
    await client.messageFlagsAdd(String(uid), ['\\Seen'], { uid: true });
  });
}

// Nach dem Senden einer Antwort: wie in Gmail selbst gilt die Mail als gelesen und
// beantwortet. Einziger schreibender IMAP-Zugriff des Moduls.
export async function markiereBeantwortet(uid: number): Promise<void> {
  await withImapClient(async client => {
    await client.mailboxOpen('INBOX');
    await client.messageFlagsAdd(String(uid), ['\\Answered', '\\Seen'], { uid: true });
  });
}
