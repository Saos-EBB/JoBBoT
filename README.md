# JoBBoT

<img src="docs/images/tschobbo.jpeg" alt="TschoBBo, das JoBBoT-Maskottchen" width="480">

*[English](README.en.md)*

Lokaler Job-Scraper mit LLM-Anschreiben-Generator. Läuft komplett offline/lokal
(llama.cpp), keine Cloud-Abhängigkeit. Pipeline: **Scrape → Filter → Anschreiben
→ Review → Gmail-Entwurf/Versand**. Per Knopf läuft die ganze Kette bis zum
Gmail-Entwurf auch automatisch (Auto-Entwurf, siehe unten); abgeschickt wird
immer von dir.

Das ist **TschoBBo**, das Maskottchen von JoBBoT. Die vielen Arme sind Absicht:
er ist es, der im Hintergrund gleichzeitig Inserate greift, sie filtert, das
Anschreiben tippt und die Bewerbung in den Ordner einsortiert — die Pipeline
soll sich weniger nach totem Skript-Output anfühlen und mehr danach, dass da
jemand für dich arbeitet.

## Setup

```bash
npm install
npx playwright install chromium   # nur für AMS/DevJobs.at (Browser-Scraper)
# llama.cpp (llama-server) + Modelle (Gemma, für JEV Nimble): siehe howToUse.md, Abschnitt 3
cp config/profile.example.json config/profile.json   # eigene Daten eintragen
```

`config/profile.json` ist gitignored — dort stehen Name, Ausbildung, Skills,
Projekte und Links, die in jedes generierte Anschreiben einfließen.

## Konfiguration (`config/`)

| Datei | Zweck |
|---|---|
| `profile.json` | Bewerberprofil für die Anschreiben-Generierung (aus `profile.example.json` kopieren) |
| `sources.json` | Welche Portale aktiv sind (karriere.at, devjobs.at, LinkedIn, AMS, jobs.at) + Suchqueries pro Portal — **auch über die UI editierbar**, siehe [Einstellungsseite „Suche"](#einstellungsseite-suche) |
| `location.json` | Whitelist an Städten/Regionen (Oberösterreich) + Remote-Keywords — **auch über die UI editierbar** |
| `experience-rules.json` | Keyword-/Phrasenlisten für den Regex-Filter (Erfahrungsjahre, Junior-Signale, Ausschluss-/Negationswörter) |
| `settings.json` | `filterMode` (`regex` oder `nimble`), `nimble.supportJobs`/`nimble.wantedJobs`, `inference.maxModelle` (wie viele Modelle zugleich im RAM, Default 1) |

### Config anpassen

`sources.json` und `location.json` lassen sich seit v0.5 über die
Einstellungsseite **Suche** im Browser ändern — ohne Editor, ohne
JSON-Kenntnisse, auch auf dem Handy. Die drei übrigen Dateien werden weiterhin
von Hand bearbeitet.

Alle Config-Dateien werden bei jeder Nutzung frisch gelesen (`loadSources()`,
`loadLocationConfig()` in `lib/scrape-setup.ts`) — ein Server-Neustart ist nach
einer Änderung nicht nötig.

- **`sources.json`**: Portale ein-/ausschalten und Suchqueries pro Portal
  ändern, wenn zu wenig/zu viele Treffer reinkommen.
- **`location.json`**: Städte/Regionen zur Whitelist hinzufügen, Remote-
  Keywords ergänzen, wenn passende Jobs rausgefiltert werden.
- **`experience-rules.json`**: Keyword-Listen (Erfahrungsjahre, Junior-
  Signale, Ausschlusswörter) nachschärfen, wenn `data/filter-log.md` zeigt,
  dass der Regex-Filter falsch klassifiziert (zu streng → raus, zu lasch →
  unsicher).
- **`settings.json`**: `filterMode` auf `nimble` stellen, um statt Regex den
  JEV-Filter zu nutzen (lokales Modell Bespoke Nimble 9B, Preset aus
  `JOBBOT_LLAMACPP_NIMBLE_MODEL`). Welche Stellen gewollt sind, steht in
  `nimble.supportJobs` (nie wegen Erfahrung aussortiert) und `nimble.wantedJobs`.

## Modellwahl

Läuft auf **llama.cpp** (`llama-server` im Router-Modus, Presets in
`config/llama-models.ini`). Verglichen mit demselben Prompt auf denselben drei
Testjobs:

| Modell | Ergebnis |
|---|---|
| `gemma4-26b-cpu` (Gemma 4 26B MoE, QAT Q4_0, CPU) | ~9,5 tok/s konstant, 3 Briefe in ~170 s, keine Retries, benennt fehlende Skills ehrlich — **aktuelle Wahl** fürs Anschreiben |
| `gemma4-26b` (dasselbe auf der Vega-iGPU per Vulkan) | gesamt nicht schneller, Einbrüche auf 4 tok/s, belegt ~14 GB RAM als GTT |
| `mistral-small3.2` (24B dense, Q4_K_M) | ~2 tok/s, 3 Briefe in 610–770 s, mehr Floskeln, Grammatikfehler, eine erfundene Behauptung |

Früher lief alles über Ollama; dort waren `qwen2.5:7b`, `qwen3.5:9b`
(halluzinierte Skills), `qwen3:30b` (Timeouts) und `gemma3:12b` (RAM wuchs ohne
Plateau) gegen `mistral-small3.2` durchgefallen.

### Ein Modell im RAM

Gemma und JEV zusammen im RAM bringen den Rechner zum Absturz. Darum gilt ein
harter Schalter (`lib/llm/exklusiv.ts`): höchstens `inference.maxModelle`
(`config/settings.json`, Default 1) Modelle sind zugleich geladen. Will ein Lauf
ein anderes Modell, wartet er, bis das aktuelle frei ist, entlädt es und beendet
den Prozess hart, falls das Entladen hängt; geht beides nicht, bricht die Anfrage
ab, statt ein Modell zu viel zu laden. `scripts/llama-server.sh` gibt denselben
Wert als `--models-max` an llama-server (wirkt erst nach dessen Neustart).

Bevor etwas ein schlafendes Modell weckt oder llama-server startet (Tschobbo,
Anschreiben, JEV-Filter, rote Knöpfe, Gmail-Sync), fragt die UI nach und zeigt,
wie viel RAM das Modell belegt und wie viel frei ist (`GET /api/llm/ram`). Lehnst
du beim Gmail-Sync ab, läuft er ohne JEV. CLI-Skripte fragen im Terminal `[j/N]`.

## Performance

Getestet auf einem Lenovo T14 (AMD Ryzen 7 PRO 5850U, 8 Kerne, 30 GB RAM) mit
`gemma4-26b-cpu`: ein Anschreiben dauert ~45–80 s mit kaltem Modell, ~20–30 s
wenn das Modell schon geladen ist — abhängig davon, wie gut Job und Profil
zusammenpassen (Testfälle `clean`/`offstack`/`brutal` — clean = guter fachlicher Fit,
offstack = Tech-Stack weicht ab, brutal = großer fachlicher Mismatch, mehr Text zu
Lücken/Ehrlichkeit nötig).

## Commands

```bash
npm run check   # llama-server erreichbar + Presets vorhanden?
npm run smoke    # Storage end-to-end testen (JsonStore-Lifecycle)
npm run dev      # Health-Summary + aktuelle Job-Anzahl in storage
npm run typecheck
```

### Pipeline

```bash
npm run scrape                       # alle aktivierten Quellen aus sources.json
npm run scrape:karriere              # einzelne Quelle: karriere | devjobs | linkedin | ams | jobs
npm run scrape -- --source=karriere  # äquivalent, direkt per Flag
npm run scrape:remote                # nur die Remote-Portale (siehe Remote-Pipeline)
npm run remote -10                   # Remote-Pipeline bis zum Gmail-Entwurf (-x = alle)

npm run filter                    # alle 'new' Jobs filtern (Modus aus settings.json)
npm run filter:regex              # Regex-Strategie erzwingen (offline, kein LLM nötig)
npm run filter -- --source=nimble # Modus direkt per Flag erzwingen (nimble | regex)
npm run filter:all                # ALLE Jobs neu triagen, nicht nur 'new' (--scope=all)
npm run filter -- --scope=all     # äquivalent, direkt per Flag (new | all, Default new)
npm run filter -- --bereich=remote # nur ein Bereich: it | buero | remote | alle (Default alle)

npm run duplicates   # Report: Jobs, die nach Normalisierung (Kleinschreibung, Gender-
                      # marker, Rechtsform) auf dieselbe ID zusammenfallen. Löscht nichts.

npm run anschreiben                       # Anschreiben für alle triaged Jobs (fit != brutal) generieren
npm run anschreiben -- --data=save        # nur data/jobs/matched/   (fit "matched")
npm run anschreiben -- --data=unsave      # nur data/jobs/offstack/  (fit "offstack")
npm run anschreiben -- --limit=5          # nur die ersten N Jobs der Auswahl
npm run anschreiben -- --bereich=it       # nur ein Bereich: it | buero | remote | alle (Default alle)
npm run anschreiben -- --source=<modell>  # Modell (Preset-Name) für diesen Lauf überschreiben

npm run ui                  # Job-Browser + Gmail-Anbindung, http://localhost:3000
npm run ui -- --port=3001   # anderen Port erzwingen (sonst UI_PORT-Env oder 3000)
```

Flags stehen hinter `--` (npm-Konvention, sonst parst npm sie selbst) und
lassen sich kombinieren, z. B. `npm run anschreiben -- --data=save --limit=3`.

`npm run scrape` schreibt neue Jobs nach `data/jobs/`. `npm run filter` setzt
Status `triaged` + `fit` (siehe Lifecycle unten) und schreibt einen Report nach
`data/filter-log.md`; mit `--scope=all` werden dabei alle vorhandenen Jobs neu
triagiert statt nur die mit Status `new` — nützlich nach einer Änderung an den
Filterregeln, damit die Datenbank nicht auf alten Urteilen sitzen bleibt.
Ein Re-Triage fällt nur das **Urteil** (`fit`) neu; den Status setzt es
ausschließlich für Jobs, die noch in der Triage stecken (`new`/`triaged`) —
ein Job mit fertigem Anschreiben oder eine versendete Bewerbung bleibt, wo
sie ist.
`npm run duplicates` findet Jobs, deren Titel+Firma nach Normalisierung
(Kleinschreibung, Gendermarker wie `(m/w/d)`, Rechtsformen wie `GmbH`) auf
dieselbe ID zusammenfallen — reiner Report, keine automatische Löschung.
`npm run anschreiben` legt fertige Briefe unter
`data/anschreiben/titel_firma_id8.md` ab, versucht dabei zusätzlich
eine Bewerbungs-E-Mail-Adresse zu finden (Regex im Inserat, sonst Fallback
über firmenabc.at) und protokolliert jeden Lauf (Modell, `--data`-Filter,
Anzahl, gefundene E-Mails) in `data/anschreiben/AnschreibenLog.md`.

Der Dateiname trägt bewusst **kein Datum** — und gesucht wird ohnehin nur über
das `id8`-Präfix, siehe [Storage](#storage).

### Gmail-Anbindung

`npm run ui` zeigt pro Job (sobald Status `freigegeben` ist) eine editierbare
E-Mail-Vorschau (An/Betreff/Text) mit der Aktion **Entwurf erstellen**
(landet als echter, editierbarer Entwurf in Gmail; abschicken tust du dort).
Das läuft über ein Gmail App-Passwort, nicht über OAuth:

1. 2-Step-Verification im Google-Konto aktivieren (falls noch nicht an).
2. App-Passwort erzeugen: `myaccount.google.com/apppasswords` (im normalen
   Security-Menü nicht mehr verlinkt — Google hat den Link versteckt, direkt
   aufrufen oder über die Suche im Google-Konto finden).
3. `.env` anlegen (siehe `.env.example`, gitignored):
   ```
   GMAIL_USER=deine-adresse@gmail.com
   GMAIL_APP_PASSWORD=das-16-stellige-app-passwort
   ```
4. `npm run ui` — lädt `.env` automatisch (`--env-file-if-exists`, braucht
   Node ≥22).

Fehlt `.env`, läuft die UI trotzdem — nur Entwurf/Senden schlagen mit einer
klaren Fehlermeldung fehl statt die Seite zu blockieren.

## UI & Server

`npm run ui` startet `scripts/ui-server.ts` — ein reiner `node:http`-Server
(kein Framework), der zwei Dinge gleichzeitig macht:

- **Statisches Frontend**: `ui/app.tsx` (React) wird per `npm run build:ui`
  (esbuild) zu `ui/dist/app.js` gebaut und unter `/app.js` ausgeliefert. Nach
  jeder Änderung an `ui/app.tsx` muss neu gebaut werden — kein Hot-Reload.
- **JSON-API**, die das SPA per `fetch` anspricht: `/api/jobs`,
  `/api/jobs/:id` (Status/Fit ändern), `/api/jobs/:id/brief` (Anschreiben
  bearbeiten), `/api/jobs/:id/draft` bzw. `/api/jobs/:id/send` (Gmail),
  `/api/attachment` (Lebenslauf-Upload), `/api/duplicates` (Duplikat-Report,
  GET, synchron), `/api/duplicates/merge` (Duplikat-Gruppe zusammenführen),
  `/api/calendar` (Kalender-Ereignisse, GET, synchron), `/api/mail/replies/fetch`
  (Gmail-Inbox nach Antworten durchsuchen), `/api/gmail-sync` (rückwirkend
  `sentAt`/`replyReceivedAt` nachtragen, read-only gegenüber Gmail),
  `/api/jobs/:id/followup` (Nachfass als Entwurf oder Versand),
  `/api/config/schema` (Suchfelder je Portal), `/api/config/sources` und
  `/api/config/location` (GET/PUT) samt `/api/config/:name/restore` sowie
  `/api/scrape/*`, `/api/filter/*`, `/api/anschreiben/*` und `/api/auto`,
  `/api/auto/status`, `/api/auto/stop` (siehe unten). Dazu eine eigene
  HTML-Seite `/nachweis` (Bewerbungsnachweis zum Drucken, siehe unten).

Die Oberfläche hat drei Breitenbänder:

- **unter 1024px** wird die Seitenleiste zu einer Schublade (Burger in einer
  Kopfzeile, Overlay, Esc). Der Startordner ist dort der erste nicht-leere,
  sonst der Scraper — sonst landet man auf einem leeren Ordner ohne Weg heraus.

Der zuletzt gewählte Ordner wird in `localStorage` gemerkt und überlebt einen
Reload. Vorher startete jedes F5 hart auf „Mit Mail → Entwürfe"; wer in „Ohne
Mail → Entwürfe" stand, landete danach im gleichnamigen, aber leeren
Nachbarordner — es sah aus, als wären die Entwürfe verschwunden.
- **1024–2000px**: drei Spalten, stetig über `clamp()` statt in Stufen.
- **ab 2000px** stehen Anschreiben und Inserat nebeneinander statt in Tabs.

### Scrape/Filter aus der UI

Die Sidebar hat eine eigene „Pipeline"-Gruppe mit den Einträgen **Scrape**,
**Filter**, **Duplikate**, **Anschreiben** und **Nachfassen**, die die jeweiligen
`npm run <x>`-Skripte aus dem Browser statt vom Terminal aus anstoßen.
Scrape/Filter/Anschreiben laufen nach demselben Muster:

1. `POST /api/scrape` (Quellenauswahl) bzw. `POST /api/filter`
   (`regex`-/`nimble`-Modus + `new`-/`all`-Scope, siehe oben) startet den Lauf
   **im Hintergrund** im Server-Prozess und antwortet sofort mit einer
   `runId` — kein Warten auf eine lange HTTP-Response.
2. Das SPA pollt `GET /api/scrape/status` bzw. `/api/filter/status` alle
   ~1,5s, unabhängig davon, welche Ansicht gerade offen ist — deshalb bleibt
   der Fortschrittsbalken unter dem Sidebar-Eintrag sichtbar, auch wenn man
   zwischendurch in die Job-Liste wechselt.
3. Läuft bereits ein Lauf desselben Typs, antwortet ein zweiter `POST` mit
   `409` statt einen zweiten Lauf zu starten. Dasselbe, solange ein
   Auto-Entwurf läuft (und umgekehrt) — dann mit `reason: 'blocked'` und dem
   blockierenden Lauf (`scripts/routes/pipeline-lock.ts`); die betroffenen
   Knöpfe sind ausgegraut.
4. Nach Abschluss zeigt die UI einen Toast mit der Kurzbilanz (z. B. „14
   neu, 6 dedup") und lädt die Job-Liste automatisch neu. Zusätzlich feuert der
   **Server** eine **Desktop-Benachrichtigung** („JoBBoT — Scrape fertig") über
   `notify-send` (`lib/desktop-notify.ts`) — die erscheint aufs Betriebssystem,
   **egal ob der Browser-Tab im Vordergrund, im Hintergrund oder ganz geschlossen
   ist**, weil der Lauf ohnehin im Server-Prozess weiterläuft. Best-effort: auf
   Nicht-Linux oder ohne installiertes `notify-send` passiert einfach nichts.

**Bereich** (Filter und Anschreiben): neben Regex/JEV bzw. den Fit-Häkchen
wählt ein Umschalter `IT | Büro | Remote | Alle` (`lib/bereich-wahl.ts`).
Remote heißt `job.remote`; IT/Büro steht in `job.bereich`. Noch nicht
eingestufte Stellen stuft JEV beim Start ein (die UI fragt vorher wegen RAM),
das Ergebnis wird gespeichert; ein Limit gilt erst nach dieser Auswahl.
Remote-Jobs, die die Remote-Prüfung (`config/remote.json`) mit voller
Beschreibung nicht bestehen, setzt der Filter auf `filtered_out`
(`rejectedBy: "Remote: …"`).

Beim **Anschreiben**-Lauf taucht jeder fertige Brief sofort in seinem Ordner
auf, nicht erst am Batch-Ende: das SSE-Grid meldet jedes fertige Item, die UI
lädt genau diesen Job einzeln nach (`GET /api/jobs/:id`). Weil eine Generierung
Minuten dauert, wäre „alles erst am Schluss" eine lange Stille. Unter dem Grid
steht eine Liste: der Brief, der gerade entsteht (mit mitlaufender Uhr), und
jeder fertige bzw. gescheiterte mit Dauer und Versuchen (`x/3`); Klick öffnet
den Job. Im **Filter**-Grid zeigt ein Hover über einen Punkt eine Karte mit
Stelle, Firma, Dienstort und Lohn.

Der Server hält den Lauf-Status nur im Prozessspeicher (kein
Neustart-Recovery) — für ein lokales Einzelnutzer-Tool ausreichend.

### Auto-Entwurf (draftAlleX)

Der rote Knopf **draftAlleX** in der „Pipeline"-Gruppe nimmt die Kette bis zum
Gmail-Entwurf ab (`lib/auto-entwurf.ts`, `POST /api/auto`): ohne Scrape und Filter
aus den vorhandenen passenden IT- und Büro-Jobs (Match/Offstack, nie brutal) die
**neuesten X** → Anschreiben → Gmail-Entwurf. X gilt für beide Bereiche zusammen.
**Gesendet wird nichts** — die Jobs landen im Postausgang, abschicken tust du in Gmail.

Drei Auswahlpunkte über den Pipeline-Knöpfen bestimmen, welche Jobs drankommen:

- **mit Mail** (Standard): nur Jobs mit brauchbarer Adresse.
- **ohne Mail**: nur Jobs ohne brauchbare Adresse — nur der Brief, kein Entwurf, kein Versand.
- **egal**: alle; Entwurf bzw. Versand nur dort, wo eine Adresse da ist.

Die Pipeline sucht selbst nicht auf firmenabc.at; sie übernimmt Adressen aus der
Beschreibung, von anderen Stellen derselben Firma und aus dem Mail-Check beim Scrape.

Büro-Stellen bekommen einen eigenen Anschreiben-Prompt (`SYSTEM_BUERO` in
`lib/anschreiben.ts`) und den `buero`-Block aus `config/profile.json`
(Berufsbezeichnung, Kenntnisse, Erfahrung, Links; Einträge mit `TODO` am Anfang
gehen nicht in den Prompt).

**Lehrstellen** (Titel mit Lehre/Lehrling) bekommen einen eigenen Prompt
(`SYSTEM_LEHRE`). Ist es eine Coding-Lehre (`codingKeywords` in
`config/experience-rules.json`), muss der Satz aus `profile.lehre.aqua`
sinngemäß im Brief stehen, sonst wird er neu geschrieben. Ohne `profile.lehre.aqua`
gibt es diesen Pflichtsatz nicht.

Der rote Knopf hat ein eigenes Anzahl-Feld (Default 10, **`x` = alle**); eine
ungültige Eingabe graut den Knopf aus. IT oder Büro entscheidet **JEV** pro
Kandidat (`lib/bereich-jev.ts`, ein Aufruf, Ergebnis als `job.bereich` =
`it | buero | anderes` gespeichert) — vor der Adresssuche, nur für noch nicht
eingestufte Jobs. `anderes` nimmt der Lauf nicht.

Jede Firma wird nur einmal gesucht: Bekanntes von anderen Stellen wird übernommen,
„nichts gefunden" bleibt als `keine` gespeichert. Nach 3 gescheiterten Suchen in
Folge setzt die Suche für den Rest des Laufs aus. Jeder fertige Brief mit Adresse
bekommt **sofort** seinen Gmail-Entwurf (gleicher Weg wie der „Entwurf"-Knopf im
Job, Status `postausgang`), während gemma schon den nächsten schreibt.

Schon beim Scrape bekommt jeder neue Job einen **Mail-Check** (`lib/mail-check.ts`):
Adresse aus der Beschreibung, sonst firmenabc.at, dazu eine DNS-Prüfung der
Domain, gespeichert als `job.mailCheck` (`ok | tot | unklar | keine`). Der
Auto-Lauf schickt nichts an `tot`, `keine` wird nicht erneut gesucht; änderst du die
Adresse von Hand, wird sie neu geprüft. Die Bewerbungsmail nennt Website
(`links.website`) und Projektseite (`links.projekte`) je in einer eigenen Zeile,
der Nachfass führt beide in der Signatur. Bekommt der Scrape ein HTTP 429
(LinkedIn), bricht die Detailphase sofort ab, statt die Sperre zu verlängern.

Unter dem Knopf steht die aktuelle Phase und ein **Stoppen**-Knopf
(`POST /api/auto/stop`): greift zwischen den Schritten, vor jedem Kandidaten
und jedem Entwurf und bricht einen laufenden Brief ab; ein laufender Scrape
wird nicht unterbrochen („Stoppt — nach dem Scrape…"). Fertige Briefe bleiben
gespeichert. Vor dem Start prüft der Lauf, ob die Gmail-Zugangsdaten da sind,
und fragt per Dialog nach.

**Duplikate** läuft nach einem anderen, einfacheren Muster: `GET
/api/duplicates` ist eine synchrone Leseoperation ohne Hintergrundlauf/Polling
— sie liefert die Duplikat-Gruppen direkt in der Response. Die UI ruft sie
beim Öffnen der Ansicht auf; ein „Neu prüfen"-Button stößt einen erneuten
Abruf an. Pro Gruppe (oder für alle auf einmal) lässt sich per
„Zusammenführen"-Button konsolidieren: Das neueste Inserat bleibt, übernimmt
aber das `scrapedAt` des ältesten Duplikats; die restlichen Dateien werden
gelöscht. Hat der behaltene Job noch kein Anschreiben, einer der entfernten
Zwillinge aber schon, wandert dessen Brief mit — sonst bliebe er als Datei
zurück, die kein Job mehr findet.

### Remote-Pipeline (npm run remote)

Eine eigene Pipeline für **100 % Remote-Stellen** in IT-Support, Entwicklung und
Datenbank, egal wo die Firma sitzt, solange die Stelle **von Österreich aus** geht.
`npm run remote -10` scrapt nur die
Remote-Portale, filtert neu (Regex), prüft jede Stelle mit voller Beschreibung noch
einmal, lässt JEV „IT?" entscheiden und schreibt Anschreiben mit Gmail-Entwurf.
**Gesendet wird nichts.** Die Standort-Pipeline (draftAlleX) lässt
Remote-Jobs aus, und der normale Scrape lässt die Remote-Portale aus.

**Portale** (`config/sources.json`, Adapter mit `remote: true`): RemoteOK, Remotive,
We Work Remotely (RSS), Jobicy (`geo=austria`), Himalayas (`country=AT`), Arbeitnow
(nur `remote: true`) und `linkedin-remote` (LinkedIn mit Filter `f_WT=2`, Suchgebiet
`Austria`). Alle außer LinkedIn sind öffentliche APIs ohne Browser.

**Remote-Prüfung** (`lib/remote.ts`, Regeln in `config/remote.json`), im Zweifel raus:

1. **Rolle:** Der Titel klingt nach Dev, Support oder DB. Senior, Staff, Lead,
   Manager, Architect, Customer Support und Vertrieb fallen raus.
2. **Region:** Durch kommt nur, wo weltweit, Europa, EU, EMEA, CET, DACH oder
   Österreich steht oder gar keine Einschränkung. „USA", „Remote - US", „Germany" und
   bloße Städte fallen raus.
3. **Text:** Raus, wenn die Beschreibung ein anderes Land verlangt („US only", „must
   reside in the UK", „Wohnsitz in Deutschland").
4. **100 % remote:** Raus bei hybrid, Präsenztagen, „teilweise Homeoffice" oder
   „on-site" im Titel.

**Sprache wie das Inserat** (`lib/sprache.ts`): Englische IT-Inserate bekommen einen
englischen Brief (`SYSTEM_EN` mit eigener Floskel-Prüfung), eine englische Mail
(„Application for X at Y") und ein englisches Anschreiben-PDF. Der Lebenslauf kommt
aus `config/lebenslauf.en.json`, das sind dieselben Fakten, übersetzt. Das gilt für
alle Pipelines, nicht nur für Remote. Büro- und Lehrstellen bleiben deutsch.
Gespeichert wird die Sprache als `job.sprache`, sobald der Brief steht.

**Adressen:** Remote-Jobs bekommen nie eine firmenabc-Adresse und nie die eines
anderen Jobs derselben Firma. Eine Adresse aus der Beschreibung zählt nur, wenn ihre
Domain den Firmennamen trägt (`adresseZurFirma` in `lib/mail-check.ts`). Postfächer
ohne Bewerbungsbezug (`privacy@`, `accommodations@`, `noreply@` …) überspringt
`extractFromDescription` überall. Remote-Inserate nennen selten eine Adresse (im
ersten Lauf 13 von 212). Die übrigen bekommen nur den Brief, den du über das
Formular-Panel einreichst.

### Mehrfachauswahl in der Job-Liste

Jede Zeile hat eine Checkbox, in jedem Ordner. Sobald etwas ausgewählt ist,
erscheint eine Leiste mit **Verschieben** (Jobs / Aussortiert / Gelöscht),
**Urteil** (Match / Offstack / Brutal), **Löschen** und **Anschreiben (n)**.

Zwei Feinheiten, die nicht offensichtlich sind:

- Die Zahl am Anschreiben-Knopf ist kleiner als die Auswahl, wenn darunter
  ungefilterte oder als brutal bewertete Jobs sind — der Lauf kann die nicht
  verarbeiten. Auswählbar bleiben sie trotzdem, weil sie fürs Löschen und
  Verschieben sehr wohl gemeint sind.
- „Verschieben → Jobs" nimmt ein brutales Urteil auf `offstack` mit. *Jobs* und
  *Aussortiert* sind beide `status: triaged` und unterscheiden sich **nur** im
  `fit` (siehe `lib/folders.ts`); ohne die Urteilsänderung fiele der Job sofort
  zurück, was aussähe wie „nichts passiert".

Gesendete Bewerbungen sind nicht auswählbar — sie sind überall sonst in der UI
schreibgeschützt, und eine Mehrfachaktion soll das nicht hintenrum aushebeln.

### Einstellungsseite „Suche"

Der Eintrag **Suche** (bei Anhang und CC) macht `sources.json` und
`location.json` im Browser editierbar. Zwei Abschnitte, weil es zwei
verschiedene Dinge sind, die beide „Ort" heißen könnten:

- **Suchgebiet** — geht an das Portal. Nur LinkedIn und AMS haben eins; die
  übrigen drei suchen österreichweit und werden erst hinterher gefiltert.
- **Umkreis** — `location.json`, wirkt **nach** dem Scrapen über `isInRange()`
  und gilt für alle fünf Quellen.

Die Form eines Portalblocks folgt der Feldzahl, nicht dem Portalnamen: ein Feld
wird zur Chip-Wolke, mehrere werden zu beschrifteten Zeilen. Woher die Seite das
weiß: jeder `ScraperAdapter` trägt seit v0.5 ein **`querySchema`** —
Pflichtfeld, ein Portal ohne Schema compiliert nicht. `GET /api/config/schema`
liefert es an den Browser.

Dasselbe Schema prüft an drei Stellen: im Formular beim Tippen, im Server vor
dem Schreiben und in den Adaptern beim Lesen. Alle drei rufen `checkQuery()`
aus `lib/query-schema.ts` auf — die Regeln gibt es genau einmal. Eine Anfrage
mit einem Tippfehler im Schlüssel (`keywords` statt `keyword`) wurde früher
kommentarlos übersprungen; jetzt meldet der Adapter sie, und die Seite bietet
„Reparieren" an, wenn die Absicht eindeutig ist.

Das aufklappbare Roh-JSON ist eine **Ansicht**, kein zweiter Editor —
schreibgeschützt mit Kopieren-Knopf, damit es keine zweite Wahrheit gibt.

Beim Speichern wandert die bisherige Fassung nach `<datei>.bak`, und
„Letzte Fassung zurückholen" holt sie zurück. Eine Stufe tief; alles Ältere
holt git, denn beide Dateien sind versioniert.

**Eine Warnung ist eingebaut**: „Österreich" als Region. `COUNTRY_ONLY`
(`lib/location-terms.ts`) wird in `isInRange()` **exakt** verglichen, eine
Region dagegen per Substring — „Österreich" dort einzutragen behielte also jeden
Job mit „…, Österreich" und hängt den Umkreisfilter praktisch aus. Die
naheliegendste Eingabe überhaupt, und die einzige, die still das ganze Verhalten
umdreht. Gewarnt, nicht verboten.

### Nachfassen

Der Eintrag **Nachfassen** listet Bewerbungen, die seit mindestens
`FOLLOW_UP_DAYS` (3, siehe `lib/followup.ts`) ohne Antwort sind — am längsten
Wartende oben, mit Fällig-Zähler an der Sidebar. Auswahl einzeln oder alle, dann
als Sammelaktion **Als Entwurf** (Gmail-Entwurf) oder **Senden**.

Die Uhr läuft ab dem **letzten Kontakt**, nicht ab `sentAt`: nach einem Nachfass
ist derselbe Job drei Tage später wieder fällig, und das wiederholt sich bis eine
Antwort kommt. Ein angelegter Entwurf zählt dabei als erledigt — sonst bekäme
derselbe Job beim nächsten Blick einen zweiten. Die Historie steht als
`followUps: [{ at, via }]` am Job, daher auch „2× nachgefasst" in der Zeile.

Der Betreff bleibt absichtlich der der Bewerbung (`Bewerbung als X bei Y`): so
landet der Nachfass im selben Gmail-Thread, und `lib/mail-match.ts`
rekonstruiert genau diesen Betreff, um eingehende Antworten einem Job zuzuordnen.
Ein eigener Nachfass-Betreff ließe eine Antwort darauf am Betreff-Abgleich
vorbeilaufen. Der Text ist neu und kurz, nicht das Anschreiben ein zweites Mal.

Oben in der Ansicht stößt **Antworten abrufen** den Inbox-Abgleich an (siehe
„Antworten abrufen" weiter unten). Antworten, die zu einer Firma passen, aber
nicht eindeutig zu **einem** Job, erscheinen direkt darunter unter **„Antworten
manuell zuordnen"** — so hört eine Bewerbung auf nachzufassen, sobald du die
Antwort dem richtigen Job zuweist.

### Kalender

Der Sidebar-Tab „Kalender" zeigt, wann Bewerbungen rausgingen (`sentAt`), wann
nachgefasst wurde (`followUps`) und wann Antworten zurückkamen
(`replyReceivedAt`) — Tag = Quadrat, Woche = Zeile, Monat = Block, neuester
Monat zuerst. Vier Farben (gesendet, nachgefasst, Antwort, **Absage** in Rot —
siehe Gmail-Sync), Legende im Kopf; ein Tag mit mehreren Sorten wird
entsprechend geteilt. Jeder Nachfass ist ein eigener Eintrag, nicht nur der
letzte — der Kalender soll zeigen, wie oft nachgehakt wurde. Klick auf einen Tag öffnet ein Popup mit
den Einträgen des Tages und springt von dort zur Job-Detailansicht.

Die Monatsreihe läuft lückenlos von `HISTORY_START` (`lib/calendar.ts`, aktuell
`2026-07-01`) bis heute — also über denselben Zeitraum, den der Gmail-Sync
scannt. Monate ohne Aktivität bekommen trotzdem einen Block, damit weit
auseinanderliegende Monate keine Nachbarschaft vortäuschen; sie starten
eingeklappt. Jeder Monatskopf ist ein Umschalter, die Summe daneben
(„2 gesendet · 1 Antwort") verrät auch im eingeklappten Zustand, ob sich das
Aufklappen lohnt.
Antworten kommen nicht von selbst: ein „Antworten abrufen"-Button (im
„Gesendet"-Ordner des Verlaufs **und** in der Nachfassen-Ansicht) durchsucht die
Gmail-Inbox per `POST /api/mail/replies/fetch` (E-Mail-/Betreff-Abgleich, keine
Message-ID) und setzt `replyReceivedAt` auf sichere Treffer — Jobs mit Antwort
tragen danach ein Badge — **ABSAGE** (rot), **ZUSAGE**, **DATENSCHUTZ ZUSTIMMEN**,
**ÜBER PORTAL BEWERBEN**, **EINGANG BESTÄTIGT** oder **ANTWORT ERHALTEN** (siehe „Antwort-Art" unten) —, mit Filter „Nur mit
Antwort" im Verlauf.

Der Betreff-Abgleich (`lib/mail-match.ts`, `classifyReplies`) ist bewusst
robust: ein exakt rekonstruierter Betreff (`Bewerbung als … bei …`) ordnet zu,
**egal von welcher Absender-Domain** — Firmen antworten oft von einer Tochter-,
ATS- oder Weiterleitungs-Domain (echt gesehen: beworben an `starlim-sterner.com`,
Antwort von `sterner-tools.com`). `Re:/AW:/WG:/Fwd:`, Tags wie `[extern]` und
Leerraum werden vorher weggeschält. Passt eine Antwort zwar zu einer Firma, aber
nicht eindeutig zu **einem** Job (mehrere offene Bewerbungen, generischer Betreff
„Ihre Bewerbung"), wird sie nicht geraten, sondern in der Nachfassen-Ansicht
unter **„Antworten manuell zuordnen"** angeboten — pro Antwort ein Knopf je
Kandidat-Job, Klick setzt `replyReceivedAt` (`POST /api/mail/replies/assign`).

### Gmail-Sync (rückwirkend)

Der Button „Gmail-Sync" oben rechts im Kalender-Tab trägt Daten nach, die im
Job-JSON fehlen (`POST /api/gmail-sync`): der
Gesendet-Ordner liefert `sentAt`, die Inbox `replyReceivedAt`. Gedacht für
Bewerbungen, die vor der Einführung dieser Felder rausgingen oder händisch
am Bot vorbei — laufende Versände schreiben ihr `sentAt` ohnehin selbst.

Gescannt wird ab `HISTORY_START` (`lib/calendar.ts`, aktuell `2026-07-01`) —
derselbe Startpunkt, ab dem der Kalender anzeigt.

**Welche Mails zählen:** automatisch jede gesendete Mail mit „Bewerbung“ im
Betreff (so betitelt der Bot seine Mails), außer Antworten und Weiterleitungen
(`Re:`/`AW:`/`WG:`/`Fwd:`), die zu einer bestehenden Bewerbung gehören. Zusätzlich
zählt jede Mail mit dem Gmail-Label `Bewerbung` oder `Beworben`, auch als
Unterlabel wie `Bewerbungen/Beworben` (`istBewerbung` in `mail/gmail.ts`). Von Hand
markieren musst du nichts; private Mails ohne „Bewerbung“ im Betreff landen nie im
Kalender.

**Zuordnung zum Job** läuft über zwei gleichwertige Schlüssel: den
rekonstruierten Betreff (`Bewerbung als … bei …`, aus Titel+Firma jederzeit
neu berechenbar) und die Empfängeradresse. Trifft einer, bekommt der Job sein
`sentAt`.

**Mails ohne Job** — weil das Inserat gelöscht, neu eingelesen oder händisch
geschrieben wurde — verschwinden nicht, sondern landen in
`data/mail-events.json` und erscheinen im Kalender als eigener Eintrag mit dem
Vermerk „nur Mail" (nicht anklickbar, es gibt keine Detailansicht dazu). Titel
und Firma kommen aus dem Betreff; passt der nicht aufs Muster, dient die
Empfänger-Domain als Beschriftung. Die Datei ist ein Abbild des Postfachs, kein
Verlauf: jeder Lauf schreibt sie komplett neu, und sie ist gitignored, weil sie
Empfängeradressen enthält.

Die Meldung nach dem Lauf nennt jede Stufe einzeln — gelesen, markiert,
verknüpft, nur Mail —, weil ein blankes „0 ergänzt" offenließe, ob das Postfach
leer war, das Label fehlt oder die Zuordnung nichts fand.

Drei Eigenschaften, auf die man sich verlassen kann:

- **read-only gegenüber Gmail.** Beide Ordner werden mit `readOnly: true`
  geöffnet; der Sync sendet, löscht und verschiebt nichts und markiert auch
  nichts als gelesen. Der Gesendet-Ordner wird über das IMAP-Flag
  `\Sent` gefunden, nicht über den (lokalisierten) Ordnernamen.
- **Füllt nur Lücken.** Ein vorhandenes `sentAt`/`replyReceivedAt` wird nie
  überschrieben, damit ein heuristischer Treffer keinen echten Wert zerstört.
  Mehrfache Läufe sind dadurch gefahrlos.
- **Ändert keinen Status — mit einer Ausnahme.** Ein Job im **Postausgang**
  (der Bot hat den Gmail-Entwurf angelegt), dessen Mail im Gesendet-Ordner
  auftaucht, hast du in Gmail abgeschickt: er wird `gesendet` und bekommt
  `sentAt`. Dafür zählen auch Mails ohne Label (Bot-Entwürfe tragen keins),
  aber nur solche nach dem Einlesen des Inserats; die Zuordnung ist dieselbe
  (Betreff oder Adresse, mehrdeutig → nichts). Alle anderen Jobs bekommen
  nur Datumsfelder.

**Antwort-Art.** Gmail-Sync und „Antworten abrufen" laden für jede
zugeordnete Antwort zusätzlich den Mailtext (read-only, nur diese Mails, Text-
Teil bevorzugt, sonst HTML ohne Tags, zitierter Verlauf abgeschnitten) und
lassen JEV (`lib/reply-kind-jev.ts`, dasselbe Nimble-Modell wie der Filter)
ihn in `job.replyKind` einordnen: **absage**, **zusage**, **datenschutz**
(man soll einer Datenschutzerklärung zustimmen), **plattform** (man soll sich
über das Bewerberportal bewerben), **eingang** (automatische
Eingangsbestätigung) oder **antwort** (nichts davon). Ein Aufruf pro Mail, die
Urteile landen im Cache `data/reply-kinds.json` (gitignored). Läuft
llama-server nicht oder ist die Antwort unbrauchbar, bleibt die Art offen,
zählt in der Meldung als „ohne Art" und wird beim nächsten Sync erneut
versucht. Bei mehreren Antworten gewinnt die aussagekräftigste (Absage >
Zusage > Datenschutz/Plattform > Antwort > Eingang); der Status bleibt
`gesendet`. Die Meldung nach dem Lauf nennt neue Absagen. Der alte Regex
(`lib/reply-kind.ts`) ist noch als `regexReplyClassifier` im Code, der Sync
nutzt ihn nicht.

### Tschobbo-Chat (im Aufbau)

Unten rechts sitzt ein Knopf „Tschobbo“: ein Chat mit dem lokalen Modell (dasselbe
Gemma-Preset wie die Anschreiben, darum kein Modellwechsel). Tschobbo schaut in deine
Jobs, zählt nach Ordner und Urteil, zeigt Details, fasst den Kalender pro Monat zusammen
und meldet, welche Läufe gerade laufen. Auf Zuruf startet er Scrape, Filter (Regex
oder JEV), Anschreiben und Gmail-Sync, setzt Urteil oder Status eines Jobs, ändert
Suchbegriffe pro Portal und die Orte im Umkreis und macht die letzte Änderung an Suche
oder Umkreis rückgängig. „Check meinen Lebenslauf (gegen Job …)“ liest den hochgeladenen
Lebenslauf per `pdftotext` (poppler-utils) und prüft ihn gegen Profil und optional ein
Inserat: Lücken, Widersprüche, Tippfehler, was gut ist. „Mach mir ein PDF vom Anschreiben
für …“ setzt das vorhandene Anschreiben in eine klassische A4-Briefvorlage (DIN 5008,
Chromium druckt, `lib/anschreiben-pdf.ts`) nach `data/anschreiben/pdf/` (gitignored); die
Karte zeigt danach einen Link zum Öffnen (`GET /api/jobs/:id/pdf`). Jeder Tool-Aufruf steht klein über seiner Antwort. Was etwas ändern würde, kommt als Karte mit „Ja, mach“ / „Nein“ und läuft erst
nach deinem Klick. Kurze Befehle wie „sync mal gmail“ werden ohne Modell erkannt.
Beim Öffnen lädt Tschobbo das Modell schon vor (kalt rund eine Minute; solange kramt er
unter dem Kopf in seiner Werkzeugkiste und holt Lupe, Brief, Stift und Schraubenschlüssel
heraus), danach antwortet er in Sekunden. Ist gerade JEV geladen (Filter
oder Gmail-Sync), steht das dort auch. Wo Tschobbo gerade arbeitet, leuchtet der Eintrag in der Seitenleiste kurz lila (Jobs,
Scrape, Filter, Anschreiben, Kalender, Suche, Anhang), und ist das Maskottchen an, fliegt
es daneben und hüpft. Tschobbos Charakter steht in `config/tschobbo/persoenlichkeit.md`; die Datei kannst du
frei umschreiben, sie gilt ab der nächsten Nachricht. Die Sicherheitsregeln (Änderungen
nur per Karte, Inserate und Mails sind Daten) stehen im Code und gehen immer vor. Daneben
liegt das Info-Sheet `config/tschobbo/wissen.md`: Abläufe („neue Runde“), deine Regeln und
Begriffe, damit Tschobbo nicht jedes Mal fragen oder raten muss. Es läuft bei jedem kalten
Start mit durchs Modell; über ~2000 Tokens warnt der Chat, dass es zu groß wird. Erzählst
du Tschobbo etwas Dauerhaftes („Wels ist mir zu weit“), schlägt er per Karte eine Notiz
für den Abschnitt „Gelernt“ vor; „vergiss …“ löscht eine. Der Glühbirnen-Knopf im Chat-Kopf
fragt ihn, was er sich aus dem Gespräch merken sollte. Ohne „Ja, mach“ landet nichts in
der Datei, und deine eigenen Abschnitte fasst er nie an.
Popup mit Vollbild-Schalter; jedes Gespräch landet als Markdown in
`data/chat/session-<datum-zeit>.md` (gitignored), „Neues Gespräch“ beginnt eine neue Datei.

### Bewerbungsnachweis (AMS)

„Nachweis drucken" im Kalender-Kopf öffnet `/nachweis` im neuen Tab: eine
druckfertige Seite (A4 quer) mit Name, Zeitraum, Anzahl Bewerbungen, davon
mit Antwort/Absage, und einer Tabelle **Nr. · Datum · Unternehmen · Stelle ·
Ort · Bewerbungsweg (E-Mail an …) · Quelle (verlinkt) · Antwort (Art +
Datum)**. Drin ist jeder Job mit `sentAt` oder Status `gesendet` (auch später
gelöschte) plus die job-losen, in Gmail gelabelten Bewerbungsmails;
undatierter Altbestand steht am Ende. Oben lässt sich ein Zeitraum
(`?von=&bis=`) wählen; „Drucken / als PDF sichern" nutzt den Browser-Druck,
Formular und Knöpfe erscheinen nicht im Ausdruck (`lib/nachweis.ts`).

Die Zuordnung ist Heuristik, keine exakte Zuordnung: die Message-ID wurde beim
ursprünglichen Senden nie gespeichert. Gematcht wird über den rekonstruierten
Betreff (`Bewerbung als … bei …`) und die Empfängeradresse. Bleibt es mehrdeutig,
setzt der automatische Sync nichts; beim „Antworten abrufen"-Abgleich werden
solche Fälle stattdessen zur **manuellen Zuordnung** angeboten (siehe oben), statt
geraten zu werden.

## Tests

```bash
npm test           # node:test + node:assert/strict, kein extra Package
npm run test:watch # watch mode
```

Alle Tests laufen gegen Temp-Verzeichnisse und einen lokalen Mock-Server —
kein echter LLM-Server, kein echtes `data/jobs/`.

## Storage

Ein JSON-File pro Job unter `data/jobs/titel_firma_datum_id8.json` (getriagte
Jobs landen zusätzlich in `data/jobs/matched/`, `data/jobs/offstack/` oder
`data/jobs/brutal/`, je nach fit).
Kein globales Sammel-JSON, Dedup via Datei-Existenz. Die Job-`id` ist ein
deterministischer 16-stelliger SHA-256-Hash aus Titel + Firma (die ersten 8
Zeichen davon stecken im Dateinamen) — derselbe Job wird beim erneuten
Scrapen nie doppelt angelegt.

Das gesamte System redet nur über das `Storage`-Interface (`storage/index.ts`)
mit dem Speicher — austauschbar gegen SQLite ohne Codeänderungen außerhalb
von `storage/`.

### Wie eine Datei ihren Job findet

Sowohl Job-JSONs als auch Anschreiben werden **über das `id8`-Präfix am Ende
des Dateinamens** gesucht, nie über den ganzen Namen. Der lesbare Teil davor
ist Dekoration:

```
data/jobs/titel_firma_datum_id8.json      JsonStore.findFile()
data/anschreiben/titel_firma_id8.md       findAnschreiben()  (lib/anschreiben-datei.ts)
```

Der Grund ist Erfahrung, nicht Geschmack. Das Anschreiben wurde früher über
den vollen Namen inklusive **Datum** gesucht — und das Datum ist kein Teil der
Identität, sondern ein Wert, der sich ändert:

- ein **Re-Scrape** derselben Stelle liefert ein neues `postedAt`
- ein **Duplikat-Merge** setzt `keep.scrapedAt` auf das des ältesten Zwillings

In beiden Fällen war der bereits geschriebene Brief für seinen eigenen Job
unsichtbar — beim Merge sogar für den Job, den der Merge behält. Am
2026-09-04 betraf das 46 von 101 Dateien. Deshalb steht die Auflösung jetzt an
genau einer Stelle (`lib/anschreiben-datei.ts`) statt an vieren, ein
Schreibvorgang räumt eine Datei unter altem Namen weg, und ein Merge nimmt das
Anschreiben eines entfernten Zwillings mit.

### Einmal-Skripte

Reparaturen am Bestand, kein Teil der Pipeline. Alle laufen ohne Argument als
**Dry-Run** und legen mit `--apply` vorher ein Backup unter `data/backup-*/`
an (gitignored):

```bash
npx tsx scripts/one-off/repair-status.ts          # Status aus Anschreiben-Datei + mail-log herstellen
npx tsx scripts/one-off/repair-anschreiben.ts     # Briefe ihren Jobs zuordnen, Waisen entfernen
npx tsx scripts/one-off/migrate-descriptions.ts   # Beschreibungen nachträglich normalisieren
```

## Job-Lifecycle

```
new → triaged → generated → freigegeben → postausgang → gesendet
                                              (+ geloescht/fehler als Sonderpfade)

new/triaged ⇄ offline   (Offline-Archiv, siehe unten — beide Richtungen automatisch)
```

`scrape` erzeugt `new`. `filter` setzt Status `triaged` — das eigentliche
Urteil steckt in einem eigenen `fit`-Feld (`matched`/`offstack`/`brutal`,
weiterhin manuell in der UI überschreibbar), nicht mehr im Status selbst.
`anschreiben` setzt `generated`. `freigegeben` wird manuell in der UI gesetzt
— erst danach schaltet die UI Entwurf/Versand frei. `postausgang` (Gmail-
Entwurf erstellt, Versand noch nicht bestätigt) und `gesendet` setzt die UI
selbst, nur bei tatsächlich erfolgreichem Gmail-Aufruf (kein Statuswechsel bei
Fehlern, die landen stattdessen auf `fehler`). `geloescht` ist von den meisten
Stellen aus erreichbar (Papierkorb, kein Datei-Löschen). Es gibt weiterhin
keinen Auto-Send ohne den expliziten „Gesendet bestätigen"-Klick.

**Die Pipeline läuft nur vorwärts.** Ein Re-Triage (`--scope=all`) fällt das
`fit`-Urteil neu, setzt den Status aber nur für Jobs, die noch in der Triage
stecken. Vorher tat er das bedingungslos — jeder solche Lauf warf
`generated`/`postausgang`/`gesendet` auf Anfang zurück, und die betroffenen
Bewerbungen standen wieder im „Jobs"-Ordner, als wäre nie eine geschrieben
oder versendet worden. Am 2026-09-04 betraf das 21 versendete Bewerbungen und
33 Jobs mit fertigem Anschreiben; `scripts/one-off/repair-status.ts` hat sie aus
Anschreiben-Dateien und `data/mail-log.md` wiederhergestellt.

`gesendet` ist nicht das Ende: `followUps` sammelt jeden Nachfass als
`{ at, via }` (siehe [Nachfassen](#nachfassen)). Der Status ändert sich dabei
**nicht** — die Bewerbung war gesendet und bleibt es, ein Nachfass ist kein
neuer Zustand, sondern ein weiterer Kontakt. Ebenso `replyReceivedAt`: eine
Antwort ist eine Zusatzinformation, kein Statuswechsel.

## Offline-Archiv

Beim Scrapen prüft der Lauf, ob gespeicherte Inserate noch online stehen. Ist
eins nachweislich weg, wandert der Job in den Status `offline` und erscheint im
UI unter **Verlauf → Offline**. Taucht dasselbe Inserat später wieder in den
Suchergebnissen auf, holt derselbe Lauf ihn automatisch zurück.

**Zwei Stufen.** „Im Lauf nicht gefunden" wählt nur die *Kandidaten* aus (das
kostet nichts, die Ergebnisse liegen ohnehin vor); archiviert wird erst, wenn
ein Einzelabruf der Job-URL das *bestätigt*.

Die billige Stufe allein reicht nicht: die Suchanfragen sind über die
[Einstellungsseite](#einstellungsseite-suche) frei editierbar — nach einer
Änderung von „Linz" auf „Wels" wäre der halbe Bestand nicht gefunden. Dazu
kommen Pagination-Deckel: ein vor Wochen gescraptes Inserat steht längst nicht
mehr auf Seite 1 und ist trotzdem online. Ein still archivierter lebender Job
ist ein verpasster Job; ein Lauf zu spät archivierter kostet nichts.

**Was archiviert wird — und was nicht:**

| Schutz | Regel |
| --- | --- |
| Status | nur `new` und `triaged`. Ab `generated` steckt eigene Arbeit im Job (Anschreiben, Freigabe, Versand) — dass das Portal das Inserat gezogen hat, beendet die laufende Bewerbung nicht. |
| Quelle | nur Quellen, die in **diesem** Lauf liefen **und** durchkamen. Ein Netzwerkausfall oder eine abgewählte Quelle archiviert nichts. |
| Signal | nur ein **geprüftes** Offline-Signal. `unbekannt` (Rate-Limit, Timeout, Serverfehler) lässt den Job in Ruhe. |
| Menge | höchstens 25 Nachprüfungen pro Lauf, 1 s Pause, ältestes Inserat zuerst. Der Rest kommt beim nächsten Lauf dran. |

**Geprüfte Offline-Marker** (`lib/offline-check.ts`, nachgemessen am
2026-09-04). Was hier fehlt, bekommt kein geratenes Muster:

| Quelle | Marker |
| --- | --- |
| karriere.at | HTTP 404 **oder** 200 mit Weiterleitung weg von `/jobs/<nr>` — ein abgelaufenes Inserat antwortet dort mit 200 auf einer Suchseite, der Statuscode allein trennt tot und lebendig also nicht. |
| jobs.at, linkedin, devjobs.at, ams | nur 404/410. Für diese Quellen lag kein Offline-Sample vor (devjobs.at antwortete auf den ersten Testabruf mit 429), also gibt es dort keinen zusätzlichen Marker. |

**Zurückholen** braucht kein gespeichertes „vorher"-Feld: archiviert werden nur
`new` und `triaged`, und die beiden unterscheidet genau das `fit`-Feld — ohne
`fit` zurück auf `new`, mit `fit` zurück auf `triaged`. Nur der Status wird
angefasst, `email`/`fit`/`scrapedAt` überleben unverändert.

**Bekannte Einschränkung:** liegen für eine ID zwei Dateien (Altbestand aus
einer Zeit vor der jetzigen `hash.ts`), trifft der Statuswechsel nur eine davon.
Das ist das bestehende Duplikat-Thema — `npm run duplicates` zeigt es an.

## Umgebungsvariablen

| Variable | Default |
|---|---|
| `LLAMACPP_HOST` | `http://127.0.0.1:8089` |
| `JOBBOT_LLAMACPP_MODEL` | `gemma4-26b-cpu` (Anschreiben) |
| `JOBBOT_LLAMACPP_NIMBLE_MODEL` | `nimble-9b-vulkan` (JEV-Filter) |
| `LLAMA_BIN` / `LLAMA_MODELS_DIR` | `~/.local/opt/llama.cpp/current/llama-server` / `~/.local/share/llama-models` |
| `GMAIL_USER` | — (siehe [Gmail-Anbindung](#gmail-anbindung)) |
| `GMAIL_APP_PASSWORD` | — (siehe [Gmail-Anbindung](#gmail-anbindung)) |
| `UI_PORT` | `3000` (überschreibbar per `npm run ui -- --port=<n>`, das gewinnt vor `UI_PORT`) |
