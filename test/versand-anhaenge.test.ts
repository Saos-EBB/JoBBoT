import { test } from 'node:test';
import { existsSync } from 'node:fs';
const fehlt = (pfade: string[]) => pfade.some(p => !existsSync(p));
import assert from 'node:assert/strict';
import { bewerbungsAnhaenge } from '../lib/versand-anhaenge.ts';
import { toJob } from '../lib/normalize.ts';
import type { Lebenslauf } from '../lib/lebenslauf.ts';
import type { ProfileData } from '../lib/profile.ts';

const cv: Lebenslauf = {
  name: 'Test Person', titel: 'Dev', kurzprofil: 'k', kontakt: {}, kenntnisse: {},
  projekte: [{ name: 'Alpha', punkte: ['p'], tech: ['React', 'Docker'] }],
  berufserfahrung: [], ausbildung: [], sprachkenntnisse: [], zertifikate: [],
};
const profile = { name: 'Test Person', job_title: 'Dev' } as ProfileData;
const job = (bereich: 'it' | 'buero', description: string) => ({
  ...toJob({ source: 'karriere.at', url: 'u', title: 'Dev', company: 'Firma', description }), bereich,
});

function fakeRender() {
  const html: Record<string, string> = {};
  return { html, render: async (h: string, p: string) => { html[p] = h; } };
}

test('IT-Job mit Treffer: Anschreiben, Lebenslauf, Tech-Infos', async () => {
  const { html, render } = fakeRender();
  const a = await bewerbungsAnhaenge(job('it', 'React und Docker!'), profile, 'Brief eins.', cv, render);
  assert.deepEqual(a.map(x => x.filename), ['Anschreiben_Test_Person.pdf', 'Lebenslauf_Test_Person.pdf', 'Tech-Infos_Test_Person.pdf']);
  assert.match(html[a[0].path], /Brief eins\./);
  assert.match(html[a[1].path], /Bewerbung als Dev/);
});

test('Büro-Job oder ohne Treffer: keine Tech-Infos', async () => {
  const { render } = fakeRender();
  assert.equal((await bewerbungsAnhaenge(job('buero', 'React und Docker!'), profile, 'b', cv, render)).length, 2);
  assert.equal((await bewerbungsAnhaenge(job('it', 'Excel'), profile, 'b', cv, render)).length, 2);
});

test('echter Lebenslauf: feste Fassung statt Fassung pro Job, Büro-Job bekommt die Büro-Fassung', async (t) => {
  // Prüft die echten, persönlichen Dateien (gitignored) — ohne sie gibt es nichts zu prüfen.
  if (fehlt(['config/lebenslauf.json', 'config/lebenslauf.en.json', 'config/lebenslauf-fassungen.json', 'config/lebenslauf-fassungen.en.json'])) return t.skip('persönliche config-Dateien fehlen');
  // Die PDFs liegen nach dem ersten echten Lauf schon in data/lebenslauf/ und werden
  // dann nicht neu gerendert — darum über den Inhalts-Hash im Namen prüfen.
  const { loadLebenslauf, lebenslaufHtml } = await import('../lib/lebenslauf.ts');
  const { lebenslaufInFassung, loadFassungen } = await import('../lib/cv-fassung.ts');
  const { TEXTE } = await import('../lib/sprache.ts');
  const { createHash } = await import('node:crypto');
  const hash = (h: string) => createHash('sha256').update(h).digest('hex').slice(0, 8);
  const echt = loadLebenslauf();
  const { render } = fakeRender();
  const a = await bewerbungsAnhaenge(job('buero', 'Office'), profile, 'b', echt, render);
  const buero = lebenslaufHtml(lebenslaufInFassung(echt, loadFassungen().buero));
  assert.match(buero, /Büro &amp; Administration/);
  assert.ok(a[1].path.endsWith(`fassung-buero-${hash(buero)}.pdf`), a[1].path);
  const it = await bewerbungsAnhaenge({ ...job('it', 'React'), title: 'Junior Frontend Developer', cvFassung: undefined }, profile, 'b', echt, render);
  assert.match(it[1].path, /fassung-web-[0-9a-f]{8}\.pdf$/);
  const echtEn = loadLebenslauf(undefined, 'en');
  const en = await bewerbungsAnhaenge({ ...job('it', 'React'), title: 'Junior Backend Developer', sprache: 'en' as const }, profile, 'b', echtEn, render);
  const backendEn = lebenslaufHtml(lebenslaufInFassung(echtEn, loadFassungen(undefined, 'en').backend), TEXTE.en);
  assert.match(backendEn, /load-test suite/);
  assert.ok(en[1].path.endsWith(`fassung-en-backend-${hash(backendEn)}.pdf`), en[1].path);
});
