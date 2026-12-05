import { readFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { config } from '../config.ts';
import type { Sprache } from '../scrapers/interface.ts';

// Nachfass als Newsletter (Kevin, 2026-11-17): statt "warum keine Antwort?" zeigt jeder
// Nachfass, was seit dem letzten Kontakt mit DIESER Firma neu gebaut wurde, plus die
// Zahl der Commits seither — es soll zeigen: ich höre nicht auf. Die Einträge pflegt
// Kevin in config/neuigkeiten.json; gezeigt wird nur, was nach dem letzten Kontakt kam.

export interface NeuigkeitText { titel: string; text: string; link?: string }
export interface Neuigkeit { datum: string; de: NeuigkeitText; en: NeuigkeitText }
export interface Repo { name: string; pfad: string }
export interface NeuigkeitenConfig { eintraege: Neuigkeit[]; repos: Repo[] }

export interface GitAktivitaet { commits: number; projekte: string[] }
// Was ein Nachfass braucht: die neuen Einträge und die Commit-Zahl seit dem Stichtag.
export interface Newsletter { eintraege: Neuigkeit[]; aktivitaet: GitAktivitaet }
export type NewsletterQuelle = (seit: Date) => Promise<Newsletter>;

export const NEUIGKEITEN_PATH = join(config.configDir, 'neuigkeiten.json');

export async function ladeNeuigkeiten(path = NEUIGKEITEN_PATH): Promise<NeuigkeitenConfig> {
  const roh = JSON.parse(await readFile(path, 'utf8')) as Partial<NeuigkeitenConfig>;
  return { eintraege: roh.eintraege ?? [], repos: roh.repos ?? [] };
}

// Ein Eintrag zählt als neu, wenn sein Tag NACH dem Tag des letzten Kontakts liegt:
// was am selben Tag fertig wurde, kann schon in der letzten Mail gesteckt haben.
export function neuSeit(eintraege: Neuigkeit[], seit: Date): Neuigkeit[] {
  const tag = seit.toISOString().slice(0, 10);
  return eintraege.filter(e => e.datum > tag).sort((a, b) => a.datum.localeCompare(b.datum));
}

const run = promisify(execFile);
const pfadAus = (p: string) => (p.startsWith('~/') ? join(homedir(), p.slice(2)) : p);

// Commits seit dem Stichtag über alle Branches. Ein fehlendes Repo zählt still als 0 —
// der Nachfass soll nicht an einem umbenannten Ordner scheitern.
export async function gitAktivitaet(repos: Repo[], seit: Date): Promise<GitAktivitaet> {
  const zahlen = await Promise.all(repos.map(async r => {
    try {
      const { stdout } = await run('git', ['-C', pfadAus(r.pfad), 'rev-list', '--count', '--all', `--since=${seit.toISOString()}`]);
      return { name: r.name, n: Number(stdout.trim()) || 0 };
    } catch {
      return { name: r.name, n: 0 };
    }
  }));
  const aktiv = zahlen.filter(z => z.n > 0).sort((a, b) => b.n - a.n);
  return { commits: aktiv.reduce((s, z) => s + z.n, 0), projekte: aktiv.map(z => z.name) };
}

export const standardNewsletter: NewsletterQuelle = async seit => {
  const cfg = await ladeNeuigkeiten();
  return { eintraege: neuSeit(cfg.eintraege, seit), aktivitaet: await gitAktivitaet(cfg.repos, seit) };
};

const zahl = (n: number, sprache: Sprache) => n.toLocaleString(sprache === 'en' ? 'en-GB' : 'de-DE') // de-AT trennt mit schmalem Leerzeichen, im Mailtext liest sich 1.234 besser;

// Die Liste im Mail-Text: ein Punkt pro Eintrag, Link in eigener Zeile darunter.
export function newsletterZeilen(n: Newsletter, sprache: Sprache): string[] {
  const zeilen: string[] = [];
  for (const e of n.eintraege) {
    const t = e[sprache];
    zeilen.push(`• ${t.titel}: ${t.text}`);
    if (t.link) zeilen.push(`  ${t.link}`);
  }
  const { commits, projekte } = n.aktivitaet;
  if (commits > 0) {
    const liste = projekte.slice(0, 4).join(', ') + (projekte.length > 4 ? (sprache === 'en' ? ' and more' : ' u. a.') : '');
    zeilen.push('', sprache === 'en'
      ? `In numbers: ${zahl(commits, sprache)} commits since my last mail (${liste}).`
      : `In Zahlen: ${zahl(commits, sprache)} Commits seit meiner letzten Mail (${liste}).`);
  }
  return zeilen;
}
