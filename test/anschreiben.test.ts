import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stellenAuszug, buildAnschreibenPrompt, buildBueroPrompt, buildLehrePrompt, istCodingLehre, parseAnschreibenResponse, generateAnschreiben, SYSTEM, SYSTEM_LEHRE } from '../lib/anschreiben.ts';
import { profilFuer } from '../lib/profile.ts';
import type { ProfileData } from '../lib/profile.ts';
import { JsonStore } from '../storage/json-store.ts';
import { toJob } from '../lib/normalize.ts';
import { tmpDir, rmTmp, mockChat, mockChatSequence } from './helpers.ts';

const sample = () => toJob({
  source: 'karriere.at',
  url: 'https://www.karriere.at/jobs/123',
  title: 'Junior Softwareentwickler',
  company: 'Test GmbH',
  location: 'Linz',
  description: 'Wir suchen einen Junior Developer für unser Team in Linz.',
});

const profile: ProfileData = {
  name: 'Max Mustermann',
  job_title: 'Junior Softwareentwickler',
  quereinstieg: {
    bootcamp: 'TestBootcamp (6 Monate)',
    abschluss: 'HTL Informatik, Matura 2023',
    hintergrund: 'Quereinsteiger aus einem nicht-technischen Umfeld',
  },
  skills: {
    sprachen: ['TypeScript', 'Python'],
    frontend: ['React'],
    backend: ['Node.js'],
    datenbanken: ['SQL'],
    tools: ['Git'],
  },
  sprachkenntnisse: ['Deutsch (Muttersprache)', 'Englisch (B2)'],
  projekte: [{ name: 'TestBot', beschreibung: 'Automatisierungs-Tool in TypeScript.', tech: ['TypeScript'] }],
};

// kein "Sehr geehrte", kein "Mit freundlichen", keine Klammern, ≥ 50 Zeichen
const VALID_LETTER = `Die Kombination aus autonomer Robotik und praxisnaher Softwareentwicklung bei Test GmbH ist genau das Umfeld, in dem ich meine Kenntnisse einbringen möchte. Systeme, die in realen Produktionsumgebungen agieren, interessieren mich seit meiner Ausbildung.

Mit TypeScript und Node.js sowie SQL bringe ich die technische Basis mit, die für diese Junior-Stelle gefordert wird. Mein Praktikum hat gezeigt, dass ich Anforderungen strukturiert in lauffähigen Code umsetzen kann.

Ich möchte in einem Gespräch gemeinsam prüfen, ob wir gut zusammenpassen.`;

const EIN_ABSATZ = 'Das ist nur ein einziger Absatz ohne Zeilenumbruch, also ungültig laut Formel.';

// ── pure ─────────────────────────────────────────────────────────────────────

test('buildAnschreibenPrompt: enthält title', () => {
  assert.ok(buildAnschreibenPrompt(sample(), profile).includes('Junior Softwareentwickler'));
});

test('buildAnschreibenPrompt: enthält Bewerbungs-Kontext', () => {
  const p = buildAnschreibenPrompt(sample(), profile).toLowerCase();
  assert.ok(p.includes('anschreiben') || p.includes('bewerbung') || p.includes('absatz'));
});

test('buildAnschreibenPrompt: description wird auf 1200 Zeichen begrenzt', () => {
  const longJob = { ...sample(), description: 'x'.repeat(2000) };
  const p = buildAnschreibenPrompt(longJob, profile);
  assert.ok(!p.includes('x'.repeat(1201)));
});

test('buildAnschreibenPrompt: enthält profile.quereinstieg.abschluss', () => {
  const p = buildAnschreibenPrompt(sample(), profile);
  assert.ok(p.includes(profile.quereinstieg.abschluss));
});

test('buildAnschreibenPrompt: enthält Absatz-Strukturhinweis', () => {
  const p = buildAnschreibenPrompt(sample(), profile);
  assert.ok(p.includes('Absatz'));
});

test('parseAnschreibenResponse: "   " → null', () => {
  assert.strictEqual(parseAnschreibenResponse('   '), null);
});

test('parseAnschreibenResponse: < 50 Zeichen → null', () => {
  assert.strictEqual(parseAnschreibenResponse('kurz'), null);
});

test('parseAnschreibenResponse: 3 Absätze ≥ 50 Zeichen → string', () => {
  const s = 'x'.repeat(20) + '\n\n' + 'y'.repeat(20) + '\n\n' + 'z'.repeat(20);
  assert.strictEqual(parseAnschreibenResponse(s), s);
});

test('parseAnschreibenResponse: trimmt whitespace', () => {
  const inner = 'a'.repeat(20) + '\n\n' + 'b'.repeat(20) + '\n\n' + 'c'.repeat(20);
  const s = '  ' + inner + '  ';
  assert.strictEqual(parseAnschreibenResponse(s), inner);
});

test('parseAnschreibenResponse: nicht genau 3 Absätze → throws', () => {
  assert.throws(() => parseAnschreibenResponse('x'.repeat(60)), /Absatz-Anzahl/);
});

test('parseAnschreibenResponse: 3 Absätze nur mit einfachem Zeilenumbruch → als 3 Absätze akzeptiert', () => {
  const s = 'x'.repeat(20) + '\n' + 'y'.repeat(20) + '\n' + 'z'.repeat(20);
  assert.strictEqual(parseAnschreibenResponse(s), 'x'.repeat(20) + '\n\n' + 'y'.repeat(20) + '\n\n' + 'z'.repeat(20));
});

test('parseAnschreibenResponse: ein Block ohne Umbruch → throws mit Zeilenzahl', () => {
  assert.throws(() => parseAnschreibenResponse('x'.repeat(60)), /Absatz-Anzahl ist 1, erwartet 3 \(1 Zeilen\)/);
});

test('parseAnschreibenResponse: Verbotswort "motiviert" → throws', () => {
  const s = 'Erster Absatz mit genug Zeichen fuer den Test hier.\n\nZweiter Absatz ist auch lang genug an dieser Stelle.\n\nIch bin sehr motiviert und freue mich.';
  assert.throws(() => parseAnschreibenResponse(s), /Verbotswort/);
});

test('parseAnschreibenResponse: Platzhalter [Dein Name] → null', () => {
  assert.strictEqual(parseAnschreibenResponse('[Dein Name] schreibt hier einen langen Text der mindestens fünfzig Zeichen hat'), null);
});

test('parseAnschreibenResponse: "Sehr geehrte" → null', () => {
  assert.strictEqual(parseAnschreibenResponse('Sehr geehrte Damen und Herren, ich bewerbe mich um die ausgeschriebene Stelle.'), null);
});

test('parseAnschreibenResponse: "Mit freundlichen" → null', () => {
  assert.strictEqual(parseAnschreibenResponse('Mit freundlichen Grüßen, Max Mustermann — das ist ein langer Abschlusstext.'), null);
});

test('parseAnschreibenResponse: valider Text ohne Floskeln → string', () => {
  const result = parseAnschreibenResponse(VALID_LETTER);
  assert.ok(typeof result === 'string' && result.length >= 50);
});

test('parseAnschreibenResponse: Floskel aus der Prompt-Liste → throws (wird neu geschrieben)', () => {
  for (const f of ['Als Quereinsteiger bringe ich viel mit.', 'Die Stelle reizt mich.', 'Ich freue mich darauf, mitzuarbeiten.', 'Ich habe fundierte Kenntnisse.']) {
    assert.throws(() => parseAnschreibenResponse(VALID_LETTER.replace('Systeme, die', `${f} Systeme, die`)), /Floskel gefunden/);
  }
});

test('parseAnschreibenResponse: Menge aus dem Hintergrund (2.000 m²) → throws', () => {
  const s = VALID_LETTER.replace('Systeme, die', 'Ich habe 2.000 m² an einem Tag gespachtelt. Systeme, die');
  assert.throws(() => parseAnschreibenResponse(s), /Zahl aus dem Hintergrund/);
});

test('stellenAuszug: Anforderungen hinter 1200 Zeichen kommen mit, kurzer Text bleibt gleich', () => {
  assert.equal(stellenAuszug('kurz'), 'kurz');
  const lang = `${'a'.repeat(1500)} Dein Profil: Java und Docker`;
  const aus = stellenAuszug(lang);
  assert.ok(aus.length <= 1205);
  assert.match(aus, /Dein Profil: Java und Docker/);
  assert.ok(aus.startsWith('aaa'));
});

test('buildAnschreibenPrompt: Stack-Treffer aus dem Inserat stehen im Prompt', () => {
  const p = buildAnschreibenPrompt({ ...sample(), description: 'Wir nutzen React, Node.js und Kotlin.' }, profile);
  assert.match(p, /Treffer zwischen Stelle und Profil: React, Node\.js/);
  assert.match(p, /mindestens 2 davon/);
  assert.doesNotMatch(p, /Treffer zwischen Stelle und Profil: .*Kotlin/);
});

// ── generateAnschreiben mit mock ─────────────────────────────────────────────

test('generateAnschreiben: gültiger Response → status "generated", .md geschrieben', async (t) => {
  const dir = await tmpDir();
  const anschreibenDir = await tmpDir();
  const logDir = await tmpDir();
  t.after(() => { rmTmp(dir); rmTmp(anschreibenDir); rmTmp(logDir); });
  const storage = new JsonStore(dir);
  const job = { ...sample(), status: 'triaged' as const, fit: 'matched' as const };
  await storage.save(job);

  const { url, close } = await mockChat(VALID_LETTER);
  t.after(close);

  const path = await generateAnschreiben(job, storage, profile, { host: url, anschreibenDir, logPath: `${logDir}/log.md` });
  assert.ok(path !== null, 'expected path to be returned');
  assert.strictEqual((await storage.get(job.id))?.status, 'generated');
  const content = await readFile(path!, 'utf8');
  assert.ok(content.length >= 50);
});

test('generateAnschreiben: leerer Response → status bleibt "triaged", path null', async (t) => {
  const dir = await tmpDir();
  t.after(() => rmTmp(dir));
  const storage = new JsonStore(dir);
  const job = { ...sample(), status: 'triaged' as const, fit: 'matched' as const };
  await storage.save(job);

  const { url, close } = await mockChat('');
  t.after(close);

  const path = await generateAnschreiben(job, storage, profile, { host: url });
  assert.strictEqual(job.status, 'triaged');
  assert.strictEqual(path, null);
});

test('generateAnschreiben: fit "offstack" → wird auch verarbeitet (nicht nur "matched")', async (t) => {
  const dir = await tmpDir();
  const anschreibenDir = await tmpDir();
  const logDir = await tmpDir();
  t.after(() => { rmTmp(dir); rmTmp(anschreibenDir); rmTmp(logDir); });
  const storage = new JsonStore(dir);
  const job = { ...sample(), status: 'triaged' as const, fit: 'offstack' as const };
  await storage.save(job);

  const { url, close } = await mockChat(VALID_LETTER);
  t.after(close);

  const path = await generateAnschreiben(job, storage, profile, { host: url, anschreibenDir, logPath: `${logDir}/log.md` });
  assert.strictEqual((await storage.get(job.id))?.status, 'generated');
  assert.ok(path !== null, 'expected path to be returned');
});

test('generateAnschreiben: status !== "triaged" → kein LLM-Call', async (t) => {
  const dir = await tmpDir();
  t.after(() => rmTmp(dir));
  const storage = new JsonStore(dir);
  const job = sample(); // status is 'new'
  await storage.save(job);

  let called = false;
  const { url, close } = await mockChat(VALID_LETTER, () => { called = true; });
  t.after(close);

  const path = await generateAnschreiben(job, storage, profile, { host: url });
  assert.strictEqual(called, false);
  assert.strictEqual(job.status, 'new');
  assert.strictEqual(path, null);
});

// ── Regenerierung bei Absatz-/Verbotswort-Verstoß ───────────────────────────

test('generateAnschreiben: 1. Versuch ungültig (1 Absatz), 2. Versuch gültig → generiert', async (t) => {
  const dir = await tmpDir();
  const anschreibenDir = await tmpDir();
  const logDir = await tmpDir();
  t.after(() => { rmTmp(dir); rmTmp(anschreibenDir); rmTmp(logDir); });
  const storage = new JsonStore(dir);
  const job = { ...sample(), status: 'triaged' as const, fit: 'matched' as const };
  await storage.save(job);

  const { url, close, calls } = await mockChatSequence([EIN_ABSATZ, VALID_LETTER]);
  t.after(close);

  const path = await generateAnschreiben(job, storage, profile, { host: url, anschreibenDir, logPath: `${logDir}/log.md` });
  assert.strictEqual((await storage.get(job.id))?.status, 'generated');
  assert.ok(path !== null, 'expected path to be returned');
  assert.strictEqual(calls(), 2);
});

test('generateAnschreiben: Neuversuch bekommt den abgelehnten Brief und den Grund', async (t) => {
  const dir = await tmpDir();
  const anschreibenDir = await tmpDir();
  const logDir = await tmpDir();
  t.after(() => { rmTmp(dir); rmTmp(anschreibenDir); rmTmp(logDir); });
  const storage = new JsonStore(dir);
  const job = { ...sample(), status: 'triaged' as const, fit: 'matched' as const };
  await storage.save(job);
  const mitFloskel = VALID_LETTER.replace('Systeme, die', 'fundierte Systeme, die');

  const { url, close, bodies } = await mockChatSequence([mitFloskel, VALID_LETTER]);
  t.after(close);

  const path = await generateAnschreiben(job, storage, profile, { host: url, anschreibenDir, logPath: `${logDir}/log.md` });
  assert.ok(path !== null);
  const chats = bodies.filter(b => b.messages);
  assert.equal(chats.length, 2);
  const zweiter = chats[1].messages;
  assert.equal(zweiter.length, chats[0].messages.length + 2);
  assert.equal(zweiter.at(-2)!.content, mitFloskel);
  assert.match(zweiter.at(-1)!.content, /abgelehnt: Floskel gefunden: "fundiert"/);
});

test('generateAnschreiben: zu wenige Stack-Treffer im Brief → neu geschrieben', async (t) => {
  const dir = await tmpDir();
  const anschreibenDir = await tmpDir();
  const logDir = await tmpDir();
  t.after(() => { rmTmp(dir); rmTmp(anschreibenDir); rmTmp(logDir); });
  const storage = new JsonStore(dir);
  // Inserat nennt React und Python; VALID_LETTER nennt keins davon.
  const job = { ...sample(), description: 'Wir nutzen React und Python.', status: 'triaged' as const, fit: 'matched' as const };
  await storage.save(job);
  const mitStack = VALID_LETTER.replace('Mit TypeScript und Node.js', 'Mit React und Python');

  const { url, close, calls } = await mockChatSequence([VALID_LETTER, mitStack]);
  t.after(close);

  const path = await generateAnschreiben(job, storage, profile, { host: url, anschreibenDir, logPath: `${logDir}/log.md` });
  assert.ok(path !== null);
  assert.strictEqual(calls(), 2);
});

test('generateAnschreiben: dauerhaft ungültig → Regenerierungen erschöpft, skip + Log-Eintrag', async (t) => {
  const dir = await tmpDir();
  const logDir = await tmpDir();
  t.after(() => { rmTmp(dir); rmTmp(logDir); });
  const storage = new JsonStore(dir);
  const job = { ...sample(), status: 'triaged' as const, fit: 'matched' as const };
  await storage.save(job);

  const { url, close, calls } = await mockChatSequence([EIN_ABSATZ]);
  t.after(close);

  const logPath = `${logDir}/anschreiben-skip.md`;
  const path = await generateAnschreiben(job, storage, profile, { host: url, logPath });
  assert.strictEqual(path, null);
  assert.strictEqual(job.status, 'triaged');
  assert.strictEqual(calls(), 3); // 1 Versuch + 2 Regenerierungen

  const log = await readFile(logPath, 'utf8');
  assert.ok(log.includes(job.title));
  assert.ok(log.includes('Absatz-Anzahl'));
});

test('buildBueroPrompt: Kenntnisse/Erfahrung aus profile.buero, TODO-Platzhalter raus, keine Dev-Skills', () => {
  const buero = { ...profile, buero: { job_title: 'Büro', kenntnisse: ['PC-Kenntnisse', 'TODO: Excel'], erfahrung: ['Verwaltung von 500 Klienten'] } };
  const p = buildBueroPrompt({ ...sample(), bereich: 'buero' }, buero);
  assert.ok(p.includes('Kenntnisse: PC-Kenntnisse\n'));
  assert.ok(p.includes('- Verwaltung von 500 Klienten'));
  assert.ok(!p.includes('TODO'));
  assert.ok(!p.includes('Node.js'));
  assert.throws(() => buildBueroPrompt(sample(), profile), /buero/);
});

test('profilFuer: Büro-Job bekommt Titel/Links aus profile.buero, IT-Job bleibt unverändert', () => {
  const buero = { ...profile, links: { github: 'gh' }, buero: { job_title: 'Büro', kenntnisse: [], erfahrung: [], links: { website: 'w' } } };
  assert.equal(profilFuer({ bereich: 'it' }, buero), buero);
  const p = profilFuer({ bereich: 'buero' }, buero);
  assert.equal(p.job_title, 'Büro');
  assert.deepEqual(p.links, { website: 'w' });
  assert.throws(() => profilFuer({ bereich: 'buero' }, profile), /buero/);
});

test('Lehre-Prompt: Coding-Lehre verlangt den AQUA-Satz aus dem Profil, andere Lehre nicht', () => {
  const lehrling = { ...sample(), title: 'Lehrling Applikationsentwicklung - Coding (m/w/d)' };
  assert.equal(istCodingLehre(lehrling, ['applikationsentwicklung']), true);
  assert.equal(istCodingLehre({ ...sample(), title: 'Lehrling Systemtechnik' }, ['applikationsentwicklung']), false);
  assert.equal(istCodingLehre(sample(), ['softwareentwickler']), false); // keine Lehre

  const mitAqua = { ...profile, lehre: { aqua: 'Verkürzte Lehre über die AQUA-Stiftung.' } };
  const p = buildLehrePrompt(lehrling, mitAqua, true);
  assert.ok(p.includes('"Verkürzte Lehre über die AQUA-Stiftung."'));
  assert.ok(p.includes('TestBot')); // Projekte wie beim normalen Brief
  assert.ok(!buildLehrePrompt(lehrling, mitAqua, false).includes('AQUA'));
  // Ohne profile.lehre.aqua gibt es keinen Pflichtsatz statt eines Fehlers.
  assert.ok(!buildLehrePrompt(lehrling, profile, true).includes('PFLICHT'));
  assert.notEqual(SYSTEM_LEHRE, SYSTEM);
});

test('generateAnschreiben: Coding-Lehre ohne AQUA-Satz → neu geschrieben, mit AQUA-Satz → gespeichert', async (t) => {
  const dir = await tmpDir();
  const anschreibenDir = await tmpDir();
  const logDir = await tmpDir();
  t.after(() => { rmTmp(dir); rmTmp(anschreibenDir); rmTmp(logDir); });
  const storage = new JsonStore(dir);
  const job = { ...sample(), title: 'Lehrling Applikationsentwicklung - Coding', status: 'triaged' as const, fit: 'matched' as const };
  await storage.save(job);

  const mitAqua = `${VALID_LETTER} Die Lehre möchte ich verkürzt über die AQUA-Stiftung machen.`;
  const { url, close, calls } = await mockChatSequence([VALID_LETTER, mitAqua]);
  t.after(close);

  const lehreProfil = { ...profile, lehre: { aqua: 'Verkürzte Lehre über die AQUA-Stiftung.' } };
  const path = await generateAnschreiben(job, storage, lehreProfil, { host: url, anschreibenDir, logPath: `${logDir}/log.md` });
  assert.ok(path !== null);
  assert.strictEqual(calls(), 2);
  assert.ok((await readFile(path!, 'utf8')).includes('AQUA'));
});

test('buildAnschreibenPrompt: nur Projektbezug, kein Hintergrund, alle Anker-Projekte', () => {
  const projekte = ['A', 'B', 'C'].map(name => ({ name, beschreibung: `Projekt ${name}`, tech: ['Java'], anchor: true }));
  const p = buildAnschreibenPrompt(sample(), { ...profile, projekte });
  assert.ok(!p.includes(profile.quereinstieg.hintergrund));
  assert.ok(!p.includes('Hintergrund'));
  for (const n of ['A', 'B', 'C']) assert.ok(p.includes(`Projekt ${n}`));
});

// ---- Englische Briefe (lib/sprache.ts, SYSTEM_EN) ----
import { buildAnschreibenPromptEn, SYSTEM_EN } from '../lib/anschreiben.ts';

const EN_OK = 'Building the NestJS backend for YourBrand taught me to keep services small and testable, which is what the API team at Acme describes.\n\nIn YourBrand I modelled tenants in PostgreSQL and ran media processing in Docker containers; in JobBot I wrote around 550 tests with node:test.\n\nI want to take over the integration tests for the billing service and grow into the on-call rotation step by step.';

test('parseAnschreibenResponse en: sauberer Brief geht durch', () => {
  assert.equal(parseAnschreibenResponse(EN_OK, 'en'), EN_OK);
});

test('parseAnschreibenResponse en: Anrede, Gruß, Verbotswort, Floskel', () => {
  assert.equal(parseAnschreibenResponse(`Dear Hiring Manager,\n\n${EN_OK}`, 'en'), null);
  assert.equal(parseAnschreibenResponse(`${EN_OK}\nKind regards`, 'en'), null);
  assert.throws(() => parseAnschreibenResponse(EN_OK.replace('I want to', 'I am passionate to'), 'en'), /Verbotswort/);
  assert.throws(() => parseAnschreibenResponse(EN_OK.replace('I want to', 'As a team player I want to'), 'en'), /Floskel/);
  // Deutsche Prüfung lässt "Dear" durch — die Sprache entscheidet.
  assert.ok(parseAnschreibenResponse(EN_OK, 'de'));
});

test('buildAnschreibenPromptEn: englische Struktur, Remote-Satz nur bei Remote-Jobs', () => {
  const p = buildAnschreibenPromptEn(sample(), profile);
  assert.match(p, /^Position: /);
  assert.match(p, /Paragraph 3/);
  assert.doesNotMatch(p, /remote from Austria/);
  assert.match(buildAnschreibenPromptEn({ ...sample(), remote: true }, profile), /remote from Austria/);
  assert.match(SYSTEM_EN, /in English/);
});

test('generateAnschreiben: englisches Inserat → englischer Brief geprüft, sprache "en" gespeichert', async (t) => {
  const dir = await tmpDir();
  const anschreibenDir = await tmpDir();
  const logDir = await tmpDir();
  t.after(() => { rmTmp(dir); rmTmp(anschreibenDir); rmTmp(logDir); });
  const storage = new JsonStore(dir);
  const job = {
    ...sample(), title: 'Junior Backend Developer', status: 'triaged' as const, fit: 'matched' as const,
    description: 'We are looking for a junior developer to join our team. You will work with TypeScript and Node.js on our platform and you are part of a small team.',
  };
  await storage.save(job);
  const brief = 'TestBot is a TypeScript tool I built to automate a real workflow, and the backend role at Test GmbH sits right where that work started.\n\nIn TestBot I wrote the Node.js services and kept every step covered by tests; the same project taught me to read logs before guessing.\n\nI want to take over the integration tests for your API and grow into the deployment work step by step.';
  const { url, close } = await mockChat(brief);
  t.after(close);

  const path = await generateAnschreiben(job, storage, profile, { host: url, anschreibenDir, logPath: `${logDir}/log.md` });
  assert.ok(path);
  const gespeichert = await storage.get(job.id);
  assert.equal(gespeichert?.status, 'generated');
  assert.equal(gespeichert?.sprache, 'en');
});
