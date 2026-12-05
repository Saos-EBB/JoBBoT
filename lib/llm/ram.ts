import { readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { getProvider } from './index.ts';

// Wie viel RAM ein Modell beim Aufwecken belegt, und wie viel frei ist — für die
// Rückfrage in der UI, bevor llama-server startet oder ein schlafendes Modell lädt
// (ui/hooks/ram-frage.ts). Größe = GGUF-Datei aus config/llama-models.ini; Kontext
// kommt noch dazu (beim Writer-Preset ~2,5 GB, siehe Kommentar dort).

export type Rolle = 'writer' | 'filter';

export interface RamStatus {
  rolle: Rolle;
  model: string;
  status: 'loaded' | 'loading' | 'unloaded' | 'down';
  // Ein anderes Modell, das gerade im RAM ist und dafür entladen wird.
  anderes: string | null;
  modellGb: number | null;
  verfuegbarGb: number | null;
}

const gb = (bytes: number) => Math.round(bytes / 1e8) / 10;

// Pfad des GGUF für ein Preset; {{MODELS_DIR}} wie in scripts/llama-server.sh.
export function modellDatei(ini: string, preset: string, modelsDir: string): string | null {
  const abschnitt = ini.split(/^\[/m).find(a => a.startsWith(`${preset}]`));
  const zeile = abschnitt?.match(/^model\s*=\s*(.+)$/m)?.[1].trim();
  return zeile ? zeile.replace('{{MODELS_DIR}}', modelsDir) : null;
}

function modellGb(preset: string): number | null {
  try {
    const ini = readFileSync('config/llama-models.ini', 'utf8');
    const dir = process.env.LLAMA_MODELS_DIR ?? join(homedir(), '.local/share/llama-models');
    const datei = modellDatei(ini, preset, dir);
    return datei ? gb(statSync(datei).size) : null;
  } catch {
    return null;
  }
}

export function verfuegbarGb(meminfo?: string): number | null {
  try {
    const kb = (meminfo ?? readFileSync('/proc/meminfo', 'utf8')).match(/^MemAvailable:\s+(\d+)\s+kB/m)?.[1];
    return kb ? gb(Number(kb) * 1024) : null;
  } catch {
    return null;
  }
}

export async function ramStatus(rolle: Rolle): Promise<RamStatus> {
  const llm = getProvider();
  const model = llm.resolveModels()[rolle];
  const s = llm.modelStatus ? await llm.modelStatus(model) : { status: 'loaded' as const, other: null };
  return { rolle, model, status: s.status, anderes: s.other, modellGb: modellGb(model), verfuegbarGb: verfuegbarGb() };
}
