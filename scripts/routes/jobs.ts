import type { IncomingMessage, ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { versende, InseratOffline } from '../../lib/versand.ts';
import { pruefeDomain } from '../../lib/mail-check.ts';
import { anschreibenHtml, pdfPfad, renderPdf } from '../../lib/anschreiben-pdf.ts';
import { profilFuer } from '../../lib/profile.ts';
import { config } from '../../config.ts';
import { respondJson, readJsonBody } from './http.ts';
import type { Ctx } from './context.ts';
import type { Job } from '../../scrapers/interface.ts';

export async function handleJobsRoutes(req: IncomingMessage, res: ServerResponse, url: URL, ctx: Ctx): Promise<boolean> {
  if (req.method === 'GET' && url.pathname === '/api/jobs') {
    const jobs = await ctx.storage.list();
    // brief lebt in data/anschreiben/{slug}.md, nicht im Job-JSON (siehe ADR-0001) —
    // hier server-seitig über storage.getBrief gejoint, damit die Liste im Client die
    // Anschreiben-Vorschau zeigen kann, ohne 282 Einzel-Requests zu feuern. Der Join ist
    // reines Lesen; SPEICHERN einer Bearbeitung ist ein eigener Schreibpfad.
    const withBriefs = await Promise.all(jobs.map(async job => ({ ...job, brief: await ctx.storage.getBrief(job) })));
    respondJson(res, 200, withBriefs);
    return true;
  }

  // Einzelner Job inkl. Brief — damit das UI einen frisch generierten Anschreiben-Job
  // sofort nachladen kann, statt am Batch-Ende die ganze Liste neu zu holen.
  const jobGetMatch = url.pathname.match(/^\/api\/jobs\/([a-f0-9]+)$/);
  if (req.method === 'GET' && jobGetMatch) {
    const job = await ctx.storage.get(jobGetMatch[1]);
    if (!job) { res.writeHead(404).end('Job nicht gefunden'); return true; }
    respondJson(res, 200, { ...job, brief: await ctx.storage.getBrief(job) });
    return true;
  }

  const jobPatchMatch = url.pathname.match(/^\/api\/jobs\/([a-f0-9]+)$/);
  if (req.method === 'POST' && jobPatchMatch) {
    const job = await ctx.storage.get(jobPatchMatch[1]);
    if (!job) { res.writeHead(404).end('Job nicht gefunden'); return true; }
    // status/fit (Aktionen entlang der Statusmaschine) und email (von Hand korrigierte
    // Empfängeradresse, siehe ui/app.tsx saveEmail) — keine serverseitige Allowlist,
    // weil dieser Server nur lokal auf localhost läuft und der Client ohnehin nie
    // andere Felder schickt.
    const patch: Partial<Job> = await readJsonBody<Partial<Pick<Job, 'status' | 'fit' | 'email'>>>(req);
    // Neue Adresse von Hand → gleich neu prüfen, sonst hinge das alte "tot" daran.
    if ('email' in patch && patch.email !== job.email) {
      patch.mailCheck = patch.email ? await pruefeDomain(patch.email) : undefined;
      patch.mailQuelle = patch.email ? 'hand' : undefined;
    }
    const updated = await ctx.storage.update(job.id, patch);
    respondJson(res, 200, updated);
    return true;
  }

  // Nachfass: eine Route für beide Wege, weil sich nur der letzte Schritt unterscheidet
  // (Entwurf anlegen vs. senden) — Betreff, Text und die Historie sind identisch.
  // Anders als /send ändert das den Status NICHT: die Bewerbung war schon gesendet und
  // bleibt es, ein Nachfass ist kein neuer Zustand, sondern ein weiterer Kontakt.
  const followUpMatch = url.pathname.match(/^\/api\/jobs\/([a-f0-9]+)\/followup$/);
  if (req.method === 'POST' && followUpMatch) {
    const job = await ctx.storage.get(followUpMatch[1]);
    if (!job) { res.writeHead(404).end('Job nicht gefunden'); return true; }
    let via: 'draft' | 'sent' = 'draft';
    try {
      via = (await readJsonBody<{ via?: 'draft' | 'sent' }>(req)).via === 'sent' ? 'sent' : 'draft';
    } catch {
      // kein Body — bleibt beim sichereren Entwurf
    }
    try {
      const updated = await versende({ job, art: 'nachfass', weg: via === 'sent' ? 'senden' : 'entwurf', storage: ctx.storage, profile: ctx.profile });
      respondJson(res, 200, updated);
    } catch (err) {
      // Inserat weg: kein Fehler im Versand, sondern ein Ergebnis — 409 mit offline-Flag,
      // damit die UI den Job aus der Nachfass-Liste nimmt.
      if (err instanceof InseratOffline) { respondJson(res, 409, { error: err.message, offline: true }); return true; }
      const message = err instanceof Error ? err.message : String(err);
      respondJson(res, 500, { error: `Nachfass fehlgeschlagen: ${message}` });
    }
    return true;
  }

  const apiDraftMatch = url.pathname.match(/^\/api\/jobs\/([a-f0-9]+)\/draft$/);
  if (req.method === 'POST' && apiDraftMatch) {
    const job = await ctx.storage.get(apiDraftMatch[1]);
    if (!job) { res.writeHead(404).end('Job nicht gefunden'); return true; }
    try {
      const updated = await versende({ job, art: 'bewerbung', weg: 'entwurf', storage: ctx.storage, profile: ctx.profile });
      respondJson(res, 200, updated);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      respondJson(res, 500, { error: `Entwurf fehlgeschlagen: ${message}` });
    }
    return true;
  }

  const briefMatch = url.pathname.match(/^\/api\/jobs\/([a-f0-9]+)\/brief$/);
  if (req.method === 'POST' && briefMatch) {
    const job = await ctx.storage.get(briefMatch[1]);
    if (!job) { res.writeHead(404).end('Job nicht gefunden'); return true; }
    const { text } = await readJsonBody<{ text: string }>(req);
    // Gegenstück zum Join in GET /api/jobs: brief lebt in data/anschreiben/{slug}.md,
    // nicht im Job-JSON, also schreibt eine Bearbeitung über storage.saveBrief statt
    // storage.update() — ein Status-Wechsel und eine Anschreiben-Bearbeitung sind zwei
    // unabhängige Schreibpfade, die zufällig denselben Job betreffen.
    await ctx.storage.saveBrief(job, text);
    respondJson(res, 200, { ok: true });
    return true;
  }

  // Anschreiben als PDF (lib/anschreiben-pdf.ts): POST erzeugt bzw. ersetzt die Datei,
  // GET liefert sie aus (inline, der Browser zeigt sie an).
  const pdfMatch = url.pathname.match(/^\/api\/jobs\/([a-f0-9]+)\/pdf$/);
  if (pdfMatch && (req.method === 'POST' || req.method === 'GET')) {
    const job = await ctx.storage.get(pdfMatch[1]);
    if (!job) { res.writeHead(404).end('Job nicht gefunden'); return true; }
    const path = pdfPfad(job);
    if (req.method === 'GET') {
      try {
        const buf = await readFile(path);
        res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${basename(path)}"` });
        res.end(buf);
      } catch {
        res.writeHead(404).end('Noch kein PDF erzeugt');
      }
      return true;
    }
    const brief = await ctx.storage.getBrief(job);
    if (!brief) { respondJson(res, 422, { error: 'Dieser Job hat noch kein Anschreiben' }); return true; }
    await renderPdf(anschreibenHtml(job, brief, profilFuer(job, ctx.profile), { datum: new Date(), email: config.gmailUser }), path);
    respondJson(res, 200, { datei: path, link: `/api/jobs/${job.id}/pdf` });
    return true;
  }

  return false;
}
