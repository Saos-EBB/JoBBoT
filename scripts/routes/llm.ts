import type { IncomingMessage, ServerResponse } from 'node:http';
import { ramStatus, type RamStatus, type Rolle } from '../../lib/llm/ram.ts';
import { respondJson } from './http.ts';
import type { Ctx } from './context.ts';

// GET /api/llm/ram?rollen=writer,filter → RamStatus[] — die UI fragt damit nach,
// bevor ein Lauf llama-server startet oder ein schlafendes Modell aufweckt.
export type RamResponse = RamStatus[];

export async function handleLlmRoutes(req: IncomingMessage, res: ServerResponse, url: URL, _ctx: Ctx): Promise<boolean> {
  if (req.method === 'GET' && url.pathname === '/api/llm/ram') {
    const rollen = (url.searchParams.get('rollen') ?? 'writer').split(',')
      .filter((r): r is Rolle => r === 'writer' || r === 'filter');
    const response: RamResponse = await Promise.all(rollen.map(ramStatus));
    respondJson(res, 200, response);
    return true;
  }
  return false;
}
