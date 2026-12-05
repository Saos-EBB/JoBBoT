import type { IncomingMessage, ServerResponse } from 'node:http';
import { getProvider } from '../../lib/llm/index.ts';
import { createChatSession, type ChatSession } from '../../lib/chat/session.ts';
import { createChatTools, httpApi } from '../../lib/chat/tools.ts';
import { leseDatei, schaetzeTokens, WISSEN_MAX_TOKENS } from '../../lib/chat/wissen.ts';
import { respondJson, readJsonBody } from './http.ts';
import type { ChatFn } from '../../lib/chat/agent.ts';
import type { Ctx } from './context.ts';

// Tschobbo-Chat (lib/chat/): eine Sitzung pro Server, ein Turn zur Zeit.
//   POST /api/chat          { text }        → { reply, steps, pending }
//   POST /api/chat/confirm  { id, ja }      → { ok, detail }
//   POST /api/chat/new                      → neue Sitzung (neue Protokolldatei)
//   POST /api/chat/warmup                   → Modell im Hintergrund laden + Cache füllen
//   GET  /api/chat/status                   → { modell, antwortet, anderes, wissenTokens, wissenMax }

let session: ChatSession | null = null;
let busy = false;
let warming = false;

function newSession(origin: string): ChatSession {
  const llm = getProvider();
  const chat: ChatFn = async req => {
    if (!llm.chatTools) throw new Error(`Das LLM-Backend "${llm.name}" kann keine Tools aufrufen.`);
    await llm.ensureReady();
    // Chat und Anschreiben teilen sich das Writer-Preset, damit dazwischen kein Modellwechsel liegt.
    return llm.chatTools({ ...req, model: llm.resolveModels().writer, think: false, temperature: 0.3 });
  };
  return createChatSession({ chat, tools: createChatTools(httpApi(origin)) });
}

export async function handleChatRoutes(req: IncomingMessage, res: ServerResponse, url: URL, _ctx: Ctx): Promise<boolean> {
  if (!url.pathname.startsWith('/api/chat')) return false;

  if (req.method === 'GET' && url.pathname === '/api/chat/status') {
    const llm = getProvider();
    const models = llm.modelStatus ? await llm.modelStatus(llm.resolveModels().writer) : { status: 'loaded' as const, other: null };
    respondJson(res, 200, { modell: warming ? 'loading' : models.status, anderes: models.other, antwortet: busy, wissenTokens: schaetzeTokens(leseDatei('wissen.md')), wissenMax: WISSEN_MAX_TOKENS });
    return true;
  }
  if (req.method !== 'POST') return false;

  if (url.pathname === '/api/chat/warmup') {
    session ??= newSession(url.origin);
    if (!busy && !warming) {
      warming = true;
      session.warmup().catch(err => console.warn(`[chat] Vorladen fehlgeschlagen: ${err instanceof Error ? err.message : err}`)).finally(() => { warming = false; });
    }
    respondJson(res, 202, { ok: true });
    return true;
  }

  if (url.pathname === '/api/chat/new') {
    session = newSession(url.origin);
    respondJson(res, 200, { ok: true });
    return true;
  }

  if (url.pathname === '/api/chat/confirm') {
    const { id, ja } = await readJsonBody<{ id: string; ja: boolean }>(req);
    if (!session) { respondJson(res, 404, { error: 'Keine Chat-Sitzung' }); return true; }
    respondJson(res, 200, await session.confirm(id, ja === true));
    return true;
  }

  if (url.pathname === '/api/chat') {
    const { text } = await readJsonBody<{ text?: string }>(req);
    if (!text?.trim()) { respondJson(res, 400, { error: 'Leere Nachricht' }); return true; }
    if (busy) { respondJson(res, 409, { error: 'Tschobbo antwortet noch auf die letzte Nachricht.' }); return true; }
    session ??= newSession(url.origin);
    busy = true;
    try {
      respondJson(res, 200, await session.send(text.trim()));
    } catch (err) {
      respondJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
    } finally {
      busy = false;
    }
    return true;
  }
  return false;
}
