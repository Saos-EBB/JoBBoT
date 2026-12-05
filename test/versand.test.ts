import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { versende, InseratOffline } from '../lib/versand.ts';
import type { MailTransport, ComposedEmail } from '../mail/transport.ts';
import { anschreibenName } from '../lib/anschreiben-datei.ts';
import { JsonStore } from '../storage/json-store.ts';
import { toJob } from '../lib/normalize.ts';
import type { Job } from '../scrapers/interface.ts';
import type { ProfileData } from '../lib/profile.ts';
import { tmpDir, rmTmp } from './helpers.ts';
import type { Newsletter } from '../lib/neuigkeiten.ts';

// Nachfass ohne Netz und ohne echte Repos: ein Eintrag, 12 Commits, Inserat-Status unbekannt.
const NEWS: Newsletter = {
  eintraege: [{ datum: '2026-11-15', de: { titel: 'JEV', text: 'Neues Modell.', link: 'https://x.test' }, en: { titel: 'JEV', text: 'New model.' } }],
  aktivitaet: { commits: 12, projekte: ['JobBot'] },
};
const NACHFASS = { newsletter: async () => NEWS, online: async () => 'unbekannt' as const };

const profile = { name: 'Test Person' } as ProfileData;

function fakeTransport() {
  const zugestellt: { weg: 'entwurf' | 'senden'; email: ComposedEmail }[] = [];
  const transport: MailTransport = {
    name: 'fake',
    async entwurf(email) { zugestellt.push({ weg: 'entwurf', email }); },
    async sende(email) { zugestellt.push({ weg: 'senden', email }); },
  };
  return { transport, zugestellt };
}

function werfenderTransport(): MailTransport {
  return {
    name: 'kaputt',
    async entwurf() { throw new Error('IMAP weg'); },
    async sende() { throw new Error('SMTP weg'); },
  };
}

// versende() liest das Anschreiben über cwd-relative Pfade (config.anschreibenDir),
// genau wie im Betrieb. Deshalb ein echtes Arbeitsverzeichnis statt Mocks — dann prüft
// der Test denselben Weg, den der Server geht. process.chdir() ist globaler Zustand;
// node --test führt jede Datei in einem eigenen Prozess aus, t.after() stellt es zurück.
async function arbeitsplatz(t: { after: (fn: () => void) => void }, job: Job, mitBrief = true) {
  const dir = await tmpDir();
  const zurueck = process.cwd();
  t.after(() => { process.chdir(zurueck); rmTmp(dir); });
  await mkdir(join(dir, 'data', 'anschreiben'), { recursive: true });
  await mkdir(join(dir, 'data', 'jobs'), { recursive: true });
  if (mitBrief) {
    await writeFile(join(dir, 'data', 'anschreiben', `${anschreibenName(job)}.md`), 'Der Brieftext.', 'utf8');
  }
  process.chdir(dir);
  const storage = new JsonStore();
  await storage.save(job);
  return { dir, storage };
}

const bewerbung = (over: Partial<Job> = {}): Job => ({
  ...toJob({
    source: 'karriere.at',
    url: 'https://www.karriere.at/jobs/1',
    title: 'Junior Developer',
    company: 'Test GmbH',
    description: 'x',
  }),
  status: 'freigegeben',
  email: 'jobs@test.at',
  ...over,
});

test('Entwurf: Status wird "postausgang", sentAt bleibt leer', async (t) => {
  const job = bewerbung();
  const { storage } = await arbeitsplatz(t, job);
  const { transport, zugestellt } = fakeTransport();

  const updated = await versende({ job, art: 'bewerbung', weg: 'entwurf', storage, profile, transport });

  assert.equal(updated.status, 'postausgang');
  assert.equal(updated.sentAt ?? null, null);
  assert.equal(zugestellt.length, 1);
  assert.equal(zugestellt[0].weg, 'entwurf');
  assert.equal(zugestellt[0].email.to, 'jobs@test.at');
  assert.match(zugestellt[0].email.text, /\n\nder Brieftext\./);
  assert.equal((await storage.get(job.id))?.status, 'postausgang');
});

test('Senden: Status wird "gesendet" UND sentAt gesetzt', async (t) => {
  const job = bewerbung();
  const { storage } = await arbeitsplatz(t, job);
  const { transport, zugestellt } = fakeTransport();
  const jetzt = new Date('2026-09-05T09:00:00.000Z');

  const updated = await versende({ job, art: 'bewerbung', weg: 'senden', storage, profile, transport, now: () => jetzt });

  assert.equal(updated.status, 'gesendet');
  assert.equal(updated.sentAt, jetzt.toISOString());
  assert.equal(zugestellt[0].weg, 'senden');
  const gespeichert = await storage.get(job.id);
  assert.equal(gespeichert?.status, 'gesendet');
  assert.equal(gespeichert?.sentAt, jetzt.toISOString());
});

// Ein Nachfass ist kein neuer Zustand, sondern ein weiterer Kontakt — die Bewerbung
// war schon gesendet und bleibt es.
test('Nachfass: Status bleibt unverändert, followUps wächst um genau einen Eintrag', async (t) => {
  const job = bewerbung({ status: 'gesendet', sentAt: '2026-09-01T08:00:00.000Z' });
  const { storage } = await arbeitsplatz(t, job);
  const { transport, zugestellt } = fakeTransport();
  const jetzt = new Date('2026-09-05T09:00:00.000Z');

  const updated = await versende({ job, art: 'nachfass', ...NACHFASS, weg: 'senden', storage, profile, transport, now: () => jetzt });

  assert.equal(updated.status, 'gesendet');
  assert.equal(updated.sentAt, '2026-09-01T08:00:00.000Z');
  assert.deepEqual(updated.followUps, [{ at: jetzt.toISOString(), via: 'sent' }]);
  // Der Nachfass trägt den Brief NICHT noch einmal mit.
  assert.doesNotMatch(zugestellt[0].email.text, /Brieftext/i);
  // Newsletter statt Nachfrage: Neuigkeit mit Link und Commit-Zahl.
  assert.doesNotMatch(zugestellt[0].email.text, /nachfragen/);
  assert.match(zugestellt[0].email.text, /• JEV: Neues Modell\.\n  https:\/\/x\.test/);
  assert.match(zugestellt[0].email.text, /12 Commits seit meiner letzten Mail \(JobBot\)/);
});

test('Nachfass als Entwurf zählt mit — sonst bekäme derselbe Job beim nächsten Blick einen zweiten', async (t) => {
  const job = bewerbung({ status: 'gesendet', sentAt: '2026-09-01T08:00:00.000Z', followUps: [{ at: '2026-09-02T08:00:00.000Z', via: 'sent' }] });
  const { storage } = await arbeitsplatz(t, job);
  const { transport } = fakeTransport();

  const updated = await versende({ job, art: 'nachfass', ...NACHFASS, weg: 'entwurf', storage, profile, transport, now: () => new Date('2026-09-05T09:00:00.000Z') });

  assert.equal(updated.followUps?.length, 2);
  assert.equal(updated.followUps?.at(-1)?.via, 'draft');
});

test('Nachfass benutzt denselben Betreff wie die Bewerbung — sonst reißt der Thread und der Antwort-Abgleich', async (t) => {
  const job = bewerbung({ status: 'gesendet' });
  const { storage } = await arbeitsplatz(t, job);
  const { transport, zugestellt } = fakeTransport();

  await versende({ job, art: 'nachfass', ...NACHFASS, weg: 'senden', storage, profile, transport });

  assert.equal(zugestellt[0].email.subject, 'Bewerbung als Junior Developer bei Test GmbH');
});

test('ohne E-Mail-Adresse: sprechender Fehler, nichts zugestellt, Job unverändert', async (t) => {
  const job = bewerbung({ email: null });
  const { storage } = await arbeitsplatz(t, job);
  const { transport, zugestellt } = fakeTransport();

  await assert.rejects(
    versende({ job, art: 'bewerbung', weg: 'senden', storage, profile, transport }),
    /hat keine E-Mail-Adresse/,
  );
  assert.equal(zugestellt.length, 0);
  assert.equal((await storage.get(job.id))?.status, 'freigegeben');
});

test('ohne Anschreiben: sprechender Fehler, nichts zugestellt, Job unverändert', async (t) => {
  const job = bewerbung();
  const { storage } = await arbeitsplatz(t, job, false);
  const { transport, zugestellt } = fakeTransport();

  await assert.rejects(
    versende({ job, art: 'bewerbung', weg: 'senden', storage, profile, transport }),
    /hat kein Anschreiben/,
  );
  assert.equal(zugestellt.length, 0);
  assert.equal((await storage.get(job.id))?.status, 'freigegeben');
});

// Erst zustellen, dann den Job weiterdrehen: sonst stünde ein Job auf "gesendet",
// dessen Mail nie rausging.
test('scheitert die Zustellung, bleibt der Job stehen', async (t) => {
  const job = bewerbung();
  const { storage } = await arbeitsplatz(t, job);

  await assert.rejects(
    versende({ job, art: 'bewerbung', weg: 'senden', storage, profile, transport: werfenderTransport() }),
    /SMTP weg/,
  );
  const gespeichert = await storage.get(job.id);
  assert.equal(gespeichert?.status, 'freigegeben');
  assert.equal(gespeichert?.sentAt ?? null, null);
});

test('CC und Anhang liegen der Nachricht bei, nicht dem Transport', async (t) => {
  const job = bewerbung();
  const { dir, storage } = await arbeitsplatz(t, job);
  await mkdir(join(dir, 'data', 'attachments'), { recursive: true });
  await writeFile(join(dir, 'data', 'attachments', 'lebenslauf.pdf'), '%PDF-1.4', 'utf8');
  await writeFile(join(dir, 'data', 'cc.json'), JSON.stringify({ email: 'kopie@test.at' }), 'utf8');
  const { transport, zugestellt } = fakeTransport();

  await versende({ job, art: 'bewerbung', weg: 'entwurf', storage, profile, transport });

  assert.equal(zugestellt[0].email.cc, 'kopie@test.at');
  assert.deepEqual(zugestellt[0].email.attachments, [
    { filename: 'Lebenslauf.pdf', path: join('data', 'attachments', 'lebenslauf.pdf') },
  ]);
});

test('jede der vier Kombinationen schreibt ihre eigene Zeile ins Mail-Log', async (t) => {
  const job = bewerbung({ status: 'gesendet', sentAt: '2026-09-01T08:00:00.000Z' });
  const { dir, storage } = await arbeitsplatz(t, job);
  const logPath = join(dir, 'mail-log.md');
  const { transport } = fakeTransport();

  await versende({ job, art: 'bewerbung', weg: 'entwurf', storage, profile, transport, logPath });
  await versende({ job, art: 'bewerbung', weg: 'senden', storage, profile, transport, logPath });
  await versende({ job, art: 'nachfass', ...NACHFASS, weg: 'entwurf', storage, profile, transport, logPath });
  await versende({ job, art: 'nachfass', ...NACHFASS, weg: 'senden', storage, profile, transport, logPath });

  const log = await readFile(logPath, 'utf8');
  for (const aktion of ['drafted', 'sent', 'followup-drafted', 'followup-sent']) {
    assert.match(log, new RegExp(`: ${aktion} — Junior Developer — Test GmbH`));
  }
});

// Regression: Doppelklick auf "Direkt senden" schickte 18 Mails an dieselbe Firma —
// der Status kippt erst nach dem Zustellen, parallele Aufrufe sahen alle "freigegeben".
test('Senden: parallele Aufrufe für denselben Job stellen nur EINE Mail zu', async (t) => {
  const job = bewerbung();
  const { storage } = await arbeitsplatz(t, job);
  const zugestellt: ComposedEmail[] = [];
  const langsam: MailTransport = {
    name: 'langsam',
    async entwurf() {},
    async sende(email) { await new Promise(r => setTimeout(r, 30)); zugestellt.push(email); },
  };

  const ergebnisse = await Promise.allSettled(
    Array.from({ length: 5 }, () => versende({ job, art: 'bewerbung', weg: 'senden', storage, profile, transport: langsam })),
  );

  assert.equal(zugestellt.length, 1);
  assert.equal(ergebnisse.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal((await storage.get(job.id))?.status, 'gesendet');
});

test('Senden: bereits gesendete Bewerbung geht nicht ein zweites Mal raus', async (t) => {
  const job = bewerbung({ status: 'gesendet', sentAt: '2026-09-01T08:00:00.000Z' });
  const { storage } = await arbeitsplatz(t, job);
  const { transport, zugestellt } = fakeTransport();

  await assert.rejects(
    versende({ job: { ...job, status: 'freigegeben' }, art: 'bewerbung', weg: 'senden', storage, profile, transport }),
    /bereits gesendet/,
  );
  assert.equal(zugestellt.length, 0);
});

test('Senden: nach einem Fehlschlag ist die Sperre wieder frei', async (t) => {
  const job = bewerbung();
  const { storage } = await arbeitsplatz(t, job);
  await assert.rejects(versende({ job, art: 'bewerbung', weg: 'senden', storage, profile, transport: werfenderTransport() }), /SMTP weg/);
  const { transport, zugestellt } = fakeTransport();
  await versende({ job, art: 'bewerbung', weg: 'senden', storage, profile, transport });
  assert.equal(zugestellt.length, 1);
});

test('Bewerbung mit Lebenslauf-Daten: Mail nur Einstieg + Stack-Satz, Anhänge aus anhaenge()', async (t) => {
  const job = bewerbung({ description: 'Wir suchen TypeScript und Docker.' });
  const { dir, storage } = await arbeitsplatz(t, job);
  await writeFile(join(dir, 'data', 'anschreiben', `${anschreibenName(job)}.md`), 'Erster Absatz.\n\nZweiter Absatz.\n\nDritter Absatz.', 'utf8');
  const { transport, zugestellt } = fakeTransport();
  const lebenslauf = {
    name: 'Test Person', titel: 'Dev', kurzprofil: '', kontakt: {}, kenntnisse: { Tools: ['Docker'] },
    projekte: [{ name: 'Alpha', untertitel: 'Plattform, live', punkte: [], tech: ['TypeScript', 'Docker'] }],
    berufserfahrung: [], ausbildung: [], sprachkenntnisse: [], zertifikate: [],
  };
  let briefBekommen = '';
  const anhaenge = async (_j: Job, _p: ProfileData, brief: string) => {
    briefBekommen = brief;
    return [{ filename: 'Anschreiben_Test_Person.pdf', path: 'a.pdf' }];
  };

  await versende({ job, art: 'bewerbung', weg: 'entwurf', storage, profile, transport, lebenslauf, anhaenge });

  const text = zugestellt[0].email.text;
  assert.match(text, /\n\nErster Absatz\. TypeScript und Docker habe ich in meinem Projekt Alpha \(Plattform\) eingesetzt\.\n\n/);
  assert.doesNotMatch(text, /Zweiter Absatz/);
  assert.match(text, /mein Anschreiben, meinen Lebenslauf und technische Details/);
  assert.match(briefBekommen, /Dritter Absatz/);
  assert.deepEqual(zugestellt[0].email.attachments, [{ filename: 'Anschreiben_Test_Person.pdf', path: 'a.pdf' }]);
});

test('Englischer Brief (sprache en): englischer Betreff, Anrede, Gruß, Anfang bleibt groß', async (t) => {
  const job = bewerbung({ sprache: 'en' });
  const { storage } = await arbeitsplatz(t, job);
  const { transport, zugestellt } = fakeTransport();

  await versende({ job, art: 'bewerbung', weg: 'entwurf', storage, profile, transport, lebenslauf: null });

  const mail = zugestellt[0].email;
  assert.equal(mail.subject, 'Application for Junior Developer at Test GmbH');
  assert.match(mail.text, /^Dear Hiring Team,\n\nDer Brieftext\./);
  assert.match(mail.text, /Please find my CV attached\./);
  assert.match(mail.text, /Kind regards/);
  assert.doesNotMatch(mail.text, /Sehr geehrte|Mit freundlichen/);
});

test('Nachfass auf Englisch: gleicher Betreff wie die Bewerbung, Datum en-GB', async (t) => {
  const job = bewerbung({ sprache: 'en', status: 'gesendet', sentAt: '2026-11-03T10:00:00.000Z' });
  const { storage } = await arbeitsplatz(t, job);
  const { transport, zugestellt } = fakeTransport();

  await versende({ job, art: 'nachfass', ...NACHFASS, weg: 'entwurf', storage, profile, transport });

  const mail = zugestellt[0].email;
  assert.equal(mail.subject, 'Application for Junior Developer at Test GmbH');
  assert.match(mail.text, /Since my last mail about my application for Junior Developer \(3 November 2026\)/);
  assert.match(mail.text, /• JEV: New model\./);
});

test('Nachfass: Inserat offline → nichts zugestellt, inseratOffline gesetzt, Status bleibt', async (t) => {
  const job = bewerbung({ status: 'gesendet', sentAt: '2026-09-01T08:00:00.000Z' });
  const { storage } = await arbeitsplatz(t, job);
  const { transport, zugestellt } = fakeTransport();
  const jetzt = new Date('2026-11-17T09:00:00.000Z');

  await assert.rejects(
    versende({ job, art: 'nachfass', weg: 'senden', storage, profile, transport, now: () => jetzt, newsletter: async () => NEWS, online: async () => 'offline' }),
    InseratOffline,
  );
  assert.equal(zugestellt.length, 0);
  const gespeichert = await storage.get(job.id);
  assert.equal(gespeichert?.status, 'gesendet');
  assert.equal(gespeichert?.inseratOffline, jetzt.toISOString());
  assert.equal(gespeichert?.followUps, undefined);
});

test('Nachfass: ohne Neuigkeit seit dem letzten Kontakt geht nichts raus', async (t) => {
  const job = bewerbung({ status: 'gesendet', sentAt: '2026-09-01T08:00:00.000Z' });
  const { storage } = await arbeitsplatz(t, job);
  const { transport, zugestellt } = fakeTransport();

  await assert.rejects(
    versende({ job, art: 'nachfass', weg: 'senden', storage, profile, transport, online: async () => 'online', newsletter: async () => ({ eintraege: [], aktivitaet: { commits: 40, projekte: ['JobBot'] } }) }),
    /nichts Neues/,
  );
  assert.equal(zugestellt.length, 0);
});

test('Nachfass: Stichtag ist der letzte Kontakt, nicht das Sendedatum', async (t) => {
  const job = bewerbung({ status: 'gesendet', sentAt: '2026-09-01T08:00:00.000Z', followUps: [{ at: '2026-11-10T08:00:00.000Z', via: 'sent' }] });
  const { storage } = await arbeitsplatz(t, job);
  const { transport } = fakeTransport();
  let stichtag: Date | null = null;

  await versende({ job, art: 'nachfass', weg: 'entwurf', storage, profile, transport, online: async () => 'unbekannt', newsletter: async seit => { stichtag = seit; return NEWS; } });
  assert.equal(stichtag!.toISOString(), '2026-11-10T08:00:00.000Z');
});
