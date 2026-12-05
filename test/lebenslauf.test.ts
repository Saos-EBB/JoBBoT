import { test } from 'node:test';
import { existsSync } from 'node:fs';
const fehlt = (pfade: string[]) => pfade.some(p => !existsSync(p));
import assert from 'node:assert/strict';
import { fassungFuerJob, lebenslaufHtml, loadLebenslauf, techInfosHtml, type Lebenslauf } from '../lib/lebenslauf.ts';

const cv: Lebenslauf = {
  name: 'Test Person',
  titel: 'Junior Dev',
  kurzprofil: 'Kurz.',
  kontakt: { 'E-Mail': 'a@b.at', GitHub: 'github.com/x' },
  kenntnisse: { Sprachen: ['TypeScript', 'Java'], Tools: ['Git', 'Docker'], Persönlich: ['Docker-Fan'] },
  projekte: [
    { name: 'Alpha', punkte: ['Frontend'], tech: ['React'] },
    { name: 'Beta', punkte: ['Backend mit Java'], tech: ['Java', 'Docker'] },
  ],
  berufserfahrung: [{ titel: 'Bodenleger', zeit: '2012 – 2017' }],
  ausbildung: [{ titel: 'Bootcamp' }],
  sprachkenntnisse: ['Deutsch'],
  zertifikate: ['Zert'],
};

const job = { title: 'Java Developer (m/w/d)', description: '<p>Java, Docker und Git</p>', bereich: 'it' as const };

test('fassungFuerJob: Treffer nach vorne, nichts dazu erfunden', () => {
  const f = fassungFuerJob(cv, job);
  assert.deepEqual(f.cv.kenntnisse.Sprachen, ['Java', 'TypeScript']);
  assert.deepEqual(f.cv.kenntnisse.Tools, ['Git', 'Docker']);
  assert.deepEqual(f.cv.projekte.map(p => p.name), ['Beta', 'Alpha']);
  assert.deepEqual(f.treffer, ['Java', 'Git', 'Docker']);
  assert.equal(f.bewerbungAls, 'Java Developer (m/w/d)');
  // Ausgangsdaten unverändert
  assert.deepEqual(cv.projekte.map(p => p.name), ['Alpha', 'Beta']);
});

test('lebenslaufHtml: einspaltig, Standard-Überschriften, kein Letter-Spacing, escaped', () => {
  const html = lebenslaufHtml(fassungFuerJob(cv, { ...job, title: 'A & <B>' }));
  for (const h of ['Profil', 'Kenntnisse', 'Projekte', 'Berufserfahrung', 'Ausbildung', 'Sprachkenntnisse']) {
    assert.match(html, new RegExp(`<h2>${h}</h2>`));
  }
  assert.doesNotMatch(html, /letter-spacing|grid-template-columns|<aside/);
  assert.match(html, /Bewerbung als A &amp; &lt;B&gt;/);
  assert.ok(html.indexOf('<h2>Projekte') < html.indexOf('<h2>Berufserfahrung'));
});

test('lebenslaufHtml: Büro-Job hat Berufserfahrung vor Projekten', () => {
  const html = lebenslaufHtml(fassungFuerJob(cv, { ...job, bereich: 'buero' }));
  assert.ok(html.indexOf('<h2>Berufserfahrung') < html.indexOf('<h2>Projekte'));
});

test('techInfosHtml: nur mit Treffern, max. 2 Projekte, zeigt wo eingesetzt', () => {
  const html = techInfosHtml(fassungFuerJob(cv, job), ['github.com/x'])!;
  assert.match(html, /<b>Java<\/b>: Beta/);
  assert.match(html, /<b>Git<\/b><\/li>/);
  assert.doesNotMatch(html, /Alpha/);
  assert.equal(techInfosHtml(fassungFuerJob(cv, { ...job, title: 'Buchhaltung', description: 'Buchhaltung' })), null);
  // nur ein Treffer im Projekt (Java) zählt nicht als passend
  assert.equal(techInfosHtml(fassungFuerJob(cv, { ...job, title: 'Admin', description: 'Java' })), null);
  assert.deepEqual(fassungFuerJob(cv, { ...job, title: 'Admin', description: 'Java' }).cv.projekte.map(p => p.name), ['Alpha', 'Beta']);
});

test('config/lebenslauf.json lädt und hat alle Pflichtteile', (t) => {
  // Prüft die echten, persönlichen Dateien (gitignored) — ohne sie gibt es nichts zu prüfen.
  if (fehlt(['config/lebenslauf.json', 'config/lebenslauf.en.json', 'config/lebenslauf-fassungen.json', 'config/lebenslauf-fassungen.en.json'])) return t.skip('persönliche config-Dateien fehlen');
  const echt = loadLebenslauf();
  assert.ok(echt.name && echt.projekte.length && echt.berufserfahrung.length && echt.ausbildung.length);
});

// ---- Englische Fassung ----
import { TEXTE } from '../lib/sprache.ts';
import { dateiname, stackSatz } from '../lib/lebenslauf.ts';

test('lebenslaufHtml en: englische Überschriften, lang="en"', () => {
  const html = lebenslaufHtml(fassungFuerJob(cv, job), TEXTE.en);
  assert.match(html, /<html lang="en">/);
  assert.match(html, /<h2>Skills<\/h2>/);
  assert.match(html, /Application for Java Developer/);
  assert.doesNotMatch(html, /Kenntnisse|Bewerbung als/);
});

test('stackSatz/dateiname en', () => {
  const satz = stackSatz(fassungFuerJob(cv, job), TEXTE.en);
  if (satz) assert.match(satz, /^I have used .+ in my project /);
  assert.equal(dateiname('Lebenslauf', 'Max Muster', TEXTE.en), 'CV_Max_Muster.pdf');
  assert.equal(dateiname('Anschreiben', 'Max Muster', TEXTE.en), 'Cover_Letter_Max_Muster.pdf');
  assert.equal(dateiname('Lebenslauf', 'Max Muster'), 'Lebenslauf_Max_Muster.pdf');
});

test('config/lebenslauf.en.json: gleiche Fakten wie die deutsche Fassung', (t) => {
  // Prüft die echten, persönlichen Dateien (gitignored) — ohne sie gibt es nichts zu prüfen.
  if (fehlt(['config/lebenslauf.json', 'config/lebenslauf.en.json', 'config/lebenslauf-fassungen.json', 'config/lebenslauf-fassungen.en.json'])) return t.skip('persönliche config-Dateien fehlen');
  const de = loadLebenslauf(undefined, 'de');
  const en = loadLebenslauf(undefined, 'en');
  assert.notDeepEqual(en, de);
  assert.equal(en.name, de.name);
  // Stack-Begriffe müssen gleich sein, sonst sortiert der englische CV anders.
  assert.deepEqual(en.projekte.map(p => p.tech), de.projekte.map(p => p.tech));
  assert.deepEqual(en.projekte.map(p => p.punkte.length), de.projekte.map(p => p.punkte.length));
  assert.equal(en.berufserfahrung.length, de.berufserfahrung.length);
  assert.equal(en.kontakt.Website, de.kontakt.Website);
  assert.equal(en.kontakt.GitHub, de.kontakt.GitHub);
});
