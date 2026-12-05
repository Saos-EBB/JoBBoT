import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mitFehlerBremse, mitWiederholung, waehleHerold, extractFromDescription, isMatch, normalize } from '../lib/find-email.ts';

test('extractFromDescription: plain email', () =>
  assert.equal(extractFromDescription('Bewerbung an office@firma.at senden'), 'office@firma.at'));
test('extractFromDescription: (at)/(dot) obfuscation', () =>
  assert.equal(extractFromDescription('Kontakt: office (at) firma (dot) at'), 'office@firma.at'));
test('extractFromDescription: [at] obfuscation', () =>
  assert.equal(extractFromDescription('office[at]firma.at'), 'office@firma.at'));
test('extractFromDescription: no email present', () =>
  assert.equal(extractFromDescription('Bewerben Sie sich über unser Formular.'), null));

test('normalize: strips legal form suffixes', () => assert.equal(normalize('CELUM GmbH'), 'celum'));
test('normalize: Ges.m.b.H. variants', () => assert.equal(normalize('E+E Elektronik Ges.m.b.H.'), 'eeelektronik'));
test('normalize: lowercases and strips punctuation', () => assert.equal(normalize('VectaCore Engineering GmbH'), 'vectacore'));

// Regressionstest für den real beobachteten Fehlversand-Fall: "E + E Elektronik" durfte
// NICHT auf "Handshake Handels GesmbH" matchen (siehe findings/HANDOFF-gmail-versand.md)
test('isMatch: rejects unrelated company (E+E / Handshake false-positive case)', () =>
  assert.equal(isMatch('E + E Elektronik Ges.m.b.H.', 'Handshake Handels GesmbH'), false));

test('isMatch: exact name match', () =>
  assert.equal(isMatch('Dynatrace Austria GmbH', 'Dynatrace Austria GmbH'), true));
test('isMatch: candidate has fuller legal name', () =>
  assert.equal(isMatch('VectaCore', 'VectaCore Engineering GmbH'), true));
test('isMatch: candidate has holding-company suffix', () =>
  assert.equal(isMatch('Wacker Neuson', 'Wacker Neuson Beteiligungs GmbH'), true));
test('isMatch: completely different companies', () =>
  assert.equal(isMatch('BMW Group', 'CELUM GmbH'), false));

test('mitFehlerBremse: nach 3 Fehlern in Folge keine Suche mehr, ein Erfolg setzt zurück', async () => {
  let aufrufe = 0;
  let klappt = false;
  const find = mitFehlerBremse(async () => { aufrufe++; if (!klappt) throw new Error('weg'); return 'ok'; });
  await assert.rejects(find(1));
  await assert.rejects(find(1));
  klappt = true;
  assert.equal(await find(1), 'ok');
  klappt = false;
  for (let i = 0; i < 3; i++) await assert.rejects(find(1), /weg/);
  const vorher = aufrufe;
  await assert.rejects(find(1), /ausgesetzt/);
  assert.equal(aufrufe, vorher);
});

test('mitWiederholung: bis zu 3 Versuche mit wachsender Pause, dann wirft es', async () => {
  const pausen: number[] = [];
  let versuche = 0;
  const find = mitWiederholung(async () => { versuche++; throw new Error('Timeout'); }, [2000, 6000], async ms => { pausen.push(ms); });
  await assert.rejects(find('x'), /Timeout/);
  assert.equal(versuche, 3);
  assert.deepEqual(pausen, [2000, 6000]);
});

test('mitWiederholung: Erfolg im 2. Versuch zählt; null (nichts gefunden) wird nicht wiederholt', async () => {
  let n = 0;
  const wackelt = mitWiederholung(async () => { if (++n === 1) throw new Error('Timeout'); return 'a@b.at'; }, [1, 1], async () => {});
  assert.equal(await wackelt('x'), 'a@b.at');
  assert.equal(n, 2);
  let m = 0;
  const leer = mitWiederholung(async () => { m++; return null; }, [1, 1], async () => {});
  assert.equal(await leer('x'), null);
  assert.equal(m, 1);
});

// Nachgemessen 2026-11-14: diese Paare matchten mit "einer steckt im anderen".
test('isMatch: Teilstück reicht nicht mehr (Noir, BMW-Händler, S&T → Agentur)', () => {
  assert.equal(isMatch('Noir', 'Noir Bar Linz e.U.'), false);
  assert.equal(isMatch('BMW Group', 'BMW Vertragshändler Linz GmbH'), false);
  assert.equal(isMatch('S&T AG', 'Agentur "Engel Helene" Steuerberatung'), false);
});
test('isMatch: gleicher Kern trotz Rechtsform, Zusatz, Umlaut und Schreibweise', () => {
  assert.equal(isMatch('S&T AG', 'S&T Austria GmbH'), true);
  assert.equal(isMatch('Fronius Österreich', 'FRONIUS INTERNATIONAL GmbH'), true);
  assert.equal(isMatch('Wacker Neuson', 'Wacker Neuson Beteiligungs GmbH'), true);
  assert.equal(isMatch('Prillinger Gesellschaft m.b.H', 'Prillinger GmbH'), true);
});

test('isMatch: Firmenname mit HTML-Entity aus jobs.at passt nach dem Dekodieren', async () => {
  const { decodeEntitiesOnce } = await import('../lib/normalize-description.ts');
  assert.equal(isMatch(decodeEntitiesOnce('Atikon EDV &amp; Marketing GmbH'), 'Atikon EDV & Marketing GmbH'), true);
});

// Aus der Nachprüfung 2026-11-14: echte Treffer, die der strenge Abgleich zuerst verpasste.
test('isMatch: Aktiengesellschaft und Kürzel in Klammern', () => {
  assert.equal(isMatch('Raiffeisenlandesbank Oberösterreich', 'Raiffeisenlandesbank Oberösterreich Aktiengesellschaft'), true);
  assert.equal(isMatch('Atlas Blech Center GmbH', 'Atlas Blech Center GmbH (ABC)'), true);
  assert.equal(isMatch('Österreichische Gesundheitskasse', 'Österreichische Gesundheitskasse (ÖGK)'), true);
});

test('waehleHerold: Werbung vorne zählt nicht, nur gleicher Kernname; Website auch ohne Mail', () => {
  const treffer = [
    { name: 'Make Photovoltaik GmbH', mail: 'office@make-pv.at', web: 'https://make-pv.at/' },
    { name: 'TGW Logistics Group GmbH', mail: 'tgw@tgw-group.com', web: 'https://www.tgw-group.com/' },
  ];
  assert.equal(waehleHerold('TGW Logistics Group', treffer)?.mail, 'tgw@tgw-group.com');
  assert.equal(waehleHerold('Fronius', treffer), null);
  assert.equal(waehleHerold('efinio IT & Engineering', [{ name: 'efinio IT & ENGINEERING', mail: null, web: 'https://efinio.com' }])?.web, 'https://efinio.com');
});
