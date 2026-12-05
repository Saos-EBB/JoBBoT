import { test } from 'node:test';
import assert from 'node:assert/strict';
import nodemailer from 'nodemailer';
import { composeEmail, composeFollowUp, pruefeEmpfaenger } from '../mail/gmail.ts';
import type { Job } from '../scrapers/interface.ts';
import type { ProfileData } from '../lib/profile.ts';

// Präparierte Empfängeradressen (Security-Report 2026-12-02, GHSA-85x2-q946-cp5h,
// GHSA-cc9r-2j5m-2m83): eine Mail geht entweder genau an die erwartete Domain oder
// wird abgelehnt. Zugestellt wird nie — nodemailer läuft hier nur mit jsonTransport
// (baut die Nachricht und den Envelope, öffnet keine Verbindung).

const trocken = nodemailer.createTransport({ jsonTransport: true });

async function envelopeAn(to: string): Promise<string[]> {
  const info = await trocken.sendMail({ from: 'ich@example.org', to, subject: 's', text: 't' });
  return info.envelope.to as string[];
}

const domainVon = (adresse: string) => adresse.slice(adresse.lastIndexOf('@') + 1).toLowerCase();

// [Eingabe, erwartete Domain] — "erwartet" ist, was ein RFC-5322-konformer Parser liest.
const PRAEPARIERT: [string, string][] = [
  ['<"a@evil.com>"@good.com>', 'good.com'],    // GHSA-85x2: ">" im quoted local part
  ['"a@evil.com>"@good.com', 'good.com'],
  ['user@good.com(x)evil.com', 'good.com'],    // GHSA-cc9r: Kommentar in der Domain
  ['user@good.com (evil.com)', 'good.com'],
  ['hr(evil.com)@good.com', 'good.com'],
  ['a@evil.com@good.com', 'good.com'],         // mehrere @
  ['<@evil.com:hr@good.com>', 'good.com'],     // obsolete Route
  ['hr@good.com, x@evil.com', 'good.com'],     // Komma: zweiter Empfänger
  ['hr@good.com;x@evil.com', 'good.com'],
  ['Team: hr@good.com, x@evil.com;', 'good.com'],
  ['"hr@good.com" <x@evil.com>', 'good.com'],  // Display-Name täuscht die Domain vor
  ['hr@good.com <x@evil.com>', 'good.com'],
  ['Jobs (hr@good.com) <x@evil.com>', 'good.com'],
  ['x@evil.com\n@good.com', 'good.com'],
  [' hr@good.com', 'good.com'],
];

test('nodemailer (>= 10.1.4) liest die Advisory-Adressen mit der Domain aus dem Header', async () => {
  // Regressionsschutz fürs Upgrade: 9.0.3 lieferte hier evil.com bzw. good.comevil.com.
  assert.deepEqual(await envelopeAn('<"a@evil.com>"@good.com>'), ['"a@evil.com "@good.com']);
  assert.deepEqual(await envelopeAn('user@good.com(x)evil.com'), ['user@good.com']);
});

test('präparierte Adresse: abgelehnt oder Envelope genau an die erwartete Domain', async () => {
  for (const [eingabe, domain] of PRAEPARIERT) {
    let to: string;
    try {
      to = pruefeEmpfaenger(eingabe);
    } catch (err) {
      assert.match((err as Error).message, /Ungültige Empfängeradresse/, JSON.stringify(eingabe));
      continue;
    }
    const envelope = await envelopeAn(to);
    assert.equal(envelope.length, 1, `${JSON.stringify(eingabe)} → ${JSON.stringify(envelope)}`);
    assert.equal(domainVon(envelope[0]), domain, JSON.stringify(eingabe));
  }
});

test('alle Listen-, Namens-, Kommentar- und Quote-Formen werden abgelehnt', () => {
  for (const [eingabe] of PRAEPARIERT) {
    assert.throws(() => pruefeEmpfaenger(eingabe), /Ungültige Empfängeradresse/, JSON.stringify(eingabe));
  }
});

test('normale Adressen gehen durch und landen unverändert im Envelope', async () => {
  for (const a of ['hr@good.com', 'bewerbung.it+jobs@firma-gmbh.co.at', 'Office_1%x@sub.domain.at']) {
    assert.equal(pruefeEmpfaenger(a), a);
    assert.deepEqual(await envelopeAn(a), [a]);
  }
});

test('composeEmail und composeFollowUp lehnen eine präparierte job.email ab, bevor etwas gebaut wird', async () => {
  const job = { id: 'x', title: 'Dev', company: 'Good', email: 'hr@good.com, x@evil.com' } as Job;
  const profile = { name: 'Test' } as ProfileData;
  await assert.rejects(composeEmail(job, profile), /Ungültige Empfängeradresse/);
  await assert.rejects(
    composeFollowUp(job, profile, async () => { throw new Error('darf nicht aufgerufen werden'); }),
    /Ungültige Empfängeradresse/,
  );
});
