import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runAgent, executePending } from '../lib/chat/agent.ts';
import type { ChatFn, ChatTool } from '../lib/chat/agent.ts';
import type { ToolChatResult } from '../lib/llm/types.ts';

const spec = (name: string) => ({ name, description: name, parameters: { type: 'object', properties: {} } });

function tools(log: string[]): ChatTool[] {
  return [
    { spec: spec('count_jobs'), kind: 'lesen', run: async () => { log.push('count'); return { matched: 3 }; } },
    { spec: spec('start_filter'), kind: 'aendern', run: async args => { log.push(`filter ${args.mode}`); return 'gestartet'; }, describe: args => `Filterlauf ${args.mode} starten` },
    { spec: spec('broken'), kind: 'lesen', run: async () => { throw new Error('kaputt'); } },
  ];
}

// Antwortet der Reihe nach; merkt sich, was es gesehen hat.
function script(answers: ToolChatResult[]): { chat: ChatFn; seen: Parameters<ChatFn>[0][] } {
  const seen: Parameters<ChatFn>[0][] = [];
  let i = 0;
  return { seen, chat: async req => { seen.push(req); return answers[Math.min(i++, answers.length - 1)]; } };
}
const call = (name: string, args = '{}', id = 'c1') => ({ text: '', toolCalls: [{ id, name, arguments: args }] });
const say = (text: string) => ({ text, toolCalls: [] });
const base = { system: 'sys', history: [], newId: () => 'p1' };

test('runAgent: Lese-Tool läuft sofort, Ergebnis geht ans Modell, dann Text', async () => {
  const log: string[] = [];
  const { chat, seen } = script([call('count_jobs'), say('Du hast 3 Match-Jobs.')]);
  const turn = await runAgent({ ...base, chat, tools: tools(log), userText: 'wie viele?' });
  assert.equal(turn.reply, 'Du hast 3 Match-Jobs.');
  assert.deepEqual(log, ['count']);
  assert.deepEqual(turn.steps, [{ tool: 'count_jobs', args: {}, status: 'ok', detail: '{"matched":3}' }]);
  assert.deepEqual(seen[1].messages.at(-1), { role: 'tool', toolCallId: 'c1', content: '{"matched":3}' });
  assert.equal(seen[0].messages[0].content, 'sys');
  assert.deepEqual(turn.messages.map(m => m.role), ['user', 'assistant', 'tool', 'assistant']);
});

test('runAgent: ändernde Tools laufen NICHT, sondern werden Vorschlag', async () => {
  const log: string[] = [];
  const { chat, seen } = script([call('start_filter', '{"mode":"nimble"}'), say('Bitte bestätige den Filterlauf.')]);
  const turn = await runAgent({ ...base, chat, tools: tools(log), userText: 'filter mal' });
  assert.deepEqual(log, []);
  assert.deepEqual(turn.pending, [{ id: 'p1', tool: 'start_filter', kind: 'aendern', args: { mode: 'nimble' }, summary: 'Filterlauf nimble starten' }]);
  assert.equal(turn.steps[0].status, 'wartet');
  assert.match(seen[1].messages.at(-1)!.content, /wartet auf Bestätigung/);
});

test('executePending: erst hier läuft das ändernde Tool', async () => {
  const log: string[] = [];
  const r = await executePending({ id: 'p1', tool: 'start_filter', kind: 'aendern', args: { mode: 'regex' }, summary: '' }, tools(log));
  assert.deepEqual(r, { ok: true, detail: 'gestartet' });
  assert.deepEqual(log, ['filter regex']);
});

test('runAgent: unbekanntes Tool, kaputtes JSON und Wurf gehen als Fehler ans Modell', async () => {
  const { chat, seen } = script([
    { text: '', toolCalls: [{ id: 'a', name: 'gibts_nicht', arguments: '{}' }, { id: 'b', name: 'count_jobs', arguments: '{kaputt' }, { id: 'c', name: 'broken', arguments: '{}' }] },
    say('Da ging etwas schief.'),
  ]);
  const turn = await runAgent({ ...base, chat, tools: tools([]), userText: 'x' });
  assert.deepEqual(turn.steps.map(s => s.status), ['fehler', 'fehler', 'fehler']);
  const results = seen[1].messages.filter(m => m.role === 'tool').map(m => JSON.parse(m.content).fehler);
  assert.match(results[0], /Unbekanntes Tool/);
  assert.equal(results[2], 'kaputt');
});

test('runAgent: endlose Tool-Aufrufe → Abbruch nach maxRounds', async () => {
  const { chat, seen } = script([call('count_jobs')]);
  const turn = await runAgent({ ...base, chat, tools: tools([]), userText: 'x', maxRounds: 3 });
  assert.equal(seen.length, 3);
  assert.match(turn.reply, /im Kreis/);
});

test('runAgent: großes Ergebnis wird gekürzt', async () => {
  const big: ChatTool = { spec: spec('big'), kind: 'lesen', run: async () => 'x'.repeat(20_000) };
  const { chat, seen } = script([call('big'), say('ok')]);
  await runAgent({ ...base, chat, tools: [big], userText: 'x' });
  const content = seen[1].messages.at(-1)!.content;
  assert.ok(content.length < 12100);
  assert.match(content, /gekürzt/);
});
