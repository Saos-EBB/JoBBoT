import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createChatSession, systemPrompt } from '../lib/chat/session.ts';
import type { ChatFn, ChatTool } from '../lib/chat/agent.ts';
import { tmpDir, rmTmp } from './helpers.ts';

const spec = (name: string) => ({ name, description: name, parameters: { type: 'object', properties: {} } });

function setup(t: { after: (fn: () => Promise<void>) => void }, answers: string[] = []) {
  const log: string[] = [];
  const calls: Parameters<ChatFn>[0][] = [];
  const tools: ChatTool[] = [
    { spec: spec('gmail_sync'), kind: 'aendern', run: async () => { log.push('sync'); return { gelesen: 4 }; }, describe: () => 'Gmail-Sync starten' },
    { spec: spec('count_jobs'), kind: 'lesen', run: async () => ({ gesamt: 7 }) },
  ];
  let i = 0;
  const chat: ChatFn = async req => { calls.push(req); return { text: answers[i++] ?? 'ok', toolCalls: [] }; };
  return tmpDir().then(dir => {
    t.after(() => rmTmp(dir));
    const session = createChatSession({ chat, tools, dir, now: () => new Date('2026-10-20T14:03:00') });
    return { session, log, calls, dir };
  });
}

test('systemPrompt: nennt das heutige Datum und die Rolle', () => {
  const p = systemPrompt(new Date('2026-10-20T12:00:00'));
  assert.match(p, /20\. Oktober 2026/);
  assert.match(p, /Tschobbo/);
  assert.match(p, /nie selbst aus/);
});

test('systemPrompt: Persönlichkeit nach den Regeln, Datum ganz hinten', () => {
  const p = systemPrompt(new Date('2026-10-20T12:00:00'), { persoenlichkeit: 'Du bist frech.' });
  assert.ok(p.indexOf('nie selbst aus') < p.indexOf('## Persönlichkeit\nDu bist frech.'));
  assert.ok(p.trimEnd().endsWith('20. Oktober 2026.'));
  assert.ok(!systemPrompt(new Date()).includes('Persönlichkeit\n'));
});

test('systemPrompt: Info-Sheet nach der Persönlichkeit, vor dem Datum', () => {
  const p = systemPrompt(new Date('2026-10-20T12:00:00'), { persoenlichkeit: 'P', wissen: '- Neue Runde: Scrape → Filter' });
  assert.ok(p.indexOf('## Persönlichkeit') < p.indexOf('## Wissen (Info-Sheet)'));
  assert.ok(p.indexOf('Neue Runde') < p.indexOf('Heute ist'));
});

test('Session liest die Persönlichkeit bei jeder Runde frisch', async (t) => {
  let ton = 'Version 1';
  const seen: string[] = [];
  const dir = await tmpDir();
  t.after(() => rmTmp(dir));
  const session = createChatSession({ chat: async req => { seen.push(req.messages[0].content); return { text: 'ok', toolCalls: [] }; }, tools: [], dir, persoenlichkeit: () => ton });
  await session.send('hi');
  ton = 'Version 2';
  await session.send('nochmal');
  assert.match(seen[0], /Version 1/);
  assert.match(seen[1], /Version 2/);
});

test('Stichwort: Vorschlag ohne Modellaufruf, erst confirm führt aus', async (t) => {
  const { session, log, calls } = await setup(t);
  const a = await session.send('sync mal gmail');
  assert.equal(calls.length, 0);
  assert.equal(a.pending.length, 1);
  assert.equal(a.pending[0].summary, 'Gmail-Sync starten');
  assert.deepEqual(log, []);
  assert.deepEqual(await session.confirm(a.pending[0].id, true), { ok: true, detail: '{"gelesen":4}' });
  assert.deepEqual(log, ['sync']);
  assert.match((await session.confirm(a.pending[0].id, true)).detail, /gibt es nicht mehr/);
});

test('Derselbe Vorschlag zweimal → nur eine offene Karte', async (t) => {
  const { session } = await setup(t);
  assert.equal((await session.send('sync mal gmail')).pending.length, 1);
  assert.equal((await session.send('gmail sync')).pending.length, 0);
});

test('Frage geht ans Modell, Verlauf und Bestätigungen wandern mit', async (t) => {
  const { session, calls } = await setup(t, ['Du hast 7 Jobs.', 'Passt.']);
  const a = await session.send('wie viele jobs hab ich?');
  assert.equal(a.reply, 'Du hast 7 Jobs.');
  const p = (await session.send('sync mal gmail')).pending[0];
  await session.confirm(p.id, false);
  await session.send('und jetzt?');
  const last = calls.at(-1)!.messages;
  assert.equal(last[0].role, 'system');
  assert.ok(last.some(m => m.content === 'wie viele jobs hab ich?'));
  assert.ok(last.some(m => m.content === '[Abgelehnt: Gmail-Sync starten]'));
});

test('Protokoll landet als Markdown in session-<datum-zeit>.md', async (t) => {
  const { session } = await setup(t, ['Hallo!']);
  await session.send('hi');
  assert.match(session.file, /session-2026-10-20_14-03-00\.md$/);
  const md = await readFile(session.file, 'utf8');
  assert.match(md, /^# Tschobbo-Chat/);
  assert.match(md, /Du\n\nhi\n\n## Tschobbo\n\nHallo!/);
});
