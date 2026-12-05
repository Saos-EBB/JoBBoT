import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchReplies, matchSent, classifyReplies } from '../lib/mail-match.ts';
import { toJob } from '../lib/normalize.ts';
import type { Job } from '../scrapers/interface.ts';
import type { InboxReply, SentMail } from '../mail/gmail.ts';

function gesendetJob(overrides: Partial<{ title: string; company: string; email: string; updatedAt: string }> = {}): Job {
  const job = toJob({
    source: 'karriere.at',
    url: 'https://www.karriere.at/jobs/123',
    title: overrides.title ?? 'Junior Developer',
    company: overrides.company ?? 'Acme',
    description: 'Anforderungen: TypeScript-Kenntnisse.',
  });
  return { ...job, status: 'gesendet', email: overrides.email ?? 'office@acme.at', updatedAt: overrides.updatedAt ?? '2026-07-01T00:00:00.000Z' };
}

function reply(overrides: Partial<InboxReply> = {}): InboxReply {
  return { from: 'office@acme.at', subject: 'Re: Bewerbung als Junior Developer bei Acme', date: new Date('2026-07-05'), ...overrides };
}

test('matches a reply by domain + reconstructed subject', () => {
  const job = gesendetJob();
  const matches = matchReplies([reply()], [job]);
  assert.equal(matches.length, 1);
  assert.equal(matches[0].job.id, job.id);
});

test('does not match a reply from before the application was sent', () => {
  const job = gesendetJob({ updatedAt: '2026-07-10T00:00:00.000Z' });
  const matches = matchReplies([reply({ date: new Date('2026-07-05') })], [job]);
  assert.equal(matches.length, 0);
});

test('ignores jobs that are not status "gesendet"', () => {
  const job = { ...gesendetJob(), status: 'triaged' as const };
  const matches = matchReplies([reply()], [job]);
  assert.equal(matches.length, 0);
});

test('normalisiert [extern]-Tag, doppelte Präfixe und Trailing-Space im Betreff', () => {
  const job = gesendetJob({ title: 'Lehrling Informationstechnologie-Systemtechnik', company: 'OÖ Gesundheitsholding GmbH', email: 'karriere@ooeg.at' });
  const r = reply({
    from: 'karriere@ooeg.at',
    subject: 'AW: [extern]- Bewerbung als Lehrling Informationstechnologie-Systemtechnik bei OÖ Gesundheitsholding GmbH ',
  });
  const matches = matchReplies([r], [job]);
  assert.equal(matches.length, 1);
  assert.equal(matches[0].job.id, job.id);
});

test('shared-inbox domain with two jobs: subject disambiguates', () => {
  const a = gesendetJob({ title: 'Junior Developer', company: 'Acme' });
  const b = gesendetJob({ title: 'Senior Developer', company: 'Acme' });
  const matches = matchReplies([reply({ subject: 'AW: Bewerbung als Senior Developer bei Acme' })], [a, b]);
  assert.equal(matches.length, 1);
  assert.equal(matches[0].job.id, b.id);
});

test('shared-inbox domain, ambiguous subject: skipped rather than guessed', () => {
  const a = gesendetJob({ title: 'Junior Developer', company: 'Acme' });
  const b = gesendetJob({ title: 'Senior Developer', company: 'Acme' });
  const matches = matchReplies([reply({ subject: 'Hallo, vielen Dank für Ihre Bewerbung' })], [a, b]);
  assert.equal(matches.length, 0);
});

test('anderer Absender-Domain, aber exakter Betreff → zugeordnet (Betreff schlägt Domain)', () => {
  // Echt beobachtet: beworben an starlim-sterner.com, Antwort von sterner-tools.com;
  // beworben an develite-it-solutions.com, Antwort von develite.at. Der Voll-Betreff
  // ist eindeutiger als die Domain.
  const job = gesendetJob({ email: 'office@acme.at' });
  const matches = matchReplies([reply({ from: 'recruiting@ganz-anders.com' })], [job]);
  assert.equal(matches.length, 1);
  assert.equal(matches[0].job.id, job.id);
});

test('anderer Absender-Domain UND kein Betreff-Treffer → nicht zugeordnet', () => {
  const job = gesendetJob({ email: 'office@acme.at' });
  const matches = matchReplies([reply({ from: 'office@other.at', subject: 'Ihre Unterlagen sind eingegangen' })], [job]);
  assert.equal(matches.length, 0);
});

test('Betreff-Treffer bei ZWEI gleichnamigen Jobs bleibt mehrdeutig (kein Raten über Domain hinweg)', () => {
  const a = gesendetJob({ title: 'Junior Developer', company: 'Acme', email: 'office@acme.at' });
  const b = gesendetJob({ title: 'Junior Developer', company: 'Acme', email: 'jobs@acme-anders.com' });
  // Reply von dritter Domain mit dem gemeinsamen Betreff → zwei Betreff-Treffer → nicht raten.
  const matches = matchReplies([reply({ from: 'x@dritte.com' })], [a, b]);
  assert.equal(matches.length, 0);
});

test('classifyReplies: mehrdeutige Antwort (Domain passt, kein eindeutiger Betreff) → ambiguous', () => {
  const a = gesendetJob({ title: 'Junior Developer', company: 'Acme' });
  const b = gesendetJob({ title: 'Senior Developer', company: 'Acme' });
  const { matched, ambiguous } = classifyReplies([reply({ subject: 'Ihre Bewerbung' })], [a, b]);
  assert.equal(matched.length, 0);
  assert.equal(ambiguous.length, 1);
  assert.deepEqual(new Set(ambiguous[0].candidateJobIds), new Set([a.id, b.id]));
});

test('classifyReplies: eindeutig zugeordnete Antwort ist NICHT ambiguous', () => {
  const { matched, ambiguous } = classifyReplies([reply()], [gesendetJob()]);
  assert.equal(matched.length, 1);
  assert.equal(ambiguous.length, 0);
});

test('classifyReplies: schon beantwortete Kandidaten fallen aus der Ambiguous-Liste', () => {
  const a = { ...gesendetJob({ title: 'Junior Developer', company: 'Acme' }), replyReceivedAt: '2026-07-03T00:00:00.000Z' };
  const b = gesendetJob({ title: 'Senior Developer', company: 'Acme' });
  const { ambiguous } = classifyReplies([reply({ subject: 'Ihre Bewerbung' })], [a, b]);
  assert.equal(ambiguous.length, 1);
  assert.deepEqual(ambiguous[0].candidateJobIds, [b.id]);
});

// --- Sent-Ordner-Scan (rückwirkendes sentAt) ---

function offenerJob(overrides: Partial<{ title: string; company: string; email: string; sentAt: string }> = {}): Job {
  const job = toJob({
    source: 'karriere.at',
    url: 'https://www.karriere.at/jobs/123',
    title: overrides.title ?? 'Junior Developer',
    company: overrides.company ?? 'Acme',
    description: 'Anforderungen: TypeScript-Kenntnisse.',
  });
  return { ...job, email: overrides.email ?? 'office@acme.at', sentAt: overrides.sentAt ?? null };
}

function sent(overrides: Partial<SentMail> = {}): SentMail {
  return { to: ['office@acme.at'], subject: 'Bewerbung als Junior Developer bei Acme', date: new Date('2026-07-05'), labels: ['Bewerbung'], ...overrides };
}

test('matchSent: exakte Empfängeradresse trifft', () => {
  const job = offenerJob();
  const matches = matchSent([sent()], [job]);
  assert.equal(matches.length, 1);
  assert.equal(matches[0].job.id, job.id);
  assert.equal(matches[0].date.toISOString(), new Date('2026-07-05').toISOString());
});

test('matchSent: Jobs mit vorhandenem sentAt bleiben unangetastet', () => {
  const job = offenerJob({ sentAt: '2026-06-01T00:00:00.000Z' });
  assert.equal(matchSent([sent()], [job]).length, 0);
});

test('matchSent: fremde Adresse UND fremder Betreff trifft nicht', () => {
  const job = offenerJob({ email: 'office@acme.at' });
  const fremd = sent({ to: ['office@other.at'], subject: 'Bewerbung als Irgendwas bei Andere GmbH' });
  assert.equal(matchSent([fremd], [job]).length, 0);
});

test('matchSent: Betreff trifft auch ohne job.email', () => {
  // Der Fall aus dem Juli-Bestand: ein Re-Scrape hat das Job-JSON neu geschrieben und
  // dabei die Adresse verloren — der Betreff ist dann der einzige verbliebene Anker.
  const job = { ...offenerJob(), email: null };
  const matches = matchSent([sent({ to: ['irgendwer@acme.at'] })], [job]);
  assert.equal(matches.length, 1);
  assert.equal(matches[0].job.id, job.id);
});

test('matchSent: liefert die zugeordnete Mail mit', () => {
  const job = offenerJob();
  const mail = sent();
  assert.equal(matchSent([mail], [job])[0].mail, mail);
});

test('matchSent: älteste Mail gewinnt, Nachfassen zählt nicht', () => {
  const job = offenerJob();
  const matches = matchSent([
    sent({ date: new Date('2026-07-20') }),
    sent({ date: new Date('2026-07-05') }),
  ], [job]);
  assert.equal(matches.length, 1);
  assert.equal(matches[0].date.toISOString(), new Date('2026-07-05').toISOString());
});

test('matchSent: geteilte Firmenadresse wird über den Betreff getrennt', () => {
  const a = offenerJob({ title: 'Junior Developer', company: 'Acme' });
  const b = offenerJob({ title: 'Senior Developer', company: 'Acme' });
  const matches = matchSent([sent({ subject: 'Bewerbung als Senior Developer bei Acme' })], [a, b]);
  assert.equal(matches.length, 1);
  assert.equal(matches[0].job.id, b.id);
});

test('matchSent: geteilte Adresse ohne Betreff-Treffer wird übersprungen statt geraten', () => {
  const a = offenerJob({ title: 'Junior Developer', company: 'Acme' });
  const b = offenerJob({ title: 'Senior Developer', company: 'Acme' });
  assert.equal(matchSent([sent({ subject: 'Ihre Unterlagen' })], [a, b]).length, 0);
});

test('matchReplies: sentAt allein genügt, auch ohne Status "gesendet"', () => {
  const job = { ...offenerJob({ sentAt: '2026-07-01T00:00:00.000Z' }), status: 'triaged' as const };
  assert.equal(matchReplies([reply()], [job]).length, 1);
});

test('englische Bewerbung (sprache en): Antwort und Gesendet-Mail per englischem Betreff', () => {
  const job = { ...gesendetJob({ email: 'jobs@acme.io' }), sprache: 'en' as const };
  const antwort = reply({ from: 'noreply@greenhouse.io', subject: 'Re: Application for Junior Developer at Acme' });
  assert.equal(matchReplies([antwort], [job]).length, 1);
  const offen = { ...job, status: 'postausgang' as const, sentAt: null };
  assert.equal(matchSent([sent({ to: ['someone@else.io'], subject: 'Application for Junior Developer at Acme', labels: [] })], [offen]).length, 1);
});
