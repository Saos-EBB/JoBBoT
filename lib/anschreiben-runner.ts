import { chromium, type Browser, type Page } from 'playwright';
import { readFile } from 'node:fs/promises';
import type { Job } from '../scrapers/interface.ts';
import type { Storage } from '../storage/json-store.ts';
import type { ProfileData } from './profile.ts';
import { generateAnschreiben, ANSCHREIBEN_MAX_VERSUCHE, type GenerateAnschreibenOptions } from './anschreiben.ts';
import { findViaFirmenabc, heroldKandidaten, waehleHerold, mitFehlerBremse, mitWiederholung, FIRMENABC_USER_AGENT, type FindEmailJob } from './find-email.ts';
import { findViaImpressum } from './impressum.ts';
import { sucheKette, type Fund, type LaufQuellen } from './mail-kette.ts';
import { sleep } from './fetch-page.ts';
import { cleanAddress } from './mail-check.ts';
import { config } from '../config.ts';
import { getProvider } from './llm/index.ts';
import { nachStapel } from './bereich-wahl.ts';

// Seam für den Browser: runAnschreiben selbst weiß nichts von Playwright, nur dass es
// einen Finder mit find()/close() bekommt. Zwei Adapter rechtfertigen ihn — der echte
// (Chromium+firmenabc.at) hier unten, ein Fake in Tests, der ohne Browser antwortet.
export interface EmailFinder {
  // Adresse samt Quelle (lib/mail-kette.ts), null = nichts gefunden; wirft, wenn ein
  // Verzeichnis nicht erreichbar war.
  find(job: FindEmailJob): Promise<Fund | null>;
  close(): Promise<void>;
}

// Pausen vor jeder Verzeichnis-Abfrage: WKO sperrte beim Test nach ~15 schnellen Abrufen,
// und ein LinkedIn-429 kostete einmal den ganzen Zugang.
const FIRMENABC_PAUSE_MS = 1500;
const HEROLD_PAUSE_MS = 2000;

// Die echten Quellen der Kette. Der Browser startet erst bei der ersten firmenabc- oder
// Herold-Suche (das Impressum braucht keinen), je Verzeichnis eine eigene Seite, damit
// beide gleichzeitig laufen können (lib/mail-kette.ts sucheInStufen). Pro Quelle bis zu
// 3 Versuche, dann zählt bei den Verzeichnissen deren eigene Bremse einen Fehlschlag.
export function createBrowserQuellen(): LaufQuellen {
  let browser: Promise<Browser> | null = null;
  const seite = () => (browser ??= chromium.launch({ headless: true })).then(b => b.newPage({ userAgent: FIRMENABC_USER_AGENT }));
  let abcSeite: Promise<Page> | null = null;
  let heroldSeite: Promise<Page> | null = null;
  return {
    firmenabc: mitFehlerBremse(mitWiederholung(async company => {
      await sleep(FIRMENABC_PAUSE_MS);
      return findViaFirmenabc(await (abcSeite ??= seite()), company);
    })),
    herold: mitFehlerBremse(mitWiederholung(async company => {
      await sleep(HEROLD_PAUSE_MS);
      return waehleHerold(company, await heroldKandidaten(await (heroldSeite ??= seite()), company));
    })),
    // Ohne Bremse: jede Firma hat ihre eigene Website.
    impressum: mitWiederholung(domain => findViaImpressum(domain)),
    close: async () => { if (browser) await (await browser).close(); },
  };
}

export async function createBrowserEmailFinder(): Promise<EmailFinder> {
  const q = createBrowserQuellen();
  return { find: job => sucheKette(job, q), close: q.close };
}

// Ein fertig generiertes (oder fehlgeschlagenes) Anschreiben, fürs Lade-Grid im UI —
// siehe ui/app.tsx LoadGrid. Eine Zeile pro Item (nicht gebündelt in Batches wie beim
// Filter): jede Generierung dauert Minuten, ein Batch von 10 hieße lange Stille.
export interface AnschreibenGridItem {
  id: string;
  tooltip: string;
  state: 'done' | 'error';
  // Für die Liste fertiger Briefe in der Anschreiben-Ansicht: Dauer nur der
  // Generierung (ohne Mailadressen-Suche) und wie viele Versuche sie brauchte.
  title: string;
  company: string;
  durationMs: number;
  attempts: number;
  // Mitgeschickt statt in der UI importiert: lib/anschreiben.ts zieht node:fs mit.
  maxAttempts: number;
}

export interface AnschreibenOutcome {
  generated: number;
  skipped: number;
  emailsFound: number;
  // Aufschlüsselung von `generated` nach Mail-Status am Ende des Laufs (job.email
  // kann sich innerhalb dieser Schleife durch findEmail() ändern) — die UI markiert
  // sonst blind beide Entwürfe-Ordner, egal ob dort überhaupt was Neues liegt.
  mailGenerated: number;
  nomailGenerated: number;
}

export interface RunAnschreibenOptions {
  jobs: Job[];
  storage: Storage;
  profile: ProfileData;
  model?: string;
  onProgress?: (i: number, total: number, title: string) => void;
  onItemDone?: (item: AnschreibenGridItem) => void;
  signal?: AbortSignal;
  // Testbare Seams: ohne Angabe der echte Browser bzw. das echte generateAnschreiben()
  // (LLM) — Tests spritzen hier Fakes ein, um Schleife/Zähler/Abort ohne Browser
  // oder LLM zu prüfen.
  emailFinder?: EmailFinder;
  generate?: (job: Job, storage: Storage, profile: ProfileData, options: GenerateAnschreibenOptions) => Promise<string | null>;
}

// Extrahiert aus scripts/run-anschreiben.ts, damit ui-server.ts denselben Lauf
// (ein Browser fürs Ganze statt pro Job, sequenziell mit 1s Pause zwischen Jobs)
// wiederverwenden kann statt ihn zu duplizieren.
export async function runAnschreiben(options: RunAnschreibenOptions): Promise<AnschreibenOutcome> {
  const {
    storage, profile, model = getProvider().resolveModels().writer, onProgress, onItemDone, signal,
    generate = generateAnschreiben,
  } = options;
  // Stapel IT → Remote → Büro: gleicher Prompt hintereinander (lib/bereich-wahl.ts).
  const jobs = nachStapel(options.jobs);
  let generated = 0;
  let emailsFound = 0;
  let mailGenerated = 0;
  let processed = 0;

  // Erst beim ersten Bedarf: ein Lauf nur mit Remote-Jobs (oder nur mit Adressen)
  // braucht keinen Browser.
  let emailFinder: EmailFinder | null = options.emailFinder ?? null;
  const finder = async () => (emailFinder ??= await createBrowserEmailFinder());

  try {
    for (let i = 0; i < jobs.length; i++) {
      // Vor jedem neuen Job prüfen statt nur den Fetch abzubrechen — sonst würde der
      // Stop-Klick den laufenden Job zwar sofort beenden, aber brav mit dem nächsten
      // weitermachen.
      if (signal?.aborted) break;
      const job = jobs[i];
      processed++;
      onProgress?.(i, jobs.length, job.title);
      let attempts = 0;
      const t0 = Date.now();
      const path = await generate(job, storage, profile, { model, signal, onAttempt: n => { attempts = n; } });
      const timing = { title: job.title, company: job.company, durationMs: Date.now() - t0, attempts, maxAttempts: ANSCHREIBEN_MAX_VERSUCHE };
      if (path) {
        generated++;
        let hasMail = job.email != null;

        if (!hasMail && !signal?.aborted) {
          // Die Kette (lib/mail-kette.ts) unterscheidet selbst: Remote-Jobs nie über
          // firmenabc/Herold, nur Beschreibung und Impressum.
          const fund = await (await finder()).find(job).catch(() => null);
          if (fund) {
            await storage.update(job.id, { email: cleanAddress(fund.email), mailQuelle: fund.quelle });
            emailsFound++;
            hasMail = true;
          }
        }

        if (hasMail) mailGenerated++;

        // Grobe Länge statt exakter Tokenzahl (die kennt nur das LLM) — Wortzahl aus der
        // gerade gespeicherten Datei reicht für die Tooltip-Kurzinfo.
        const wordCount = (await readFile(path, 'utf8').catch(() => '')).trim().split(/\s+/).filter(Boolean).length;
        onItemDone?.({
          id: job.id,
          tooltip: `${job.title} — ${job.company} — ${model} — ~${wordCount} Wörter — gespeichert`,
          state: 'done',
          ...timing,
        });
      } else {
        onItemDone?.({ id: job.id, tooltip: `${job.title} — ${job.company} — fehlgeschlagen`, state: 'error', ...timing });
      }

      if (i < jobs.length - 1 && !signal?.aborted) await sleep(1000);
    }
  } finally {
    await emailFinder?.close();
  }

  return { generated, skipped: processed - generated, emailsFound, mailGenerated, nomailGenerated: generated - mailGenerated };
}
