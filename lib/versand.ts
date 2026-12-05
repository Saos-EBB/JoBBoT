import type { Job } from '../scrapers/interface.ts';
import type { Storage } from '../storage/json-store.ts';
import { profilFuer, type ProfileData } from './profile.ts';
import type { ComposedEmail, MailTransport } from '../mail/transport.ts';
import { trockenTransport } from '../mail/transport.ts';
import { composeEmail, composeFollowUp, gmailTransport, logMailAction } from '../mail/gmail.ts';
import { anhangWennVorhanden, type Anhang } from './attachment.ts';
import { loadLebenslauf, type Lebenslauf } from './lebenslauf.ts';
import { bewerbungsAnhaenge } from './versand-anhaenge.ts';
import { findAnschreiben } from './anschreiben-datei.ts';
import { readFile } from 'node:fs/promises';
import { loadCc } from './cc.ts';
import { recordFollowUp } from './followup.ts';
import { checkOnline, type OnlineVerdict } from './offline-check.ts';
import type { NewsletterQuelle } from './neuigkeiten.ts';
import { config } from '../config.ts';

// Eine Bewerbung rausschicken ist vier Schritte in fester Reihenfolge: Text bauen,
// zustellen, den Job weiterdrehen, ins Log schreiben. Vorher stand diese Folge in fünf
// Route-Handlern je einmal von Hand — und niemand prüfte, dass die fünf gleich bleiben.
//
// Die Regel, die hier an EINER Stelle wohnt:
//   Bewerbung + Entwurf  → status "postausgang", KEIN sentAt
//   Bewerbung + Senden   → status "gesendet" UND sentAt
//   Nachfass (beide Wege)→ Status bleibt, wie er ist; nur followUps wächst
//
// Der Nachfass ändert bewusst keinen Status: die Bewerbung war schon gesendet und
// bleibt es, ein Nachfass ist kein neuer Zustand, sondern ein weiterer Kontakt.

export type VersandArt = 'bewerbung' | 'nachfass';
export type VersandWeg = 'entwurf' | 'senden';

export interface VersandOptions {
  job: Job;
  art: VersandArt;
  weg: VersandWeg;
  storage: Storage;
  profile: ProfileData;
  // Ohne Angabe entscheidet MAIL_DRY_RUN. Tests reichen ihren eigenen Adapter herein.
  transport?: MailTransport;
  logPath?: string;
  now?: () => Date;
  // Anhänge einer Bewerbung (Default: PDFs per Chromium, lib/versand-anhaenge.ts).
  // Tests reichen eine Attrappe herein, damit kein Browser startet.
  anhaenge?: (job: Job, profile: ProfileData, brief: string, cv: Lebenslauf) => Promise<Anhang[]>;
  // Lebenslauf-Daten; Default config/lebenslauf.json. null = alter Weg (ganzer Brief
  // im Mail-Text, statischer Lebenslauf als Anhang).
  lebenslauf?: Lebenslauf | null;
  // Nachfass: Neuigkeiten seit dem letzten Kontakt (Default config/neuigkeiten.json + git).
  newsletter?: NewsletterQuelle;
  // Nachfass: steht das Inserat noch? Default ein echter Request (lib/offline-check.ts).
  online?: (job: Job) => Promise<OnlineVerdict>;
}

// Eigener Fehler, damit Aufrufer "Inserat weg" von einem kaputten Versand trennen können.
export class InseratOffline extends Error {
  constructor() { super('Inserat ist offline — kein Nachfass, Job aus der Nachfass-Liste genommen'); }
}

// In der Sprache des Briefs (job.sprache): englische Briefe bekommen lebenslauf.en.json.
function lebenslaufOderNull(sprache: Job['sprache']): Lebenslauf | null {
  try { return loadLebenslauf(undefined, sprache); } catch { return null; }
}

const AKTION = {
  'bewerbung/entwurf': 'drafted',
  'bewerbung/senden': 'sent',
  'nachfass/entwurf': 'followup-drafted',
  'nachfass/senden': 'followup-sent',
} as const;

// Die Auswahl zwischen den zwei Adaptern — die eine Stelle, die sie trifft. Vorher
// verzweigte jeder der beiden Transporte selbst auf config.mailDryRun, und der
// Trockenlauf war damit nicht als Adapter zu erkennen.
export function standardTransport(): MailTransport {
  return config.mailDryRun ? trockenTransport : gmailTransport;
}

function statusPatch(art: VersandArt, weg: VersandWeg, job: Job, jetzt: Date): Partial<Job> {
  if (art === 'nachfass') {
    return { followUps: recordFollowUp(job, weg === 'senden' ? 'sent' : 'draft', jetzt) };
  }
  if (weg === 'senden') {
    // sentAt wird hier gesetzt und nicht aus updatedAt abgeleitet: updatedAt ändert
    // sich bei jedem späteren storage.update() (z.B. wenn replyReceivedAt eintrifft)
    // und wäre danach kein verlässliches Sendedatum mehr.
    return { status: 'gesendet', sentAt: jetzt.toISOString() };
  }
  return { status: 'postausgang' };
}

// Läuft für einen Job schon ein Versand, kommt der zweite Aufruf (Doppelklick, zweiter
// Tab, Retry) sofort mit Fehler zurück, statt eine zweite Mail rauszuschicken. Der
// Status wird erst NACH dem Zustellen gesetzt — ohne diese Sperre sähen beide Aufrufe
// noch "freigegeben". Prozessweit reicht: der Server ist ein einzelner lokaler Prozess.
const imVersand = new Set<string>();

export async function versende(o: VersandOptions): Promise<Job> {
  const schluessel = `${o.job.id}/${o.art}`;
  if (imVersand.has(schluessel)) throw new Error('Versand für diesen Job läuft bereits');
  imVersand.add(schluessel);
  try {
    return await versendeUngesperrt(o);
  } finally {
    imVersand.delete(schluessel);
  }
}

async function versendeUngesperrt(o: VersandOptions): Promise<Job> {
  // Status frisch lesen: o.job kann aus einem Request stammen, der vor dem Ende eines
  // parallelen Versands geladen wurde. Eine Bewerbung geht nur ein Mal raus.
  if (o.art === 'bewerbung' && o.weg === 'senden') {
    const aktuell = await o.storage.get(o.job.id);
    if (aktuell?.status === 'gesendet') throw new Error('Bewerbung wurde bereits gesendet');
  }
  const transport = o.transport ?? standardTransport();
  const jetzt = (o.now ?? (() => new Date()))();

  // Nachfass nur auf eine Stelle, die es noch gibt (Kevin, 2026-11-17). Nur ein geprüftes
  // 'offline' stoppt; 'unbekannt' (die meisten Quellen ohne Marker, Rate-Limit) lässt
  // nachfassen. Der Status bleibt "gesendet" — die Bewerbung ging ja raus —, nur
  // inseratOffline nimmt den Job aus der Nachfass-Liste (lib/followup.ts).
  if (o.art === 'nachfass' && o.job.url) {
    const urteil = await (o.online ?? checkOnline)(o.job).catch((): OnlineVerdict => 'unbekannt');
    if (urteil === 'offline') {
      await o.storage.update(o.job.id, { inseratOffline: jetzt.toISOString() });
      throw new InseratOffline();
    }
  }

  // Büro-Jobs mit Titel/Links aus profile.buero (lib/profile.ts).
  const profile = profilFuer(o.job, o.profile);
  const cv = o.art === 'bewerbung' ? (o.lebenslauf !== undefined ? o.lebenslauf : lebenslaufOderNull(o.job.sprache)) : null;
  const entwurfstext = o.art === 'nachfass'
    ? await composeFollowUp(o.job, profile, o.newsletter)
    : await composeEmail(o.job, profile, cv);

  // Bewerbung mit Lebenslauf-Daten: Anschreiben, CV pro Job und Tech-Infos als PDFs.
  // Sonst (Nachfass, keine config/lebenslauf.json) der hochgeladene Lebenslauf.
  let attachments: Anhang[];
  if (cv) {
    const briefPfad = await findAnschreiben(o.job);
    const brief = briefPfad ? (await readFile(briefPfad, 'utf8')).trim() : '';
    attachments = await (o.anhaenge ?? bewerbungsAnhaenge)(o.job, profile, brief, cv);
  } else {
    attachments = await anhangWennVorhanden();
  }

  // CC und Anhang gehören zur Nachricht, nicht zum Transport — sonst müssten beide
  // Adapter dieselben zwei Dateien lesen und könnten auseinanderlaufen.
  const nachricht: ComposedEmail = {
    ...entwurfstext,
    cc: await loadCc(),
    attachments,
  };

  // Erst zustellen, dann den Job weiterdrehen: schlägt der Versand fehl, bleibt der
  // Job unverändert stehen und der Fehler kommt beim Aufrufer an.
  if (o.weg === 'senden') await transport.sende(nachricht);
  else await transport.entwurf(nachricht);

  const updated = await o.storage.update(o.job.id, statusPatch(o.art, o.weg, o.job, jetzt));
  await logMailAction(o.job, AKTION[`${o.art}/${o.weg}`], o.logPath);
  return updated;
}
