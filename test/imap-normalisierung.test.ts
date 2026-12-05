import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { alsDate, leseDownload } from '../mail/gmail.ts';

const JETZT = new Date('2026-01-01T00:00:00Z');
const jetzt = () => JETZT;

test('alsDate: Date bleibt unverändert', () => {
  const d = new Date('2026-03-04T05:06:07Z');
  assert.equal(alsDate(d, jetzt), d);
});

test('alsDate: ISO-String wird zu Date', () => {
  assert.equal(alsDate('2026-03-04T05:06:07Z', jetzt).toISOString(), '2026-03-04T05:06:07.000Z');
});

test('alsDate: ungültiger String, Invalid Date, undefined und leer -> Fallback', () => {
  assert.equal(alsDate('kein Datum', jetzt), JETZT);
  assert.equal(alsDate(new Date('x'), jetzt), JETZT);
  assert.equal(alsDate(undefined, jetzt), JETZT);
  assert.equal(alsDate('', jetzt), JETZT);
});

test('alsDate: ohne Fallback-Argument kommt ein gültiges "jetzt"', () => {
  const vor = Date.now();
  const d = alsDate('murks');
  assert.ok(d.getTime() >= vor && !Number.isNaN(d.getTime()));
});

test('leseDownload: liest Chunks als UTF-8', async () => {
  const content = Readable.from([Buffer.from('Grüße '), Buffer.from('aus Wien')]);
  assert.equal(await leseDownload({ content }), 'Grüße aus Wien');
});

test('leseDownload: ohne content (imapflow 2: nichts gefunden) -> null statt Fehler', async () => {
  assert.equal(await leseDownload({}), null);
});
