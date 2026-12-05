import { request } from 'node:http';
import { deriveStatus } from '../folders.ts';
import { lebenslaufText } from './cv.ts';
import { findeGelernt, merkeZeile, TSCHOBBO_DIR, vergissZeile } from './wissen.ts';
import { loadProfile, type ProfileData } from '../profile.ts';
import type { ChatTool } from './agent.ts';
import type { ToolSpec } from '../llm/types.ts';
import type { Job } from '../../scrapers/interface.ts';

// Die Werkzeuge des Chats. Sie rufen die eigene HTTP-API des UI-Servers auf, statt die
// Bibliotheken direkt: so gelten dieselben Sperren, Läufe und Prüfungen wie beim Klick
// in der UI. `api` ist injiziert (Tests: Fake, Server: fetch auf localhost).

export type Api = (path: string, init?: { method?: string; body?: unknown }) => Promise<unknown>;

type JobWithBrief = Job & { brief?: string | null };

const tool = (name: string, description: string, properties: Record<string, unknown> = {}, required: string[] = []): ToolSpec => ({
  name, description, parameters: { type: 'object', properties, required },
});
const str = (description: string, values?: string[]) => (values ? { type: 'string', description, enum: values } : { type: 'string', description });

const DEFAULT_LIMIT = 15;
const MAX_LIMIT = 50;
const TEXT_CHARS = 1500;

function kurz(job: JobWithBrief) {
  return {
    id: job.id, titel: job.title, firma: job.company, ort: job.location ?? null,
    ordner: deriveStatus(job), urteil: job.fit, antwort: job.replyKind ?? null, gesendet: job.sentAt?.slice(0, 10) ?? null,
  };
}

const zaehle = (werte: (string | null | undefined)[]) =>
  werte.reduce<Record<string, number>>((acc, w) => { const k = w ?? 'ohne'; acc[k] = (acc[k] ?? 0) + 1; return acc; }, {});

// Lebenslauf und Profil kommen nicht über die API (es gibt keine Text-Route dafür),
// sondern direkt aus Datei; in Tests injiziert.
export interface ReadDeps { lebenslauf?: () => Promise<string>; profil?: () => ProfileData }

const CV_CHARS = 9000;
const CV_AUFGABE = 'Prüfe den Lebenslauf und antworte mit einer kurzen Liste: 1) Lücken gegenüber dem Inserat (geforderte Skills, die fehlen oder nur versteckt stehen), 2) Widersprüche zum Profil (Daten, Stationen, Skills), 3) Tipp- und Formfehler, 4) was gut ist. Nur was im Text steht, nichts erfinden. Ohne Inserat entfällt Punkt 1.';

export function createReadTools(api: Api, deps: ReadDeps = {}): ChatTool[] {
  const jobs = async () => (await api('/api/jobs')) as JobWithBrief[];
  const lebenslauf = deps.lebenslauf ?? (() => lebenslaufText());
  const profil = deps.profil ?? (() => loadProfile());
  return [
    {
      kind: 'lesen',
      spec: tool('list_jobs', 'Listet Jobs (neueste zuerst) mit id, Titel, Firma, Ort, Ordner, Urteil, Antwort-Art. Alle Filter optional.', {
        urteil: str('Urteil des Filters', ['matched', 'offstack', 'brutal']),
        ordner: str('Ordner in der UI', ['jobs', 'entwurf', 'freigegeben', 'postausgang', 'gesendet', 'aussortiert', 'geloescht', 'fehler', 'offline']),
        suche: str('Text in Titel, Firma oder Ort'),
        limit: { type: 'number', description: `höchstens so viele (Standard ${DEFAULT_LIMIT}, max ${MAX_LIMIT})` },
      }),
      run: async args => {
        const suche = typeof args.suche === 'string' ? args.suche.toLowerCase() : '';
        const limit = Math.min(Number(args.limit) || DEFAULT_LIMIT, MAX_LIMIT);
        const treffer = (await jobs())
          .filter(j => !args.urteil || j.fit === args.urteil)
          .filter(j => !args.ordner || deriveStatus(j) === args.ordner)
          .filter(j => !suche || `${j.title} ${j.company} ${j.location ?? ''}`.toLowerCase().includes(suche))
          .sort((a, b) => b.scrapedAt.localeCompare(a.scrapedAt));
        return { gesamt: treffer.length, jobs: treffer.slice(0, limit).map(kurz) };
      },
    },
    {
      kind: 'lesen',
      spec: tool('count_jobs', 'Zählt Jobs pro Ordner, pro Urteil, pro Ordner UND Urteil zusammen, und pro Antwort-Art (absage, zusage, datenschutz, plattform, eingang, antwort) über alle Zeiträume.'),
      run: async () => {
        const alle = await jobs();
        return {
          gesamt: alle.length,
          proOrdner: zaehle(alle.map(deriveStatus)),
          proUrteil: zaehle(alle.map(j => j.fit)),
          // Kombination, sonst nimmt das Modell für "Match im Ordner Jobs" die Gesamtzahl Match.
          proOrdnerUndUrteil: Object.fromEntries(Object.keys(zaehle(alle.map(deriveStatus))).map(o => [o, zaehle(alle.filter(j => deriveStatus(j) === o).map(j => j.fit))])),
          proAntwortArt: zaehle(alle.filter(j => j.replyKind).map(j => j.replyKind)),
        };
      },
    },
    {
      kind: 'lesen',
      spec: tool('get_job', 'Details eines Jobs: Inserat-Text und Anschreiben (gekürzt).', { id: str('Job-ID aus list_jobs') }, ['id']),
      run: async args => {
        if (typeof args.id !== 'string' || !/^[a-f0-9]+$/.test(args.id)) throw new Error('id fehlt oder ist ungültig');
        const job = (await api(`/api/jobs/${args.id}`)) as JobWithBrief;
        return { ...kurz(job), url: job.url, email: job.email ?? null, inserat: job.description?.slice(0, TEXT_CHARS) ?? '', anschreiben: job.brief?.slice(0, TEXT_CHARS) ?? null };
      },
    },
    {
      kind: 'lesen',
      spec: tool('calendar_summary', 'Pro Monat: gesendete Bewerbungen, Antworten, Absagen und Nachfass. Zusagen zählt es nicht getrennt (die stecken in Antworten), dafür count_jobs.', { monat: str('YYYY-MM, optional; ohne = alle Monate') }),
      run: async args => {
        const events = (await api('/api/calendar')) as { date: string; type: string }[];
        const proMonat: Record<string, Record<string, number>> = {};
        for (const e of events) {
          const monat = e.date.slice(0, 7);
          if (args.monat && monat !== args.monat) continue;
          proMonat[monat] ??= {};
          proMonat[monat][e.type] = (proMonat[monat][e.type] ?? 0) + 1;
        }
        return { legende: { sent: 'gesendet', reply: 'Antwort', absage: 'Absage', followup: 'Nachfass' }, proMonat };
      },
    },
    {
      kind: 'lesen',
      spec: tool('check_cv', 'Holt den hochgeladenen Lebenslauf als Text, dazu Profil und optional ein Inserat, um ihn zu prüfen: Lücken, Widersprüche, Tippfehler.', { jobId: str('Job-ID, gegen dessen Inserat geprüft wird (optional)') }),
      run: async args => {
        const p = profil();
        const inserat = typeof args.jobId === 'string' && /^[a-f0-9]+$/.test(args.jobId) ? (await api(`/api/jobs/${args.jobId}`)) as JobWithBrief : null;
        return {
          aufgabe: CV_AUFGABE,
          lebenslauf: (await lebenslauf()).slice(0, CV_CHARS),
          profil: { name: p.name, beruf: p.job_title, quereinstieg: p.quereinstieg, skills: p.skills, sprachen: p.sprachkenntnisse, projekte: p.projekte.map(x => x.name) },
          inserat: inserat ? { titel: inserat.title, firma: inserat.company, text: inserat.description?.slice(0, TEXT_CHARS) ?? '' } : null,
        };
      },
    },
    {
      kind: 'lesen',
      spec: tool('get_search_config', 'Zeigt pro Portal, ob es aktiv ist und mit welchen Suchbegriffen es sucht, dazu die Orte im Umkreis.'),
      run: async () => {
        const src = ((await api('/api/config/sources')) as { data: Record<string, { enabled: boolean; queries: { keyword?: string; params?: string }[] }> }).data;
        const loc = ((await api('/api/config/location')) as { data: { cities: string[]; regions: string[] } }).data;
        return {
          portale: Object.fromEntries(Object.entries(src).map(([n, c]) => [n, { aktiv: c.enabled, suchbegriffe: c.queries.map(q => q.keyword ?? q.params) }])),
          orte: loc.cities, regionen: loc.regions,
        };
      },
    },
    {
      kind: 'lesen',
      spec: tool('run_status', 'Ob gerade Scrape, Filter oder Anschreiben laufen, mit letztem Ergebnis.'),
      run: async () => {
        const [scrape, filter, anschreiben] = await Promise.all(['scrape', 'filter', 'anschreiben'].map(l => api(`/api/${l}/status`)));
        return { scrape, filter, anschreiben };
      },
    },
  ];
}

// Default-Api: die Routen des laufenden UI-Servers.
// node:http statt fetch: fetch (undici) bricht nach 5 Minuten ohne Antwort-Header ab
// ("fetch failed"), und der Gmail-Sync antwortet erst, wenn er fertig ist — mit Gmail
// lesen, JEV-Modellwechsel und Antwort-Art dauert das bei vielen neuen Mails länger.
export function httpApi(base: string): Api {
  return (path, init = {}) => new Promise((resolve, reject) => {
    const body = init.body === undefined ? undefined : JSON.stringify(init.body);
    const req = request(new URL(path, base), {
      method: init.method ?? 'GET',
      headers: body === undefined ? {} : { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
    }, res => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { text += chunk; });
      res.on('end', () => {
        if ((res.statusCode ?? 500) >= 400) { reject(new Error(`${path}: ${res.statusCode} ${text.slice(0, 200)}`)); return; }
        try { resolve(text ? JSON.parse(text) : null); } catch (err) { reject(err); }
      });
      res.on('error', reject);
    });
    req.on('error', reject);
    req.end(body);
  });
}

// ---------- Ändernde Werkzeuge: laufen nur nach "Ja, mach" (lib/chat/agent.ts) ----------

type Query = { keyword?: string; params?: string; [k: string]: unknown };
type Sources = Record<string, { enabled: boolean; queries: Query[] }>;
type Location = { cities: string[]; regions: string[]; remote: string[] };

const liste = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim() !== '').map(x => x.trim()) : []);

// Neuer Suchbegriff in der Form, die das Portal schon nutzt: Slug-Portale (karriere.at,
// jobs.at) bekommen "it-support", die anderen behalten Ort/Umkreis der ersten Anfrage.
function neueQuery(vorlage: Query | undefined, begriff: string): Query {
  const slug = vorlage?.keyword !== undefined && !vorlage.keyword.includes(' ') && vorlage.keyword.includes('-');
  // Das Bereichs-Etikett der Vorlage nicht erben: ein neuer Begriff gilt für beide Bereiche.
  const { bereich: _, ...rest } = vorlage ?? {};
  return { ...rest, keyword: slug ? begriff.toLowerCase().replace(/\s+/g, '-') : begriff };
}

export function createWriteTools(api: Api, wissenDir = TSCHOBBO_DIR): ChatTool[] {
  const jobs = async () => (await api('/api/jobs')) as JobWithBrief[];
  const sources = async () => ((await api('/api/config/sources')) as { data: Sources }).data;
  const location = async () => ((await api('/api/config/location')) as { data: Location }).data;

  return [
    {
      kind: 'aendern',
      spec: tool('start_scrape', 'Startet einen Scrape-Lauf. Ohne Portale: alle aktiven.', { portale: { type: 'array', items: str('Portal, z. B. karriere.at') } }),
      describe: args => `Scrape starten (${liste(args.portale).join(', ') || 'alle aktiven Portale'})`,
      run: async args => {
        const names = liste(args.portale).length ? liste(args.portale) : (await api('/api/scrape/sources')) as string[];
        return api('/api/scrape', { method: 'POST', body: { sources: names } });
      },
    },
    {
      kind: 'aendern',
      spec: tool('start_filter', 'Startet einen Filterlauf.', { mode: str('regex oder nimble (= JEV)', ['regex', 'nimble']), scope: str('new = nur neue Jobs, all = alle neu bewerten', ['new', 'all']) }, ['mode', 'scope']),
      describe: args => `Filterlauf mit ${args.mode === 'nimble' ? 'JEV' : 'Regex'} für ${args.scope === 'all' ? 'alle Jobs' : 'neue Jobs'} starten`,
      run: args => api('/api/filter', { method: 'POST', body: { mode: args.mode === 'nimble' ? 'nimble' : 'regex', scope: args.scope === 'all' ? 'all' : 'new' } }),
    },
    {
      kind: 'aendern',
      spec: tool('start_anschreiben', 'Lässt Anschreiben für die neuesten passenden Jobs schreiben (Ordner Jobs, Urteil Match oder Offstack).', {
        urteile: { type: 'array', items: str('Urteil', ['matched', 'offstack']) },
        anzahl: { type: 'number', description: 'wie viele Briefe (Standard 5)' },
      }),
      describe: args => `${Number(args.anzahl) || 5} Anschreiben schreiben (${liste(args.urteile).join(' + ') || 'matched'})`,
      run: async args => {
        const urteile = liste(args.urteile).length ? liste(args.urteile) : ['matched'];
        const ids = (await jobs())
          .filter(j => j.status === 'triaged' && j.fit && urteile.includes(j.fit))
          .sort((a, b) => b.scrapedAt.localeCompare(a.scrapedAt))
          .slice(0, Number(args.anzahl) || 5)
          .map(j => j.id);
        if (ids.length === 0) throw new Error('Keine passenden Jobs ohne Anschreiben gefunden');
        return api('/api/anschreiben', { method: 'POST', body: { jobIds: ids } });
      },
    },
    {
      kind: 'aendern',
      spec: tool('gmail_sync', 'Gleicht Gmail ab: gesendete Bewerbungen, Antworten und ihre Art (Absage, Zusage, …).'),
      describe: () => 'Gmail-Sync starten (liest Gmail, trägt Daten an den Jobs nach)',
      run: () => api('/api/gmail-sync', { method: 'POST' }),
    },
    {
      kind: 'aendern',
      spec: tool('set_job', 'Ändert Urteil oder Status eines Jobs.', {
        id: str('Job-ID'),
        urteil: str('neues Urteil', ['matched', 'offstack', 'brutal']),
        status: str('neuer Status', ['triaged', 'freigegeben', 'gesendet', 'geloescht']),
      }, ['id']),
      describe: async args => {
        const job = await api(`/api/jobs/${args.id}`).catch(() => null) as JobWithBrief | null;
        const name = job ? `„${job.title}“ (${job.company})` : `Job ${args.id}`;
        return `${name}: ${[args.urteil && `Urteil → ${args.urteil}`, args.status && `Status → ${args.status}`].filter(Boolean).join(', ')}`;
      },
      run: async args => {
        if (typeof args.id !== 'string' || !/^[a-f0-9]+$/.test(args.id)) throw new Error('id fehlt oder ist ungültig');
        const patch: Record<string, unknown> = {};
        if (args.urteil) patch.fit = args.urteil;
        if (args.status) patch.status = args.status;
        if (Object.keys(patch).length === 0) throw new Error('Weder Urteil noch Status angegeben');
        return kurz(await api(`/api/jobs/${args.id}`, { method: 'POST', body: patch }) as JobWithBrief);
      },
    },
    {
      kind: 'aendern',
      spec: tool('make_pdf', 'Erstellt aus dem vorhandenen Anschreiben eines Jobs ein PDF (Briefvorlage klassisch, A4).', { id: str('Job-ID') }, ['id']),
      describe: async args => {
        const job = await api(`/api/jobs/${args.id}`).catch(() => null) as JobWithBrief | null;
        return `PDF vom Anschreiben erstellen: ${job ? `„${job.title}“ (${job.company})` : `Job ${args.id}`}`;
      },
      run: async args => {
        if (typeof args.id !== 'string' || !/^[a-f0-9]+$/.test(args.id)) throw new Error('id fehlt oder ist ungültig');
        return api(`/api/jobs/${args.id}/pdf`, { method: 'POST' });
      },
    },
    {
      kind: 'aendern',
      spec: tool('change_search', 'Ändert Suchbegriffe eines Portals oder schaltet es ein/aus.', {
        portal: str('Portal, z. B. karriere.at'),
        hinzufuegen: { type: 'array', items: str('neuer Suchbegriff') },
        entfernen: { type: 'array', items: str('zu entfernender Suchbegriff') },
        aktiv: { type: 'boolean', description: 'Portal ein- oder ausschalten' },
      }, ['portal']),
      describe: args => [
        `Suche ${args.portal}:`,
        ...liste(args.hinzufuegen).map(b => `+ „${b}“`),
        ...liste(args.entfernen).map(b => `− „${b}“`),
        ...(typeof args.aktiv === 'boolean' ? [args.aktiv ? 'einschalten' : 'ausschalten'] : []),
      ].join(' '),
      run: async args => {
        const cfg = await sources();
        const portal = cfg[String(args.portal)];
        if (!portal) throw new Error(`Unbekanntes Portal "${args.portal}". Vorhanden: ${Object.keys(cfg).join(', ')}`);
        if (liste(args.hinzufuegen).length && portal.queries.every(q => q.keyword === undefined)) throw new Error(`${args.portal} sucht ohne Suchbegriffe`);
        const weg = new Set(liste(args.entfernen).map(b => b.toLowerCase()));
        const queries = portal.queries.filter(q => !q.keyword || !weg.has(q.keyword.toLowerCase()));
        for (const b of liste(args.hinzufuegen)) queries.push(neueQuery(portal.queries[0], b));
        const neu = { ...cfg, [String(args.portal)]: { enabled: typeof args.aktiv === 'boolean' ? args.aktiv : portal.enabled, queries } };
        await api('/api/config/sources', { method: 'PUT', body: neu });
        return { portal: args.portal, suchbegriffe: queries.map(q => q.keyword ?? q.params), rueckgaengig: 'undo_config mit name "sources"' };
      },
    },
    {
      kind: 'aendern',
      spec: tool('change_location', 'Fügt Orte zum Umkreis hinzu oder entfernt sie.', {
        hinzufuegen: { type: 'array', items: str('Ort') },
        entfernen: { type: 'array', items: str('Ort') },
      }),
      describe: args => ['Umkreis:', ...liste(args.hinzufuegen).map(o => `+ ${o}`), ...liste(args.entfernen).map(o => `− ${o}`)].join(' '),
      run: async args => {
        const cfg = await location();
        const weg = new Set(liste(args.entfernen).map(o => o.toLowerCase()));
        const cities = [...cfg.cities.filter(c => !weg.has(c.toLowerCase())), ...liste(args.hinzufuegen).filter(o => !cfg.cities.includes(o))];
        await api('/api/config/location', { method: 'PUT', body: { ...cfg, cities } });
        return { orte: cities, rueckgaengig: 'undo_config mit name "location"' };
      },
    },
    {
      kind: 'aendern',
      spec: tool('merke', 'Schreibt eine dauerhafte Notiz ins Info-Sheet (Abschnitt Gelernt): Vorlieben, Abläufe, Begriffe. Ein kurzer Satz, nichts Einmaliges.', { zeile: str('die Notiz, ein Satz') }, ['zeile']),
      describe: args => `Ins Info-Sheet schreiben: „${String(args.zeile ?? '').trim()}“`,
      run: async args => ({ gemerkt: merkeZeile(String(args.zeile ?? ''), new Date(), wissenDir) }),
    },
    {
      kind: 'aendern',
      spec: tool('vergiss', 'Löscht eine Notiz aus dem Abschnitt Gelernt des Info-Sheets.', { suche: str('ein eindeutiges Stück der Notiz') }, ['suche']),
      describe: args => {
        try { return `Aus dem Info-Sheet löschen: „${findeGelernt(String(args.suche ?? ''), wissenDir).replace(/^- /, '')}“`; } catch (err) { return `Aus dem Info-Sheet löschen: ${err instanceof Error ? err.message : String(err)}`; }
      },
      run: async args => ({ geloescht: vergissZeile(String(args.suche ?? ''), wissenDir) }),
    },
    {
      kind: 'aendern',
      spec: tool('undo_config', 'Holt die letzte Fassung von Suche (sources) oder Umkreis (location) zurück.', { name: str('welche Einstellung', ['sources', 'location']) }, ['name']),
      describe: args => `Letzte Änderung an ${args.name === 'location' ? 'Umkreis' : 'Suche'} rückgängig machen`,
      run: args => api(`/api/config/${args.name === 'location' ? 'location' : 'sources'}/restore`, { method: 'POST' }),
    },
  ];
}

export function createChatTools(api: Api, deps: ReadDeps & { wissenDir?: string } = {}): ChatTool[] {
  return [...createReadTools(api, deps), ...createWriteTools(api, deps.wissenDir)];
}
