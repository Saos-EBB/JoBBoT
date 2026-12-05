import { appendFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { respondJson, readJsonBody } from './http.ts';
import type { Ctx, RouteHandler } from './context.ts';
import { fetchPostfach, fetchPostfachText, markiereBeantwortet, markiereGelesen } from '../../mail/postfach.ts';
import { MAIL_LOG_PATH } from '../../mail/gmail.ts';
import { standardTransport } from '../../lib/versand.ts';
import { ordneEin, zaehle, baueAntwort, type PostfachEintrag, type PostfachMail, type Zaehlung } from '../../lib/postfach.ts';
import { leseReplyKinds, replyKey } from '../../lib/reply-kind-jev.ts';
import type { ReplyKind } from '../../lib/reply-kind.ts';
import { logTimestamp } from '../../lib/log-timestamp.ts';
import type { MailTransport } from '../../mail/transport.ts';
import { schreibeAntwortVorschlag } from '../../lib/antwort-vorschlag.ts';
import type { Job } from '../../scrapers/interface.ts';
import type { ProfileData } from '../../lib/profile.ts';

export interface PostfachResponse { eintraege: PostfachEintrag[]; zaehlung: Zaehlung; tage: number }
// gelesen: true = die Mail wurde dabei in Gmail als gelesen markiert (nur Absagen).
export interface PostfachTextResponse { text: string | null; gelesen: boolean }
export interface PostfachAntwortBody { uid: number; text: string; zitieren?: boolean; weg: 'senden' | 'entwurf' }
export interface PostfachAntwortResponse { ok: true; weg: 'senden' | 'entwurf'; an: string; markiert: boolean }
export interface PostfachVorschlagBody { uid: number; jobId?: string | null }
export interface PostfachVorschlagResponse { text: string }

export type VorschlagSchreiber = (o: { betreff: string; text: string; job: Pick<Job, 'title' | 'company'> | null; profile: ProfileData }) => Promise<string>;

export interface PostfachDeps {
  fetchPostfach: (since: Date) => Promise<PostfachMail[]>;
  fetchText: (uid: number) => Promise<string | null>;
  markiere: (uid: number) => Promise<void>;
  markiereGelesen: (uid: number) => Promise<void>;
  transport: () => MailTransport;
  log: (zeile: string) => Promise<void>;
  replyKinds: () => Promise<Record<string, ReplyKind>>;
  vorschlag: VorschlagSchreiber;
}

const defaultDeps: PostfachDeps = {
  fetchPostfach,
  fetchText: fetchPostfachText,
  markiere: markiereBeantwortet,
  markiereGelesen,
  transport: standardTransport,
  log: zeile => appendFile(MAIL_LOG_PATH, zeile),
  replyKinds: () => leseReplyKinds(),
  vorschlag: schreibeAntwortVorschlag,
};

const TAGE_MAX = 365;
// Die UI soll nicht an einem Jahrespostfach ersticken; gezählt nach dem Aussortieren.
const MAX_EINTRAEGE = 500;

export function createPostfachRoutes(deps: PostfachDeps = defaultDeps): RouteHandler {
  // Letzte geladene Liste: die Antwort braucht Message-ID/References/Reply-To der Mail,
  // ohne dafür noch einmal das Postfach zu durchsuchen.
  const bekannt = new Map<number, PostfachMail>();
  // UIDs der Absagen aus der letzten Liste — nur die werden beim Öffnen in Gmail gelesen.
  const absagen = new Set<number>();

  return async (req: IncomingMessage, res: ServerResponse, url: URL, ctx: Ctx) => {
    if (!url.pathname.startsWith('/api/postfach')) return false;
    try {
      if (req.method === 'GET' && url.pathname === '/api/postfach') {
        const tage = Math.min(TAGE_MAX, Math.max(1, Number(url.searchParams.get('tage')) || 30));
        const since = new Date(Date.now() - tage * 86_400_000);
        const [mails, kinds, jobs] = await Promise.all([deps.fetchPostfach(since), deps.replyKinds(), ctx.storage.list()]);
        bekannt.clear();
        for (const m of mails) bekannt.set(m.uid, m);
        const artDerMail = (m: PostfachMail) => kinds[replyKey({ date: new Date(m.datum), from: m.von.adresse, subject: m.betreff })] ?? null;
        const eintraege = ordneEin(mails, jobs, { since, artDerMail }).slice(0, MAX_EINTRAEGE);
        absagen.clear();
        for (const e of eintraege) if (e.typ === 'antwort' && e.kategorie === 'absage') absagen.add(e.uid);
        respondJson(res, 200, { eintraege, zaehlung: zaehle(eintraege), tage } satisfies PostfachResponse);
        return true;
      }

      if (req.method === 'GET' && url.pathname === '/api/postfach/text') {
        const uid = Number(url.searchParams.get('uid'));
        if (!Number.isInteger(uid) || uid <= 0) { respondJson(res, 400, { error: 'uid fehlt' }); return true; }
        const text = await deps.fetchText(uid);
        // Absage geöffnet → auch in Gmail gelesen. Scheitert das, bleibt sie dort ungelesen;
        // der Text kommt trotzdem.
        let gelesen = false;
        if (absagen.has(uid) && !bekannt.get(uid)?.gelesen) {
          try {
            await deps.markiereGelesen(uid);
            gelesen = true;
            const m = bekannt.get(uid);
            if (m) bekannt.set(uid, { ...m, gelesen: true });
          } catch { /* nur Kosmetik */ }
        }
        respondJson(res, 200, { text, gelesen } satisfies PostfachTextResponse);
        return true;
      }

      // Antwort-Vorschlag (Gemma) für eine positive Rückmeldung. Schreibt nur Text zurück
      // ins Antwortfeld — gesendet wird über /antwort, nachdem Kevin ihn geprüft hat.
      if (req.method === 'POST' && url.pathname === '/api/postfach/antwort-vorschlag') {
        const body = await readJsonBody<Partial<PostfachVorschlagBody>>(req);
        const mail = typeof body.uid === 'number' ? bekannt.get(body.uid) : undefined;
        if (!mail) { respondJson(res, 409, { error: 'Mail nicht (mehr) bekannt — Postfach neu laden' }); return true; }
        const text = await deps.fetchText(mail.uid);
        if (!text?.trim()) { respondJson(res, 422, { error: 'Mail hat keinen lesbaren Text' }); return true; }
        const job = body.jobId ? await ctx.storage.get(body.jobId) : null;
        const vorschlag = await deps.vorschlag({ betreff: mail.betreff, text, job, profile: ctx.profile });
        respondJson(res, 200, { text: vorschlag } satisfies PostfachVorschlagResponse);
        return true;
      }

      if (req.method === 'POST' && url.pathname === '/api/postfach/antwort') {
        const body = await readJsonBody<Partial<PostfachAntwortBody>>(req);
        const mail = typeof body.uid === 'number' ? bekannt.get(body.uid) : undefined;
        if (!mail) { respondJson(res, 409, { error: 'Mail nicht (mehr) bekannt — Postfach neu laden' }); return true; }
        if (body.weg !== 'senden' && body.weg !== 'entwurf') { respondJson(res, 400, { error: 'weg muss senden oder entwurf sein' }); return true; }
        if (!body.text?.trim()) { respondJson(res, 400, { error: 'Antworttext ist leer' }); return true; }

        const original = body.zitieren ? await deps.fetchText(mail.uid) : null;
        const nachricht = baueAntwort(mail, body.text, original);
        const transport = deps.transport();
        if (body.weg === 'senden') await transport.sende(nachricht);
        else await transport.entwurf(nachricht);
        await deps.log(`\n- ${logTimestamp()}: postfach-${body.weg === 'senden' ? 'sent' : 'drafted'} — ${nachricht.subject} — ${nachricht.to}\n`);

        // Flags nur nach echtem Versand (nicht im Trockenlauf, nicht beim Entwurf).
        // Scheitert das Setzen, ist die Mail trotzdem raus — kein Fehler an die UI.
        let markiert = false;
        if (body.weg === 'senden' && transport.name !== 'trocken') {
          try { await deps.markiere(mail.uid); markiert = true; } catch { /* nur Kosmetik */ }
          bekannt.set(mail.uid, { ...mail, gelesen: true, beantwortet: true });
        }
        respondJson(res, 200, { ok: true, weg: body.weg, an: nachricht.to, markiert } satisfies PostfachAntwortResponse);
        return true;
      }
    } catch (err) {
      respondJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
      return true;
    }
    return false;
  };
}

export const handlePostfachRoutes = createPostfachRoutes();
