import type { ToolCall, ToolChatMessage, ToolChatRequest, ToolChatResult, ToolSpec } from '../llm/types.ts';

// Agent-Schleife des Chats: Modell antwortet mit Text oder Tool-Aufrufen, Aufrufe werden
// ausgeführt und zurückgegeben, bis das Modell nur noch Text schreibt.
//
// Die Rechte stehen hier im Code, nicht im Prompt: Ein Tool der Art "lesen" läuft sofort.
// "aendern" und "aussen" laufen NIE in der Schleife — sie werden zu einem Vorschlag
// (Pending), den der Nutzer im Zustimmungsfenster bestätigt (executePending). Das Modell
// sieht nur "wartet auf Bestätigung".

export type ToolKind = 'lesen' | 'aendern' | 'aussen';

export interface ChatTool {
  spec: ToolSpec;
  kind: ToolKind;
  // Wirft bei falschen Argumenten oder Fehlern; die Meldung geht ans Modell zurück.
  run(args: Record<string, unknown>): Promise<unknown>;
  // Ein Satz fürs Zustimmungsfenster ("Filterlauf mit JEV für alle Jobs starten"); darf
  // nachschlagen (z. B. den Jobtitel zur id).
  describe?(args: Record<string, unknown>): string | Promise<string>;
}

export interface Pending {
  id: string;
  tool: string;
  kind: ToolKind;
  args: Record<string, unknown>;
  summary: string;
}

// Was im Chat sichtbar wird: jeder Aufruf mit Ergebnis, Fehler oder Vorschlag.
export interface Step {
  tool: string;
  args: Record<string, unknown>;
  status: 'ok' | 'fehler' | 'wartet';
  detail: string;
}

export interface AgentTurn {
  reply: string;
  steps: Step[];
  pending: Pending[];
  // Alles, was in diesem Turn zum Verlauf dazukam (User-Nachricht, Aufrufe, Ergebnisse,
  // Antwort) — der Aufrufer hängt es an seinen Verlauf.
  messages: ToolChatMessage[];
}

export type ChatFn = (req: Pick<ToolChatRequest, 'messages' | 'tools' | 'maxTokens'>) => Promise<ToolChatResult>;

export interface AgentOptions {
  chat: ChatFn;
  system: string;
  history: ToolChatMessage[];
  userText: string;
  tools: ChatTool[];
  maxRounds?: number;
  newId?: () => string;
}

// Tool-Ergebnisse können groß sein (Jobliste); mehr frisst den Kontext.
// 12000 reicht für Lebenslauf (~7000) + Inserat beim Lebenslauf-Check.
const MAX_RESULT_CHARS = 12000;

function parseArgs(raw: string): Record<string, unknown> {
  const parsed = JSON.parse(raw || '{}');
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Argumente sind kein JSON-Objekt');
  return parsed as Record<string, unknown>;
}

function asText(result: unknown): string {
  const text = typeof result === 'string' ? result : JSON.stringify(result);
  return text.length > MAX_RESULT_CHARS ? `${text.slice(0, MAX_RESULT_CHARS)} …(gekürzt)` : text;
}

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

export async function runAgent(opts: AgentOptions): Promise<AgentTurn> {
  const { chat, system, history, userText, tools, maxRounds = 6 } = opts;
  let counter = 0;
  const newId = opts.newId ?? (() => `p${Date.now().toString(36)}${counter++}`);
  const byName = new Map(tools.map(t => [t.spec.name, t]));
  const added: ToolChatMessage[] = [{ role: 'user', content: userText }];
  const steps: Step[] = [];
  const pending: Pending[] = [];

  for (let round = 0; round < maxRounds; round++) {
    const result = await chat({ messages: [{ role: 'system', content: system }, ...history, ...added], tools: tools.map(t => t.spec) });
    if (result.toolCalls.length === 0) {
      added.push({ role: 'assistant', content: result.text });
      return { reply: result.text, steps, pending, messages: added };
    }
    added.push({ role: 'assistant', content: result.text, toolCalls: result.toolCalls });
    for (const call of result.toolCalls) {
      added.push({ role: 'tool', toolCallId: call.id, content: await handleCall(call) });
    }
  }
  const reply = 'Ich drehe mich gerade im Kreis und höre hier auf. Formulier die Frage gern anders.';
  added.push({ role: 'assistant', content: reply });
  return { reply, steps, pending, messages: added };

  async function handleCall(call: ToolCall): Promise<string> {
    const tool = byName.get(call.name);
    let args: Record<string, unknown> = {};
    try {
      if (!tool) throw new Error(`Unbekanntes Tool "${call.name}"`);
      args = parseArgs(call.arguments);
      if (tool.kind !== 'lesen') {
        const summary = (await tool.describe?.(args)) ?? `${call.name} ${JSON.stringify(args)}`;
        pending.push({ id: newId(), tool: call.name, kind: tool.kind, args, summary });
        steps.push({ tool: call.name, args, status: 'wartet', detail: summary });
        // Deutlich, sonst schreibt das Modell "hab ich gemacht", bevor jemand bestätigt hat.
        return JSON.stringify({ status: 'noch NICHT ausgeführt, wartet auf Bestätigung durch den Nutzer', vorschlag: summary });
      }
      const text = asText(await tool.run(args));
      steps.push({ tool: call.name, args, status: 'ok', detail: text.slice(0, 200) });
      return text;
    } catch (err) {
      steps.push({ tool: call.name, args, status: 'fehler', detail: errorText(err) });
      return JSON.stringify({ fehler: errorText(err) });
    }
  }
}

// Nach "Ja, mach": den Vorschlag wirklich ausführen. Nur hier laufen ändernde Tools.
export async function executePending(p: Pending, tools: ChatTool[]): Promise<{ ok: boolean; detail: string }> {
  const tool = tools.find(t => t.spec.name === p.tool);
  if (!tool) return { ok: false, detail: `Unbekanntes Tool "${p.tool}"` };
  try {
    return { ok: true, detail: asText(await tool.run(p.args)) };
  } catch (err) {
    return { ok: false, detail: errorText(err) };
  }
}
