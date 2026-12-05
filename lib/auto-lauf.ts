import { loadSources } from './sources.ts';
import { aktivePortale, buildScrapeSetup } from './scrape-setup.ts';
import { runScrape } from './scrape-runner.ts';
import { runFilter } from './filter-runner.ts';
import { runAnschreiben, createBrowserQuellen } from './anschreiben-runner.ts';
import { mailSucheNebenher, pruefeDomain } from './mail-check.ts';
import { runAutoEntwurf, type AutoEntwurfOutcome, type AutoPhase, type MailWahl } from './auto-entwurf.ts';
import { createBereichClassifier } from './bereich-jev.ts';
import { versende, type VersandWeg } from './versand.ts';
import { getProvider } from './llm/index.ts';
import type { ProfileData } from './profile.ts';
import type { Storage } from '../storage/json-store.ts';
import { config } from '../config.ts';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

// Verdrahtet lib/auto-entwurf.ts mit den echten Schritten — dieselben Runner wie die
// Einzel-Routen Scrape/Filter/Anschreiben, pro fertigem Brief ein Gmail-Entwurf oder
// Versand (lib/versand.ts). Geteilt von der UI-Route und dem CLI.

// Der Lauf nimmt nur Jobs, deren Adresse schon feststeht — der Anschreiben-Runner muss
// also nichts mehr suchen und bekommt keinen Browser.
const keineSuche = { find: async () => null, close: async () => {} };

// Wann der Vorlauf zuletzt geklappt hat, pro Portal und fürs Filtern (Kevin, 2026-11-14:
// fullSend soll Scrape, Filter und Mail-Check überspringen, wenn sie keine 24 h alt
// sind). Pro Portal, weil IT/Büro nur die Standort-, Remote nur die Remote-Portale
// scrapt; ein fehlgeschlagenes Portal wird nicht eingetragen und ist beim nächsten Lauf
// wieder dran. Der Mail-Check läuft nur für neu gescrapte Jobs und fällt damit mit weg.
export const FRISCH_MS = 24 * 60 * 60 * 1000;
export interface VorlaufStand { scrape: Record<string, string>; filter?: string }
export const frisch = (iso: string | undefined, jetzt: number): boolean => !!iso && jetzt - Date.parse(iso) < FRISCH_MS;
const standPfad = () => join(dirname(config.dataDir), 'vorlauf-stand.json');
async function liesStand(): Promise<VorlaufStand> {
  try { return { scrape: {}, ...JSON.parse(await readFile(standPfad(), 'utf8')) }; } catch { return { scrape: {} }; }
}
const schreibeStand = (stand: VorlaufStand) => writeFile(standPfad(), JSON.stringify(stand, null, 2) + '\n');

export interface AutoLaufOptions {
  storage: Storage;
  profile: ProfileData;
  anzahl: number;
  bereich: 'it' | 'buero' | 'alle' | 'remote';
  // Mit bereich 'alle': Remote gleich mitnehmen (Scrape beider Portal-Sorten, JEV für
  // alle vorab, Briefe als Stapel IT → Büro → Remote; lib/auto-entwurf.ts).
  mitRemote?: boolean;
  mail?: MailWahl;
  vorlauf: boolean; // true = erst Scrape + Filter
  // Einzelne Vorlauf-Schritte weglassen (CLI-Schalter -!scrape, -!filter, -!mailcheck).
  // Ohne Scrape geht der Lauf auch ohne neue Jobs weiter.
  skip?: { scrape?: boolean; filter?: boolean; mailcheck?: boolean };
  // 'nimble' (CLI fullSend, Kevin 2026-11-15): JEV filtert nur die noch ungefilterten
  // Jobs (status new) — alle neu wäre über Nacht anderthalb Stunden. Ohne Angabe Regex
  // über alle, wie bisher.
  filterModus?: 'regex' | 'nimble';
  weg: VersandWeg;
  signal?: AbortSignal;
  onPhase?: (phase: AutoPhase, detail: string) => void;
}

export async function runAutoLauf(o: AutoLaufOptions): Promise<AutoEntwurfOutcome> {
  // Vorab prüfen statt nach zehn Minuten Briefe-Schreiben am Entwurf zu scheitern.
  if (!config.mailDryRun && (!config.gmailUser || !config.gmailAppPassword)) {
    throw new Error('GMAIL_USER / GMAIL_APP_PASSWORD fehlen in .env — ohne sie kein Gmail');
  }
  if ((o.bereich === 'buero' || o.bereich === 'alle') && !o.profile.buero) {
    throw new Error('config/profile.json hat keinen "buero"-Block — ohne ihn keine Büro-Anschreiben');
  }
  // JEV-Einstufung erst bei Bedarf: Server einmal hochfahren, dann pro Job ein Aufruf.
  const jev = createBereichClassifier();
  let jevBereit: Promise<void> | null = null;
  const sources = loadSources();
  // Remote-Pipeline scrapt nur die Remote-Portale, alle anderen nur die Standort-Portale,
  // mitRemote beide.
  const remote = o.bereich === 'remote';
  const mitRemote = o.bereich === 'alle' && !!o.mitRemote;
  const names = remote ? aktivePortale(sources, 'remote')
    : mitRemote ? [...aktivePortale(sources, 'standort'), ...aktivePortale(sources, 'remote')]
    : aktivePortale(sources, 'standort');
  const stand = await liesStand();
  const jetzt = Date.now();
  const faellig = names.filter(n => !frisch(stand.scrape[n], jetzt));
  let neuGescrapt = 0;
  return runAutoEntwurf({
    storage: o.storage,
    anzahl: o.anzahl,
    bereich: o.bereich,
    mitRemote,
    mail: o.mail,
    // Auch wenn Portale als frisch übersprungen werden: dann zählen die schon da liegenden Jobs.
    auchOhneNeue: remote || mitRemote || !!o.skip?.scrape || faellig.length < names.length,
    klassifiziere: async job => {
      jevBereit ??= getProvider().ensureReady();
      await jevBereit;
      return jev(job);
    },
    vorlauf: !o.vorlauf ? undefined : {
      scrape: o.skip?.scrape ? undefined : async () => {
        const frischeNamen = names.filter(n => !faellig.includes(n));
        if (frischeNamen.length) o.onPhase?.('scrape', faellig.length
          ? `Übersprungen (keine 24 h alt): ${frischeNamen.join(', ')} — gescrapt werden ${faellig.join(', ')}`
          : 'Scrape übersprungen: alle Portale keine 24 h alt');
        if (faellig.length === 0) return 0;
        const { registry, keep } = buildScrapeSetup();
        // Mail-Check der neuen Jobs, schon während die übrigen Portale noch scrapen.
        const mailSuche = o.skip?.mailcheck ? null : mailSucheNebenher({
          storage: o.storage,
          quellen: createBrowserQuellen,
          signal: o.signal,
          onProgress: (i, total, firma) => o.onPhase?.('mail', `Mail-Check ${i}/${total}: ${firma}`),
        });
        const outcomes = await runScrape({
          names: faellig, registry, queriesFor: n => sources[n].queries, keep, storage: o.storage,
          onNeu: (_name, ids) => mailSuche?.neu(ids),
        });
        const zeit = new Date().toISOString();
        for (const x of outcomes) if (x.ok) stand.scrape[x.name] = zeit;
        await schreibeStand(stand);
        await mailSuche?.fertig();
        neuGescrapt = outcomes.reduce((n, x) => n + x.newIds.length, 0);
        return neuGescrapt;
      },
      filter: o.skip?.filter ? undefined : async () => {
        if (o.filterModus === 'nimble') {
          o.onPhase?.('filter', 'JEV filtert die noch ungefilterten Jobs');
          const r = await runFilter({ storage: o.storage, scope: 'new', mode: 'nimble' });
          o.onPhase?.('filter', `Filter (JEV): ${r.matched} passend, ${r.offstack} offstack, ${r.brutal} raus`);
          stand.filter = new Date().toISOString();
          await schreibeStand(stand);
          return;
        }
        const vorH = stand.filter ? `letzter Lauf vor ${((jetzt - Date.parse(stand.filter)) / 3_600_000).toFixed(1)} h` : 'noch kein Lauf vermerkt';
        if (neuGescrapt === 0 && frisch(stand.filter, jetzt)) {
          o.onPhase?.('filter', `Filter übersprungen: nichts Neues, ${vorH}`);
          return;
        }
        o.onPhase?.('filter', neuGescrapt > 0
          ? `${neuGescrapt} neue Jobs — alle werden neu gefiltert (Regex)`
          : `Alle Jobs werden neu gefiltert (Regex) — ${vorH}`);
        await runFilter({ storage: o.storage, scope: 'all', mode: 'regex' });
        stand.filter = new Date().toISOString();
        await schreibeStand(stand);
      },
    },
    pruefe: email => pruefeDomain(email),
    anschreiben: async (jobs, signal, fertig) => {
      await getProvider().ensureReady();
      await runAnschreiben({
        jobs, storage: o.storage, profile: o.profile, emailFinder: keineSuche, signal,
        onItemDone: item => { if (item.state === 'done') fertig(item.id); },
        onProgress: (i, total, title) => o.onPhase?.('anschreiben', `Anschreiben ${i + 1}/${total}: ${title}`),
      });
    },
    entwurf: async job => { await versende({ job, art: 'bewerbung', weg: o.weg, storage: o.storage, profile: o.profile }); },
    weg: o.weg,
    onPhase: o.onPhase,
    signal: o.signal,
  });
}
