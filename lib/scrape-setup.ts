import { karriereAtAdapter } from '../scrapers/karriere-at.ts';
import { devJobsAtAdapter } from '../scrapers/devjobs-at.ts';
import { linkedinAdapter, linkedinRemoteAdapter } from '../scrapers/linkedin.ts';
import { amsAdapter } from '../scrapers/ams.ts';
import { jobsAtAdapter } from '../scrapers/jobs-at.ts';
import { remoteOkAdapter } from '../scrapers/remoteok.ts';
import { remotiveAdapter } from '../scrapers/remotive.ts';
import { weWorkRemotelyAdapter } from '../scrapers/weworkremotely.ts';
import { jobicyAdapter } from '../scrapers/jobicy.ts';
import { himalayasAdapter } from '../scrapers/himalayas.ts';
import { arbeitnowAdapter } from '../scrapers/arbeitnow.ts';
import { loadLocationConfig, isInRange } from './location.ts';
import { loadRemoteConfig, remotePasst } from './remote.ts';
import type { SourcesConfig } from './sources.ts';
import type { ScraperAdapter, ScrapedJob, SourceQuery } from '../scrapers/interface.ts';
import type { BereichWahl } from './bereich-wahl.ts';

// Ein Aufruf pro Scrape-Lauf statt Modul-Level-Konstanten: ui-server.ts ist ein
// langlebiger Prozess (im Gegensatz zum CLI-Skript, das pro Lauf frisch startet) —
// gecachte config/location.json würde Änderungen erst nach einem Server-Neustart
// sehen.
// Die Liste der Portale, die es gibt. Bewusst hier und nicht aus config/sources.json
// abgeleitet: ein Portal braucht einen Adapter, und den kann keine JSON-Datei mitbringen.
// sources.json konfiguriert nur, was hier steht — sie kann nichts erfinden.
//
// Einzeln exportiert, weil Aufrufer die Liste oft ohne den Location-Filter brauchen
// (/api/scrape/sources, später das Einstellungsformular) und loadLocationConfig() dafür
// unnötig Datei-I/O wäre.
export const adapterRegistry: Record<string, ScraperAdapter> = {
  'karriere.at': karriereAtAdapter,
  'devjobs.at': devJobsAtAdapter,
  'linkedin': linkedinAdapter,
  'ams': amsAdapter,
  'jobs.at': jobsAtAdapter,
  // Remote-Portale (adapter.remote): nur die Remote-Pipeline scrapt sie, der normale
  // Scrape lässt sie weg (aktivePortale unten).
  'remoteok': remoteOkAdapter,
  'remotive': remotiveAdapter,
  'weworkremotely': weWorkRemotelyAdapter,
  'jobicy': jobicyAdapter,
  'himalayas': himalayasAdapter,
  'arbeitnow': arbeitnowAdapter,
  'linkedin-remote': linkedinRemoteAdapter,
};

// Die in config/sources.json aktivierten Portale einer Pipeline: 'standort' = die
// bisherigen (Linz-Umkreis), 'remote' = nur Remote-Portale.
export function aktivePortale(sources: SourcesConfig, art: 'standort' | 'remote', registry = adapterRegistry): string[] {
  return Object.keys(registry).filter(name => sources[name]?.enabled && !!registry[name].remote === (art === 'remote'));
}

// Scrape-Auswahl wie im Filter: IT/Büro = Standort-Portale mit den Suchbegriffen dieses
// Bereichs (Etikett bereich in config/sources.json, fehlt es: beide), Remote = die
// Remote-Portale, Alle = jedes aktive Portal mit allen Suchbegriffen.
export function queriesFuerBereich(queries: SourceQuery[], wahl: BereichWahl): SourceQuery[] {
  return wahl === 'it' || wahl === 'buero' ? queries.filter(q => !q.bereich || q.bereich === wahl) : queries;
}

export function portaleFuerBereich(sources: SourcesConfig, wahl: BereichWahl, registry = adapterRegistry): string[] {
  if (wahl === 'remote') return aktivePortale(sources, 'remote', registry);
  if (wahl === 'alle') return [...aktivePortale(sources, 'standort', registry), ...aktivePortale(sources, 'remote', registry)];
  return aktivePortale(sources, 'standort', registry).filter(n => queriesFuerBereich(sources[n].queries, wahl).length > 0);
}

export function buildScrapeSetup(): { registry: Record<string, ScraperAdapter>; keep: (job: ScrapedJob) => boolean } {
  const registry = adapterRegistry;
  const locCfg = loadLocationConfig();
  const remoteCfg = loadRemoteConfig();
  // Remote-Jobs haben keinen Standort im Umkreis — für sie gilt lib/remote.ts.
  const keep = (job: ScrapedJob) => (job.remote ? remotePasst(job, remoteCfg) : isInRange(job.location ?? '', locCfg));
  return { registry, keep };
}
