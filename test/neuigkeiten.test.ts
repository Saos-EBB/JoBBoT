import { test } from 'node:test';
import { existsSync } from 'node:fs';
const fehlt = (pfade: string[]) => pfade.some(p => !existsSync(p));
import assert from 'node:assert/strict';
import { neuSeit, newsletterZeilen, gitAktivitaet, ladeNeuigkeiten, NEUIGKEITEN_PATH, type Neuigkeit } from '../lib/neuigkeiten.ts';

const e = (datum: string, titel: string): Neuigkeit => ({ datum, de: { titel, text: `${titel} DE` }, en: { titel, text: `${titel} EN`, link: 'https://x.test' } });

test('neuSeit: nur Einträge nach dem Tag des letzten Kontakts, älteste zuerst', () => {
  const liste = [e('2026-11-15', 'C'), e('2026-11-10', 'A'), e('2026-11-12', 'B')];
  assert.deepEqual(neuSeit(liste, new Date('2026-11-10T18:00:00Z')).map(x => x.de.titel), ['B', 'C']);
  assert.deepEqual(neuSeit(liste, new Date('2026-11-15T08:00:00Z')), []);
});

test('newsletterZeilen: Punkt pro Eintrag, Link darunter, Commit-Zeile nur mit Commits', () => {
  const de = newsletterZeilen({ eintraege: [e('2026-11-15', 'JEV')], aktivitaet: { commits: 1234, projekte: ['A', 'B', 'C', 'D', 'E'] } }, 'de');
  assert.deepEqual(de, ['• JEV: JEV DE', '', 'In Zahlen: 1.234 Commits seit meiner letzten Mail (A, B, C, D u. a.).']);
  const en = newsletterZeilen({ eintraege: [e('2026-11-15', 'JEV')], aktivitaet: { commits: 0, projekte: [] } }, 'en');
  assert.deepEqual(en, ['• JEV: JEV EN', '  https://x.test']);
});

test('gitAktivitaet: fehlendes Repo zählt still als 0', async () => {
  const a = await gitAktivitaet([{ name: 'weg', pfad: '/gibt/es/nicht' }], new Date(0));
  assert.deepEqual(a, { commits: 0, projekte: [] });
});

test('config/neuigkeiten.json: jeder Eintrag hat Datum, DE und EN', async (t) => {
  // Prüft die echten, persönlichen Dateien (gitignored) — ohne sie gibt es nichts zu prüfen.
  if (fehlt(['config/neuigkeiten.json'])) return t.skip('persönliche config-Dateien fehlen');
  const cfg = await ladeNeuigkeiten(NEUIGKEITEN_PATH);
  assert.ok(cfg.eintraege.length > 0);
  for (const n of cfg.eintraege) {
    assert.match(n.datum, /^\d{4}-\d{2}-\d{2}$/);
    for (const t of [n.de, n.en]) assert.ok(t.titel && t.text, n.datum);
  }
});
