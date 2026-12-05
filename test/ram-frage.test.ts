import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ramFrageText } from '../ui/hooks/ram-frage.ts';
import { modellDatei, verfuegbarGb, type RamStatus } from '../lib/llm/ram.ts';

const st = (o: Partial<RamStatus>): RamStatus => ({ rolle: 'writer', model: 'gemma4-26b-cpu', status: 'loaded', anderes: null, modellGb: 15, verfuegbarGb: 22, ...o });

test('ramFrageText: alles wach → keine Frage', () => {
  assert.equal(ramFrageText('Tschobbo', [st({})]), null);
  assert.equal(ramFrageText('Tschobbo', [st({ status: 'loading' })]), null);
});

test('ramFrageText: schlafend/aus → Frage mit Größe, verfügbarem RAM, Server-Start', () => {
  const t = ramFrageText('Der Auto-Lauf', [st({ status: 'down' }), st({ rolle: 'filter', model: 'nimble', status: 'down', modellGb: 9.5 })])!;
  assert.ok(t.startsWith('Der Auto-Lauf weckt llama auf.'));
  assert.ok(t.includes('llama-server ist aus'));
  assert.ok(t.includes('~15 GB + ~2,5 GB Kontext'));
  assert.ok(t.includes('JEV (Filter, Bereich, Antwort-Art): ~9.5 GB'));
  assert.ok(t.includes('nie beide zugleich'));
  assert.ok(t.includes('Gerade verfügbar: 22 GB'));
  const nurWriter = ramFrageText('Tschobbo', [st({ status: 'unloaded' })])!;
  assert.ok(!nurWriter.includes('llama-server ist aus'));
});

test('modellDatei: Preset-Abschnitt → GGUF-Pfad mit MODELS_DIR', () => {
  const ini = '[*]\nc = 4096\n\n[gemma4-26b-cpu]\nmodel = {{MODELS_DIR}}/gemma.gguf\nngl = 0\n\n[nimble-9b]\nmodel = {{MODELS_DIR}}/nimble.gguf\n';
  assert.equal(modellDatei(ini, 'nimble-9b', '/m'), '/m/nimble.gguf');
  assert.equal(modellDatei(ini, 'gemma4-26b-cpu', '/m'), '/m/gemma.gguf');
  assert.equal(modellDatei(ini, 'fehlt', '/m'), null);
});

test('verfuegbarGb: MemAvailable aus /proc/meminfo', () => {
  assert.equal(verfuegbarGb('MemTotal: 32000000 kB\nMemAvailable:   23068672 kB\n'), 23.6);
});
