import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { JsonStore } from '../storage/json-store.ts';
import { loadProfile } from '../lib/profile.ts';
import type { Ctx, RouteHandler } from './routes/context.ts';
import { handleJobsRoutes } from './routes/jobs.ts';
import { handleCalendarRoutes } from './routes/calendar.ts';
import { handleAttachmentRoutes } from './routes/attachment.ts';
import { handleCcRoutes } from './routes/cc.ts';
import { handleConfigRoutes } from './routes/config.ts';
import { handleDuplicatesRoutes } from './routes/duplicates.ts';
import { handleScrapeRoutes } from './routes/scrape.ts';
import { handleFilterRoutes } from './routes/filter.ts';
import { handleAnschreibenRoutes } from './routes/anschreiben.ts';
import { handleAutoRoutes } from './routes/auto.ts';
import { handleChatRoutes } from './routes/chat.ts';
import { handleGmailRoutes } from './routes/gmail.ts';
import { handleNachweisRoutes } from './routes/nachweis.ts';
import { handleLlmRoutes } from './routes/llm.ts';
import { handleFormularRoutes } from './routes/formular.ts';
import { handlePostfachRoutes } from './routes/postfach.ts';
import { handleOfflineCheckRoutes } from './routes/offline-check.ts';
import { setStartFrage } from '../lib/llm/local-server.ts';

function portFromArgs(): string | undefined {
  const flag = process.argv.find(a => a === '--port' || a.startsWith('--port='));
  if (!flag) return undefined;
  if (flag.includes('=')) return flag.split('=')[1];
  return process.argv[process.argv.indexOf(flag) + 1];
}

const PORT = Number(portFromArgs() ?? process.env.UI_PORT ?? 3000);
const ctx: Ctx = { storage: new JsonStore(), profile: loadProfile() };

// Whitelist statt generischem File-Server — ui-server.ts liefert sonst nur die
// eine hartkodierte /app.js-Route (aus ui/dist/), kein Static-Handler existiert
// bereits (siehe docs/architecture.md, Tschobbo-Entscheidung 2). Feste Pfade,
// kein Verzeichnis-Traversal möglich.
const TSCHOBBO_ASSETS = new Map<string, { path: string; type: string }>([
  ['/tschobbo-sheet.png', { path: join(import.meta.dirname, '..', 'ui', 'tschobbo-sheet.png'), type: 'image/png' }],
  // Erstes Frame aus tschobbo-sheet.png, auf 64×64 zugeschnitten.
  ['/favicon.png', { path: join(import.meta.dirname, '..', 'ui', 'favicon.png'), type: 'image/png' }],
  // Meme im Filter-Tab, sichtbar solange JEV als Filtermodus gewählt ist.
  ['/jev.webp', { path: join(import.meta.dirname, '..', 'ui', 'jev.webp'), type: 'image/webp' }],
  ['/tschobbo-blobs.png', { path: join(import.meta.dirname, '..', 'ui', 'tschobbo-blobs.png'), type: 'image/png' }],
  ['/tschobbo.js', { path: join(import.meta.dirname, '..', 'ui', 'tschobbo.js'), type: 'text/javascript; charset=utf-8' }],
  ['/tschobbo-session.js', { path: join(import.meta.dirname, '..', 'ui', 'tschobbo-session.js'), type: 'text/javascript; charset=utf-8' }],
  ['/tschobbo-blobs.js', { path: join(import.meta.dirname, '..', 'ui', 'tschobbo-blobs.js'), type: 'text/javascript; charset=utf-8' }],
]);

// Ressourcen-Routenmodule (scripts/routes/*.ts), der Reihe nach probiert — jedes meldet
// per Rückgabewert, ob es die Anfrage bedient hat. Statische Routen (Index-HTML,
// Tschobbo-Assets, app.js) bleiben hier im Dispatcher, weil sie keine eigene Domäne sind.
const routeHandlers: RouteHandler[] = [
  handleJobsRoutes,
  handleLlmRoutes,
  handleCalendarRoutes,
  handleAttachmentRoutes,
  handleCcRoutes,
  handleConfigRoutes,
  handleDuplicatesRoutes,
  handleScrapeRoutes,
  handleFilterRoutes,
  handleAnschreibenRoutes,
  handleAutoRoutes,
  handleChatRoutes,
  handleGmailRoutes,
  handleNachweisRoutes,
  handleFormularRoutes,
  handlePostfachRoutes,
  handleOfflineCheckRoutes,
];

// Die UI fragt im Browser nach, bevor ein Lauf llama-server weckt (ui/hooks/ram-frage.ts) —
// hier also ohne zweite Frage im Terminal, an der der Request hängen bliebe.
setStartFrage(async () => true);

// Schutz gegen CSRF und DNS-Rebinding: die API hört nur auf localhost, ist aber aus jedem
// offenen Browser-Tab erreichbar. Host und Origin müssen daher zu diesem Server gehören.
const ERLAUBTE_HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]);
const ERLAUBTE_ORIGINS = new Set([`http://localhost:${PORT}`, `http://127.0.0.1:${PORT}`]);
// UI_HOST=0.0.0.0 (LAN-Betrieb): Host ist nicht festnagelbar, dann gilt Origin-Host == Host.
const OFFENE_HOSTS = process.env.UI_HOST === '0.0.0.0';

function apiGuard(req: import('node:http').IncomingMessage, url: URL): { status: number; msg: string } | null {
  if (!url.pathname.startsWith('/api/')) return null;
  const host = req.headers.host ?? '';
  if (!OFFENE_HOSTS && !ERLAUBTE_HOSTS.has(host)) return { status: 403, msg: 'Host nicht erlaubt' };
  // /api/formular/* ruft das Userscript per GM_xmlhttpRequest (Firefox: Origin
  // moz-extension://…); dort schützt der Pflicht-Header X-Jobbot-Formular (routes/formular.ts).
  const istFormular = url.pathname.startsWith('/api/formular/');
  const origin = req.headers.origin;
  if (origin !== undefined && !istFormular) {
    let ok = false;
    if (OFFENE_HOSTS) { try { ok = new URL(origin).host === host; } catch { ok = false; } }
    else ok = ERLAUBTE_ORIGINS.has(origin);
    if (!ok) return { status: 403, msg: 'Origin nicht erlaubt' };
  }
  const cl = req.headers['content-length'];
  const hatBody = (cl !== undefined && cl !== '0') || req.headers['transfer-encoding'] !== undefined;
  const istUpload = url.pathname === '/api/attachment'; // Roh-Datei (PDF), kein JSON
  if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS' && hatBody && !istUpload) {
    const ct = (req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
    if (ct !== 'application/json') return { status: 415, msg: 'Content-Type application/json erforderlich' };
  }
  return null;
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://localhost:${PORT}`);

  const blocked = apiGuard(req, url);
  if (blocked) { res.writeHead(blocked.status, { 'Content-Type': 'text/plain; charset=utf-8' }).end(blocked.msg); return; }

  if (req.method === 'GET' && url.pathname === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><html><head><meta charset="utf-8"><title>JoBBoT</title><link rel="icon" type="image/png" href="/favicon.png"></head>'
      + '<body><div id="root"></div><script type="module" src="/app.js"></script>'
      + '<script type="module" src="/tschobbo.js"></script></body></html>');
    return;
  }

  if (req.method === 'GET' && TSCHOBBO_ASSETS.has(url.pathname)) {
    const asset = TSCHOBBO_ASSETS.get(url.pathname)!;
    try {
      const data = await readFile(asset.path);
      res.writeHead(200, { 'Content-Type': asset.type });
      res.end(data);
    } catch {
      res.writeHead(404).end();
    }
    return;
  }

  if (req.method === 'GET' && url.pathname === '/app.js') {
    try {
      const js = await readFile(join(import.meta.dirname, '..', 'ui', 'dist', 'app.js'), 'utf8');
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' });
      res.end(js);
    } catch {
      res.writeHead(404).end('app.js nicht gebaut — npm run build:ui');
    }
    return;
  }

  for (const handle of routeHandlers) {
    if (await handle(req, res, url, ctx)) return;
  }

  res.writeHead(404).end('Not found');
});

// Nur auf localhost: die API liefert persönliche Daten und kann senden, ohne Login.
// UI_HOST=0.0.0.0 öffnet sie bewusst fürs Netz (z. B. vom Handy aus).
const HOST = process.env.UI_HOST ?? '127.0.0.1';
server.listen(PORT, HOST, () => console.log(`JobBot UI: http://localhost:${PORT}`));
