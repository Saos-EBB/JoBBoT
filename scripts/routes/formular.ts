import type { IncomingMessage, ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { formularPaket, sucheJobs } from '../../lib/formular.ts';
import { baueAnhang, type AnhangArt } from '../../lib/versand-anhaenge.ts';
import { anhangWennVorhanden, type Anhang } from '../../lib/attachment.ts';
import { loadLebenslauf, type Lebenslauf } from '../../lib/lebenslauf.ts';
import { profilFuer } from '../../lib/profile.ts';
import { config } from '../../config.ts';
import { respondJson, readJsonBody } from './http.ts';
import type { Ctx } from './context.ts';
import type { Job } from '../../scrapers/interface.ts';

// Routen fürs Formular-Panel (userscript/jobbot-formular.user.js). Das Panel läuft auf
// fremden Seiten; jede Anfrage muss deshalb den Header X-Jobbot-Formular tragen. Eine
// fremde Webseite kann den nicht ohne CORS-Preflight setzen, und den beantwortet dieser
// Server nie — so kann keine Seite im Browser still Jobs abfragen oder als gesendet markieren.
export const FORMULAR_HEADER = 'x-jobbot-formular';

// Der Job, den die UI zuletzt per "Formular öffnen" gewählt hat. Nur im Speicher: nach
// einem Neustart sucht man ihn im Panel einfach wieder.
let aktiv: string | null = null;

const ARTEN: AnhangArt[] = ['anschreiben', 'lebenslauf', 'tech'];

// Formularfelder (Kontakt) immer aus der deutschen Fassung — deren Schlüssel kennt
// lib/formular.ts. Die PDFs in der Sprache des Briefs (job.sprache).
function lebenslaufOderNull(sprache: Job['sprache'] = 'de'): Lebenslauf | null {
  try { return loadLebenslauf(undefined, sprache); } catch { return null; }
}

async function paket(job: Job, ctx: Ctx) {
  return formularPaket(job, ctx.profile, lebenslaufOderNull(), await ctx.storage.getBrief(job), config.gmailUser);
}

export async function handleFormularRoutes(req: IncomingMessage, res: ServerResponse, url: URL, ctx: Ctx): Promise<boolean> {
  if (!url.pathname.startsWith('/api/formular')) return false;
  if (!req.headers[FORMULAR_HEADER]) {
    respondJson(res, 403, { error: `Header ${FORMULAR_HEADER} fehlt` });
    return true;
  }

  if (url.pathname === '/api/formular/aktiv') {
    if (req.method === 'POST') {
      const { id } = await readJsonBody<{ id: string }>(req);
      const job = await ctx.storage.get(id);
      if (!job) { respondJson(res, 404, { error: 'Job nicht gefunden' }); return true; }
      aktiv = job.id;
      respondJson(res, 200, await paket(job, ctx));
      return true;
    }
    const job = aktiv ? await ctx.storage.get(aktiv) : null;
    if (!job) { respondJson(res, 404, { error: 'Kein aktiver Job' }); return true; }
    respondJson(res, 200, await paket(job, ctx));
    return true;
  }

  if (req.method === 'GET' && url.pathname === '/api/formular/suche') {
    const treffer = sucheJobs(await ctx.storage.list(), url.searchParams.get('q') ?? '');
    respondJson(res, 200, treffer.map(j => ({ id: j.id, title: j.title, company: j.company, status: j.status })));
    return true;
  }

  const m = url.pathname.match(/^\/api\/formular\/([a-f0-9]+)(?:\/(anhang)\/([a-z]+)|\/(abgeschickt))?$/);
  if (!m) { respondJson(res, 404, { error: 'Unbekannte Formular-Route' }); return true; }
  const job = await ctx.storage.get(m[1]);
  if (!job) { respondJson(res, 404, { error: 'Job nicht gefunden' }); return true; }

  if (req.method === 'GET' && !m[2] && !m[4]) {
    respondJson(res, 200, await paket(job, ctx));
    return true;
  }

  if (req.method === 'GET' && m[2]) {
    const art = m[3] as AnhangArt;
    if (!ARTEN.includes(art)) { respondJson(res, 404, { error: `Unbekannter Anhang: ${art}` }); return true; }
    let anhang: Anhang | null;
    const cv = lebenslaufOderNull(job.sprache);
    try {
      if (cv) {
        const brief = (await ctx.storage.getBrief(job))?.trim() ?? '';
        if (art === 'anschreiben' && !brief) { respondJson(res, 422, { error: 'Dieser Job hat noch kein Anschreiben' }); return true; }
        anhang = await baueAnhang(art, job, profilFuer(job, ctx.profile), brief, cv);
      } else {
        // Ohne config/lebenslauf.json gibt es nur den hochgeladenen Lebenslauf.
        anhang = art === 'lebenslauf' ? (await anhangWennVorhanden())[0] ?? null : null;
      }
    } catch (err) {
      respondJson(res, 500, { error: `PDF fehlgeschlagen: ${err instanceof Error ? err.message : String(err)}` });
      return true;
    }
    if (!anhang) { respondJson(res, 404, { error: 'Diesen Anhang gibt es für den Job nicht' }); return true; }
    res.writeHead(200, {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${anhang.filename}"`,
    });
    res.end(await readFile(anhang.path));
    return true;
  }

  // Von Hand im Formular abgeschickt → wie "Direkt senden", nur ohne Mail: gesendet + sentAt.
  if (req.method === 'POST' && m[4]) {
    if (job.status === 'gesendet') { respondJson(res, 409, { error: 'Bewerbung ist bereits als gesendet markiert' }); return true; }
    const updated = await ctx.storage.update(job.id, { status: 'gesendet', sentAt: new Date().toISOString(), sentVia: 'formular' });
    respondJson(res, 200, updated);
    return true;
  }

  respondJson(res, 405, { error: 'Methode nicht erlaubt' });
  return true;
}
