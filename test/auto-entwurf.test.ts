import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runAutoEntwurf, AUTO_MAX_ENTWUERFE, type AutoEntwurfOptions } from '../lib/auto-entwurf.ts';
import { JsonStore } from '../storage/json-store.ts';
import { toJob } from '../lib/normalize.ts';
import { tmpDir, rmTmp } from './helpers.ts';
import { parseAnzahl } from '../ui/hooks/auto-run.ts';
import type { Fit, Job } from '../scrapers/interface.ts';

// Prüft nur die Reihenfolge und Auswahl in runAutoEntwurf — Scrape, Filter, Anschreiben
// und Gmail sind als Fakes eingesetzt (die echten haben eigene Tests).

let n = 0;
function job(o: { fit?: Fit; email?: string | null; postedAt?: string; status?: Job['status'] } = {}): Job {
  n++;
  const j = toJob({
    source: 'karriere.at',
    url: `https://www.karriere.at/jobs/${n}`,
    title: `Junior Developer ${n}`,
    company: `Firma ${n}`,
    description: 'x',
    postedAt: o.postedAt ?? `2026-10-${String((n % 28) + 1).padStart(2, '0')}T00:00:00Z`,
  });
  return { ...j, status: o.status ?? 'triaged', fit: o.fit ?? 'matched', email: o.email ?? null };
}

async function setup(t: { after: (fn: () => unknown) => void }, jobs: Job[]) {
  const dir = await tmpDir();
  t.after(() => rmTmp(dir));
  const storage = new JsonStore(dir);
  for (const j of jobs) await storage.save(j);
  const calls = { filter: 0, anschreiben: [] as string[], entwurf: [] as string[] };
  const base: AutoEntwurfOptions = {
    storage,
    vorlauf: { scrape: async () => 3, filter: async () => { calls.filter++; } },
    // Fake: jeder Brief gelingt.
    anschreiben: async (js, _signal, fertig) => {
      for (const j of js) { calls.anschreiben.push(j.id); await storage.update(j.id, { status: 'generated' }); fertig(j.id); }
    },
    entwurf: async j => { calls.entwurf.push(j.id); },
  };
  return { storage, calls, base };
}

test('auto-entwurf: nichts Neues gescrapt → kein Filter, keine Briefe', async (t) => {
  const { calls, base } = await setup(t, [job({ email: 'a@b.at' })]);
  const out = await runAutoEntwurf({ ...base, vorlauf: { ...base.vorlauf!, scrape: async () => 0 } });
  assert.equal(out.neu, 0);
  assert.equal(calls.filter, 0);
  assert.deepEqual(calls.anschreiben, []);
});

test('auto-entwurf: nimmt die neuesten mit Mail, ohne brutal, höchstens 10', async (t) => {
  const alt = job({ email: 'alt@x.at', postedAt: '2026-01-01T00:00:00Z' });
  const brutal = job({ fit: 'brutal', email: 'b@x.at', postedAt: '2026-12-31T00:00:00Z' });
  const neue = Array.from({ length: AUTO_MAX_ENTWUERFE }, (_, i) => job({ email: `n${i}@x.at`, postedAt: `2026-11-${String(i + 1).padStart(2, '0')}T00:00:00Z` }));
  const { calls, base } = await setup(t, [alt, brutal, ...neue]);

  const out = await runAutoEntwurf(base);

  assert.equal(calls.filter, 1);
  assert.equal(out.mitMail, AUTO_MAX_ENTWUERFE);
  assert.deepEqual(new Set(calls.anschreiben), new Set(neue.map(j => j.id)));
  assert.equal(out.entwuerfe, AUTO_MAX_ENTWUERFE);
});

test('auto-entwurf: Entwurf nur für fertige Briefe; ein Gmail-Fehler stoppt die anderen nicht', async (t) => {
  const a = job({ email: 'a@x.at' }), b = job({ email: 'b@x.at' }), c = job({ email: 'c@x.at' });
  const { storage, calls, base } = await setup(t, [a, b, c]);

  const out = await runAutoEntwurf({
    ...base,
    // b scheitert beim Brief, bleibt also "triaged".
    anschreiben: async (js, _signal, fertig) => {
      for (const j of js) if (j.id !== b.id) { await storage.update(j.id, { status: 'generated' }); fertig(j.id); }
    },
    entwurf: async j => { if (j.id === a.id) throw new Error('IMAP weg'); calls.entwurf.push(j.id); },
  });

  assert.equal(out.generiert, 2);
  assert.equal(out.entwuerfe, 1);
  assert.deepEqual(calls.entwurf, [c.id]);
  assert.equal(out.fehler.length, 1);
  assert.match(out.fehler[0], /IMAP weg/);
});

test('auto-entwurf: Stopp nach dem Scrape → kein Filter, keine Briefe', async (t) => {
  const { calls, base } = await setup(t, [job({ email: 'a@x.at' })]);
  const ac = new AbortController();
  const out = await runAutoEntwurf({
    ...base, signal: ac.signal,
    vorlauf: { ...base.vorlauf!, scrape: async () => { ac.abort(); return 3; } },
  });
  assert.equal(out.neu, 3);
  assert.equal(calls.filter, 0);
  assert.deepEqual(calls.anschreiben, []);
});

test('auto-entwurf: Stopp während der Briefe → Signal kommt an, danach keine Entwürfe', async (t) => {
  const a = job({ email: 'a@x.at' }), b = job({ email: 'b@x.at' });
  const { storage, calls, base } = await setup(t, [a, b]);
  const ac = new AbortController();
  let signalDurch = false;

  const out = await runAutoEntwurf({
    ...base, signal: ac.signal,
    // Erster Brief fertig, dann Stopp-Klick.
    anschreiben: async (js, signal, fertig) => {
      signalDurch = signal === ac.signal;
      ac.abort();
      await storage.update(js[0].id, { status: 'generated' });
      fertig(js[0].id);
    },
  });

  assert.ok(signalDurch);
  assert.equal(out.generiert, 1);
  assert.equal(out.entwuerfe, 0);
  assert.deepEqual(calls.entwurf, []);
});

test('auto-entwurf: Entwurf entsteht direkt nach seinem Brief, nicht erst nach dem ganzen Stapel', async (t) => {
  const a = job({ email: 'a@x.at' }), b = job({ email: 'b@x.at' });
  const { storage, base } = await setup(t, [a, b]);
  const ablauf: string[] = [];

  await runAutoEntwurf({
    ...base,
    anschreiben: async (js, _signal, fertig) => {
      for (const j of js) {
        ablauf.push(`brief ${j.company}`);
        await storage.update(j.id, { status: 'generated' });
        fertig(j.id);
        // Zeit für den Entwurf, während der nächste Brief noch "läuft".
        await new Promise(r => setTimeout(r, 20));
      }
    },
    entwurf: async j => { ablauf.push(`entwurf ${j.company}`); },
  });

  const [erst, zweit] = ablauf.filter(x => x.startsWith('brief')).map(x => x.slice(6));
  assert.deepEqual(ablauf, [`brief ${erst}`, `entwurf ${erst}`, `brief ${zweit}`, `entwurf ${zweit}`]);
});

test('draftAlleX: ohne Vorlauf kein Scrape/Filter, nimmt genau X der neuesten mit Mail', async (t) => {
  const jobs = Array.from({ length: 5 }, (_, i) => job({ email: `m${i}@x.at`, postedAt: `2026-11-0${i + 1}T00:00:00Z` }));
  const { calls, base } = await setup(t, jobs);
  const out = await runAutoEntwurf({ ...base, vorlauf: undefined, anzahl: 2 });
  assert.equal(calls.filter, 0);
  assert.equal(out.neu, 0);
  assert.deepEqual(new Set(calls.anschreiben), new Set([jobs[4].id, jobs[3].id]));
  assert.equal(out.entwuerfe, 2);
});

test('parseAnzahl: Zahl, x = alle, sonst ungültig', () => {
  assert.equal(parseAnzahl('10'), 10);
  assert.equal(parseAnzahl(' X '), 'alle');
  assert.equal(parseAnzahl('0'), null);
  assert.equal(parseAnzahl('-3'), null);
  assert.equal(parseAnzahl('2.5'), null);
  assert.equal(parseAnzahl(''), null);
});

test('auto-entwurf: Bereich — JEV stuft nur Uneingestufte ein, speichert das Urteil, nimmt nur das gewünschte Feld', async (t) => {
  const it = { ...job({ email: 'it@x.at', postedAt: '2026-11-03T00:00:00Z' }), bereich: 'it' as const };
  const offen = job({ email: 'b@x.at', postedAt: '2026-11-02T00:00:00Z' });
  const kaputt = job({ email: 'k@x.at', postedAt: '2026-11-01T00:00:00Z' });
  const { storage, calls, base } = await setup(t, [it, offen, kaputt]);
  const gefragt: string[] = [];
  const out = await runAutoEntwurf({
    ...base, vorlauf: undefined, bereich: 'buero',
    klassifiziere: async j => { gefragt.push(j.id); return j.id === offen.id ? 'buero' : null; },
  });
  assert.deepEqual(gefragt, [offen.id, kaputt.id]);
  assert.deepEqual(calls.anschreiben, [offen.id]);
  assert.equal(out.mitMail, 1);
  assert.equal((await storage.get(offen.id))?.bereich, 'buero');
  // Kein Urteil → nichts gespeichert, nächster Lauf fragt neu.
  assert.equal((await storage.get(kaputt.id))?.bereich, undefined);
});

test('auto-entwurf: Bereich "alle" — X gilt für IT und Büro zusammen, nie "anderes" oder ohne Urteil', async (t) => {
  const mit = (bereich: Job['bereich'], tag: string) => ({ ...job({ email: `${tag}@x.at`, postedAt: `2026-11-${tag}T00:00:00Z` }), bereich });
  const anderes = mit('anderes', '05');
  const ohneUrteil = job({ email: 'o@x.at', postedAt: '2026-11-04T00:00:00Z' });
  const it = mit('it', '03');
  const buero = mit('buero', '02');
  const zuAlt = mit('it', '01');
  const { calls, base } = await setup(t, [anderes, ohneUrteil, it, buero, zuAlt]);
  const out = await runAutoEntwurf({ ...base, vorlauf: undefined, bereich: 'alle', anzahl: 2, klassifiziere: async () => null });
  assert.deepEqual(new Set(calls.anschreiben), new Set([it.id, buero.id]));
  assert.equal(out.mitMail, 2);
});

function mailMix() {
  const mit = job({ email: 'da@x.at', postedAt: '2026-11-05T00:00:00Z' });
  const ohne = job({ postedAt: '2026-11-04T00:00:00Z' });
  const keine = { ...job({ postedAt: '2026-11-03T00:00:00Z' }), mailCheck: 'keine' as const };
  const tot = { ...job({ email: 'x@tot.at', postedAt: '2026-11-02T00:00:00Z' }), mailCheck: 'tot' as const };
  return { mit, ohne, keine, tot };
}

test('Auswahl "mit": nur Jobs mit brauchbarer Adresse', async (t) => {
  const m = mailMix();
  const { calls, base } = await setup(t, Object.values(m));
  const out = await runAutoEntwurf({ ...base, vorlauf: undefined, mail: 'mit' });
  assert.deepEqual(calls.anschreiben, [m.mit.id]);
  assert.deepEqual(calls.entwurf, [m.mit.id]);
  assert.equal(out.mitMail, 1);
});

test('Auswahl "ohne": nur Jobs ohne brauchbare Adresse, Brief ja, Entwurf nein', async (t) => {
  const m = mailMix();
  const { calls, base } = await setup(t, Object.values(m));
  const out = await runAutoEntwurf({ ...base, vorlauf: undefined, mail: 'ohne' });
  assert.deepEqual(new Set(calls.anschreiben), new Set([m.ohne.id, m.keine.id, m.tot.id]));
  assert.deepEqual(calls.entwurf, []);
  assert.equal(out.generiert, 3);
  assert.equal(out.mitMail, 0);
});

test('Auswahl "egal": alle bekommen den Brief, Entwurf nur mit brauchbarer Adresse, X zählt alle', async (t) => {
  const m = mailMix();
  const { calls, base } = await setup(t, Object.values(m));
  await runAutoEntwurf({ ...base, vorlauf: undefined, mail: 'egal' });
  assert.equal(calls.anschreiben.length, 4);
  assert.deepEqual(calls.entwurf, [m.mit.id]);

  const zwei = await setup(t, Object.values(mailMix()));
  await runAutoEntwurf({ ...zwei.base, vorlauf: undefined, mail: 'egal', anzahl: 2 });
  assert.equal(zwei.calls.anschreiben.length, 2);
});

test('Adresse ohne Suche: aus der Beschreibung und von anderen Stellen der Firma, tote fliegt raus', async (t) => {
  const text = { ...job({ postedAt: '2026-11-05T00:00:00Z' }), description: 'Bewerbung an jobs@text.at' };
  const firma = { ...job({ postedAt: '2026-11-04T00:00:00Z' }), company: 'Bekannt GmbH' };
  const schonRaus = { ...job({ email: 'hr@bekannt.at', status: 'gesendet' }), company: 'Bekannt GmbH' };
  const kaputt = { ...job({ postedAt: '2026-11-03T00:00:00Z' }), description: 'Mail an a@kaputt.at' };
  const { storage, calls, base } = await setup(t, [text, firma, schonRaus, kaputt]);
  await runAutoEntwurf({ ...base, vorlauf: undefined, pruefe: async e => (e.endsWith('kaputt.at') ? 'tot' : 'ok') });
  assert.deepEqual(new Set(calls.anschreiben), new Set([text.id, firma.id]));
  assert.equal((await storage.get(firma.id))?.email, 'hr@bekannt.at');
  assert.equal((await storage.get(kaputt.id))?.mailCheck, 'tot');
});

test('Auswahl "mit": Job ohne Adresse kostet keinen JEV-Aufruf', async (t) => {
  const { base } = await setup(t, [job()]);
  let gefragt = 0;
  await runAutoEntwurf({ ...base, vorlauf: undefined, bereich: 'alle', mail: 'mit', klassifiziere: async () => { gefragt++; return 'it'; } });
  assert.equal(gefragt, 0);
});

// ---- Remote-Pipeline (bereich 'remote') ----

test('Remote-Pipeline: nur Remote-Jobs, die die zweite Prüfung bestehen und JEV als IT einstuft', async (t) => {
  const standort = { ...job({ email: 'jobs@firma.at' }), bereich: 'it' as const };
  const remoteIt = { ...job(), remote: true, company: 'Acme', description: 'Apply: jobs@acme.io' };
  const remoteHybrid = { ...job(), remote: true, title: 'Hybrid Dev' };
  const remoteSupport = { ...job(), remote: true, title: 'Customer Care' };
  const { calls, base } = await setup(t, [standort, remoteIt, remoteHybrid, remoteSupport]);
  const gefragt: string[] = [];

  const out = await runAutoEntwurf({
    ...base, vorlauf: undefined, bereich: 'remote', mail: 'egal',
    remoteGate: j => !j.title.startsWith('Hybrid'),
    klassifiziere: async j => { gefragt.push(j.id); return j.title === 'Customer Care' ? 'anderes' : 'it'; },
  });

  assert.deepEqual(calls.anschreiben, [remoteIt.id], 'Standort-Job, Hybrid und Nicht-IT fallen raus');
  assert.ok(!gefragt.includes(remoteHybrid.id), 'Hybrid kostet keinen JEV-Aufruf');
  assert.deepEqual(calls.entwurf, [remoteIt.id], 'Adresse aus der Beschreibung, Domain passt zur Firma');
  assert.equal(out.mitMail, 1);
});

test('Remote-Pipeline: fremde Domain in der Beschreibung oder Adresse einer gleichnamigen Firma → kein Entwurf', async (t) => {
  const standortGleicherName = { ...job({ email: 'office@acme.at' }), company: 'Acme', mailCheck: 'ok' as const };
  const remote = { ...job(), remote: true, company: 'Acme', description: 'Apply via recruiter@talents.io', bereich: 'it' as const };
  const { calls, base } = await setup(t, [standortGleicherName, remote]);

  const out = await runAutoEntwurf({ ...base, vorlauf: undefined, bereich: 'remote', mail: 'egal', remoteGate: () => true });

  assert.deepEqual(calls.anschreiben, [remote.id]);
  assert.deepEqual(calls.entwurf, [], 'nur der Brief, kein Entwurf');
  assert.equal(out.mitMail, 0);
});

test('Standort-Pipelines lassen Remote-Jobs aus; Remote mit auchOhneNeue läuft auch ohne neue Jobs', async (t) => {
  const remote = { ...job({ email: 'jobs@acme.io' }), remote: true, company: 'Acme', bereich: 'it' as const };
  const { calls, base } = await setup(t, [remote]);

  await runAutoEntwurf({ ...base, vorlauf: undefined, bereich: 'alle', klassifiziere: async () => 'it' });
  assert.deepEqual(calls.anschreiben, []);

  await runAutoEntwurf({ ...base, vorlauf: { ...base.vorlauf!, scrape: async () => 0 }, auchOhneNeue: true, bereich: 'remote', remoteGate: () => true });
  assert.equal(calls.filter, 1, 'gefiltert, obwohl nichts Neues gescrapt wurde');
  assert.deepEqual(calls.anschreiben, [remote.id]);
});

test('auto-entwurf: ohne Scrape-Teil wird nur gefiltert und weitergemacht', async (t) => {
  const { calls, base } = await setup(t, [job({ email: 'a@b.at' })]);
  const out = await runAutoEntwurf({ ...base, vorlauf: { filter: base.vorlauf!.filter } });
  assert.equal(out.neu, 0);
  assert.equal(calls.filter, 1);
  assert.equal(calls.anschreiben.length, 1);
});

test('auto-entwurf: ohne Filter-Teil wird nach dem Scrape nicht gefiltert', async (t) => {
  const { calls, base } = await setup(t, [job({ email: 'a@b.at' })]);
  const out = await runAutoEntwurf({ ...base, vorlauf: { scrape: base.vorlauf!.scrape } });
  assert.equal(out.neu, 3);
  assert.equal(calls.filter, 0);
  assert.equal(calls.anschreiben.length, 1);
});

test('mitRemote: JEV stuft alle vorab ein, Briefe als Stapel IT → Remote → Büro, X gilt für alle', async (t) => {
  const tag = (d: string) => ({ postedAt: `2026-11-${d}T00:00:00Z` });
  const buero = job({ email: 'b@x.at', ...tag('09') });
  const it = job({ email: 'i@x.at', ...tag('08') });
  const remote = { ...job(tag('10')), remote: true, company: 'Acme', description: 'Apply: jobs@acme.io' };
  const remoteZuViel = { ...job(tag('07')), remote: true, company: 'Beta', description: 'Apply: jobs@beta.io' };
  const { calls, base } = await setup(t, [buero, it, remote, remoteZuViel]);
  const reihenfolge: string[] = [];
  const urteil = new Map([[buero.id, 'buero' as const], [it.id, 'it' as const], [remote.id, 'it' as const], [remoteZuViel.id, 'it' as const]]);

  await runAutoEntwurf({
    ...base, vorlauf: undefined, bereich: 'alle', mitRemote: true, anzahl: 3, remoteGate: () => true,
    klassifiziere: async j => { reihenfolge.push(`jev:${j.id}`); return urteil.get(j.id)!; },
    anschreiben: async (js, signal, fertig) => { reihenfolge.push('schreiber'); await base.anschreiben(js, signal, fertig); },
  });

  assert.deepEqual(reihenfolge, [`jev:${buero.id}`, `jev:${it.id}`, `jev:${remote.id}`, 'schreiber'], 'Standort vor Remote, JEV komplett vor dem Schreiber');
  assert.deepEqual(calls.anschreiben, [it.id, remote.id, buero.id], 'Stapel IT → Remote → Büro');
});
