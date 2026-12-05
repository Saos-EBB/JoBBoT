import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildAntwortPrompt, bereinige } from '../lib/antwort-vorschlag.ts';
import { PLATZHALTER } from '../lib/postfach.ts';

const basis = { betreff: 'Einladung', text: 'Wann passt es Ihnen?\n\nAm 1. Nov. schrieb Kevin:\n> Bewerbung', job: { title: 'Support', company: 'Acme' } };

test('Prompt: ohne Telefonnummer Platzhalter statt Nummer, zitierte Bewerbung abgeschnitten', () => {
  const [system, user] = buildAntwortPrompt({ ...basis, profile: { name: 'Kevin' } });
  assert.match(system.content, /\[TELEFON\]/);
  assert.match(system.content, /\[TERMINVORSCHLAG\]/);
  assert.match(user.content, /Stelle: Support bei Acme/);
  assert.doesNotMatch(user.content, /> Bewerbung/);
});

test('Prompt: mit Telefonnummer steht sie drin', () => {
  const [system] = buildAntwortPrompt({ ...basis, profile: { name: 'Kevin', telefon: '+43 660 000' } });
  assert.match(system.content, /\+43 660 000/);
  assert.doesNotMatch(system.content, /\[TELEFON\]/);
});

test('bereinige: Code-Zaun und Betreffzeile weg', () => {
  assert.equal(bereinige('```\nBetreff: Re: X\n\nGuten Tag,\nja.\n```'), 'Guten Tag,\nja.');
});

test('PLATZHALTER erkennt offene Lücken', () => {
  assert.ok(PLATZHALTER.test('am [TERMINVORSCHLAG] gern'));
  assert.ok(PLATZHALTER.test('Tel. [TELEFON]'));
  assert.ok(!PLATZHALTER.test('am Dienstag um 10 Uhr [Teams-Link folgt]'));
});
