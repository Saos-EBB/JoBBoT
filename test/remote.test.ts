import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadRemoteConfig, regionPasst, remoteUrteil } from '../lib/remote.ts';

const cfg = loadRemoteConfig();
const job = (title: string, location: string, description = 'We build software.') => ({ title, location, description });
const grund = (r: ReturnType<typeof remoteUrteil>) => (r.ok ? 'ok' : r.grund);

test('Region: aus Österreich möglich → ja', () => {
  for (const ort of ['Worldwide', 'Anywhere in the World', 'Anywhere', 'Europe', 'LATAM, Europe, USA, Canada, APAC',
    'EMEA', 'APAC, Europe', 'Austria, France, Germany, Ireland, Netherlands, Spain, UK', 'Vienna, Vienna, Austria',
    'Austria + 52 weitere Länder', 'Remote (EU timezone)', 'CET +/- 2h', '', 'Remote', 'Remote job', '100% Remote']) {
    assert.ok(regionPasst(ort, cfg), ort);
  }
});

test('Region: anderes Land oder unklar → nein', () => {
  for (const ort of ['USA', 'Remote - US', 'Your Remote US Home Office', 'US, UK, Canada, Australia + 35 other countries',
    'USA, Canada, USA timezones', 'Germany', 'Paris', 'Zürich', 'Neuseeland', 'Brazil', '52 andere Länder (ohne AT)', 'Remote - India']) {
    assert.ok(!regionPasst(ort, cfg), ort);
  }
});

test('Rolle: nur IT-Support, Dev, DB; keine Senior-Titel', () => {
  assert.equal(grund(remoteUrteil(job('Junior Backend Developer', 'Worldwide'), cfg)), 'ok');
  assert.equal(grund(remoteUrteil(job('IT Support Specialist', 'Europe'), cfg)), 'ok');
  assert.equal(grund(remoteUrteil(job('Database Administrator (PostgreSQL)', 'EMEA'), cfg)), 'ok');
  assert.equal(grund(remoteUrteil(job('Softwareentwickler (m/w/d)', 'Remote'), cfg)), 'ok');
  assert.match(grund(remoteUrteil(job('Global Partnerships BD Lead', 'Worldwide'), cfg)), /^Rolle/);
  assert.match(grund(remoteUrteil(job('Remote Office Assistant', 'Worldwide'), cfg)), /^Rolle/);
  assert.match(grund(remoteUrteil(job('Senior Software Engineer', 'Worldwide'), cfg)), /^Titel/);
  assert.match(grund(remoteUrteil(job('Staff Engineer - Mobile/Kotlin', 'Worldwide'), cfg)), /^Titel/);
  assert.match(grund(remoteUrteil(job('Sr. Salesforce Developer', 'Worldwide'), cfg)), /^Titel/);
  assert.match(grund(remoteUrteil(job('Engineering Manager', 'Worldwide'), cfg)), /^Titel/);
});

test('Ausschluss im Text: anderes Land verlangt', () => {
  for (const d of ['This role is US only.', 'Candidates must be located in the United States.',
    'You must be authorized to work in the US.', 'Wohnsitz in Deutschland ist Voraussetzung.', 'Open to US-based only.']) {
    assert.match(grund(remoteUrteil(job('Frontend Developer', 'Anywhere', d), cfg)), /^Region laut Text/, d);
  }
  assert.equal(grund(remoteUrteil(job('Frontend Developer', 'Anywhere', 'Candidates must reside in Europe.'), cfg)), 'ok');
});

test('Hybrid/vor Ort → nicht 100 % remote', () => {
  for (const [t, d] of [
    ['Full Stack Developer (Hybrid)', ''],
    ['Full Stack Developer', 'This is a hybrid role with 2 days per week in our Vienna office.'],
    ['Webentwickler', 'Wir bieten teilweise Homeoffice.'],
    ['Webentwickler', 'Homeoffice-Möglichkeit an 2 Tagen.'],
    ['QA Engineer On-site', ''],
  ]) {
    assert.match(grund(remoteUrteil(job(t, 'Europe', d), cfg)), /^nicht 100 % remote/, `${t} / ${d}`);
  }
  assert.equal(grund(remoteUrteil(job('Cloud Engineer', 'Europe', 'Experience with hybrid cloud setups. On-site interviews optional.'), cfg)), 'ok');
});

test('Titel: kein Vertrieb, Kundenservice, Nachhilfe; Land im Titel', () => {
  for (const t of ['Web3 Business Development', 'Customer Support Specialist - EMEA', 'Learning Support Teacher', 'AWS Cloud Solutions Architect']) {
    assert.match(grund(remoteUrteil(job(t, 'Worldwide'), cfg)), /^(Titel|Rolle)/, t);
  }
  assert.match(grund(remoteUrteil(job('Web Developer: WordPress (U.S. Based, Remote Contractor)', 'Worldwide'), cfg)), /^Region laut Text/);
  assert.match(grund(remoteUrteil(job('APAC Python', ''), cfg)), /^Region laut Text/);
  assert.equal(grund(remoteUrteil(job('Technical Support Engineer I', 'Austria, Germany'), cfg)), 'ok');
  assert.equal(grund(remoteUrteil(job('Backend Developer', 'Worldwide', 'We are a US-based company hiring globally.'), cfg)), 'ok');
});
