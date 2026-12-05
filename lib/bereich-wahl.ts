import type { Job } from '../scrapers/interface.ts';
import type { Storage } from '../storage/json-store.ts';
import type { BereichClassifier } from './bereich-jev.ts';

// Bereichsauswahl für die Einzel-Läufe Filter und Anschreiben (Kevin: "it, buero,
// remote, alle"), wie bei den Auto-Pipelines:
//   it     — Standort-Jobs, die JEV als IT einstuft
//   buero  — Standort-Jobs, die JEV als Büro einstuft
//   remote — Jobs von Remote-Portalen (job.remote), ohne JEV
//   alle   — keine Einschränkung (das bisherige Verhalten)
// IT/Büro steht erst nach einer JEV-Einstufung fest (job.bereich). Noch nicht
// eingestufte Jobs fragt `waehleNachBereich` einmal und speichert das Urteil —
// dieselbe Regel wie der Auto-Lauf (lib/auto-entwurf.ts).
export type BereichWahl = 'it' | 'buero' | 'remote' | 'alle';
export const BEREICH_WAHLEN: readonly BereichWahl[] = ['it', 'buero', 'remote', 'alle'];
export const istBereichWahl = (v: unknown): v is BereichWahl => BEREICH_WAHLEN.includes(v as BereichWahl);

// true = passt, false = passt nicht, null = JEV muss erst einstufen.
export function bekannterBereich(job: Pick<Job, 'remote' | 'bereich'>, wahl: BereichWahl): boolean | null {
  if (wahl === 'alle') return true;
  if (wahl === 'remote') return !!job.remote;
  if (job.remote) return false;
  return job.bereich ? job.bereich === wahl : null;
}

export interface BereichAuswahlOptionen {
  storage: Storage;
  // Ohne: noch nicht eingestufte Jobs passen nicht (kein Urteil, kein Raten).
  klassifiziere?: BereichClassifier;
  // Höchstens so viele passende Jobs (Reihenfolge wie übergeben); ohne: alle.
  limit?: number;
  signal?: AbortSignal;
  onEinstufung?: (i: number, total: number, job: Job) => void;
}

export async function waehleNachBereich(jobs: Job[], wahl: BereichWahl, o: BereichAuswahlOptionen): Promise<Job[]> {
  const limit = o.limit ?? Infinity;
  const auswahl: Job[] = [];
  const offen = jobs.filter(j => bekannterBereich(j, wahl) === null).length;
  let gefragt = 0;
  for (let job of jobs) {
    if (auswahl.length >= limit || o.signal?.aborted) break;
    let passt = bekannterBereich(job, wahl);
    if (passt === null && o.klassifiziere) {
      o.onEinstufung?.(gefragt++, offen, job);
      const bereich = await o.klassifiziere(job);
      // Kein Urteil → nicht speichern, der nächste Lauf fragt neu.
      if (bereich) {
        await o.storage.update(job.id, { bereich });
        job = { ...job, bereich };
      }
      passt = bereich === wahl;
    }
    if (passt) auswahl.push(job);
  }
  return auswahl;
}

// Briefe als Stapel IT → Remote → Büro (Kevin, 2026-11-15, wie der JEV-Filter): gleicher
// Prompt hintereinander, so hält der Prompt-Cache des Schreibers. "anderes" und noch
// nicht eingestufte Jobs laufen mit IT. Stabil: innerhalb eines Stapels bleibt die
// übergebene Reihenfolge.
export function nachStapel<J extends Pick<Job, 'remote' | 'bereich'>>(jobs: J[]): J[] {
  const rang = (j: J) => (j.remote ? 1 : j.bereich === 'buero' ? 2 : 0);
  return [...jobs].sort((a, b) => rang(a) - rang(b));
}
