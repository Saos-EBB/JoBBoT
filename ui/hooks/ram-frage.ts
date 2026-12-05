import type { RamResponse } from '../../scripts/routes/llm.ts';
import type { RamStatus, Rolle } from '../../lib/llm/ram.ts';

// Fragt nach, bevor etwas llama-server startet oder ein schlafendes Modell weckt — ein
// Modell belegt beim Laden viele GB RAM. Ist alles Nötige schon geladen (oder lädt
// gerade), wird nicht gefragt. true = weitermachen.

const NAME: Record<Rolle, string> = { writer: 'Gemma (Anschreiben, Tschobbo)', filter: 'JEV (Filter, Bereich, Antwort-Art)' };

export function ramFrageText(wofuer: string, status: RamStatus[]): string | null {
  const wach = status.filter(s => s.status === 'unloaded' || s.status === 'down');
  if (wach.length === 0) return null;
  const zeilen = wach.map(s => `• ${NAME[s.rolle]}: ~${s.modellGb ?? '?'} GB${s.rolle === 'writer' ? ' + ~2,5 GB Kontext' : ''}`);
  return [
    `${wofuer} weckt llama auf.`,
    status.some(s => s.status === 'down') ? 'llama-server ist aus und wird gestartet.' : null,
    '',
    ...zeilen,
    wach.length > 1 ? '(nacheinander, nie beide zugleich im RAM)' : null,
    status[0]?.verfuegbarGb != null ? `Gerade verfügbar: ${status[0].verfuegbarGb} GB` : null,
    '',
    'Trotzdem starten?',
  ].filter((z): z is string => z !== null).join('\n');
}

export async function ramFrage(rollen: Rolle[], wofuer: string): Promise<boolean> {
  if (typeof window === 'undefined') return true; // Hook-Tests laufen unter Node, ohne window/confirm
  let status: RamResponse;
  try {
    status = await (await fetch(`/api/llm/ram?rollen=${rollen.join(',')}`)).json() as RamResponse;
  } catch {
    return window.confirm(`${wofuer} braucht llama — RAM-Stand nicht abrufbar. Trotzdem starten?`);
  }
  const text = ramFrageText(wofuer, status);
  return text === null || window.confirm(text);
}
