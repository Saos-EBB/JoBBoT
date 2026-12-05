import { config } from '../config.ts';
import { loadJsonConfig } from './load-json-config.ts';

export interface ProfileData {
  name: string;
  job_title: string;
  quereinstieg: { bootcamp: string; abschluss: string; hintergrund: string; story_url?: string };
  skills: { sprachen: string[]; frontend: string[]; backend: string[]; datenbanken: string[]; tools: string[] };
  sprachkenntnisse: string[];
  links?: { website?: string; projekte?: string; github?: string };
  // Für Antworten auf Einladungen (lib/antwort-vorschlag.ts); fehlt sie, setzt der
  // Vorschlag einen Platzhalter statt einer erfundenen Nummer.
  telefon?: string;
  projekte: Array<{ name: string; beschreibung: string; tech?: string[]; anchor?: boolean }>;
  // Profil für Büro-/Administrationsstellen (job.bereich "buero"): ersetzt Berufsbezeichnung
  // und Links, statt Dev-Skills und Projekten zählen Kenntnisse und Erfahrung.
  // Einträge mit "TODO" am Anfang sind Platzhalter und gehen nicht in den Prompt.
  buero?: BueroProfil;
  // Lehrstellen (Titel mit Lehre/Lehrling, lib/title-filter.ts isLehre): bei einer
  // Coding-Lehre kommt dieser Satz sinngemäß in den Brief (lib/anschreiben.ts).
  lehre?: { aqua: string };
}

export interface BueroProfil {
  job_title: string;
  kenntnisse: string[];
  erfahrung: string[];
  links?: ProfileData['links'];
}

export const echterEintrag = (e: string) => !!e.trim() && !e.startsWith('TODO');

// Das Profil, mit dem dieser Job angeschrieben wird: Büro-Jobs mit Titel und Links aus
// profile.buero (ohne Block: Fehler statt still den IT-Brief), sonst unverändert.
export function profilFuer(job: { bereich?: string | null }, profile: ProfileData): ProfileData {
  if (job.bereich !== 'buero') return profile;
  if (!profile.buero) throw new Error('Büro-Job, aber config/profile.json hat keinen "buero"-Block');
  return { ...profile, job_title: profile.buero.job_title, links: profile.buero.links ?? profile.links };
}

// Über config.configDir wie die vier Nachbar-Loader. Vorher stand der Pfad hier als
// einziger fest verdrahtet — heute derselbe Ort, weil configDir genau "config" ist,
// aber ein anderer Wert hätte profile.json still woanders gesucht als den Rest.
export function loadProfile(configDir: string = config.configDir): ProfileData {
  return loadJsonConfig<ProfileData>(configDir, 'profile.json', {
    onMissing: path => `${path} fehlt — kopiere profile.example.json daneben und fülle es aus`,
    wrapParseErrors: true,
  });
}
