import { test } from 'node:test';
import assert from 'node:assert/strict';
import { useChat, statusZeile, wissenWarnung } from '../ui/hooks/chat.ts';
import { renderHook, act } from './render-hook.ts';

function withFetch(impl: (url: string, init?: RequestInit) => Promise<Partial<Response>>): () => void {
  const original = globalThis.fetch;
  globalThis.fetch = impl as typeof fetch;
  return () => { globalThis.fetch = original; };
}
const ok = (body: unknown, status = 200) => ({ ok: status < 300, status, json: async () => body });
const PENDING = { id: 'p1', tool: 'gmail_sync', kind: 'aendern', args: {}, summary: 'Gmail-Sync starten' };

function setup() {
  let changed = 0;
  const { result, unmount } = renderHook(() => useChat(() => { changed++; }), undefined);
  return { result, unmount, changed: () => changed };
}

test('send: eigene Nachricht, dann Tschobbos Antwort mit Vorschlag', async (t) => {
  t.after(withFetch(async () => ok({ reply: 'Soll ich?', steps: [], pending: [PENDING] })));
  const { result, unmount } = setup();
  await act(async () => { await result.current.send('sync mal gmail'); });
  const [du, tsch] = result.current.eintraege;
  assert.deepEqual(du, { von: 'du', text: 'sync mal gmail' });
  assert.equal(tsch.von, 'tschobbo');
  assert.equal(tsch.von === 'tschobbo' && tsch.vorschlaege[0].stand, 'offen');
  assert.equal(result.current.denkt, false);
  unmount();
});

test('send: Server-Fehler wird als Fehler-Eintrag gezeigt', async (t) => {
  t.after(withFetch(async () => ok({ error: 'Tschobbo antwortet noch auf die letzte Nachricht.' }, 409)));
  const { result, unmount } = setup();
  await act(async () => { await result.current.send('hi'); });
  assert.deepEqual(result.current.eintraege[1], { von: 'fehler', text: 'Tschobbo antwortet noch auf die letzte Nachricht.' });
  unmount();
});

test('antworte(ja): führt aus, markiert Ergebnis und lädt Jobs neu; nein lädt nichts', async (t) => {
  const bodies: unknown[] = [];
  t.after(withFetch(async (url, init) => {
    if (url === '/api/chat') return ok({ reply: 'x', steps: [], pending: [PENDING, { ...PENDING, id: 'p2' }] });
    bodies.push(JSON.parse(String(init?.body)));
    return ok({ ok: true, detail: '{"gelesen":4}' });
  }));
  const { result, unmount, changed } = setup();
  await act(async () => { await result.current.send('x'); });
  await act(async () => { await result.current.antworte('p1', true); });
  await act(async () => { await result.current.antworte('p2', false); });
  const tsch = result.current.eintraege[1];
  assert.ok(tsch.von === 'tschobbo');
  assert.deepEqual(tsch.vorschlaege.map(v => [v.stand, v.ok]), [['ja', true], ['nein', true]]);
  assert.deepEqual(bodies, [{ id: 'p1', ja: true }, { id: 'p2', ja: false }]);
  assert.equal(changed(), 1);
  unmount();
});

test('statusZeile: bereit → nichts, sonst ein erklärender Satz', () => {
  assert.equal(statusZeile({ modell: 'loaded', anderes: null, antwortet: false }), null);
  assert.match(statusZeile({ modell: 'loading', anderes: null, antwortet: false })!, /lädt/);
  assert.match(statusZeile({ modell: 'unloaded', anderes: 'nimble-9b-vulkan', antwortet: false })!, /JEV/);
  assert.match(statusZeile({ modell: 'down', anderes: null, antwortet: false })!, /aus/);
});

test('wissenWarnung: nur wenn das Info-Sheet über der Grenze liegt', () => {
  const s = { modell: 'loaded' as const, anderes: null, antwortet: false, wissenMax: 2000 };
  assert.equal(wissenWarnung({ ...s, wissenTokens: 900 }), null);
  assert.match(wissenWarnung({ ...s, wissenTokens: 2400 })!, /~2400 Tokens/);
});
