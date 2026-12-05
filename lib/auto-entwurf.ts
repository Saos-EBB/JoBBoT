import { nachStapel } from './bereich-wahl.ts';
import type { Bereich, Job } from '../scrapers/interface.ts';
import type { BereichClassifier } from './bereich-jev.ts';
import type { Storage } from '../storage/json-store.ts';
import { adresseZurFirma, cleanAddress, firmenWissen, type DomainVerdict } from './mail-check.ts';
import { extractFromDescription } from './find-email.ts';
import { remotePasst } from './remote.ts';

// Auto-Lauf (Kevin), ein Knopf mit Anzahl X ("x" = alle):
// - draftAlleX: ohne Scrape und Filter — aus den vorhandenen passenden IT- und Büro-Jobs
//   die neuesten X mit Mailadresse → Anschreiben → Entwurf. X gilt für beide zusammen.
// - Mit `vorlauf` (lokales fullSendX, local/): erst scrapen → nur weiter, wenn es Neues
//   gibt → alle Jobs neu per Regex filtern → dann dieselbe Auswahl.
// IT oder Büro entscheidet JEV pro Kandidat (lib/bereich-jev.ts), einmal je Job —
// das Urteil bleibt als job.bereich gespeichert.
// Für jeden fertigen Brief entsteht sofort ein Gmail-Entwurf (nicht erst nach dem
// ganzen Stapel); verschickt wird nur, wenn `entwurf` das tut (weg 'senden').
//
// Welche Jobs drankommen, bestimmt die Auswahl `mail` (Punkte über den Knöpfen):
//   mit  — nur Jobs mit brauchbarer Adresse
//   ohne — nur Jobs ohne brauchbare Adresse: nur der Brief, kein Entwurf
//   egal — alle; Entwurf nur, wo eine Adresse da ist
// Der Lauf sucht selbst nicht auf firmenabc — das macht der Knopf mailSucheX. Ohne
// Browser übernimmt er aber Adressen aus der Beschreibung und von anderen Stellen der
// Firma.
//
// Remote-Pipeline (bereich 'remote', npm run remote): nur Jobs
// von Remote-Portalen (job.remote), die mit voller Beschreibung noch durch lib/remote.ts
// kommen (LinkedIn liefert die Beschreibung erst nach dem Scrape-Gate), und die JEV als
// IT einstuft. Die übrigen Pipelines lassen Remote-Jobs aus.
//
// Mit `mitRemote` (nur bei 'alle', lokales fullSend) nimmt derselbe Lauf auch die
// Remote-Jobs mit: JEV stuft erst alle Kandidaten ein (Standort zuerst, dann Remote),
// danach laufen die Briefe als Stapel IT → Büro → Remote. So wechselt das Modell nur
// einmal (JEV → Schreiber) und der Prompt nur zweimal.

export const AUTO_MAX_ENTWUERFE = 10;
export type MailWahl = 'mit' | 'ohne' | 'egal';

export type AutoPhase = 'scrape' | 'filter' | 'bereich' | 'mail' | 'anschreiben' | 'entwurf';

export interface AutoEntwurfOutcome {
  neu: number;
  kandidaten: number;
  mitMail: number;
  generiert: number;
  entwuerfe: number;
  fehler: string[];
}

export interface AutoEntwurfOptions {
  storage: Storage;
  // Scrape (liefert die Zahl neu gespeicherter Jobs) + Filter. Ohne: draftAlleX,
  // es geht direkt mit den vorhandenen Kandidaten los.
  // Beide Teile einzeln weglassbar (CLI-Schalter -!scrape/-!filter, lib/cli-lauf.ts).
  vorlauf?: { scrape?: () => Promise<number>; filter?: () => Promise<void> };
  // Wie viele Briefe höchstens; Infinity = alle Kandidaten mit Adresse.
  anzahl?: number;
  // Nur Kandidaten dieses Berufsfelds ('alle' = IT und Büro, nie 'anderes' oder ohne
  // Urteil; 'remote' = Remote-Jobs, die JEV als IT einstuft). Noch nicht eingestufte
  // fragt `klassifiziere` (JEV) — vor der Adresssuche, die ist teurer. Ohne `bereich`:
  // jedes Feld, auch Remote (Tests).
  bereich?: Exclude<Bereich, 'anderes'> | 'alle' | 'remote';
  // Nur mit bereich 'alle': Remote-Jobs (wie bei 'remote') kommen nach den Standort-Jobs
  // dazu, X gilt für alle zusammen.
  mitRemote?: boolean;
  // Zweite Remote-Prüfung mit voller Beschreibung (Default lib/remote.ts remotePasst).
  remoteGate?: (job: Job) => boolean;
  // Mit vorlauf: auch weitermachen, wenn der Scrape nichts Neues fand — für die
  // Remote-Pipeline, deren Jobs auch aus npm run scrape:remote stammen können und dann
  // noch ungefiltert dastehen.
  auchOhneNeue?: boolean;
  klassifiziere?: BereichClassifier;
  // Welche Jobs nach Adresse genommen werden, ohne Angabe 'mit'.
  mail?: MailWahl;
  // Prüft eine hier übernommene Adresse (lib/mail-check.ts pruefeDomain). Weggelassen
  // (Tests) → ungeprüft übernommen.
  pruefe?: (email: string) => Promise<DomainVerdict>;
  // Erzeugt Briefe für genau diese Jobs und meldet jeden fertigen sofort über
  // `fertig` — sein Entwurf entsteht dann, während schon der nächste Brief läuft.
  // Bekommt das Stopp-Signal durch, damit ein Stopp mitten im Brief greift.
  anschreiben: (jobs: Job[], signal: AbortSignal | undefined, fertig: (jobId: string) => void) => Promise<void>;
  entwurf: (job: Job) => Promise<void>;
  // Nur für die Statustexte: legt `entwurf` Entwürfe an oder verschickt es direkt.
  weg?: 'entwurf' | 'senden';
  onPhase?: (phase: AutoPhase, detail: string) => void;
  // Stopp-Knopf. Geprüft zwischen den Schritten, vor jedem Kandidaten und jedem
  // Entwurf; ein laufender Scrape wird nicht unterbrochen (der Scrape-Runner kennt
  // kein Signal), der Stopp greift danach. Fertige Briefe bleiben gespeichert.
  signal?: AbortSignal;
}

// Neueste zuerst: Datum des Inserats, ohne Angabe der Scrape-Zeitpunkt.
const datum = (j: Job) => Date.parse(j.postedAt ?? j.scrapedAt) || 0;


export async function runAutoEntwurf(o: AutoEntwurfOptions): Promise<AutoEntwurfOutcome> {
  const out: AutoEntwurfOutcome = { neu: 0, kandidaten: 0, mitMail: 0, generiert: 0, entwuerfe: 0, fehler: [] };

  const stopp = () => o.signal?.aborted === true;
  const anzahl = o.anzahl ?? AUTO_MAX_ENTWUERFE;
  const wahl = o.mail ?? 'mit';
  if (o.vorlauf?.scrape) {
    o.onPhase?.('scrape', 'Portale werden gescrapt');
    out.neu = await o.vorlauf.scrape();
    if ((out.neu === 0 && !o.auchOhneNeue) || stopp()) return out;
  }
  if (o.vorlauf?.filter) {
    // Die Meldung schreibt vorlauf.filter selbst: erst dort steht fest, ob überhaupt
    // gefiltert wird (lib/auto-lauf.ts überspringt, was keine 24 h alt ist).
    await o.vorlauf.filter();
    if (stopp()) return out;
  }

  const remoteGate = o.remoteGate ?? remotePasst;
  const mitRemote = o.bereich === 'alle' && !!o.mitRemote;
  const kandidaten = (await o.storage.list({ status: 'triaged' }))
    .filter(j => j.fit === 'matched' || j.fit === 'offstack')
    .filter(j => (j.remote
      ? o.bereich === 'remote' || mitRemote ? remoteGate(j) : !o.bereich
      : o.bereich !== 'remote'))
    // Standort vor Remote (X füllt sich erst mit IT/Büro), je neueste zuerst.
    .sort((a, b) => Number(!!a.remote) - Number(!!b.remote) || datum(b) - datum(a));
  out.kandidaten = kandidaten.length;

  const auswahl: Job[] = [];
  const ziel = Number.isFinite(anzahl) ? String(anzahl) : 'alle';
  const firmen = await firmenWissen(o.storage);
  for (let job of kandidaten) {
    if (auswahl.length >= anzahl || stopp()) break;
    // Mail-Check (lib/mail-check.ts): an eine tote Adresse geht kein Entwurf.
    // Remote-Jobs: nur die eigene Adresse aus der Beschreibung, deren Domain zur Firma
    // passt — nie die einer gleichnamigen Firma (lib/mail-check.ts adresseZurFirma).
    const ausText = extractFromDescription(job.description);
    const bekannt = job.email || (job.remote
      ? (ausText && adresseZurFirma(cleanAddress(ausText), job.company) ? ausText : null)
      : ausText || firmen.get(job.company));
    let email = job.mailCheck === 'tot' || !bekannt ? null : cleanAddress(bekannt);
    // Vor JEV aussortieren, das ist teurer.
    if (wahl === 'mit' && !email) continue;
    if (wahl === 'ohne' && email) continue;
    if (o.bereich) {
      let bereich = job.bereich;
      if (!bereich && o.klassifiziere) {
        o.onPhase?.('bereich', `JEV: IT oder Büro? ${job.company} (${auswahl.length}/${ziel} gefunden)`);
        bereich = (await o.klassifiziere(job)) ?? undefined;
        // Kein Urteil → nicht speichern, nächster Lauf fragt neu.
        if (bereich) {
          await o.storage.update(job.id, { bereich });
          // Auch am Objekt: der Anschreiben-Lauf wählt danach den Prompt.
          job = { ...job, bereich };
        }
        if (stopp()) break;
      }
      const passt = job.remote ? bereich === 'it'
        : o.bereich === 'alle' ? bereich === 'it' || bereich === 'buero'
        : bereich === o.bereich;
      if (!passt) continue;
    }
    if (email && !job.email) {
      const mailCheck = o.pruefe ? await o.pruefe(email) : undefined;
      const mailQuelle = ausText ? 'beschreibung' as const : 'firma' as const;
      await o.storage.update(job.id, { email, mailCheck, mailQuelle });
      job = { ...job, email, mailCheck, mailQuelle };
      if (mailCheck === 'tot') email = null;
      if (!email && wahl === 'mit') continue;
    }
    if (email) out.mitMail++;
    auswahl.push(job);
  }
  if (auswahl.length === 0 || stopp()) return out;
  // Briefe als Stapel IT → Remote → Büro (lib/bereich-wahl.ts nachStapel).
  if (o.bereich) auswahl.splice(0, auswahl.length, ...nachStapel(auswahl));

  o.onPhase?.('anschreiben', `${auswahl.length} Anschreiben werden erzeugt`);
  // Entwürfe nacheinander (eine Kette), parallel zu den Briefen: Gmail und LLM
  // kommen sich nicht in die Quere, zwei IMAP-Uploads gleichzeitig aber schon.
  let kette = Promise.resolve();
  const entwirf = async (id: string) => {
    if (stopp()) return;
    const job = await o.storage.get(id);
    if (job?.status !== 'generated') return;
    // Ohne brauchbare Adresse bleibt es beim Brief.
    if (!job.email || job.mailCheck === 'tot') return;
    try {
      await o.entwurf(job);
      out.entwuerfe++;
    } catch (err) {
      // Ein gescheiterter Entwurf (z. B. IMAP kurz weg) soll die übrigen nicht kosten.
      out.fehler.push(`${job.company}: ${err instanceof Error ? err.message : String(err)}`);
    }
  };
  try {
    await o.anschreiben(auswahl, o.signal, id => {
      out.generiert++;
      kette = kette.then(() => entwirf(id));
    });
    o.onPhase?.('entwurf', o.weg === 'senden'
      ? `Letzte Mails werden gesendet (${out.entwuerfe}/${out.generiert} raus)`
      : `Letzte Gmail-Entwürfe (${out.entwuerfe}/${out.generiert} angelegt)`);
  } finally {
    // Auch wenn der Brief-Lauf wirft: angefangene Entwürfe noch zu Ende bringen.
    await kette;
  }
  return out;
}
