import { spawn } from 'node:child_process';
import { openSync } from 'node:fs';
import { config } from '../../config.ts';
import { openAiChat, openAiChatTools } from './openai-compat.ts';
import { ensureLocalServer, probe } from './local-server.ts';
import { createExklusiv, pkillModell } from './exklusiv.ts';
import { loadSettings } from '../settings.ts';
import type { CheckResult, LlmProvider, ModelPair, ServerModels } from './types.ts';

// llama.cpp (`llama-server`) im Router-Modus: EIN Server, Modelle werden pro Request
// über den Modellnamen geladen (Presets in config/llama-models.ini, gestartet von
// scripts/llama-server.sh mit --models-max 1 → nie zwei große Modelle zugleich im RAM).
// Der Modellname ist der Preset-Name, z. B. "gemma4-26b" (Vulkan/iGPU) oder
// "gemma4-26b-cpu" — CPU vs. Vulkan ist damit nur ein anderer Name.
//
// Threads, Kontextgröße und GPU-Offload sind Startparameter des Modellprozesses
// (Preset), nicht pro Request.

export function resolveLlamaModels(): ModelPair {
  return { filter: config.llamacppModelNimble, writer: config.llamacppModelWriter };
}

const isUp = (host: string) => probe(`${host}/health`);

// Startet scripts/llama-server.sh losgelöst (überlebt den Bot).
// Ausgabe nach data/llama-server.log, sonst ginge sie mit stdio:'ignore' verloren.
function startLocalLlamaServer(): void {
  const log = openSync('data/llama-server.log', 'a');
  spawn('bash', ['scripts/llama-server.sh'], { detached: true, stdio: ['ignore', log, log] })
    .on('error', () => {})
    .unref();
}

export async function ensureLlamaServer(
  host = config.llamacppHost,
  { start = startLocalLlamaServer, timeoutMs = 30_000 }: { start?: () => void; timeoutMs?: number } = {},
): Promise<void> {
  return ensureLocalServer({ label: 'llama-server', host, isUp, start, timeoutMs, statusHint: 'Log: data/llama-server.log' });
}

// Router-Modus: /v1/models listet alle Presets (geladen oder nicht) — "da" heißt hier
// "als Preset bekannt", nicht "im RAM".
export async function checkLlamaServer(host = config.llamacppHost, models: ModelPair = resolveLlamaModels()): Promise<CheckResult> {
  const needed = [...new Set([models.filter, models.writer])];
  try {
    const res = await fetch(`${host}/v1/models`);
    const data = await res.json() as { data: { id: string }[] };
    const found = data.data.map(m => m.id);
    const missing = needed.filter(n => !found.includes(n));
    return { ok: missing.length === 0, found, missing };
  } catch {
    return { ok: false, found: [], missing: needed };
  }
}

// think → enable_thinking im Chat-Template (Qwen3, Gemma 4, …); Templates ohne die
// Variable ignorieren sie. Ohne das denkt ein Reasoning-Modell erst minutenlang
// versteckt, bevor der erste Content-Token kommt.
function thinkKwargs(think: boolean | undefined): Record<string, unknown> {
  return think === undefined ? {} : { chat_template_kwargs: { enable_thinking: think } };
}

// Router-Modus: GET /models listet jedes Preset mit status.value loaded/loading/unloaded.
export async function llamaModelStatus(model: string, host = config.llamacppHost): Promise<ServerModels> {
  try {
    const res = await fetch(`${host}/models`, { signal: AbortSignal.timeout(2000) });
    const data = await res.json() as { data?: { id: string; status?: { value?: string } }[] };
    const value = (id: string) => data.data?.find(m => m.id === id)?.status?.value;
    const active = (data.data ?? []).find(m => m.id !== model && (m.status?.value === 'loaded' || m.status?.value === 'loading'));
    const v = value(model);
    return { status: v === 'loaded' || v === 'loading' ? v : 'unloaded', other: active?.id ?? null };
  } catch {
    return { status: 'down', other: null };
  }
}

// Router-Modus: alle Presets, die gerade geladen sind oder laden. Server aus → keins.
async function geladeneModelle(host: string): Promise<string[]> {
  try {
    const res = await fetch(`${host}/models`, { signal: AbortSignal.timeout(2000) });
    const data = await res.json() as { data?: { id: string; status?: { value?: string } }[] };
    return (data.data ?? []).filter(m => m.status?.value === 'loaded' || m.status?.value === 'loading').map(m => m.id);
  } catch {
    return [];
  }
}

async function entladeModell(model: string, host: string): Promise<void> {
  await fetch(`${host}/models/unload`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model }),
  }).catch(() => {});
}

// Ein Schalter pro Server (lib/llm/exklusiv.ts): jede Anfrage läuft durch ihn, damit nie
// mehr als inference.maxModelle Modelle zugleich im RAM sind.
const schalter = new Map<string, ReturnType<typeof createExklusiv>>();
function exklusiv<T>(host: string, model: string, fn: () => Promise<T>): Promise<T> {
  let s = schalter.get(host);
  if (!s) {
    s = createExklusiv({
      maxModelle: loadSettings().inference.maxModelle,
      geladene: () => geladeneModelle(host),
      entlade: m => entladeModell(m, host),
      toete: pkillModell,
    });
    schalter.set(host, s);
  }
  return s(model, fn);
}

export const llamacppProvider: LlmProvider = {
  name: 'llamacpp',
  resolveModels: () => resolveLlamaModels(),
  chat: req => {
    const host = req.host ?? config.llamacppHost;
    return exklusiv(host, req.model, () => openAiChat(host, req, thinkKwargs(req.think)));
  },
  // Gemma 4 legt Tool-Aufrufe bei aktivem Denken in reasoning_content statt tool_calls —
  // darum braucht der Chat think: false.
  chatTools: req => {
    const host = req.host ?? config.llamacppHost;
    return exklusiv(host, req.model, () => openAiChatTools(host, req, thinkKwargs(req.think)));
  },
  ensureReady: host => ensureLlamaServer(host),
  modelStatus: (model, host) => llamaModelStatus(model, host),
  check: (host, models) => checkLlamaServer(host, models),
  missingHint: model => `Preset [${model}] in config/llama-models.ini anlegen, GGUF nach ~/.local/share/llama-models`,
  unload: (model, host = config.llamacppHost) => entladeModell(model, host),
};
