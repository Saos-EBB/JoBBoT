import { execFile } from 'node:child_process';

// Harter Schalter: höchstens `maxModelle` Modelle zugleich im RAM (config/settings.json
// llm.maxModelle, Default 1 — Gemma + JEV zusammen bringen das System zum Absturz).
// llama-server bekommt denselben Wert als --models-max (scripts/llama-server.sh), aber
// darauf allein verlassen wir uns nicht. Vor jeder Anfrage an Modell X:
//   1. ist X noch nicht in Benutzung und sind schon maxModelle Modelle in Benutzung:
//      warten, bis eins frei wird (Anfragen an dasselbe Modell laufen parallel),
//   2. so viele andere geladene/ladende Modelle entladen, dass X noch Platz hat, und
//      warten, bis der Server sie als entladen meldet,
//   3. hängt eins nach `timeoutMs` noch, seinen Prozess hart beenden (pkill auf --alias),
//   4. geht auch das nicht: Anfrage abbrechen statt ein Modell zu viel zu laden.
// Gilt pro Prozess (UI-Server, CLI-Skript); zwischen Prozessen bleibt --models-max.

export interface ExklusivDeps {
  maxModelle: number;
  // Alle Modelle, die gerade geladen sind oder laden.
  geladene: () => Promise<string[]>;
  entlade: (model: string) => Promise<void>;
  toete: (model: string) => Promise<void>;
  timeoutMs?: number;
  pollMs?: number;
}

export function pkillModell(model: string): Promise<void> {
  // Die Kindprozesse des Routers tragen "--alias <preset>" (siehe pgrep -a llama-server).
  return new Promise(resolve => execFile('pkill', ['-KILL', '-f', '--', `--alias ${model} `], () => resolve()));
}

export function createExklusiv(deps: ExklusivDeps) {
  const max = Math.max(1, Math.floor(deps.maxModelle));
  const timeoutMs = deps.timeoutMs ?? 30_000;
  const pollMs = deps.pollMs ?? 500;
  // Modell → Zahl laufender Anfragen.
  const laufend = new Map<string, number>();
  // Alle Belegungen nacheinander, damit zwei Wechsel sich nicht überholen.
  let kette: Promise<void> = Promise.resolve();
  const warteListe: (() => void)[] = [];

  const warte = (ms: number) => new Promise(r => setTimeout(r, ms));

  async function platzMachen(model: string): Promise<void> {
    const andere = async () => (await deps.geladene()).filter(m => m !== model);
    const zuViel = async () => (await andere()).length - (max - 1);
    // Nur Modelle entladen, die gerade keine Anfrage bedienen.
    const weg = async () => (await andere()).filter(m => !laufend.has(m)).slice(0, Math.max(0, await zuViel()));
    for (const m of await weg()) await deps.entlade(m);
    const bis = Date.now() + timeoutMs;
    while ((await zuViel()) > 0) {
      if (Date.now() > bis) {
        for (const m of await weg()) await deps.toete(m);
        await warte(pollMs * 4);
        if ((await zuViel()) > 0) {
          throw new Error(`Zu viele Modelle im RAM (${(await andere()).join(', ')}, erlaubt: ${max}) — ${model} wird NICHT geladen.`);
        }
        return;
      }
      await warte(pollMs);
    }
  }

  async function belege(model: string): Promise<void> {
    const schritt = kette.then(async () => {
      while (!laufend.has(model) && laufend.size >= max) {
        await new Promise<void>(r => warteListe.push(r));
      }
      if (!laufend.has(model)) await platzMachen(model);
      laufend.set(model, (laufend.get(model) ?? 0) + 1);
    });
    kette = schritt.catch(() => {});
    await schritt;
  }

  function gibFrei(model: string): void {
    const n = (laufend.get(model) ?? 1) - 1;
    if (n > 0) { laufend.set(model, n); return; }
    laufend.delete(model);
    warteListe.splice(0).forEach(r => r());
  }

  return async function exklusiv<T>(model: string, fn: () => Promise<T>): Promise<T> {
    await belege(model);
    try {
      return await fn();
    } finally {
      gibFrei(model);
    }
  };
}
