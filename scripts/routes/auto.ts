import type { IncomingMessage, ServerResponse } from 'node:http';
import { createBrowserQuellen } from '../../lib/anschreiben-runner.ts';
import { pruefeMailadressen, offeneMailSuche } from '../../lib/mail-check.ts';
import { AUTO_MAX_ENTWUERFE, type AutoEntwurfOutcome, type AutoPhase, type MailWahl } from '../../lib/auto-entwurf.ts';
import { runAutoLauf } from '../../lib/auto-lauf.ts';
import type { VersandWeg } from '../../lib/versand.ts';
import { desktopNotify } from '../../lib/desktop-notify.ts';
import { respondJson, readJsonBody } from './http.ts';
import { createRunState, type RunSnapshot } from './run-state.ts';
import { registerPipelineRun } from './pipeline-lock.ts';
import { beginRun, finishRun, parseBodyOrDefault } from './runnable-route.ts';
import type { Ctx } from './context.ts';

// Auto-Lauf (rote Knöpfe in der Sidebar): die echten Schritte stecken in lib/auto-lauf.ts,
// hier nur Status, Sperre und Stopp.
// Body: { modus, anzahl?: n | 'alle' } — jeder Knopf mit eigener Anzahl (ohne: Default
// des Modus, eingebaut 10):
//   'entwurf'   = draftAlleX (nur vorhandene Jobs, IT und Büro, nur Gmail-Entwürfe)
//   'mailsuche' = mailSucheX (nur Adressen suchen und prüfen, keine Briefe, kein LLM)
// Die Remote-Pipeline hat keinen eingebauten Knopf mehr (CLI npm run remote, lokale
// Knöpfe mit bereich 'remote' oder mitRemote).
// mail ('mit' | 'ohne' | 'egal') bestimmt, welche Jobs die Pipeline nimmt.
// IT oder Büro entscheidet JEV pro Kandidat (lib/bereich-jev.ts).

// Neben dem eingebauten Modus können lokale Module (local/*.ts, gitignored, siehe
// scripts/routes/local-modules.ts) eigene Modi anmelden — z. B. einen, der direkt
// sendet statt Entwürfe anzulegen. Sie laufen im selben RunState: gleiche Sperre,
// gleicher Stopp-Knopf, gleicher Status-Poll.
export type AutoModus = 'entwurf' | 'mailsuche' | (string & {});
// Die eingebauten Knöpfe: Name, ob erst gescrapt + gefiltert wird, welches Berufsfeld.
export const EINGEBAUT = {
  entwurf: { label: 'draftAlleX', vorlauf: false, bereich: 'alle' },
  mailsuche: { label: 'mailSucheX', vorlauf: false, bereich: 'alle' },
} as const;
type Eingebaut = keyof typeof EINGEBAUT;
const istEingebaut = (m: string | undefined): m is Eingebaut => !!m && Object.hasOwn(EINGEBAUT, m);
export interface AutoStartBody { modus?: AutoModus; anzahl?: number | 'alle'; mail?: MailWahl }
export interface AutoModusDef {
  label: string;     // Knopf-Beschriftung und Name im Toast
  confirm: string;   // Text der Sicherheitsabfrage vor dem Start
  vorlauf: boolean;  // true = erst Scrape + Filter
  anzahl: number;    // Default-Briefe, die Eingabe am Knopf überschreibt; Infinity = alle
  bereich?: 'it' | 'buero' | 'alle' | 'remote'; // Berufsfeld (JEV), ohne Angabe IT; 'remote' = Remote-Pipeline
  mitRemote?: boolean; // mit bereich 'alle': Remote gleich mit, Briefe als Stapel IT → Büro → Remote
  weg: VersandWeg;   // 'entwurf' = Gmail-Entwurf, 'senden' = direkt verschicken
}
export type AutoModusInfo = Pick<AutoModusDef, 'label' | 'confirm' | 'weg' | 'vorlauf'> & { modus: string; anzahl: number | 'alle' };
const extraModi = new Map<string, AutoModusDef>();
export function registerAutoModus(modus: string, def: AutoModusDef): void {
  if (istEingebaut(modus)) throw new Error(`Auto-Modus "${modus}" ist eingebaut`);
  extraModi.set(modus, def);
}
// stopping: Stopp ist angefordert, der Lauf beendet noch den laufenden Schritt.
// modus: welcher Knopf den (laufenden oder letzten) Lauf gestartet hat; weg: ob dessen
// Mails Entwürfe wurden oder verschickt. extraModi: die lokal angemeldeten Zusatzknöpfe.
export type AutoStatusResponse = RunSnapshot<AutoEntwurfOutcome> & {
  current?: { phase: AutoPhase; detail: string };
  stopping?: boolean;
  modus?: AutoModus;
  weg?: VersandWeg;
  extraModi: AutoModusInfo[];
};
const autoRun = createRunState<AutoEntwurfOutcome>();
registerPipelineRun('auto', autoRun);
let autoCurrent: AutoStatusResponse['current'];
let autoAbort: AbortController | null = null;
let autoModus: AutoModus | undefined;
let autoWeg: VersandWeg | undefined;

export async function handleAutoRoutes(req: IncomingMessage, res: ServerResponse, url: URL, ctx: Ctx): Promise<boolean> {
  if (req.method === 'GET' && url.pathname === '/api/auto/status') {
    const response: AutoStatusResponse = { ...autoRun.get(), current: autoCurrent, stopping: autoAbort?.signal.aborted ?? false, modus: autoModus, weg: autoWeg,
      extraModi: [...extraModi].map(([modus, d]) => ({ modus, label: d.label, confirm: d.confirm, weg: d.weg, vorlauf: d.vorlauf,
        anzahl: Number.isFinite(d.anzahl) ? d.anzahl : 'alle' })),
    };
    respondJson(res, 200, response);
    return true;
  }

  if (req.method === 'POST' && url.pathname === '/api/auto') {
    const runId = beginRun(res, autoRun, () => { autoCurrent = undefined; autoAbort = new AbortController(); }, 'auto');
    if (!runId) return true;
    const abort = autoAbort!;
    const body = await parseBodyOrDefault(() => readJsonBody<AutoStartBody>(req), {});
    const extra = body.modus ? extraModi.get(body.modus) : undefined;
    autoModus = extra ? body.modus! : istEingebaut(body.modus) ? body.modus : 'entwurf';
    autoWeg = extra?.weg ?? 'entwurf';
    const weg = autoWeg;
    const def = extra ?? EINGEBAUT[autoModus as Eingebaut];
    const { label, vorlauf } = def;
    const bereich = def.bereich ?? 'it';

    try {
      await finishRun(autoRun, async () => {
        let anzahl = extra?.anzahl ?? AUTO_MAX_ENTWUERFE;
        if (body.anzahl === 'alle') anzahl = Infinity;
        else if (Number.isInteger(body.anzahl) && (body.anzahl as number) > 0) anzahl = body.anzahl as number;
        else if (body.anzahl !== undefined) throw new Error(`Ungültige Anzahl "${String(body.anzahl)}" — Zahl größer 0 oder x für alle`);
        if (autoModus === 'mailsuche') {
          const ids = await offeneMailSuche(ctx.storage, anzahl);
          const m = await pruefeMailadressen(ids, {
            storage: ctx.storage,
            quellen: createBrowserQuellen,
            signal: abort.signal,
            onProgress: (i, total, firma) => { autoCurrent = { phase: 'mail', detail: `Mailsuche ${i}/${total}: ${firma}` }; },
          });
          const offen = ids.length - m.geprueft;
          return {
            result: {
              neu: 0, kandidaten: ids.length, mitMail: m.ok + m.unklar, generiert: 0, entwuerfe: 0,
              fehler: !abort.signal.aborted && offen > 0 ? [`${offen} Suchen fehlgeschlagen`] : [],
            },
            status: abort.signal.aborted ? 'stopped' as const : 'done' as const,
          };
        }
        if (body.mail !== undefined && !['mit', 'ohne', 'egal'].includes(body.mail)) throw new Error(`Ungültige Auswahl "${String(body.mail)}" — mit, ohne oder egal`);
        const result = await runAutoLauf({
          storage: ctx.storage, profile: ctx.profile, anzahl, bereich, mitRemote: extra?.mitRemote, mail: body.mail, vorlauf, weg,
          signal: abort.signal,
          onPhase: (phase, detail) => { autoCurrent = { phase, detail }; },
        });
        return { result, status: abort.signal.aborted ? 'stopped' as const : 'done' as const };
      });
    } finally {
      autoAbort = null;
    }

    const snap = autoRun.get();
    desktopNotify(`JoBBoT — ${label} fertig`, snap.status === 'error'
      ? `Fehlgeschlagen: ${snap.error ?? ''}`
      : autoModus === 'mailsuche' ? (snap.result?.kandidaten ? `${snap.result.mitMail} von ${snap.result.kandidaten} Jobs mit Adresse` : 'Nichts zu suchen, alle passenden Jobs sind schon geprüft')
      : `${snap.status === 'stopped' ? 'Abgebrochen: ' : ''}${vorlauf ? `${snap.result?.neu ?? 0} neu, ` : ''}${snap.result?.entwuerfe ?? 0} ${weg === 'senden' ? 'Mails gesendet' : 'Gmail-Entwürfe angelegt'}`);
    return true;
  }

  if (req.method === 'POST' && url.pathname === '/api/auto/stop') {
    if (!autoRun.isRunning() || !autoAbort) {
      respondJson(res, 409, { stopped: false, reason: 'not-running' });
      return true;
    }
    autoAbort.abort();
    respondJson(res, 200, { stopped: true });
    return true;
  }

  return false;
}
