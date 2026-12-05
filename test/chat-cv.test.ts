import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lebenslaufText } from '../lib/chat/cv.ts';

test('lebenslaufText: ohne hochgeladenen Lebenslauf eine klare Meldung', async () => {
  await assert.rejects(lebenslaufText('/gibt/es/nicht.pdf'), /Kein Lebenslauf hochgeladen|pdftotext fehlt/);
});
