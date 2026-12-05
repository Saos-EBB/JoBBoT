import { test } from 'node:test';
import assert from 'node:assert/strict';
import { anschreibenHtml, pdfPfad } from '../lib/anschreiben-pdf.ts';
import type { ProfileData } from '../lib/profile.ts';

const profile = { name: 'Kevin Muster', job_title: 'Junior Developer', links: { website: 'https://kev.dev', github: 'TODO github' } } as unknown as ProfileData;
const job = { id: 'abcdef0123456789', title: 'IT-Support <Linz>', company: 'Alpha & Co', location: 'Linz' };

test('anschreibenHtml: Briefaufbau, Absätze, kleines Wort nach der Anrede, HTML escaped', () => {
  const html = anschreibenHtml(job, 'Die Stelle reizt mich.\n\nZweiter Absatz.', profile, { datum: new Date('2026-10-20'), email: 'k@example.com' });
  assert.match(html, /<b>Kevin Muster<\/b><br>Junior Developer · k@example\.com · https:\/\/kev\.dev<\/div>/);
  assert.ok(!html.includes('TODO'));
  assert.match(html, /Alpha &amp; Co<br>Linz/);
  assert.match(html, /20\. Oktober 2026/);
  assert.match(html, /Bewerbung als IT-Support &lt;Linz&gt;/);
  assert.match(html, /<p>Sehr geehrte Damen und Herren,<\/p><p>die Stelle reizt mich\.<\/p><p>Zweiter Absatz\.<\/p>/);
});

test('pdfPfad: lesbarer Name + id8 unter data/anschreiben/pdf', () => {
  assert.match(pdfPfad(job), /^data\/anschreiben\/pdf\/.+_abcdef01\.pdf$/);
});

test('anschreibenHtml en: englischer Betreff, Anrede, Gruß, Datum; Anfang bleibt groß', () => {
  const html = anschreibenHtml({ ...job, sprache: 'en' }, 'The role fits.\n\nSecond paragraph.', profile, { datum: new Date('2026-10-20') });
  assert.match(html, /<html lang="en">/);
  assert.match(html, /Application for IT-Support &lt;Linz&gt;/);
  assert.match(html, /<p>Dear Hiring Team,<\/p><p>The role fits\.<\/p>/);
  assert.match(html, /Kind regards/);
  assert.match(html, /20 October 2026/);
  assert.doesNotMatch(html, /Sehr geehrte|Mit freundlichen|Bewerbung als/);
});
