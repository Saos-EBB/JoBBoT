import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ServerResponse } from 'node:http';
import { beginRun, finishRun, parseBodyOrDefault } from '../scripts/routes/runnable-route.ts';
import { createRunState } from '../scripts/routes/run-state.ts';
import { registerPipelineRun } from '../scripts/routes/pipeline-lock.ts';

function fakeRes(): { res: ServerResponse; calls: { status: number; body: unknown }[] } {
  const calls: { status: number; body: unknown }[] = [];
  const res = {
    writeHead(status: number) { calls.push({ status, body: undefined }); return res; },
    end(body: string) { calls[calls.length - 1].body = JSON.parse(body); },
  } as unknown as ServerResponse;
  return { res, calls };
}

test('beginRun: erster Aufruf startet, antwortet 200, ruft onStart auf', () => {
  const run = createRunState<{ n: number }>();
  const { res, calls } = fakeRes();
  let started = false;

  const runId = beginRun(res, run, () => { started = true; });

  assert.ok(runId);
  assert.equal(started, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].status, 200);
  assert.deepEqual(calls[0].body, { started: true, runId });
});

test('beginRun: zweiter Aufruf waehrend laufendem Lauf -> 409, onStart NICHT aufgerufen', () => {
  const run = createRunState<{ n: number }>();
  beginRun(fakeRes().res, run, () => {});

  const { res, calls } = fakeRes();
  let started = false;
  const runId = beginRun(res, run, () => { started = true; });

  assert.equal(runId, null);
  assert.equal(started, false);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].status, 409);
  assert.deepEqual(calls[0].body, { started: false, reason: 'already-running' });
});

test('finishRun: Erfolg -> run.succeed mit Ergebnis und optionalem Status', async () => {
  const run = createRunState<{ n: number }>();
  beginRun(fakeRes().res, run, () => {});

  await finishRun(run, async () => ({ result: { n: 3 }, status: 'stopped' as const }));

  assert.deepEqual(run.get(), { status: 'stopped', runId: run.get().runId, result: { n: 3 } });
});

test('finishRun: Standardstatus ist "done", wenn keiner angegeben wird', async () => {
  const run = createRunState<{ n: number }>();
  beginRun(fakeRes().res, run, () => {});

  await finishRun(run, async () => ({ result: { n: 1 } }));

  assert.equal(run.get().status, 'done');
});

test('finishRun: wirft die Arbeit einen Fehler, geht der Lauf auf "error" statt zu crashen', async () => {
  const run = createRunState<{ n: number }>();
  beginRun(fakeRes().res, run, () => {});

  await finishRun(run, async () => { throw new Error('kaputt'); });

  assert.equal(run.get().status, 'error');
  assert.equal(run.get().error, 'kaputt');
});

test('parseBodyOrDefault: gibt das geparste Ergebnis zurueck, wenn parse() nicht wirft', async () => {
  const result = await parseBodyOrDefault<{ sources?: string[] }>(async () => ({ sources: ['a'] }), {});
  assert.deepEqual(result, { sources: ['a'] });
});

test('parseBodyOrDefault: faellt auf den Default zurueck, wenn parse() wirft (kaputtes/fehlendes JSON)', async () => {
  const result = await parseBodyOrDefault<{ sources?: string[] }>(async () => { throw new SyntaxError('bad json'); }, {});
  assert.deepEqual(result, {});
});

test('beginRun mit Pipeline-Sperre: Auto und Einzel-Läufe schließen sich aus, Einzel-Läufe untereinander nicht', () => {
  const auto = createRunState<{ n: number }>();
  const scrape = createRunState<{ n: number }>();
  const filter = createRunState<{ n: number }>();
  registerPipelineRun('auto', auto);
  registerPipelineRun('scrape', scrape);
  registerPipelineRun('filter', filter);

  // Scrape läuft → Filter darf, Auto nicht.
  assert.ok(beginRun(fakeRes().res, scrape, () => {}, 'scrape'));
  assert.ok(beginRun(fakeRes().res, filter, () => {}, 'filter'));
  const blockiert = fakeRes();
  assert.equal(beginRun(blockiert.res, auto, () => {}, 'auto'), null);
  assert.equal(blockiert.calls[0].status, 409);
  assert.deepEqual(blockiert.calls[0].body, { started: false, reason: 'blocked', by: 'scrape' });
  assert.equal(auto.get().status, 'idle');

  // Beide fertig → Auto startet, danach ist Scrape gesperrt.
  scrape.succeed({ n: 0 });
  filter.succeed({ n: 0 });
  assert.ok(beginRun(fakeRes().res, auto, () => {}, 'auto'));
  const gesperrt = fakeRes();
  assert.equal(beginRun(gesperrt.res, scrape, () => {}, 'scrape'), null);
  assert.deepEqual(gesperrt.calls[0].body, { started: false, reason: 'blocked', by: 'auto' });
});
