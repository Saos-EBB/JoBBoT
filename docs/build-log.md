## 2026-11-15 — feat(lebenslauf): Fassung pro Job wählen (Regex, JEV bei Zweifel)

**Was:** Kevin wollte die Wahl per Regex und JEV nur bei Zweifel. `werteFassung` wertet Titel und Beschreibung aus, Büro kommt aus `job.bereich`. Gleichstände außer Web gegen Backend (das wird Fullstack) fragt JEV im JEV-Filterlauf, wenn das Modell ohnehin geladen ist. `runFilter` speichert `job.cvFassung` für passende Jobs. Probelauf, nur lesend, über 776 passende Jobs: Support 251, Fullstack 218, Backend 133, Büro 71, DB 52, Web 51, davon 53 Zweifelsfälle.
**Nicht gebaut:** kein JEV beim Versand (dort ist Gemma geladen), keine Anzeige der Fassung im UI.

## 2026-11-22 — docs(cli): alle Befehle in docs/cli.md
**Was:** Übersicht aller npm-Befehle mit Schaltern, inklusive der Stolperfalle `'-!scrape'` (bash-History-Ersetzung ohne Quotes) und `--` vor langen Schaltern.
**Nicht gebaut:** keine `--help`-Ausgabe in den Skripten.

## 2026-11-15 — fix(anschreiben): Neuversuch kennt den Ablehnungsgrund
**Was:** Ein abgelehnter Brief wurde mit genau demselben Prompt neu angefragt, das Modell schrieb dieselbe Floskel nochmal (fullSend-Nacht: 11 Briefe dreimal an "fundiert"/"strukturierte Arbeitsweise" gescheitert). Der Neuversuch bekommt jetzt die abgelehnte Antwort und den Grund als zwei Nachrichten dazu.
**Nicht gebaut:** keine weiteren Versuche (bleibt bei 3), kein Austausch von Wörtern per Regex.

## 2026-11-15 — feat(offline-check): Online prüfen mit 10 Workern
**Was:** „Online prüfen“ lief Job für Job mit Pause; jetzt laufen 10 Prüfungen gleichzeitig. Die sperrfreudigen Quellen (LinkedIn, LinkedIn-Remote, devjobs.at) bekommen je eine eigene Reihe mit 3 s Pause, der Rest teilt sich die übrigen Worker.
**Nicht gebaut:** der Offline-Pass im Scrape (25 Prüfungen) bleibt seriell; kein Worker-Regler in der UI.

## 2026-11-15 — feat(lebenslauf): englische Fassungen
**Was:** `config/lebenslauf-fassungen.en.json` übersetzt die freigegebenen deutschen Fassungen (Titel, Kurzprofil) und wählt dasselbe aus `lebenslauf.en.json`; englische Bewerbungen (Remote) bekommen damit auch ein festes PDF. `build:lebenslauf` baut sie als `lebenslauf-en-<fassung>.pdf`.
**Nicht gebaut:** keine eigene englische Wahl-Logik (gleiche `werteFassung`); Büro ist mitübersetzt statt Sonderfall, obwohl Büro-Briefe deutsch bleiben.

## 2026-11-15 — feat(auto-lauf): JEV-Filter im fullSend-CLI
**Was:** `runAutoLauf` nimmt `filterModus`; mit `nimble` filtert JEV nur die noch ungefilterten Jobs (status new), damit fullSend wie `npm run scrape` standardmäßig JEV nutzt. `-regex` schaltet zurück auf Regex über alle; `parseAnzahl` ignoriert `-regex`.
**Nicht gebaut:** kein JEV-Schalter in den UI-Auto-Buttons (die bleiben Regex), kein JEV-Neufiltern aller Jobs.

## 2026-11-15 — feat(versand): feste Lebenslauf-Fassung als Anhang
**Was:** Deutsche Bewerbungen hängen das PDF ihrer Fassung an (`job.cvFassung`, sonst Regex-Wahl), statt pro Job einen Lebenslauf zu rendern. Der Inhalts-Hash im Dateinamen sorgt dafür, dass ein geänderter Lebenslauf ein neues PDF bekommt.
**Nicht gebaut:** kein Aufräumen alter PDFs; Englisch bleibt beim alten Weg bis zu den englischen Fassungen.

## 2026-11-15 — feat(lebenslauf): sechs feste Fassungen (Support, Fullstack, Web, Backend, DB, Büro)

**Was:** Kevin will sechs Lebensläufe für die groben Fälle statt eines eigenen pro Job. Jede Fassung hat eine eigene Titelzeile und ein eigenes Kurzprofil (Entwürfe aus vorhandenen Fakten, warten auf Kevins Freigabe). Kenntnisse, Projekte und die Punkte aus den letzten Jobs werden aus `config/lebenslauf.json` ausgewählt und umsortiert. Ein Test prüft gegen die echten Dateien, dass nichts dazukommt und keine Station wegfällt. `npm run build:lebenslauf` baut die 6 PDFs.
**Nicht gebaut:** keine englischen Fassungen, keine Auswahl pro Job, kein Einbau in den Versand (alles erst nach der Freigabe).

## 2026-11-15 — refactor(anschreiben): Briefe als Stapel IT → Remote → Büro, überall

**Was:** Kevin wollte die Anschreiben gestapelt, damit der Kontext seltener wechselt. Der Auto-Lauf sortierte schon, aber in der Reihenfolge IT → Büro → Remote und nur dort. Jetzt legt `nachStapel` die Reihenfolge IT → Remote → Büro fest, wie beim Filter, und `runAnschreiben` sortiert selbst. Das gilt damit auch für den Anschreiben-Knopf und `npm run anschreiben`.
**Nicht gebaut:** keine weitere Sortierung innerhalb eines Stapels (etwa Lehre oder Sprache).

## 2026-11-15 — feat(filter): JEV-Lauf stuft vorher ein und filtert IT → Remote → Büro

**Was:** Kevin wollte die Reihenfolge erst IT, dann Remote, dann Büro. Im JEV-Modus stuft `runFilter` zuerst alle noch nicht eingestuften Standort-Jobs als IT oder Büro ein, gespeichert als `job.bereich`. Danach filtert er sortiert nach Prüfung, sodass jedes Schema am Stück läuft und der Cache hält. Ohne die Einstufung wäre ein Büro-Job durch die IT-Prüfung gelaufen. Die Streitfälle speichern die Prüfung mit, Büro-Jobs zählen dort jetzt, wenn die Büro-Prüfung lief.
**Nicht gebaut:** keine Reihenfolge über Portale hinweg in `npm run scrape` (jedes Portal ist ein eigener Block) und keine eigene Anzeige der Einstufung im Filter-UI über den bestehenden Fortschritt hinaus.

## 2026-11-15 — feat(filter): JEV prüft IT, Remote und Büro getrennt

**Was:** Kevin wollte für JEV auch eine Remote- und eine Büro-Prüfung. Bisher fragte JEV jeden Job nach der IT-Liste, und Büro-Jobs flogen als „IT-Rolle“ raus. Jetzt wählt `pruefungFuer` pro Job: IT wie bisher, Remote mit der zusätzlichen Frage `remote_ok`, Büro gegen die neue Liste `nimble.bueroJobs`. Büro ist dafür aus der IT-Liste `wantedJobs` heraus. Jede Prüfung hat ein eigenes festes Schema, damit der Cache-Präfix hält.
**Nicht gebaut:** kein Ersatz für die Regex-Remote-Prüfung (`lib/remote.ts`, die läuft weiter vorher) und keine eigene Prüfung für „anderes“ (geht durch die IT-Prüfung).

## 2026-11-14 — feat(ui): Reiter „Streitfälle“ im Filter

**Was:** Kevin will die Streitfälle in der UI entscheiden. Der Filter hat jetzt die Reiter „Filtern“ und „Streitfälle (N)“. Jeder Fall zeigt Titel mit Link, Firma, beide Urteile mit Grund und einen Auszug aus dem Inserat, dazu drei Knöpfe für das eigene Urteil. Nach einem Klick verschwindet der Fall aus der Liste.
**Nicht gebaut:** kein Sortieren, kein Suchen und kein Rückgängig. Eine Entscheidung lässt sich über das `fit` am Job ändern.

## 2026-11-14 — feat(filter): Streitfälle Regex ↔ JEV sammeln und entscheiden

**Was:** Kevin will die Regex Schritt für Schritt an JEV angleichen, aber jeden Streitfall selbst entscheiden. JEV-Läufe merken sich ihr Urteil pro Job. `streitfaelle()` vergleicht es mit dem frischen Regex-Urteil, und `entscheide()` schreibt die Entscheidung nach `labels.json` und als `fit` an den Job. Die 737 Urteile des JEV-Laufs vom 14.11. 12:19 sind aus dem Log übernommen, das ergibt 168 Streitfälle.
**Nicht gebaut:** kein eigener JEV-Lauf über den Altbestand, keine Listen-Labels („beides ok“) beim Entscheiden. Büro-Jobs bleiben draußen, weil JEV nur die IT-Rolle prüft.

## 2026-11-14 — feat(scrape): npm run scrape filtert mit JEV vor der Mailsuche

**Was:** Kevin wollte in der CLI den Filter vor der Mailsuche, JEV als Standard und `-regex` für die Regex. Jedes fertige Portal wird jetzt erst gefiltert (`runFilter` mit `ids`), dann sucht die Mailsuche nur für passende und offstack-Jobs. JEV wird vor dem Fortschrittsbalken bereitgemacht, die Frage `[j/N]` kommt also am Anfang. Filter und Mailsuche laufen versetzt: JEV filtert das nächste Portal, während die Mailsuche noch am vorigen sucht.
**Nicht gebaut:** keine Bereich-Auswahl (IT/Büro) in der CLI, und der UI-Scrape filtert weiterhin nicht.

## 2026-11-14 — feat(scrape): Mailsuche läuft neben dem Scrape, auch in npm run scrape

**Was:** Kevin wollte die Mailsuche in `npm run scrape` und schneller: Sie soll anfangen, sobald Jobs ohne Mail reinkommen. `mailSucheNebenher` nimmt die neuen Jobs jedes fertigen Portals (`onNeu`) und sucht sofort, die Portale nacheinander, damit firmenabc und Herold nie doppelt laufen. Fortschritt und Ergebnis zählen über alle Portale zusammen. Das gilt für den UI-Scrape, `npm run scrape` und Auto-Läufe mit Vorlauf.
**Nicht gebaut:** kein Live-Fortschritt der Mailsuche in der CLI (er würde den Portal-Balken zerschießen) und kein Schalter, um sie in `npm run scrape` abzustellen.

## 2026-11-14 — refactor(scrape): jedes Portal speichert, sobald es fertig ist

**Was:** `runScrape` speicherte erst, wenn alle Portale fertig waren, und schnelle Portale warteten so auf den LinkedIn-Browser. Jetzt speichert jedes Portal, sobald es fertig ist. Es speichert immer nur eines zur Zeit, damit es keine Schreibkonflikte gibt, und meldet seine neuen Jobs über `onNeu`. Für die Offline-Prüfung am Ende wird der Bestand frisch gelesen.
**Nicht gebaut:** kein Speichern pro Job, während ein Portal noch scrapt (das wäre ein Eingriff in alle Adapter).

## 2026-11-14 — fix(auto): Filter-Meldung erst, wenn feststeht, ob gefiltert wird

**Was:** `runAutoEntwurf` meldete „Alle Jobs werden neu gefiltert“, bevor `runAutoLauf` entschied, ob der Filter wegen der 24 h ausfällt. Kevin sah die Zeile und hielt den Schalter für kaputt. Die Meldung kommt jetzt aus dem Filter-Schritt selbst und nennt das Alter des letzten Laufs.
**Nicht gebaut:** keine Änderung an der Schalter-Auswertung. `-!scrape -!filter` kommen über npm nachgestellt korrekt an.

## 2026-11-14 — feat(auto): Vorlauf überspringt, was keine 24 h alt ist

**Was:** Kevin wollte, dass fullSend Scrape, Filter und Mailsuche nicht jedes Mal neu macht. `runAutoLauf` merkt sich in `data/vorlauf-stand.json` pro Portal den letzten erfolgreichen Scrape und den letzten Filterlauf. Gescrapt werden nur Portale, die 24 h oder älter sind. Gefiltert wird nur, wenn Neues kam oder der letzte Filterlauf 24 h oder älter ist. Die Mailsuche hängt an den neuen Jobs und fällt damit mit weg. Gilt für alle Läufe mit Vorlauf, also die fullSend-Modi und `npm run remote`.
**Nicht gebaut:** kein Schalter „trotzdem scrapen“, keine einstellbare Frist, keine Anzeige im UI. Kein Rückfüllen des Stands aus alten `scrapedAt`, beim ersten Lauf wird also voll gescrapt.

## 2026-11-14 — fix(mail-suche): gescheitertes Impressum setzt kein „keine“ mehr

**Was:** In der Messung bekam Trench Group „keine“, obwohl `contact@trench-group.com` im Impressum steht: Der Abruf war gescheitert und zählte als „nichts gefunden“. Jetzt wirft `findViaImpressum` bei Netzfehler, 429 oder 5xx, wenn sonst nichts gefunden wurde, und hat bis zu 3 Versuche. Die Kette fragt trotzdem weiter Herold und firmenabc. Findet auch dort keiner etwas, bleibt der Job ungeprüft wie bei den Verzeichnissen.
**Nicht gebaut:** keine Sonderbehandlung für dauerhaft tote Domains (die werden bei jedem Lauf neu versucht), keine Bremse fürs Impressum.

## 2026-11-14 — refactor(mail-suche): Herold vor firmenabc

**Was:** Die Zeitmessung lief auf einer Kopie des Stores mit denselben 332 Firmen. Die Stufen-Suche brauchte 17,7 min statt etwa 35–40. Herold fand 20 Adressen, das Impressum 12, firmenabc wie im Lauf davor keine. Darum steht Herold jetzt vorne, und das Impressum der Herold-Website kommt noch vor firmenabc. Jeder Treffer dort spart eine firmenabc-Suche. 5 Firmen blieben ungeprüft, weil firmenabc oder Herold in den Timeout liefen.
**Nicht gebaut:** keine 50/50-Teilung der Firmen auf die zwei Verzeichnisse. Weil fast jede Firma durch beide muss, ändert das an der Gesamtzeit nichts.

## 2026-11-14 — feat(mail-suche): Mail-Check sucht in Stufen, Impressum mit 4 Workern

**Was:** Kevin wollte die Suche schneller, aber ohne neue Sperre. `sucheInStufen` lässt alle offenen Firmen gleichzeitig durch die Kette laufen. Jede Quelle hat einen Begrenzer: firmenabc 1, Herold 1, Impressum 4. Wer im Impressum nichts findet, wartet bei firmenabc, und Herold sucht schon, während firmenabc die nächste Firma hat. Wiederholung und Bremse gelten jetzt pro Quelle statt pro Job. `MailCheckOptions.emailFinder` wird zu `quellen`, die Pause liegt in der Quelle.
**Nicht gebaut:** keine eigene Queue-Klasse, keine Worker-Zahl in der Config. Kein Herold-Versuch, wenn firmenabc für eine Firma wirft; die Firma bleibt dann wie bisher ungeprüft.

## 2026-11-14 — refactor(mail-suche): Impressum aus dem Text vor firmenabc, Postfach-Filter für Herold

**Was:** Im letzten Lauf lieferte firmenabc 0 Treffer. Das Impressum braucht keinen Browser und kommt von der Firma selbst, darum läuft es jetzt vor firmenabc. Herold-Adressen müssen ein Bewerbungs-Postfach sein, weil kundenservice-at@jysk.at und kd.west.at@hoval.com von Herold kamen. Die Schritte der Kette sind einzeln exportiert, damit die Stufen sie nutzen können.
**Nicht gebaut:** keine Änderung an firmenabc, keine Nachprüfung der schon gespeicherten Herold-Adressen.

## 2026-11-14 — feat(mail-suche): Kette Beschreibung → firmenabc → Herold → Impressum, Quelle am Job

**Was:** `lib/mail-kette.ts` verbindet die Quellen. Der `EmailFinder` liefert jetzt `{ email, quelle }`, und Mail-Check, Anschreiben-Runner und Auto-Lauf speichern `job.mailQuelle` (von Hand gesetzte Adressen: `hand`). Remote-Jobs gehen jetzt auch durch den Finder, aber nur über die Beschreibung und das Impressum. Herold nur mit 2 s Pause.
**Nicht gebaut:** keine eigene Bremse pro Quelle, keine Nachbefüllung von `mailQuelle` für alte Adressen.

## 2026-11-14 — feat(mail-suche): Herold als zweites Firmenverzeichnis

**Was:** `heroldKandidaten`/`waehleHerold` in `lib/find-email.ts`: Herold-Suche über `/gelbe-seiten/suche/?term=`. Die Trefferliste trägt schon Name, Mail und Website. Es zählt nur der strenge Kernnamen-Abgleich, weil Herold Werbung vor die Treffer stellt. Erscheint „Access Denied“ (so sperrte WKO), ist das ein Fehler und kein „nichts gefunden“.
**Nicht gebaut:** kein Detailabruf, kein Ortsfilter, kein WKO (sperrt nach ~15 Abrufen).

## 2026-11-14 — feat(mail-suche): Impressum als Adressquelle (Postfach-Filter, Website aus Text)

**Was:** `lib/impressum.ts`: Website der Firma aus dem Stellentext (keine Portale/ATS, Domain muss zur Firma passen), dann `/impressum`, `/imprint`, `/kontakt`, `/contact`, `/legal`, `/`. Genommen wird nur die eigene Domain, Bewerbungs-Postfächer vor allgemeinen, nie Datenschutz/Support/Presse/Vertrieb/Sponsoring. Grundlage war ein Test an 244 Firmen ohne Adresse; ohne Filter griff es privacy@, sportsponsoring@, support@.
**Nicht gebaut:** keine Link-Suche auf der Seite (nur feste Pfade), keine Personen-Adressen, kein Cache.

## 2026-11-14 — fix(ui): mailSucheX ohne offene Jobs sagt das, statt „0 von 0“

**Was:** Kevin hielt „0 von 0 Jobs mit Adresse“ für einen Fehler. Es waren nur alle passenden Jobs schon geprüft. Toast und Desktop-Meldung sagen das jetzt.
**Nicht gebaut:** kein „nochmal suchen“ für Jobs mit „keine“.

## 2026-11-14 — fix(mail-suche): Abgleich kennt Aktiengesellschaft und Kürzel in Klammern

**Was:** Die Nachprüfung zeigte echte Treffer, die der strenge Abgleich verpasste: „… Aktiengesellschaft“ (RLB OÖ, Partner Bank) und Namen mit Kürzel am Ende („Atlas Blech Center GmbH (ABC)“, „(ÖGK)“, „(WFL)“).
**Nicht gebaut:** keine weiteren Zusätze auf Verdacht.

## 2026-11-14 — feat(mail-suche): Nachprüfung gespeicherter firmenabc-Adressen

**Was:** `scripts/one-off/mail-nachpruefung.ts` fragt für jede Firma, deren gespeicherte Adresse nicht aus der eigenen Beschreibung stammt, firmenabc mit dem strengen Abgleich neu und vergleicht (gleich / anders / kein Treffer). Nur lesend; der Bericht geht nach `data/mail-nachpruefung/` (gitignored). Damit soll der Audit-Punkt „Herkunft der falschen Adressen“ belegt werden. `findViaFirmenabc` ist dafür in `firmenabcKandidaten` und `firmenabcMail` geteilt.
**Nicht gebaut:** keine automatische Korrektur der Jobs, kein UI-Knopf.

## 2026-11-14 — fix(mail-suche): firmenabc sucht jobs.at-Namen ohne HTML-Entities

**Was:** jobs.at liefert Firmennamen wie „S&amp;T AG“, damit fand firmenabc nichts. Repariert wird nur der Suchname. Gespeicherte Namen bleiben, weil Titel und Firma die Job-ID bilden (`lib/hash.ts`): Ein Fix im Scraper hätte ~16 jobs.at-Jobs neue IDs gegeben, 9 davon schon gesendet, und die wären beim nächsten Scrape als „neu“ wieder aufgetaucht (Gefahr einer Doppelbewerbung).
**Nicht gebaut:** kein Dekodieren im Scraper, keine ID-Migration.

## 2026-11-14 — fix(mail-suche): firmenabc-Treffer nur bei gleichem Kernnamen

**Was:** `isMatch` nahm einen Treffer, sobald ein Name im anderen steckte. Nachgemessen ordnete das „Noir“ der „Noir Bar Linz e.U.“ zu und „S&T AG“ (Kern „st“) einer Agentur. Das ist der erste Beleg für den offenen Audit-Punkt „falsche Treffer-Zuordnung“. Jetzt zählt nur noch ein gleicher Kernname, ohne Rechtsform und ohne Zusätze wie Austria/International/Group.
**Nicht gebaut:** keine unscharfe Ähnlichkeit, kein Abgleich über den Firmensitz.

## 2026-11-14 — chore(fullsend): lokaler Knopf fullSendAllX

**Was:** `local/fullsend.ts` meldet `fullsend-all` an (`bereich: 'alle'`, `mitRemote`, `weg: 'senden'`): derselbe Lauf wie `npm run fullSend` als roter Knopf. Die Datei ist gitignored, darum hier nur der Log. Nicht ausgeführt, fullSend ist gesperrt.
**Nicht gebaut:** keine Schalter wie `-!scrape` am Knopf.

## 2026-11-14 — feat(auto): Knopf remotePipeLineX raus, lokale Modi mit mitRemote

**Was:** Kevin will statt remotePipeLineX einen „fullSend ALL“-Knopf. Der eingebaute Modus `remote` ist aus UI und Server raus (CLI `npm run remote` bleibt). Lokale Modi können `mitRemote` setzen, damit der lokale ALL-Knopf IT → Büro → Remote in einem Lauf macht.
**Nicht gebaut:** kein eingebauter Ersatzknopf. Der sendende Knopf bleibt lokal (`local/`, gitignored).

## 2026-11-14 — fix(mail-suche): firmenabc-Suche bis zu 3 Versuche mit wachsender Pause

**Was:** Im letzten mailSucheX-Lauf scheiterten 11 von 322 Suchen an Timeouts; nachgespielt liefen alle durch, eine brauchte einmal 35 s und direkt danach 1,5 s. firmenabc ist also zeitweise langsam. Kevin: Timeouts lassen, dafür bis zu 3 Versuche (Pausen 2 s, dann 6 s). Die Fehlerbremse zählt erst den dritten Fehlschlag.
**Nicht gebaut:** keine längeren Timeouts für spätere Versuche, keine Config-Einstellung.

## 2026-11-14 — feat(ui): Knopf „Aktive Jobs online prüfen“ im Ordner Offline

**Was:** Startet den Online-Prüflauf, zeigt Stand (geprüft/gesamt, offline, aktueller Job) und einen Stopp-Knopf; am Ende ein Toast, bei Verschobenen lädt die Liste neu.
**Nicht gebaut:** keine Anzeige in der Sidebar, kein Fortschrittsbalken.

## 2026-11-14 — feat(offline-check): Route /api/offline-check (Start, Status, Stopp)

**Was:** Hintergrundlauf für den Online-Knopf, Fire-and-Poll wie Scrape/Filter; bei ~550 Jobs gut 10 Minuten, darum stoppbar.
**Nicht gebaut:** kein SSE-Stream (Status-Poll reicht), keine Pipeline-Sperre.

## 2026-11-14 — feat(filter): Titel-Gate „falsche Branche“ für Elektro- und Gebäudetechnik

**Was:** Kevin: Elektrotechniker-Stellen sind die falsche Branche. `checkBranche` in `lib/title-filter.ts` läuft in `decide()` direkt nach dem Senioritäts-Gate und wirft Elektrotechnik/Elektriker/Elektroniker sowie Gebäude-/Haustechnik/MSR/Mechatronik ohne LLM raus (brutal). Automatisierung/SPS bleibt drin, ebenso Büro-Titel wie „Teamassistenz Fachbereich Elektrotechnik“.
**Nicht gebaut:** keine Prüfung der Beschreibung, keine Begriffsliste in der Config.

## 2026-11-14 — feat(offline-check): pruefeAlleOnline prüft alle aktiven Jobs

**Was:** Kevin will per Knopf im Ordner Offline alle aktiven Jobs (new/triaged) prüfen lassen, nicht nur die, die der Scrape-Lauf nicht mehr gefunden hat. Nur ein gesichertes `offline` verschiebt. LinkedIn und devjobs.at mit 3 s Pause (Sperrgefahr), sonst 1 s.
**Nicht gebaut:** keine Gegenprüfung der Offline-Jobs, keine Pausen-Einstellung, keine neuen Offline-Marker pro Portal.

## 2026-11-14 — chore(fullsend): fullSend als ein Lauf mit mitRemote

**Was:** `local/cli/fullsend.ts` ruft `runAutoLauf` nur noch einmal auf (`bereich: 'alle'`, `mitRemote`), statt die Läufe IT+Büro und Remote nacheinander; `-!remote` schaltet Remote ab, `fullSend:remote` bleibt „nur Remote“. Die Datei ist gitignored, darum hier nur der Log. Nicht ausgeführt, fullSend ist gesperrt.
**Nicht gebaut:** keine Zusammenfassung pro Stapel (eine Gesamtzeile).

## 2026-11-14 — feat(auto-entwurf): mitRemote — JEV vorab für alle, Briefe als Stapel IT → Büro → Remote

**Was:** fullSend lief IT+Büro und Remote als zwei Läufe hintereinander, also JEV → Schreiber → JEV → Schreiber, und IT- und Büro-Briefe gemischt. Jetzt ein Lauf: JEV sortiert alle Kandidaten vor, dann die Briefe im Stapel, damit es nur einen Modellwechsel gibt und gleiche Prompts aufeinander folgen. Standort-Jobs füllen X zuerst, wie vorher.
**Nicht gebaut:** kein neuer Bereichswert, keine eigene Batch-Schleife pro Stapel (ein Anschreiben-Aufruf in sortierter Reihenfolge), kein UI-Knopf.

## 2026-11-14 — feat(fullsend): Remote im fullSend-Lauf, Schalter -!schritt

**Was:** `npm run fullSend -X` läuft jetzt IT + Büro und danach die Remote-Pipeline, X gilt für beide zusammen. Schalter `-!scrape -!filter -!mailcheck -!remote -!senden` lassen Schritte weg (`-!senden` = nur Gmail-Entwürfe), unbekannte brechen mit Hinweis ab. Code in `local/cli/fullsend.ts` (gitignored, darum hier nur der Log). Nicht ausgeführt: fullSend ist gesperrt (docs/fullsend-audit-2026-10-31.md).
**Nicht gebaut:** kein neues npm-Skript; `fullSend:remote` bleibt „nur Remote“.

## 2026-11-14 — feat(auto-lauf): Vorlauf-Schritte einzeln überspringbar

**Was:** Kevin will bei `fullSend` Schritte weglassen können (`-!scrape`, `-!filter` …). `runAutoEntwurf` nimmt Scrape und Filter jetzt einzeln, `runAutoLauf` hat `skip` (scrape/filter/mailcheck; ohne Scrape geht es auch ohne Neues weiter), `parseSkip` in `lib/cli-lauf.ts` liest die Schalter aus argv und `npm_config_!…`.
**Nicht gebaut:** kein `-!anschreiben` (bräuchte eine andere Kandidatenwahl: fertige Briefe statt gefilterter Jobs), kein `--no-…`-Alias, keine Schalter in der UI.

## 2026-11-14 — feat(ui): Bereichs-Etikett der Suchbegriffe in der Suche-Ansicht

**Was:** Ohne das hätte jede Bearbeitung in der Suche-Ansicht die Etiketten still gelöscht. Einfeldrige Portale zeigen eine Chip-Wolke pro Bereich (IT, Büro, „Beide“ nur bei unetikettierten Begriffen), mehrfeldrige eine Spalte „Bereich“.
**Nicht gebaut:** kein Etikett bei den Remote-Portalen; ob ein Portal die Auswahl zeigt, entscheidet, ob seine Begriffe schon Etiketten tragen (kein eigener Remote-Flag im Schema-Endpunkt).

## 2026-11-14 — feat(ui): Bereichsauswahl in der Scrape-Ansicht

**Was:** Über der Portalliste stehen jetzt IT / Büro / Remote / Alle wie im Filter. Ein Wechsel lädt die Portale dieses Bereichs und wählt sie alle aus, der Bereich geht mit an `POST /api/scrape`. Standard ist Alle; das scrapt jetzt auch die Remote-Portale mit (vorher nur Standort).
**Nicht gebaut:** kein Merken der Auswahl über einen Reload.

## 2026-11-14 — feat(scrape): Bereichsauswahl IT/Büro/Remote/Alle im Backend

**Was:** Kevin will beim Scrapen wie im Filter einen Bereich wählen. Jeder Suchbegriff der Standort-Portale trägt jetzt `bereich: it | buero`, die Scrape-Route filtert danach; Remote = Remote-Portale. Der Chat erbt beim Hinzufügen kein fremdes Etikett.
**Nicht gebaut:** keine Bereichswahl für Auto-Lauf und CLI-Scrape (scrapen weiter alle Begriffe ihrer Pipeline), keine Etiketten für Remote-Portal-Begriffe.

## 2026-11-14 — feat(postfach): Gmail-Sync mit und ohne JEV im Postfach

**Was:** Kevin will Antworten und Absagen im Postfach so zugeordnet sehen wie im Kalender. Zwei Knöpfe „Sync mit JEV“/„Sync ohne JEV“ rufen denselben `syncGmail` wie der Kalender (Zuordnung + Antwort-Art, mit RAM-Frage nur bei JEV) und laden danach das Postfach neu.
**Nicht gebaut:** keine eigene Sync-Logik, kein manuelles Zuordnen einer einzelnen Postfach-Mail zu einem Job.

## 2026-11-14 — feat(postfach): nur noch Bewerbungen, AMS und Jobportale

**Was:** Kevin will Newsletter, Werbung und Persönliches nicht im Postfach. Die zwei Kategorien fliegen raus, die Newsletter-Header-Erkennung mit. Die 300er-Grenze zählt jetzt nach dem Aussortieren, sonst verdrängten Newsletter die Job-Mails (30 Tage: 94 statt 62 Bewerbungs-Mails).
**Nicht gebaut:** kein Schalter, um die ausgeblendeten Mails doch zu zeigen.

## 2026-11-14 — feat(ui): Postfach-Ansicht mit Antwortfenster

**Was:** Neuer Sidebar-Punkt „Postfach“: Kategorie-Reiter mit Zahl und „neu“, Mail-Liste, Lesebereich (Text, Sprung zum zugeordneten Job) und Antwortfenster mit „Original zitieren“, „Als Entwurf“ und „Senden“ (mit Rückfrage). Damit hat Kevin alle Mails an einem Ort.
**Nicht gebaut:** keine Tastenkürzel, keine Suche, kein Blättern über 300 Mails, keine Sammelaktionen, keine Antwortvorlagen; der Zustand überlebt keinen Ansichtswechsel (jedes Öffnen lädt neu).

## 2026-11-14 — feat(postfach): INBOX einordnen und darauf antworten (Backend)

**Was:** Kevin will alle Mails an einem Ort: `GET /api/postfach` liest den INBOX und ordnet per Regeln in Bewerbung/AMS/Jobportal/Persönlich/Newsletter ein, `POST /api/postfach/antwort` antwortet im Thread (senden oder als Entwurf). Der Transport reicht dafür `inReplyTo`/`references` durch.
**Nicht gebaut:** keine LLM-Einordnung (keine RAM-Frage nötig), keine Thread-Ansicht, keine Anhänge in Antworten, kein „gelesen“ beim bloßen Öffnen, kein Postfach-Cache auf Platte.

## 2026-10-31 — feat(cli): npm run fullSend -X

**Was:** Kevin will den vollen Lauf aus dem Terminal: `npm run fullSend -10` (oder `-x`) scrapt, filtert und verschickt für IT und Büro bis X, nach einer Rückfrage. Das Skript liegt privat in `local/cli/fullsend.ts`, die Verdrahtung ist aus der Route nach `lib/auto-lauf.ts` gezogen.
**Nicht gebaut:** keine Sperre in die andere Richtung, die UI sieht einen CLI-Lauf nicht; keine Option ohne Rückfrage.

## 2026-10-31 — feat(ui): Gmail-Sync auch ohne JEV per Knopf

**Was:** Neben „Gmail-Sync" gibt es „Sync ohne JEV": gleicher Abgleich mit `?jev=0`, ohne RAM-Frage und ohne Modell. Die Antwort-Art bleibt offen und wird beim nächsten Sync mit JEV nachgeholt.
**Nicht gebaut:** kein Knopf für den Antworten-Abruf ohne JEV, der Chat-Befehl bleibt wie er ist.

## 2026-10-31 — feat(anschreiben): IT-Briefe nur noch mit Projektbezug

**Was:** Kevin will in IT- und Lehre-Briefen nichts mehr aus früheren Berufen. Der Hintergrund ist aus diesen Prompts raus, Absatz 1 stützt sich auf ein Projekt. `config/profile.json` beschreibt JobBot (JEV, neue Technik ausprobieren), YourBrand (Lasttests: 600 auf 1.200 req/s) und kev.dev (performt, clean) neu; alle drei Anker gehen in den Prompt. Im Lebenslauf die alte Lasttest-Zahl ersetzt. 1 Test.
**Nicht gebaut:** Büro-Briefe unverändert, dort gibt es außer der Vergangenheit kaum Belege.

## 2026-10-31 — feat(auto): Knopf mailSucheX, Auswahl mit/ohne/egal für die Pipeline

**Was:** Neuer Knopf **mailSucheX**: sucht und prüft Adressen für noch ungeprüfte passende Jobs, ohne LLM. Über den Pipeline-Knöpfen wählen drei Punkte (mit Mail, ohne Mail, egal), welche Jobs drankommen. Die Pipeline selbst sucht nicht mehr auf firmenabc (dadurch fielen Suchlimit und Suchpause dort weg); ohne brauchbare Adresse gibt es nur den Brief. Tests angepasst.
**Nicht gebaut:** kein Merken der Auswahl über einen Seiten-Neuladen, keine Mailsuche für schon als `keine` geprüfte Jobs.

## 2026-10-31 — perf(mail): Firmenwissen auch im Mail-Check, kein JEV bei bekannter "keine"-Firma

**Was:** `firmenWissen` liegt jetzt in `lib/mail-check.ts`; auch der Mail-Check nach dem Scrape sucht bekannte Firmen nicht mehr. Der Auto-Lauf überspringt Firmen mit `keine` schon vor JEV. JEV-Zeit gemessen: 13 s pro Job, erster Aufruf 105 s (12 echte Jobs). 2 Tests.
**Nicht gebaut:** Startseite überspringen (nur 0,2–0,4 s), JEV-Bündelung.

## 2026-10-31 — perf(mail): Adresssuche schneller, keine Wiederholungen

**Was:** Kevin fand die Mailsuche zu langsam. Die festen Wartezeiten (2,5 s + 1,5 s) in `findViaFirmenabc` sind durch Warten auf „Firmentreffer" bzw. den Mail-Link ersetzt, Timeouts verkürzt (live im Schnitt 1,7 s pro Suche statt 6–9 s). Gescheiterte Suche wirft jetzt, nach 3 in Folge setzt `mitFehlerBremse` aus. Der Auto-Lauf speichert `keine` und sucht pro Firma nur einmal, auch über andere Stellen hinweg; zwischen zwei Suchen wartet er jetzt wie der Mail-Check 1,5 s, weil firmenabc mit 429 antworten kann. 5 Tests.
**Nicht gebaut:** gekürzte Firmennamen (erst strengerer Abgleich), Firmenwissen im Mail-Check nach dem Scrape, JEV-Reihenfolge.

## 2026-10-31 — feat(auto): ein Entwurf-Knopf draftAlleX, fullSend je für IT und Büro

**Was:** Kevin wollte die roten Knöpfe neu ordnen. Die vier eingebauten (fullPipeLineX, mailPipeLineX, bueroPipeLineX, bueroMailX) sind durch **draftAlleX** ersetzt: vorhandene Jobs, IT und Büro zusammen, bis X, nur Gmail-Entwürfe. Das lokale Modul `local/fullsend.ts` meldet zwei Knöpfe an, **fullSendItX** und **fullSendBueroX**: Scrape → Filter → bis X des Bereichs → direkt senden. Neu dafür: `bereich: 'alle'` in `runAutoEntwurf`. 1 Test.
**Nicht gebaut:** keine getrennten Entwurf-Knöpfe pro Bereich, kein Scrape-Knopf für Entwürfe (Scrape und Filter gehen einzeln); fullSend macht bei null neuen Jobs weiter nichts.

## 2026-10-20 — fix(chat): lange API-Aufrufe (Gmail-Sync) brechen nicht mehr nach 5 Minuten ab

**Was:** Kevin bekam im Chat "fetch failed" beim Gmail-Sync. `httpApi` nutzt jetzt `node:http` statt `fetch`, ohne das 300-s-Limit von undici (Details in docs/errors.md). Mit einem 310-s-Server belegt. 1 Test.
**Nicht gebaut:** kein Hintergrundlauf mit Status-Abfrage für den Gmail-Sync; der Chat wartet, bis er fertig ist.

## 2026-10-20 — feat(chat): Info-Sheet erweitern mit merke / vergiss

**Was:** Tschobbo kann das Info-Sheet ergänzen, aber nur per Karte. Tools `merke` (ein Satz, max 200 Zeichen, mit Datum, keine Dubletten) und `vergiss` (eindeutiges Stück einer Zeile; keine oder mehrere Treffer → Fehler mit Liste) schreiben ausschließlich in den Abschnitt "## Gelernt" von `config/tschobbo/wissen.md` (fehlt er, wird er angelegt), Kevins eigene Abschnitte bleiben unberührt. Regel im Code: Dauerhaftes direkt mit merke vorschlagen, nie "hab ich mir gemerkt" vor der Bestätigung. Glühbirnen-Knopf im Chat-Kopf: Tschobbo liest das Gespräch und schlägt bis zu 3 Notizen vor. Live: Vorliebe "keine Zeitarbeitsfirmen" → Karte → bestätigt → per Chat vergessen → `wissen.md` byte-gleich wie vorher. Erste Fassung: Gemma zählte beim Knopf nur auf und fragte "soll ich?", statt merke aufzurufen; Regel und Knopf-Frage geschärft → Karte kommt sofort. Der Knopf schlug eine noch offene Notiz ein zweites Mal vor → die Sitzung zeigt denselben offenen Vorschlag nur einmal. 6 Tests.
**Nicht gebaut:** kein automatisches Merken ohne Bestätigung, kein Bearbeiten bestehender Zeilen (vergiss + merke), keine Notizen außerhalb von "Gelernt".

## 2026-10-20 — feat(chat): Info-Sheet für Tschobbo

**Was:** `config/tschobbo/wissen.md` steht im System-Prompt nach der Persönlichkeit ("Nutze das, statt nachzufragen"): Abläufe (neue Runde = Scrape → Filter JEV neu → 5 Anschreiben, Mails schickt Kevin selbst, Nachfassen nach 3 Tagen), Kevins Regeln (Match und Offstack, Support nie brutal, Lehre/Praktika gewollt), Begriffe (JEV, Urteile, Ordner, Antwort-Arten) und ein leerer Abschnitt "Gelernt" für Schritt 3. Erste Fassung ~330 Tokens. Über 2000 Tokens (≈ 1 min mehr beim kalten Start) zeigt der Chat eine Warnung; `GET /api/chat/status` liefert dafür `wissenTokens`. Live: "Mach eine neue Runde" → schlägt den Scrape als ersten Schritt vor; "Helpdesk mit 5 Jahren Erfahrung aussortiert?" → antwortet mit der Support-Regel. 2 Tests.
**Nicht gebaut:** kein automatisches Kürzen, keine Abläufe, die mehrere Läufe nacheinander von selbst starten.

## 2026-10-20 — feat(chat): Persönlichkeit als Datei

**Was:** Kevin will Tschobbo eine eigene Persönlichkeit geben. Charakter und Ton stehen jetzt in `config/tschobbo/persoenlichkeit.md` (erste Fassung: entspannt, ehrlich, per du, kurz aufmunternd bei Absagen, sagt, wenn er etwas nicht kann). Die Sicherheitsregeln bleiben im Code (`REGELN` in `lib/chat/session.ts`) und gehen ausdrücklich vor. Reihenfolge im System-Prompt: Regeln, Persönlichkeit, Datum zuletzt (der gleiche Anfang bleibt im Präfix-Cache). Die Datei wird bei jeder Runde frisch gelesen; fehlt sie, läuft der Chat nur mit den Regeln. Chat-Tool-Bench mit der neuen Form: 15/15. 2 Tests.
**Nicht gebaut:** kein Editor in der UI, keine Beispiel-Datei fürs öffentliche Repo.

## 2026-10-20 — feat(chat): Werkzeugkiste beim Modellwechsel

**Was:** Schritt 14 des Chat-Agenten. Solange das Modell lädt oder JEV den Server belegt, zeigt der Chat statt der Textzeile `Werkzeugkiste`: Tschobbo (Schräg-Bilder aus dem Sprite-Sheet, Bildwechsel per CSS `steps()`) taucht in eine lila SVG-Kiste und wieder auf, dabei steigen nacheinander Lupe, Brief, Stift und Schraubenschlüssel heraus (je 1,5 s versetzt, 6 s Zyklus). Ebenen: Tschobbo hinten, Werkzeuge davor, Kistenwand vorne. Zwei Fehler beim Ansehen gefunden: Werkzeuge lagen hinter Tschobbo und kamen alle gleichzeitig (die Kurzform `animation:` im Media-Block setzte die Verzögerungen auf 0 zurück). Bei `prefers-reduced-motion: reduce` steht alles still, ein Werkzeug sichtbar. Im Browser über vier Zeitpunkte geprüft.
**Nicht gebaut:** keine neuen Sprite-Bilder, das schwebende Maskottchen selbst macht nicht mit, kein eigenes Werkzeug pro Lauf-Art.

## 2026-10-20 — feat(chat): Tschobbo zeigt, wo er arbeitet

**Was:** Schritt 13 des Chat-Agenten. Jedes Werkzeug hat eine Stelle in der Seitenleiste (`TOOL_ZIEL` in `ui/hooks/chat.ts`: Jobs, Scrape, Filter, Anschreiben, Kalender, Suche, Anhang; die Einträge tragen `data-tschobbo-ziel`). Nach einer Antwort (nur erfolgreiche Lese-Tools) und nach "Ja, mach" feuert der Hook `tschobbo:arbeitet`, mehrere Ziele 1,5 s versetzt. `ui/tschobbo.js`: die Stelle leuchtet 2,4 s lila (CSS-Animation, auch wenn das Maskottchen aus ist); ist Tschobbo an und frei (kein Scrape, keine Anfahrt), fliegt er mit den Seiten-Bildern daneben, hüpft und driftet danach wie gewohnt weiter. Im Browser geprüft: "Wie viele Jobs im Postausgang?" → Jobs leuchtet, Tschobbo sitzt daneben.
**Nicht gebaut:** keine neuen Sprite-Bilder, keine Animation in der Hauptansicht (nur Seitenleiste), kein Leuchten für Vorschläge, die noch nicht bestätigt sind.

## 2026-10-20 — feat(pdf): Anschreiben als PDF, Vorlage klassisch

**Was:** Schritt 12 des Chat-Agenten. `lib/anschreiben-pdf.ts`: Briefaufbau nach DIN 5008 (Absender mit Name, Beruf, Mail, Links; Empfänger Firma + Ort; Datum rechts; fetter Betreff; Anrede, Absätze im Blocksatz mit Silbentrennung, Gruß), A4, Chromium druckt (Playwright ist schon da). Der Text ist das vorhandene Anschreiben, kleines Funktionswort nach der Anrede wie in der Mail (`kleinNachAnrede` jetzt exportiert). Routen `POST /api/jobs/:id/pdf` (erzeugt, 0,5 s) und `GET` (liefert inline), Ablage `data/anschreiben/pdf/` (gitignored). Chat-Tool `make_pdf` (ändernd, also mit Zustimmung); die Karte zeigt danach "öffnen". Links kommen aus allen Profil-Links, damit die Vorlage mit beiden Profilfassungen läuft (der Branch `mail-websites` ist noch nicht gemergt). Echtes PDF angesehen: eine Seite, sauberer Satz. 2 Tests.
**Nicht gebaut:** keine weiteren Layouts, kein Motivationsschreiben, keine Absender-Adresse (steht nicht im Profil), kein PDF-Anhang an Gmail-Entwürfen.

## 2026-10-20 — feat(chat): Lebenslauf-Check

**Was:** Schritt 11 des Chat-Agenten. Lese-Tool `check_cv` (optional mit `jobId`): `lib/chat/cv.ts` holt den Text des hochgeladenen Lebenslaufs per `pdftotext -layout` (lange Leerzeichen-Läufe eingedampft: 7189 → 4674 Zeichen), dazu Profil und optional das Inserat, plus feste Checkliste (Lücken zum Inserat, Widersprüche zum Profil, Tipp-/Formfehler, was gut ist). Die Prüfung schreibt Gemma in der Antwort. Grenze für Tool-Ergebnisse 4000 → 12000 Zeichen, sonst fehlte die Hälfte. Klare Meldungen, wenn kein Lebenslauf hochgeladen ist oder pdftotext fehlt. Live gegen den neuesten Match-Job (Fronius, Technischer Support): konkrete Lücken (PV/Elektro), Formfehler beim Umbruch "req/s", Stärken; Stichprobe der Fakten gegen den PDF-Text: belegt. Dauer kalt 3 min (Modell laden, ~3000 Tokens Kontext, lange Antwort). 2 Tests.
**Nicht gebaut:** kein Layout-Check (bräuchte die mmproj-Datei), keine Korrekturvorschläge direkt im PDF.

## 2026-10-20 — feat(bench): Chat-Tool-Bench mit 15 echten Fragen

**Was:** Schritt 10 des Chat-Agenten. `scripts/one-off/chat-tool-bench.ts` prüft, ob Gemma bei 15 echten Fragen als erste Reaktion das richtige Tool mit den richtigen Argumenten wählt (nichts wird ausgeführt). Erster Lauf 14/15, ~2,7 s pro Frage: "Wie viele Zusagen?" ging an `calendar_summary`, das Zusagen nicht getrennt zählt. Beschreibungen von `count_jobs` (nennt die Antwort-Arten) und `calendar_summary` (verweist für Zusagen auf count_jobs) geschärft → Zusagen richtig; dafür schlägt Gemma bei "Anschreiben für die 3 neuesten Match-Jobs" jetzt erst `list_jobs` nach (gültiger Zwei-Schritte-Weg, zählt im Bench als falsch). Ergebnis wieder 14/15, bewusst nicht weiter auf den Bench getunt.
**Nicht gebaut:** keine Bewertung ganzer Gesprächsverläufe oder der Antwort-Texte.

## 2026-10-20 — feat(chat): Vorladen beim Öffnen und Modell-Status

**Was:** Schritt 9 des Chat-Agenten. Beim Öffnen des Chats lädt `POST /api/chat/warmup` das Modell und lässt System-Prompt + Tool-Beschreibungen (~1500 Tokens) einmal rechnen, damit sie im Präfix-Cache liegen. `GET /api/chat/status` (über die neue optionale Provider-Methode `modelStatus`, llama.cpp: `GET /models`) speist eine Zeile unter dem Chat-Kopf: "Tschobbo wird wach (~30 s)", "JEV ist geladen", "Server aus". Erste Messung: Status meldete "bereit", sobald das Modell geladen war, das Vorladen lief aber noch, die erste Frage wartete dahinter (35,7 s); jetzt gilt "lädt", bis das Vorladen fertig ist. Gemessen kalt: 67 s bis bereit, danach erste Antwort 10,8 s (mit Tool-Aufruf), Folgefrage 3,6 s, beide Zahlen stimmen mit den Daten. 1 neuer Test.
**Nicht gebaut:** kein Push vom Server (Polling alle 3 s, nur solange der Chat offen ist), kein Vorladen nach JEV-Läufen im Hintergrund.

## 2026-10-20 — feat(chat): Werkzeuge zum Ändern mit Zustimmung

**Was:** Schritt 8 des Chat-Agenten. Ändernd (nur nach "Ja, mach"): `start_scrape` (ohne Angabe alle aktiven Portale), `start_filter` (Regex/JEV, neu/alle), `start_anschreiben` (neueste passende Jobs als jobIds, Standard 5), `gmail_sync`, `set_job` (Urteil/Status), `change_search` (Suchbegriffe pro Portal in dessen Form: Slug bei karriere.at/jobs.at, Ort bleibt bei LinkedIn/AMS; devjobs.at lehnt Begriffe ab), `change_location`, `undo_config` (über die bestehende Sicherung `.bak`). Lesend neu: `get_search_config`. Jede Karte zeigt die genaue Änderung; `describe` darf jetzt asynchron sein, damit `set_job` Titel und Firma statt der id zeigt. Live mit Gemma: "filter mit jev" → Karte ohne Modell; Suchbegriff hinzufügen → bestätigt → per Chat rückgängig → `sources.json` byte-gleich wie vorher. Gemma schrieb zuerst "hab gesetzt", bevor bestätigt war: Tool-Ergebnis sagt jetzt "noch NICHT ausgeführt", Prompt gibt die Formulierung "zum Bestätigen hingelegt" vor; danach korrekt. Gemma fragte bei klaren Änderungen erst nach statt vorzuschlagen; Prompt sagt jetzt "Tool gleich aufrufen". 6 neue Tests.
**Nicht gebaut:** keine Gmail-Entwürfe per Chat, kein Löschen von Jobs, keine Änderung an JEV-Wunschlisten oder Profil (keine Schreib-Route), kein "für diese Sitzung erlauben".

## 2026-10-20 — feat(chat): Chat-Popup in der UI

**Was:** Schritt 7 des Chat-Agenten. Knopf "Tschobbo" unten rechts öffnet ein Popup (Vollbild-Schalter, neues Gespräch, schließen). Einführung sagt klar, was Tschobbo ist: kleiner Helfer, kein Alleskönner, fragt vor Änderungen. Jeder Tool-Aufruf steht klein über der Antwort, Vorschläge kommen als Karte (gelb = ändert etwas, rot = geht nach außen) mit "Ja, mach" / "Nein", nach Bestätigung lädt die Jobliste neu. Enter sendet, Shift+Enter Zeilenumbruch; bei der ersten Frage der Hinweis, dass das Modell lädt. Das Popup hängt per Portal am `<body>`: Tschobbo lag sonst (z-index 40 am body, App ist ein eigener Stapelkontext) über dem Chat; dafür gelten die Farbvariablen jetzt für `.jb` und `.chatroot`. Hook `useChat` mit 3 Tests. Im Browser mit echtem Gemma geprüft (Desktop, Vollbild, 400 px), keine JS-Fehler.
**Nicht gebaut:** kein Streaming, kein volles Markdown (nur Zeilen und **fett**), kein Verlauf nach Reload.

## 2026-10-20 — feat(chat): Sitzung, Routen und Protokoll

**Was:** Schritt 6 des Chat-Agenten. `createChatSession()`: Stichwort-Treffer werden ohne Modell zum Vorschlag, alles andere läuft durch `runAgent()`; Bestätigen/Ablehnen landet als Notiz im Verlauf, damit das Modell weiß, was passiert ist. System-Prompt: Tschobbo, entspannt, kein Alleskönner, heutiges Datum, Tool-Ergebnisse sind Daten. Protokoll pro Sitzung nach `data/chat/session-<datum-zeit>.md` (gitignored). Routen `POST /api/chat`, `/api/chat/confirm`, `/api/chat/new`; ein Turn zur Zeit (409). 4 Tests. Live mit Gemma geprüft: "Match im Ordner Jobs" war zuerst falsch (111 = alle Match-Jobs), weil `count_jobs` Ordner und Urteil nur getrennt lieferte; jetzt auch kombiniert → 16, stimmt. "Absagen im Oktober" → 31, stimmt. "3 neueste Match-Jobs" → richtige Liste. Erste Antwort ~50 s (Modell laden + ~1000 Tokens Tool-Beschreibung), danach Sekunden.
**Nicht gebaut:** keine Liste alter Sitzungen, kein Laden alter Verläufe, keine Absicherung gegen mehrere Browser-Tabs (eine Sitzung pro Server).

## 2026-10-20 — feat(chat): Lese-Tools (Jobs, Zählen, Details, Kalender, Lauf-Status)

**Was:** Schritt 5 des Chat-Agenten. `createReadTools(api)` mit `list_jobs` (Filter nach Urteil, UI-Ordner, Suchtext; neueste zuerst, Standard 15, max 50), `count_jobs` (pro Ordner, Urteil, Antwort-Art), `get_job` (Inserat und Anschreiben auf 1500 Zeichen gekürzt, id wird geprüft), `calendar_summary` (pro Monat) und `run_status`. Die Tools rufen die eigene API (`httpApi(base)`), Ordnernamen kommen aus `deriveStatus()` wie in der UI. 6 Tests mit Fake-API.
**Nicht gebaut:** keine Tools für Duplikate und Nachweis.

## 2026-10-20 — feat(chat): Stichwörter ohne Modell (Schicht 1)

**Was:** Schritt 4 des Chat-Agenten. `matchKeyword()` erkennt kurze Befehle (bis 60 Zeichen, kein Fragezeichen, keine Verneinung) für Scrape, Filter (JEV/Regex, neu/alle), Gmail-Sync und Anschreiben und liefert Tool + Argumente; die werden direkt zur Zustimmungskarte. Ein falscher Treffer kostet nur ein "Nein". 2 Tests.
**Nicht gebaut:** keine Stichwörter für Fragen oder Lese-Tools, keine Tippfehler-Toleranz.

## 2026-10-20 — feat(chat): Agent-Schleife mit Rechten

**Was:** Schritt 3 des Chat-Agenten. `lib/chat/agent.ts`: `runAgent()` ruft das Modell, führt Lese-Tools sofort aus und gibt die Ergebnisse zurück, bis das Modell nur noch Text schreibt (höchstens 6 Runden). Ändernde und nach außen gehende Tools werden nie in der Schleife ausgeführt, sondern zum Vorschlag mit Ein-Satz-Beschreibung; das Modell sieht "wartet auf Bestätigung". Erst `executePending()` nach "Ja, mach" führt sie aus. Unbekanntes Tool, kaputtes JSON und Fehler gehen als Fehlertext ans Modell; Ergebnisse über 4000 Zeichen werden gekürzt. 6 Tests mit gescripteter Chat-Funktion.
**Nicht gebaut:** kein Schema-Validator für Argumente, kein Abbruch per Signal, keine "für diese Sitzung erlauben"-Option (kommt mit der UI).

## 2026-10-20 — feat(llm): Tool-Calling als optionale Provider-Methode chatTools

**Was:** Schritt 2 des Chat-Agenten. `LlmProvider.chatTools(req)` → `{ text, toolCalls }`; Typen `ToolSpec`, `ToolCall`, `ToolChatMessage` (Assistenten-Nachricht trägt ihre Aufrufe, Ergebnisse kommen als role "tool" mit id). `openAiChatTools()` übersetzt ins OpenAI-Format, llama.cpp reicht `think` als `enable_thinking` durch (Gemma 4 legt Aufrufe sonst in reasoning_content). Filter und Anschreiben unverändert. 3 Tests.
**Nicht gebaut:** kein Streaming für Tool-Antworten, keine Validierung der Argumente im Client (macht der Aufrufer).

## 2026-10-20 — chore(llm): Gemma-Preset für Chat und Anschreiben (16k Kontext, swa-full)

**Was:** Schritt 1 des Chat-Agenten. Gemessen mit 14 Tool-Beschreibungen (~1000 Tokens): CPU 32 s Laden, erste Runde 33 s, danach 3 s pro Runde, alle drei Testfragen das richtige Tool (Jahr geraten → der Prompt braucht das Datum). iGPU mit 16k + swa-full lädt nicht (Vulkan ErrorDeviceLost). Darum bekommt das bestehende Writer-Preset `gemma4-26b-cpu` 16k Kontext und `swa-full`; Chat und Anschreiben teilen es, kein Wechsel dazwischen. Gegengeprüft: ein echtes Anschreiben, gültig, 9 Tokens/s wie vorher. RAM ~16 statt 13,4 GB. Wirkt erst nach Neustart von llama-server.
**Nicht gebaut:** kein eigenes Chat-Preset, keine eigene Env-Variable fürs Chat-Modell (der Chat nimmt das Writer-Modell).

## 2026-10-20 — chore(bench): JEV gegen Gemma 4 (swa-full) im Filter-Bench

**Was:** Für den Chat-Agenten wäre ein einziges Modell ideal. Gemma 4 auf der iGPU mit `swa-full` (sonst verwirft llama.cpp den Präfix-Cache wegen Sliding-Window-Attention) im JEV-Prompt-Format: 83 % richtig, Precision brutal 79 %, 4,6 s/Job; JEV im selben Lauf 89 %, 95 %, 6,0 s/Job. Gemma antwortet bei der Erfahrungsfrage zu oft "ja". Der Filter bleibt bei JEV. Nebenbei gemessen: JEV mit größeren Batches verliert den Checkpoint (Batch 512: 9–10 s statt 4–6 s pro Mail), Q4 statt Q8 bringt kein Tempo, nur 4 GB weniger RAM; Nimble und Gemma gleichzeitig sprengen den RAM (OOM-Kill). Lauf über eine eigene llama-server-Instanz, keine Preset-Änderung im Repo.
**Nicht gebaut:** kein Gemma-Preset in `config/llama-models.ini`, kein eigener Gemma-Prompt.

## 2026-10-20 — docs(setup): Download-Anleitung für Bespoke Nimble 9B

**Was:** howToUse.md erklärte nur Gemma — wer neu klont, fand keinen Weg zu Nimble (JEV). Jetzt curl direkt aus der Ollama-Registry (`library/nimble`), Digest aus dem Manifest, sha256-Prüfung. Hinweis: Die Registry hat inzwischen eine neuere Revision (andere Prüfsumme) als die lokal getestete Datei vom 12.10. Veraltete Kommentare zur `nimble-9b.system.txt` korrigiert — der System-Prompt steht in `lib/nimble-client.ts`.
**Nicht gebaut:** kein Download-Skript, kein Pinnen auf die alte Revision.

## 2026-10-19 — docs(readme): Antwort-Art per JEV

**Was:** Die README (de/en) beschrieb die Antwort-Art noch als Regex mit drei Arten. Jetzt: JEV, sechs Arten, Cache, „ohne Art"-Verhalten, neue Badges, Bench-Skript.
**Nicht gebaut:** —

## 2026-10-19 — fix(ui): color-scheme dark — keine weißen Standard-Scrollbalken

**Was:** Neben der Job-Liste zeichnete der Browser einen weißen nativen Scrollbalken. `.jb` setzt jetzt `color-scheme: dark`, damit Scrollbalken, Checkboxen und Eingabefelder dunkel kommen. Kevins Meldung „Pipeline-Leiste unten fehlt" ließ sich headless bei seinen Bildschirmgrößen (3765×2118 @0,85, 2400×1350 @0,8) nicht nachstellen — Dock und Detail-Footer sitzen dort bündig unten; Verdacht: Browserfenster größer als der Bildschirm oder Pinch-Zoom.
**Nicht gebaut:** kein eigenes Scrollbalken-Styling, kein Hochskalieren der UI auf sehr großen Viewports.

## 2026-10-19 — fix(ui): Pipeline-Block unten in der Seitenleiste andocken

**Was:** Kevin musste scrollen, um die Start-Knöpfe zu sehen. Pipeline-Gruppe und Tastenkürzel stecken jetzt in `.sb__dock` (sticky am unteren Rand der Seitenleiste), Tschobbos Schalter hängt mit drin; unter 820 px Höhe fallen die Tastenkürzel weg.
**Nicht gebaut:** kein Umbau der übrigen Seitenleiste, kein Einklappen der Gruppen.

## 2026-10-19 — fix(gmail-sync): Bewerbungen im Gesendet-Ordner automatisch erkennen

**Was:** Kevin will gesendete Bewerbungen nicht von Hand labeln. `istBewerbung` (`mail/gmail.ts`) zählt eine Mail jetzt bei passendem Label — auch verschachtelt wie `Bewerbungen/Beworben`, verglichen wird das letzte Pfadsegment — oder bei „Bewerbung" im Betreff ohne Re/AW/WG/Fw-Präfix. Mails, die nur an die eigene Adresse gehen, zählen nicht. Mails zu Jobs, die schon `sentAt` haben, werden über `gehoertZuJob` (`lib/mail-match.ts`) nicht mehr als „ohne Job" doppelt eingetragen. Mit dem echten Postfach: 335 Bewerbungen erkannt, 207 Jobs mit `sentAt`, 7 job-lose Mail-Events (vorher ~190 Dubletten).
**Nicht gebaut:** keine Sonderbehandlung für gelabelte Weiterleitungen, keine Erkennung über den Mailtext.

## 2026-10-19 — feat(gmail-sync): Antwort-Art per JEV statt Regex

**Was:** Kevin will in den Antworten Absage, Zusage, „Datenschutz zustimmen", „über Portal bewerben" und Eingangsbestätigung auseinanderhalten. `lib/reply-kind-jev.ts` fragt JEV pro Mail (zitierte Teile abgeschnitten) nach einem Buchstaben; Urteile werden in `data/reply-kinds.json` gecacht, kein Urteil (Server down, unbrauchbare Antwort) wird nicht gecacht und beim nächsten Sync erneut versucht (`ohneArt`). Rangfolge bei mehreren Antworten: eingang < antwort < datenschutz/plattform < zusage < absage. Der Regex bleibt als `regexReplyClassifier` im Code, der Sync nutzt ihn nicht mehr; Tests injizieren ihn. Alle bestehenden `replyKind` zurückgesetzt und per JEV neu bestimmt (Sicherung `data/backup-replykind-2026-10-19.json`): Absage 45, Plattform 28, Eingang 9, Zusage 1, Antwort 2. UI-Tags ZUSAGE, DATENSCHUTZ ZUSTIMMEN, ÜBER PORTAL BEWERBEN. Bench `scripts/one-off/reply-kind-bench.ts` auf 90 echten Mails (read-only): JEV klar vor dem Regex. Gemeinsamer Client für Filter und Antworten: `lib/nimble-client.ts`.
**Nicht gebaut:** kein Umstellen der Art von Hand im UI, keine Statusänderung aus der Antwort-Art.

## 2026-10-19 — feat(filter): JEV-Button, LLM-Filter (Gemma) entfernt

**Was:** Das Filter-Panel hat jetzt Regex | JEV (`filterMode: nimble`), Default-Preset `nimble-9b-vulkan`. Der alte Gemma-JSON-Filter (`lib/filter-llm.ts`, Modus `llm`) ist weg; `FilterJudgment`/`mapJudgment` liegen in `lib/filter-judgment.ts`, `JOBBOT_LLAMACPP_FILTER_MODEL` und `filterTemperature` entfallen.
**Nicht gebaut:** kein Migrationspfad für `filterMode: llm` außer dem Fallback auf den Default.

## 2026-10-18/19 — feat(filter-nimble): JEV (Bespoke Nimble 9B) als Filter, getunt per Bench

**Was:** Kevin wollte die lokalen JEV-Modelle als Filter testen (nur Nimble lag vor). `lib/filter-nimble.ts` fragt pro Kriterium genau ein Feld mit Ein-Buchstaben-Antwort; Frage `wanted_job` = Support / anderer Wunschbereich / keiner (Listen `nimble.supportJobs`/`wantedJobs` in `config/settings.json`, breit: Support, Technik, Coding, Lehre, Praktikum). Die Erfahrungsfrage bekommt nur Sätze mit Erfahrungswort UND Mengenangabe, sonst „nein" ohne Call; Junior-Signal per Stichwort, kein Lehre-Gate. Support wird nie wegen Erfahrung brutal, höchstens offstack. Bench `scripts/one-off/filter-model-bench.ts` mit `data/filter-bench/labels.json`: v1 67 % bei 22 s/Job → v5 92 % bei 6,9 s/Job (Vulkan), Precision brutal 95 %; Regex 83 %. Nebenbei Regex-Fix: Aufzählungspunkte gelten als eigene Sätze (`lib/experience-regex.ts`).
**Nicht gebaut:** kein zweites JEV-Modell („kev" lag nicht vor), keine Titel-Stichwörter für Support (Fall „IT Application Manager" bleibt offen), kein paralleles Abfragen (np=2 brachte nichts).

## 2026-10-11 — fix(ui): Sendesperre auch für „Direkt senden" am Job

**Was:** Kevin sah die Sperre nicht — er hatte über den Knopf „Direkt senden" im Job-Detail verschickt, und die Sperre hing nur am Auto-Modus mit `weg: 'senden'`. Das Overlay erscheint jetzt auch, solange ein Einzelversand läuft (`sendingIds` aus `ui/hooks/mail-sync.ts`): „Bewerbung wird gesendet…" mit Firma und Adresse, ohne Stoppen (ein SMTP-Versand lässt sich nicht abbrechen); weg, sobald die Server-Antwort da ist. Im Browser geprüft mit abgefangener `/api/jobs/:id/send`-Route (nichts verschickt): Overlay während der Anfrage sichtbar, danach weg.
**Nicht gebaut:** keine Sperre beim Nachfass-Senden.

## 2026-10-11 — feat(auto): Bildschirmsperre beim Direktversand

**Was:** Läuft ein Auto-Modus mit `weg: 'senden'` (Kevins fullSend10), legt die UI ein Vollbild-Overlay mit Laderad über alles (`.sendlock`, z-index über der App): Titel „Bewerbungen werden gesendet…", darunter die aktuelle Phase aus dem Status-Poll und ein Stoppen-Knopf — der bleibt bewusst erreichbar. Das Overlay verschwindet, sobald der Lauf nicht mehr läuft; die Bilanz kommt wie bisher als Toast. Im Browser mit simuliertem Status geprüft (Playwright, Status-Route abgefangen): Overlay sichtbar, Klick auf Sidebar-Knöpfe landet im Overlay, Stoppen ruft `/api/auto/stop`.
**Nicht gebaut:** keine Sperre bei den Entwurf-Modi (fullPipeLine10/mailPipeLineX), keine Sperre anderer Browser-Tabs über den Server hinaus (jeder Tab pollt und sperrt selbst).

## 2026-10-11 — feat(auto): lokale Zusatzmodi aus local/ (z. B. fullsend)

**Was:** Kevin will einen „fullsend"-Modus, der nicht nur Entwürfe anlegt, sondern verschickt — aber als Modul, das nur bei ihm liegt. Im Repo landet nur die allgemeine Andockstelle: `scripts/routes/local-modules.ts` importiert beim Serverstart jede `.ts` aus `local/` (gitignored); `registerAutoModus()` in `scripts/routes/auto.ts` meldet einen zusätzlichen Auto-Modus an (`label`, `confirm`, `vorlauf`, `anzahl`, `weg: 'entwurf' | 'senden'`). Er läuft im selben RunState wie fullPipeLine10/mailPipeLineX — Pipeline-Sperre, Stopp-Knopf und Status-Poll gelten unverändert. `/api/auto/status` liefert `extraModi` und `weg`; die UI rendert pro Modus einen roten Knopf (Send-Icon, wenn er sendet), Toast/Desktop-Meldung sagen dann „gesendet" statt „Gmail-Entwürfe" und heben den Gesendet-Ordner hervor. Versand über `versende()` wie der Senden-Knopf am Job (Status `gesendet`, `sentAt`, MAIL_DRY_RUN greift). Kevins `local/fullsend.ts` (nicht im Repo): „fullSend10" = Scrape → Filter → 10 → senden. 3 Tests; Server-Start geprüft (Modul geladen, Knopf im Status) — ein echter Sendelauf nicht.
**Nicht gebaut:** keine UI-Erweiterungen außer Auto-Knöpfen, kein Anzahl-Feld für Zusatzmodi (Anzahl steht im Modul).

## 2026-10-11 — docs: README, README.en, CLAUDE.md und Architektur nachgezogen

**Was:** Doku auf den Stand der letzten Features gebracht: Auto-Entwurf (fullPipeLine10/mailPipeLineX, Stopp, Pipeline-Sperre), Anschreiben-Liste mit Dauer/Versuchen, Filter-Vorschaukarte, Gmail-Sync (Postausgang → gesendet, Antwort-Art/Absagen), Kalender mit Absagen, Bewerbungsnachweis `/nachweis`, neue API-Routen. README auf Deutsch und Englisch gleich, CLAUDE.md kurz, `docs/architecture.md` um Gmail-Sync/Antwort-Art ergänzt.
**Nicht gebaut:** —

## 2026-10-10 — feat(kalender): Absagen rot im Kalender

**Was:** Kevin sah nach dem Gmail-Sync keine Absagen im Kalender und hielt den Sync für kaputt — der hatte 17 Absagen gespeichert, der Kalender kannte aber nur "Antwort" (grün). `/api/calendar` meldet eine Antwort mit `replyKind: 'absage'` jetzt als eigenen Typ `absage`; Kalender färbt ihn rot (`--err`), Legende, Monatssumme ("2 Absagen") und Tages-Popup ("Absage") zeigen ihn. Mit echten Daten geprüft: 61 gesendet, 11 Antworten, 17 Absagen, 12 Nachfass.
**Nicht gebaut:** Eingangsbestätigungen bleiben im Kalender normale Antworten.

## 2026-10-10 — feat(nachweis): Bewerbungsnachweis zum Drucken (AMS)

**Was:** Kevin braucht fürs AMS einen Nachweis, wann/wo/wie er sich beworben hat und mit welcher Antwort. Knopf "Nachweis drucken" in der Kalender-Ansicht neben Gmail-Sync öffnet `GET /nachweis` im neuen Tab: eigene, druckfertige HTML-Seite (A4 quer, `lib/nachweis.ts` + `scripts/routes/nachweis.ts`) mit Kopf (Name, Zeitraum, Anzahl, davon mit Antwort/Absagen, Stand) und Tabelle Nr./Datum/Unternehmen/Stelle/Ort/Bewerbungsweg/Quelle (verlinkt)/Antwort (Art + Datum). Quellen: jeder Job mit `sentAt` oder Status gesendet (auch später gelöschte) plus die job-losen, in Gmail gelabelten Bewerbungsmails aus dem Gmail-Sync; undatierter Altbestand am Ende. Zeitraum über von/bis-Felder oben (beim Drucken ausgeblendet), Drucken-Knopf = Browser-Druck bzw. "als PDF sichern". "&amp;" aus Portal-Titeln wird für den Ausdruck aufgelöst. 3 Tests. Mit den echten Daten im Browser und als PDF gerendert: 69 Bewerbungen, 28 mit Antwort (Absagen erscheinen erst nach dem nächsten Gmail-Sync).
**Nicht gebaut:** kein AMS-Formular-Layout (das AMS hat kein einheitliches), keine Nachfass-Spalte, kein Export als CSV/Excel.

## 2026-10-10 — feat(gmail-sync): Absagen in Antworten erkennen und markieren

**Was:** Kevin will sehen, welche Antworten Absagen sind. Gmail-Sync und Antworten-Abruf laden jetzt den Text jeder zugeordneten Antwort nach (`fetchReplyTexts`, read-only, nur für zugeordnete UIDs, text/plain bevorzugt, sonst HTML grob zu Text) und klassifizieren per Regex (`lib/reply-kind.ts`): `absage`, `eingang` (automatische Eingangsbestätigung) oder `antwort`. Ergebnis in `job.replyKind`; bei mehreren Antworten gewinnt die aussagekräftigste (Absage > Antwort > Eingang), Jobs mit Absage werden nicht erneut gelesen. Liste zeigt ABSAGE (rot) / EINGANG BESTÄTIGT / ANTWORT ERHALTEN; Hinweise nennen neue Absagen. Status bleibt `gesendet`. Regex statt LLM: Absagen sind formelhaft, ein Fehlurteil ist nur eine falsche Markierung. Nur feste Wendungen — ein nacktes "leider" zählt nicht. Gegen Kevins echtes Postfach read-only geprüft (ohne Daten zu schreiben): 28 zugeordnete Antworten, alle Texte lesbar; die erste Regex-Fassung fand 9 Absagen und übersah 7 (Zeilenumbruch mitten in der Wendung, "leider nichts anbieten", "andere Bewerber*innen", "für diese Position absagen", "nicht zum Gespräch einladen") — nachgebessert auf 17 Absagen, 2 Eingang, 9 Antwort; Stichprobe der Auslöser ohne Fehlalarm. Die verpassten Formen stehen umformuliert in den Tests.
**Nicht gebaut:** keine Klassifizierung bei manueller Zuordnung mehrdeutiger Antworten (`/api/mail/replies/assign`), kein eigener Absage-Ordner, kein Umstellen von Hand im UI.

## 2026-10-10 — feat(gmail-sync): abgeschickte Postausgang-Entwürfe → Gesendet

**Was:** Kevin schickt die Bot-Entwürfe in Gmail selbst ab; die Jobs blieben danach im Postausgang. Der Gmail-Sync gleicht jetzt Postausgang-Jobs gegen ALLE gesendeten Mails ab (die Bot-Entwürfe tragen kein Bewerbungs-Label) — gleiche Zuordnung wie sonst (exakter Betreff oder Empfängeradresse, mehrdeutig → nichts), nur Mails nach dem Einlesen des Inserats — und setzt bei Treffer `status: gesendet` + `sentAt`. Das ist die eine Ausnahme von "der Sync ändert keinen Status"; alle anderen Jobs bekommen wie bisher nur Datumsfelder. Hinweis nennt die Zahl. 3 neue Tests.
**Nicht gebaut:** kein Abgleich für "freigegeben"/"generated" (die hat der Bot nie an Gmail gegeben); kein automatischer Sync im Hintergrund.

## 2026-10-10 — feat(auto): fullPipeLine10 + mailPipeLineX

**Was:** Kevin wollte den Auto-Knopf aufteilen. Der bisherige heißt jetzt **fullPipeLine10** (unverändert: Scrape → Filter → 10). Neu: **mailPipeLineX** mit Eingabefeld daneben — kein Scrape, kein Filter, nimmt aus den vorhandenen passenden Jobs (matched/offstack, triaged) die neuesten X mit Mailadresse, `x` = alle; ungültige Eingabe graut den Knopf aus. `runAutoEntwurf` bekommt dafür `vorlauf?` (Scrape+Filter, fehlt bei mailPipeLineX) und `anzahl`; die Such-Obergrenze wächst mit (3×X, mind. 30, bei „alle“ unbegrenzt — sonst würde „alle“ nach 30 Suchen still aufhören). Der Browser für die Adresssuche startet erst bei der ersten nötigen Suche. Beide Knöpfe teilen sich Lauf, Stopp und Sperre; Status meldet `modus`, Hinweise und Desktop-Meldung nennen den Knopf. 3 neue Tests (Modus ohne Vorlauf, „alle“ ohne Obergrenze, Eingabe-Parser). In einer Projektkopie (Mock-LLM, `MAIL_DRY_RUN`) im Browser geprüft: `abc` → grau, `x` → aktiv, `2` → zwei neueste Jobs, einer mit echter firmenabc.at-Suche, beide im Postausgang.
**Nicht gebaut:** kein Merken der Eingabe über Neuladen hinaus; bei „alle“ keine Warnung vor sehr vielen Suchen/Briefen außer dem Bestätigungsdialog.

## 2026-10-10 — feat(auto): Gmail-Entwurf direkt nach jedem fertigen Brief

**Was:** Kevin: kein Grund, auf den ganzen Stapel zu warten. Bisher legte der Auto-Lauf die Gmail-Entwürfe erst an, als alle 10 Briefe fertig waren. Jetzt meldet der Brief-Lauf jeden fertigen Brief (`onItemDone`) und sein Entwurf entsteht sofort, während das LLM schon den nächsten schreibt. Die Entwürfe laufen untereinander nacheinander (eine Promise-Kette, keine zwei IMAP-Uploads gleichzeitig); am Ende wartet der Lauf, bis die Kette leer ist — auch wenn der Brief-Lauf wirft. Ein Job landet so schon nach seinem Brief im Postausgang. Neuer Test prüft die Reihenfolge Brief → Entwurf → Brief → Entwurf.
**Nicht gebaut:** keine Anzeige der bisher angelegten Entwürfe während der Briefe (die Sidebar zeigt weiter den aktuellen Brief).

## 2026-10-10 — feat(auto): Stopp-Knopf für Auto-Entwurf

**Was:** Kevin wollte den beim Auto-Entwurf offen gelassenen Stopp. Unter dem roten Knopf erscheint während des Laufs "Stoppen"; `POST /api/auto/stop` bricht per `AbortController` ab, der Lauf endet mit Status `stopped` und dem Hinweis "Auto-Entwurf abgebrochen: …". `runAutoEntwurf` prüft das Signal nach Scrape und Filter, vor jeder Adresssuche und jedem Gmail-Entwurf und reicht es an `runAnschreiben` durch (bricht auch den laufenden Brief ab). Ein laufender Scrape wird nicht unterbrochen (der Scrape-Runner kennt kein Signal) — die Sidebar zeigt dann "Stoppt — nach dem Scrape…". Fertige Briefe bleiben gespeichert, nur ihre Entwürfe entfallen. 3 neue Tests (Stopp nach Scrape, während der Suche, während der Briefe). In einer Projektkopie mit künstlich verlangsamtem Scrape im Browser geprüft: Stopp → `stopped`; nebenbei Sperre bestätigt (Scrape-Knopf grau, `POST /api/scrape` → 409 `blocked by auto`).
**Nicht gebaut:** kein Abbruch mitten im Scrape, kein "Entwürfe für schon fertige Briefe trotzdem anlegen" nach dem Stopp.

## 2026-10-10 — feat(pipeline): Auto-Entwurf und Einzel-Läufe sperren sich gegenseitig

**Was:** Kevin wollte die beim Auto-Entwurf offen gelassene Sperre. Während Auto läuft, starten Scrape, Filter und Anschreiben nicht (und umgekehrt) — sonst schreiben zwei Läufe dieselben Jobs und teilen sich den einen llama-server-Slot. `scripts/routes/pipeline-lock.ts` hält die angemeldeten RunStates; `beginRun()` prüft vor dem Start und antwortet 409 mit `reason: 'blocked'` und dem blockierenden Lauf. Einzel-Läufe untereinander bleiben wie bisher kombinierbar. UI: betroffene Start-Knöpfe sind ausgegraut, ein 409 zeigt "X gesperrt — Y läuft gerade". Ein Test in `test/runnable-route.test.ts`.
**Nicht gebaut:** keine Sperre für Gmail-Sync, Nachfassen oder Einzel-Entwurf/-Versand im Job-Detail; keine Warteschlange (ein gesperrter Start wird abgelehnt, nicht nachgeholt).

## 2026-10-10 — feat(ui): roter Auto-Entwurf-Knopf in der Sidebar

**Was:** `POST /api/auto` (+ `/status`, `scripts/routes/auto.ts`) verdrahtet `lib/auto-entwurf.ts` mit den echten Schritten: Scrape aller aktiven Portale, Regex-Filter über alle, Adresssuche per Browser (`createBrowserEmailFinder`, jetzt exportiert und erst in der Suchphase gestartet), Anschreiben über `runAnschreiben`, Entwurf über `versende(…, weg: 'entwurf')`. Prüft Gmail-Zugangsdaten vor dem Start statt nach zehn Minuten Briefe-Schreiben. Sidebar: roter Knopf oben in "Pipeline" mit Bestätigungsdialog, darunter die aktuelle Phase; am Ende ein Hinweis mit der Bilanz, Postausgang wird markiert. In einer Projektkopie (alle Portale aus, `MAIL_DRY_RUN`) im Browser geprüft: Dialog → Lauf → "keine neuen Jobs". Der volle Lauf mit echtem Scrape, firmenabc.at und Gmail ist nicht von mir gelaufen.
**Nicht gebaut:** kein Stopp-Knopf, keine Sperre gegen parallel gestartete Einzel-Läufe, keine eigene Ansicht (Briefe und Entwürfe landen in den üblichen Ordnern).

## 2026-10-10 — feat(auto): Auto-Entwurf-Ablauf (Scrape bis Gmail-Entwurf)

**Was:** Kevin will einen Knopf für: scrapen → bei neuen Jobs alle nochmal per Regex filtern → die neuesten 10 passenden (nicht brutal) mit Mailadresse → Anschreiben → Gmail-Entwurf. Abweichung vom Wortlaut: die Adresse steht nach dem Filter fast nie am Job (sie wird sonst erst im Anschreiben-Lauf gesucht), "ohne Mail rausfiltern" ergäbe also fast immer 0 Jobs — darum wird sie für die neuesten Kandidaten vorher gesucht, bis 10 beisammen sind. `lib/auto-entwurf.ts` mit injizierten Schritten, 5 Tests (nichts Neues → Stopp, neueste 10 ohne brutal, Adresssuche + Speichern, Such-Obergrenze, Entwurf nur für fertige Briefe / ein Gmail-Fehler stoppt die anderen nicht).
**Nicht gebaut:** kein Stopp-Knopf, keine Sperre gegen parallel laufende Einzel-Läufe, kein Zeitplan. Zusätzlich (nicht verlangt): höchstens 30 Adresssuchen pro Lauf, damit firmenabc.at nicht hunderte Anfragen bekommt.

## 2026-10-10 — feat(filter): Vorschaukarte beim Hover über einen Grid-Punkt

**Was:** Im Filter-Grid zeigte ein Punkt nur den nativen Browser-Tooltip ("Titel — Firma — Ergebnis"). Jetzt erscheint beim Hover eine Karte mit Stellenbezeichnung, Firma, Dienstort und Lohn ("nicht angegeben", wenn das Portal keinen liefert — nur karriere.at und devjobs.at haben ein Gehaltsfeld). Die Daten reisen als `preview` im SSE-Item mit (`scripts/routes/filter.ts`), die Karte sitzt in `ui/components/grid.tsx` und ersetzt nur dort den nativen Tooltip, wo ein `preview` mitkommt. In einer Projektkopie mit Regex-Filter im Browser geprüft.
**Nicht gebaut:** keine Karte im Scrape- oder Anschreiben-Grid, kein Nachladen beim Hover.

## 2026-10-10 — feat(anschreiben): Lauf-Ansicht zeigt fertige Briefe mit Dauer und Versuchen

**Was:** Kevin wollte in der Anschreiben-Ansicht sehen, was fertig ist, wie lange jeder Brief gebraucht hat und wie viele Versuche (x/3). Unter dem Lade-Grid steht jetzt eine Liste: oben der Brief, der gerade entsteht, mit mitlaufender Uhr (`current.startedAt` im Status), darunter jeder fertige/fehlgeschlagene Brief mit Dauer der Generierung (ohne Mailadressen-Suche) und Versuchen; Klick öffnet den Job samt Brief. Dafür meldet `generateAnschreiben` den Beginn jedes Versuchs (`onAttempt`), der Runner misst und schickt `title/company/durationMs/attempts/maxAttempts` im SSE-Item mit. Gegen einen Mock-LLM in einer Projektkopie im Browser durchgespielt (1/3 und 2/3 Versuche, Uhr, Klick).
**Nicht gebaut:** keine Briefvorschau in der Liste selbst, keine Speicherung der Zeiten über den Lauf hinaus (wie das Grid: nach Neuladen der Seite weg).

## 2026-10-10 — fix(ui): Anschreiben-Ladebalken unter dem richtigen Ordner

**Was:** Der Fortschrittsbalken eines laufenden Anschreiben-Laufs stand in der Sidebar hinter "Nachfassen" und sah aus wie Nachfass-Fortschritt. Jetzt direkt unter "Anschreiben", wie bei Scrape/Filter.
**Nicht gebaut:** —

## 2026-10-10 — feat(ui): Tschobbo als Favicon

**Was:** Der Browser-Tab der UI hatte kein Icon. `ui/favicon.png` (64×64) ist das erste Frame aus `tschobbo-sheet.png` (Frontansicht, transparent) — das große Maskottchen-Bild wäre bei 16–32 px nicht erkennbar. Ausgeliefert über die bestehende `TSCHOBBO_ASSETS`-Map, eingebunden per `<link rel="icon">`.
**Nicht gebaut:** kein `/favicon.ico` und keine weiteren Größen (der `<link>` reicht für alle aktuellen Browser).

## 2026-10-10 — fix(health): Health-Checks starten llama-server vorher selbst

**Was:** Nach einem Neustart meldete `npm run dev` "Fehlt: gemma4-26b …", obwohl die GGUFs da waren: `run.ts` und `scripts/check-llm.ts` riefen nur `check()` auf, der bei nicht erreichbarem Server alle Modelle als fehlend meldet. Jetzt erst `ensureReady()` (Autostart wie bei jedem echten Lauf; im Router-Modus lädt das noch kein Modell), Fehler davon als "nicht erreichbar" ausgegeben. Live geprüft: nach Neustart grün; Remote-Host → klare Meldung, `check` mit Exit 1.
**Nicht gebaut:** kein systemd-Autostart beim Booten, `check()` selbst unverändert (unterscheidet weiterhin nicht).

## 2026-10-10 — fix(anschreiben): drei Zeilen ohne Leerzeile gelten als drei Absätze

**Was:** UI-Lauf (15 Jobs, gemma4-26b-cpu) meldete einzelne Fehlversuche "Absatz-Anzahl ist 1, erwartet 3"; alle Jobs kamen im Retry durch. Server-Log: alle Antworten in voller Länge (200–270 Tokens), also nicht abgeschnitten. Ursache unklar — nicht reproduziert (9/9 Versuche mit sauberen Leerzeilen), Rohtexte der Fehlversuche nicht gespeichert. Vermutung, nicht belegt: gemma trennt Absätze manchmal nur mit einfachem Zeilenumbruch. Workaround: genau 3 Zeilen werden als 3 Absätze akzeptiert und mit Leerzeilen normalisiert; die Fehlermeldung nennt jetzt zusätzlich die Zeilenzahl, damit der nächste Fall zeigt, was wirklich kam.
**Nicht gebaut:** keine Prompt-Änderung (Ursache nicht belegt), kein Mitschreiben der Rohtexte.

## 2026-10-09 — chore(attachments): neuer Lebenslauf mit Projekt-Abschnitt

**Was:** Der alte Lebenslauf hatte keine Projekte und eine veraltete Website. Neu: Projekte vorne (YourBrand mit Lasttest-Zahlen, JobBot, kev.dev), Kevins drei Belege in der Berufserfahrung, Englisch B2, Website/GitHub aktuell. Vorlage `data/attachments/lebenslauf.html`, PDF per Playwright gerendert (2 feste A4-Seiten). Altes PDF lokal in `data/backup-lebenslauf-2026-09-26/`. Auf Kevins ausdrücklichen Wunsch committet, obwohl Adresse/Telefon/Geburtsdatum drinstehen und das Repo öffentlich ist.
**Nicht gebaut:** kein Render-Skript im Repo (einmaliger Vorgang).

## 2026-10-09 — chore(profile): Projektstand YourBrand und JobBot aktualisiert

**Was:** Neuer Lebenslauf (lokal in `data/attachments/`, nicht committet — Adresse/Telefon/Geburtsdatum) zeigt den aktuellen Projektstand; die Anschreiben ziehen ihre Belege aus `profile.json`, also dort derselbe Stand: YourBrand mandantenfähig mit Mandanten-Dashboard, Worker-Prozess (Redis/BullMQ), Lasttest-Zahlen aus YourBrands eigener Messung (2026-09-10, 1.000 Testnutzer: ~250 req/s pro Instanz, Login per bcrypt-Worker-Threads ~25 → ~80 req/s; laut YourBrand-Doku untere Schätzung, Devmode, Client auf derselben Maschine); JobBot mit llama.cpp/Gemma 4, rund viermal schneller, Guardrails per Benchmark, ~550 Tests.
**Nicht gebaut:** kein neuer Lasttest-Lauf (vorhandene, dokumentierte Messung reicht), kev.dev nicht ins Profil (der Prompt nutzt nur die zwei Anker-Projekte).

## 2026-10-09 — fix(mail): Einstieg und Ausstieg der Bewerbungsmail

**Was:** Mit Kevin durchgegangen. Nach "Sehr geehrte Damen und Herren," ging es groß weiter (Brief kommt als eigenständiger Text) — jetzt wird ein Funktionswort am Briefanfang kleingeschrieben (DIN 5008 / ÖNORM A 1080), Substantive/Namen bleiben. Neuer fester Schlusssatz "Meinen Lebenslauf finden Sie im Anhang, meine Projekte auf meiner Website." (der Lebenslauf liegt als PDF bei; die alte Zeile "Lebenslauf: <Website>" zeigte aufs Falsche). Signatur aus dem Profil (Name, Website, GitHub) statt des fest verdrahteten Nachsatzes "Falls Interesse … saos-repo.vercel.app" (falsche Adresse). Nachfass: "wollte höflich nachfragen" → "möchte nachfragen", gleiche Signatur. Profil: Website `https://kev-dev-gamma.vercel.app`, GitHub `https://github.com/Saos-EBB`, JobBot-Projekt nennt llama.cpp statt Ollama.
**Nicht gebaut:** keine namentliche Anrede (kein Ansprechpartner-Feld am Job), Betreff unverändert (`lib/mail-match.ts` erkennt Antworten daran), keine Telefonnummer (Kevin will keine).

## 2026-10-09 — ollama wipe -> llama setup

**Was:** Kevin: "scheiß auf ollama, ersetz es durch llama überall". Ollama war nicht mehr installiert und hielt nur noch den Default fest. Entfernt: `lib/llm/ollama.ts` samt Tests, `OLLAMA_HOST`/`JOBBOT_MODEL_WRITER`/`JOBBOT_MODEL_FILTER`, `settings.filterModel`, `settings.inference.numCtx`, `ChatRequest.numCtx/providerOptions` und die `num_thread`-Abstufung pro Retry (Kontext/Threads stehen im Preset; Retry hat nur noch Timeouts). `JOBBOT_LLM_PROVIDER` ist jetzt standardmäßig `llamacpp`. Test-Mocks (`mockChat`/`mockChatSequence`) antworten wie `llama-server` (JSON bzw. SSE bei `stream:true`); die Autostart-Tests für den gemeinsamen Server-Ablauf ("down → start → warten", "start bringt nichts → wirft") von `ensureOllama` auf `ensureLlamaServer` übertragen. 549 Tests grün, `npm run check` live grün. Doku (CLAUDE.md, AGENTS.md, README/README.en, howToUse, CONTEXT, Architektur) auf llama.cpp umgeschrieben.
**Nicht gebaut:** `LlmProvider`-Schnittstelle bleibt trotz nur einer Implementierung (Abbau wäre eigener Umbau), historische Doku (Build-Log, errors, Handoffs, review.html) unverändert, keine Behandlung von leerem `JOBBOT_LLM_PROVIDER=` (wirft klar "Unbekannter LLM-Provider").

## 2026-10-09 — chore(llm): Writer-Default für llama.cpp auf gemma4-26b-cpu

**Was:** Kevins Wahl nach dem Bench: CPU statt iGPU, weil konstant ~9,5 tok/s — das iGPU-Preset brach beim 3. Brief auf 4 tok/s ein und belegt ~14 GB RAM (GTT) unsichtbar im RSS. Überschreibbar per `JOBBOT_LLAMACPP_MODEL`.
**Nicht gebaut:** Filter-Default unverändert (Kevin plant ein eigenes lokales Filter-Modell; Filter läuft standardmäßig per Regex), iGPU-Presets bleiben in `config/llama-models.ini`.

## 2026-10-09 — feat(anschreiben): Quereinstieg mit echten Stationen und rotem Faden "jeder Beruf ist Handwerk"

**Was:** Der Hintergrund-Satz war in jedem Brief dieselbe Behauptung ("Erfahrung in verschiedenen Berufen … schnell einarbeiten"), der rote Faden kam nie vor. Kevins echte Stationen stehen jetzt in `profile.json` → `quereinstieg.hintergrund` (2.000 m² Spachteln, 100 Rollläden, 500 Klienten in der Verwaltung von Flüchtlingsunterkünften — je an einem Tag; Handwerk = Probleme zerlegen, wiederkehrende Lösungen abwandeln; Umgang mit Menschen). Prompt: genau EIN passender Beleg mit Zahl, erzählen statt Fähigkeit behaupten, mit NICHT/SO-Gegenbeispiel. 3×3 auf gemma4-26b-cpu, alle OK ohne Retry. Ohne Gegenbeispiel standen in 5/9 Briefen zwei Belege nebeneinander ("Ob beim Spachteln … oder …"); mit Gegenbeispiel 0/9, aber das Modell wählt 9/9 die 500 Klienten (Baustelle/Rollläden nie), und "strukturiert" taucht 4× wieder auf. Bewusst so genommen: eine Firma sieht nur ihren Brief, die Gleichheit über Briefe hinweg sieht niemand.
**Nicht gebaut:** keine Zuordnung Station↔Stellentyp im Code, kein neues Profil-Feld (ein String reicht).

## 2026-10-09 — feat(anschreiben): Prompt opt1 + Ersatzliste für überstrapazierte Wörter + Quereinstieg als Stärke

**Was:** Sieger der Prompt-Matrix (opt1: Lücke in einem nüchternen Satz) plus Kevins Wunsch: überstrapazierte Wörter nicht verbieten, sondern mit Ersatz versehen ("fundiert" → sagen, was gebaut wurde; "reizt mich" → "An … interessiert mich …"; "freue mich" → "Ich möchte …"), und der Quereinstieg nicht als "Als Quereinsteiger …"-Entschuldigung, sondern als Stärke aus dem Hintergrund (viele Berufe, schnell in neue Konzepte hineindenken, roter Faden) — steht jetzt in `profile.json` → `quereinstieg.hintergrund`. gemma4-26b-cpu, 3×3 Briefe: alle OK ohne Retry; "fundiert/reizt/freue/Als Quereinsteiger" 0× (opt1: 8/4/3/9), Lücke 9/9 nüchtern. Neue Wiederholung: der Hintergrund-Satz klingt in fast allen Briefen gleich ("Erfahrung in verschiedenen Berufen … schnell in neue Konzepte einarbeiten"), der "rote Faden" taucht nie auf.
**Nicht gebaut:** keine Wort-Prüfung in `parseAnschreibenResponse`, keine Liste früherer Berufe (unbekannt; Prompt verbietet Erfinden), Filter unverändert (eigenes lokales Modell später).

## 2026-10-09 — chore(docs): Prompt-Matrix auf gemma4-26b-cpu (4 Varianten × 3 Läufe)

**Was:** Modellwahl steht (gemma4 auf CPU, gleichmäßig ~9,5–10 tok/s). Getestet wurde nur noch der Prompt: original (main), opt1 (original + nüchterne Lücken-Regel mit Beispielsatz), v2 (Verbotsliste + Stilbeispiele), v3 (v2 + Projekte nur in Absatz 2). Je 9 Briefe, alle OK. Ergebnis: opt1 benennt die Lücke in 9/9 nüchtern ("C# und .NET habe ich bisher noch nicht eingesetzt; …") statt "Da ich bisher … freue mich darauf" (original 9/9), 0 Retries, schnellste Variante; die alten Einstiegsfloskeln ("Als Quereinsteiger" 9×, "fundiert" 8×) bleiben. v2/v3 tilgen die verbotenen Floskeln, erzeugen aber ein neues Muster ("X erfordert ein tiefes Verständnis, wie ich …" 9× bzw. 7×), weniger "ich", konstruierte Verbindungen (Consent-Flow → Cloud-Migration) und in v3 eine erfundene Behauptung ("Dokumentation gehört zum Standard meiner Projektabschlüsse"). Verbotslisten verschieben bei gemma die Floskel nur. Einmal `fetch failed` beim ersten Brief (original r1), im 2. Versuch OK.
**Nicht gebaut:** kein Prompt-Umschalter im Code (Varianten per Datei-Tausch im Scratch-Skript), keine automatische Floskel-Prüfung in `parseAnschreibenResponse`.

## 2026-10-09 — chore(docs): Mistral-Baseline auf llama.cpp gemessen

**Was:** Baseline zum gemma4-Lauf, gleicher (Original-)Prompt, gleiche 3 Jobs. Mistral Small 3.2 (unsloth Q4_K_M): 6/6 OK, je 1 Retry wegen Verbotswort "motiviert". Gesamtzeit iGPU 610,9 s, CPU 771,6 s — gemma4 ~170 s, also 3,6–4,5× schneller. Ausgabe ~2 tok/s (gemma4 9–11). Qualität schwächer als gemma4: mehr Floskeln ("spannende Herausforderung", "Leidenschaft", "kontinuierlich weiterentwickeln"), Selbstlob ("unter Beweis stellte"), Grammatikfehler ("ein modulare Plattform"), eine erfundene Behauptung (YourBrand → "Zusammenarbeit mit verschiedenen Teams", obwohl allein gebaut), im brutal-Brief (iGPU) Azure-Lücke nicht benannt. Erster Versuch brach ab: Mistral im iGPU-Speicher (~14 GB GTT, unsichtbar im RSS) plus ~14 GB andere Programme → RAM voll, Claude Code beendete den Lauf; mit freiem RAM einzeln pro Variante problemlos.
**Nicht gebaut:** kein RAM-Check vor dem Laden im Bench (einmaliger Engpass durch Fremdprogramme).

## 2026-10-09 — delete(handoffs): dshTryout gestrichen

**Was:** Kevin streicht den dsh-Tryout: ein Agent-Harness bringt für einen einzelnen Prompt → Brief nichts, und die DeepSeek-API hieße Profil- und Jobdaten in eine fremde Cloud. Handoff 03 gelöscht, Verweise in 01/02 und in der Architektur entfernt; Vergleich läuft nur noch llama.cpp (gemma4) gegen die Mistral-Baseline.
**Nicht gebaut:** alte Build-Log-Einträge bleiben unverändert (Verlauf), `openai-compat.ts` bleibt generisch.

## 2026-10-09 — chore(docs): gemma4-26B auf llama.cpp gemessen (iGPU vs. CPU)

**Was:** Erster echter Lauf mit dem Zielmodell (gemma-4-26B QAT Q4_0, sha256 geprüft). Bench mit 3 Jobs: 6/6 Briefe (je 3 auf Vulkan/iGPU und CPU) bestehen die Prüfung im ersten Versuch, Gesamtzeit iGPU 168,7 s, CPU 169,6 s (inkl. Modell-Laden). Laut Server-Log: iGPU ~85 tok/s Prompt, ~11 tok/s Ausgabe (beim 3. Brief eingebrochen auf 4 tok/s), CPU ~45 tok/s Prompt, ~9,5 tok/s Ausgabe — die iGPU bringt hier kaum etwas. Vulkan-Log warnt `failed to fit params to free device memory` (ngl=99 fest gesetzt), lief trotzdem. Filter-Urteil (JSON) mit gemma4: 3/3 parsebar und plausibel (10–28 s), der `null`-Befund mit Qwen3-0.6B war also Modellqualität. `generateAnschreiben` 3/3 bis Status `generated` (30–36 s). Mistral-Baseline steht noch aus (Download läuft).
**Nicht gebaut:** keine Preset-Änderung (CPU/iGPU nur gemessen, Entscheidung nach Mistral-Vergleich), keine automatische Qualitätsbewertung der Briefe.

## 2026-10-09 — feat(llm): llama.cpp-Provider (llama-server im Router-Modus)

**Was:** Tryout 02 (nicht mergen, bevor der Bench-Vergleich steht). `JOBBOT_LLM_PROVIDER=llamacpp`: ein `llama-server` im Router-Modus, Modelle per Preset-Name aus `config/llama-models.ini`, `--models-max 1` (30 GB RAM, nie zwei große Modelle), Schlaf nach 5 min Leerlauf. CPU vs. Vulkan auf der Vega-iGPU ist nur ein anderer Preset-Name (`gemma4-26b` / `gemma4-26b-cpu`). llama.cpp b11524 (offizieller Vulkan-Build, sha256 geprüft) nach `~/.local/opt/llama.cpp/`, ohne sudo — Fedoras `llama-cpp` (b6153, Aug 2025, HIP) ist zu alt für Gemma 4. Mit Qwen3-0.6B real verifiziert: Autostart, Router-Modellliste, SSE-Stream, `generateAnschreiben` bis Status `generated`, Bench, JSON-Modus, `think:false` (98 ms statt 4,4 s). Filter-Urteil mit 0.6B → `null`, weil das Modell `"Ja"` statt `"ja"` schreibt (Modellqualität, Mapping korrekt) — Nachtest mit gemma4 offen.
**Nicht gebaut:** keine Groß-/Kleinschreibungs-Toleranz in `parseJudgment` (würde Prüfung für ein Mini-Modell aufweichen), kein systemd-Dienst für llama-server (Autostart über Skript reicht), keine Übergabe von `numCtx`/Threads pro Request (Preset-Sache).

## 2026-10-09 — refactor(llm): Server-Autostart aus ensureOllama in lib/llm/local-server.ts

**Was:** llama.cpp braucht denselben Ablauf wie Ollama (läuft? → nur lokal starten → warten → klare Meldung). Statt ihn zu kopieren, steckt er in `ensureLocalServer()`; Ollama liefert nur Probe-URL und Startfunktion. Meldungstexte unverändert (Tests prüfen sie).
**Nicht gebaut:** —

## 2026-10-09 — docs(handoffs): Handoffs für llmProvider, llamaTryout, dshTryout

**Was:** Kevin will weg von Ollama und Backends vergleichen. Drei Handoff-Prompts in `docs/handoffs/` (01 Schnittstelle, 02 llama.cpp, 03 DeepSeek Harness/dsh + DeepSeek-API als Kontrollgruppe), jeweils mit "kein Merge, bevor es funktioniert" und fixem Prompt für einen fairen Vergleich.
**Nicht gebaut:** keine Branches für 02/03 im selben Schritt angelegt.

## 2026-10-09 — feat(bench): Anschreiben-Bench provider-neutral für den Backend-Vergleich

**Was:** Der alte Bench sprach nur Ollama und zeigte auf drei Job-Dateien, die es nicht mehr gab. Jetzt `--provider/--models/--jobs/--label`, dieselbe Request-Form wie `generateAnschreiben()`, Jobs über den 8-stelligen Dateinamens-Hash (überlebt fit-Ordnerwechsel), alle Läufe in einer Tabelle `data/anschreiben/test/bench/results.md`. Entladen zwischen Modellen über `LlmProvider.unload` (Ollama: `keep_alive:0` per API, weil das Binary nicht im PATH liegt).
**Nicht gebaut:** keine automatische Qualitätsbewertung der Briefe (Spalten halluziniert?/Lücke ehrlich? aus dem alten Bench entfallen — Vergleich liest Kevin selbst), keine RAM-Messung.

## 2026-10-09 — refactor(llm): neutrale LlmProvider-Schnittstelle, Ollama als erstes Backend

**Was:** Voraussetzung, um Ollama gegen llama.cpp/DeepSeek tauschen zu können: `chat()` war zwar der einzige Client, aber Request (`num_thread`, `num_ctx`, `format`), Streaming (NDJSON) und Autostart (`ensureOllama` an 4 Aufrufstellen) waren Ollama-spezifisch. Jetzt `lib/llm/` mit `LlmProvider` + neutralem `ChatRequest`, Auswahl über `JOBBOT_LLM_PROVIDER`; der Host-Parameter heißt in der Filter-/Anschreiben-Kette `host` statt `ollama`. Nebenbei: `run.ts` zeigte `config.modelFilter` an, der Filter zieht aber `settings.filterModel` — jetzt dieselbe Quelle (`resolveModels()`). Echter Ollama-Lauf nicht möglich: Ollama ist auf dem System nicht mehr installiert (nur die Modelle unter `/usr/share/ollama` liegen noch), verifiziert über die bestehenden + neuen Tests (557 grün).
**Nicht gebaut:** keine Modell-Config pro Provider in `settings.json` (jeder Provider liest seine eigenen env-Variablen), kein Fallback bei unbekanntem Provider-Namen (wirft absichtlich).

## 2026-08-06 — refactor(ui): status-poll nur solange läuft statt dauerhaft alle 1.5s

**Was:** Kevin fragte, warum `/api/scrape/status`, `/api/filter/status`, `/api/anschreiben/status` dauerhaft alle 1.5s gefeuert werden, auch im Leerlauf. Poll-`setInterval` durch selbst-planenden `setTimeout` ersetzt — läuft weiter nur solange einer der drei Status `running` ist, hört danach auf. `runScrapeNow`/`runFilterNow`/`runAnschreibenNow` wecken die Schleife über einen neuen Ref (`pollRunsNow`) sofort nach dem Start-POST, statt auf den nächsten Tick zu warten (sonst würde der Übergang zu `running` erst bis zu 1.5s später bemerkt — oder nie, wenn die Schleife wegen vorherigem Leerlauf schon gestoppt hatte).
**Nicht gebaut:** kein Backoff bei wiederholten Fetch-Fehlern (Server-nicht-erreichbar-Fall bleibt bei fixem 1.5s-Retry wie vorher).

## 2026-08-06 — fix(ui): klumpen finden ihre zeile über das event statt zu raten

**Was:** `onGridUnit()` griff sich bislang die letzte `.loadgrid__row` im DOM als Wurfziel — richtig nur bei einer aktiven Scrape-Section. Bei ≥2 gleichzeitig laufenden Quellen (`maxConcurrent:2` in `lib/scrape-runner.ts`) verschachteln sich die Events, DOM-Reihenfolge ist section-weise statt chronologisch, "letzte Zeile" traf oft die falsche Section. Fix: `.loadgrid__row` bekommt `data-row={r.key}` (`ui/app.tsx`), `onGridUnit(e)` liest `e.detail.row` und sucht gezielt statt zu raten. Siehe docs/errors.md für die volle Analyse.
**Nicht gebaut:** kein `data-section`-Attribut (die `row`-Keys sind schon pro Section eindeutig), kein `CSS.escape` auf dem Attributwert (Row-Keys sind interne Quellnamen, keine Anführungszeichen möglich).

## 2026-08-06 — fix(ui): geklebte klumpen wieder sichtbar (opacity- statt visibility-ghost)

**Was:** Regression aus dem vorigen Fix — Kevin meldete direkt danach, die Klumpen seien wieder ganz weg. Ursache: `.loadgrid__sq--ghost` versteckte die Quadrate über `opacity:0`. Seit der letzte Fix den geklebten Klumpen zu einem echten DOM-Kind des Quadrats gemacht hat, dimmt `opacity:0` aber die komplette Kind-Ebene mit — anders als `visibility` lässt sich `opacity` von einem Kind nicht zurücksetzen, das Kind erbt die Null-Deckkraft der Composite-Ebene zwangsläufig. Fix: Ghost-Regel auf `visibility:hidden` umgestellt (kein `!important` mehr nötig, `loadgrid-pop` animiert nur `opacity`, nicht `visibility` — keine Konkurrenz), `stick()` setzt am Klumpen explizit `visibility:visible`, das hebt die geerbte Sichtbarkeit für genau dieses Kind wieder auf. Per Playwright verifiziert: Quadrat `visibility:hidden`, Klumpen-Kind `visibility:visible`, Screenshot zeigt den Klumpen sichtbar auf der Quadratposition.
**Nicht gebaut:** —

## 2026-08-06 — fix(ui): geklebte klumpen wandern mit beim scrollen

**Was:** Kevin meldete nach dem Live-Test: geklebte Klumpen wirkten irgendwann weg. Ursache: `stick()` (vormals inline in `spawnFly`) positionierte den Klumpen `position:fixed` an der Viewport-Position vom Landemoment — `.dt__body` hat aber `overflow-y:auto` und scrollt, sobald mehr Zeilen reinkommen als Platz da ist. Der fixe Klumpen blieb an der alten Bildschirmposition kleben, während sein Quadrat darunter wegscrollte. Fix: `stick(el, targetEl)` hängt den Klumpen jetzt als echtes DOM-Kind ins Quadrat (`targetEl.appendChild(el)`, `position:absolute; left:0; top:0`) statt ihn eigenständig zu positionieren — er wandert dadurch zwangsläufig mit. `.loadgrid__sq` (`ui/app.tsx`) bekommt dafür `position:relative` als Anker. Fall-Pfad/Haufen unverändert (der Footer hängt bewusst am `.dt__body`-Rahmen, nicht am scrollenden Inhalt, das war schon richtig). Zusätzlich: der laufende Dev-Server auf Port 4030 kannte die in Step 2 neu eingetragene `/tschobbo-blobs.png`-Route nicht (seit vor allen drei Commits nicht neu gestartet, tsx hat kein Watch) — Klumpen luden gar nicht. Neu gestartet, kein Code-Fix nötig, aber Merke: `scripts/ui-server.ts`-Änderungen brauchen einen Serverneustart.
Per Playwright verifiziert: Quadrat 200px gescrollt → Klumpen exakt 200px mitgewandert (vorher wäre die Differenz 0 gewesen).
**Nicht gebaut:** —

## 2026-08-06 — feat(ui): durchgefallene klumpen sammeln sich im schleimhaufen

**Was:** Step 3/3 (letzter Step) von "Tschobbo v2". `throwOne()` liest das Location-Gate-Ergebnis jetzt real aus der Zielquadrat-Klasse (`!targetEl.classList.contains('loadgrid__sq--excluded')`) und reicht `matched` an `spawnFly()` durch — Regel 1 aus dem Auftrag war wie in Step 2 vermerkt real erkennbar, kein Fallback nötig. Bei `matched===false` übernimmt `fall()` die Formel aus dem Auftrag (`y += vy; vy += g`, `FALL_G=0.6`, nicht beziffert) bis zum oberen Rand des neuen `pile`-Containers, dann `addGlob()`: bis `GLOB_CAP=40` (Auftragswert) ein echter DOM-Knoten mit zufälliger glob-Variante + zufälligem x-Versatz, danach wächst nur noch `pile.style.height` (bis `PILE_MAX_H=120`, nicht beziffert) statt neuer Knoten. `pile` ist ein neues, in `buildDom()` erzeugtes `position:fixed; overflow:hidden`-Element, `positionPile()` verankert es bei jedem Scrape-Start an `.dt__body` (Auftrag-Regel 3, wie in Step 2 begründet). `clearPile()`/`clearStuck()` leeren Haufen und geklebte Klumpen beim nächsten Scrape-Start (Auftrag: "bleibt sichtbar bis zum nächsten Scrape-Start, dann leeren") — sonst hingen alte, geklebte Klumpen einer ersetzten `scrapeSections`-Zeile in der Luft. Per Playwright gegen eine simulierte `.dt__body > .loadgrid__row` mit 2 matched + 2 excluded Quadraten verifiziert: 2 Klumpen klebten exakt auf den matched-Quadraten, 2 landeten als unterschiedliche glob-Varianten im Haufen, keine Flug-Reste, keine Konsolenfehler.
**Nicht gebaut:** Keine echte Kollision/Stapel-Physik zwischen globs (Auftrag schließt das aus). Kein Cross-Tab-Handling — `pile`/geklebte Klumpen sind reines DOM außerhalb von React; wechselt man während eines laufenden Scrapes die Ansicht und zurück, kann kurzzeitig ein veralteter Zustand sichtbar sein, bis das nächste Event neu misst. Nicht im Auftrag verlangt, hier als bekannte Einschränkung vermerkt statt stillschweigend gebaut.

## 2026-08-06 — feat(ui): tschobbo wirft klumpen die bei match kleben

**Was:** Step 2/3 von "Tschobbo v2". Neue Assets aus dem Zip übernommen (`ui/tschobbo-sheet.png` ersetzt — Zeilen jetzt front/side/quarter/throw statt front/side/push/quarter —, neu `ui/tschobbo-blobs.png`, 128×96, 4×fly/1×stick/4×glob), beide über `TSCHOBBO_ASSETS` in `scripts/ui-server.ts` ausgeliefert. `tschobbo.js`: `ROWS`/`FRAME_COUNTS` an die neue Zeilenreihenfolge angepasst; `onGridUnit()` sammelt pro Event die Quadrate der zuletzt angehängten `.loadgrid__row` (auch beim allerersten Event — Auftrag will "alle Jobs sehen", nicht nur ab dem zweiten wie v1) und reiht sie in `throwQueue`; `drainThrowQueue()` wartet während der Anfahrt (`busy`) und wirft danach im ~120ms-Abstand (`THROW_STAGGER_MS`, Auftragswert). `throwOne()` spielt die 4 throw-Frames (12fps, Auftragswert), `spawnFly()` fliegt den Klumpen parabelförmig (Formel aus dem Auftrag, `ARC=80`) zur Zielposition und bleibt dort als `stick`-Frame hängen — der Fallen-Fall (Auftrag: "Erst nur der Kleben-Fall") kommt in Step 3. Per Playwright gegen eine simulierte `.loadgrid__row` (drei Quadrate) verifiziert, echter Scraper lief nicht — zwei Events (6 Würfe insgesamt) landeten alle sechs exakt auf den drei Quadrat-Positionen.
**Fehler unterwegs:** Release hing zuerst am selben `frameTimer`-Intervall wie das Arm-Frame-Stepping; bei 120ms Wurf-Abstand kappte der nächste Wurf das Intervall des vorigen oft vor Frame 2 (Release bei ~166ms) — nur der letzte Wurf einer Serie kam je an (in der ersten Testrunde: 1 von 6 Klumpen). Fix: Release an einen eigenen, vom Intervall unabhängigen `setTimeout` gehängt (`docs/errors.md`).
**Nicht gebaut:** Kein v1-Fallback für unerkennbares Gate-Ergebnis — Regel 1 war real erkennbar (`state: 'excluded'` in `scripts/ui-server.ts`), Fallback-Pfad daher nicht gebaut. Kein Zappeln an der Zielposition (Regel 2) — Gate-Ergebnis steht beim Event schon fest, Klumpen fliegt direkt zum Ziel.

## 2026-08-06 — refactor(ui): tschobbo arm-schub entfernen, scrape-quadrate ausblenden

**Was:** Step 1/3 von "Tschobbo v2 — Schleimklumpen statt Kacheln" (`~/Schreibtisch/TschoBBoUseMe.zip`, CC-Auftrag). `ui/tschobbo-arms.js` gelöscht, aus der `TSCHOBBO_ASSETS`-Whitelist in `scripts/ui-server.ts` raus. `tschobbo.js`: SVG-Element (trug nur die Arme), `playBodyPushFrames()`, `doPush()` und alle `PUSH_*`/`ROW_FOLLOW_MS`/`SLIDE_*`-Konstanten entfernt; `onGridUnit()` reagiert nur noch auf das erste Event einer Session (Anfahrt an den Rand + Stille-Timer), spätere Events lösen noch nichts aus (Step 2). `ui/app.tsx`: `LoadGrid`/`LoadGridPanel` bekommen ein `ghost`-Prop (nur beim Scrape-Aufruf gesetzt) — Quadrate bleiben im Layout (Tschobbo braucht ihre Positionen als künftige Wurfziele), werden aber per `.loadgrid__sq--ghost { opacity:0 !important; pointer-events:none; }` unsichtbar/nicht-klickbar. `!important` nötig, weil `loadgrid-pop` selbst `opacity` animiert. Filter/Anschreiben unberührt (kein `ghost`-Prop gesetzt). Per `tsc --noEmit` verifiziert, Idle/Toggle/Reduced-Motion-Verhalten unverändert.
**Nicht gebaut:** Kein `data-id` auf den Quadraten — Zuordnung Event→DOM läuft weiter über die zuletzt angehängte `.loadgrid__row` (gleiches Muster wie das alte `doPush`).

## 2026-08-05 — fix(ui): tschobbo ignoriert prefers-reduced-motion

**Was:** `reduced`-Guard komplett aus `ui/tschobbo.js` entfernt (Deklaration in `initTschobbo()`, Checks in `onGridUnit()` und `enable()`) — Idle-Drift, Reinschlüpfen und Schub laufen jetzt unabhängig von `matchMedia('(prefers-reduced-motion: reduce)')`. Explizite Entscheidung von Kevin, gegen den bisherigen Stand (Reduced-Motion war für Tschobbo als Pflichtteil gebaut und respektiert) — analog zum LoadGrid-Precedent (`docs/build-log.md`, Nachtrag 3: "Kevin will die Animation explizit, unabhängig von der Systemeinstellung"), diesmal auf eigenen Wunsch statt aus Auftragslage. Per Playwright gegen die echte App (Port 4030) mit `reducedMotion:'reduce'` emuliert verifiziert: Drift lief trotzdem (`896,596` → `896,314` nach 16s).
**Nicht gebaut:** Kein Toggle/Config, um zwischen Reduced-Motion-Respekt und Ignorieren zu wählen — ersatzlos entfernt, wie verlangt.

## 2026-08-05 — fix(ui): tschobbo-idle nur front-ansicht, drift nur rechter rand mittig

**Was:** `startIdle()` ruft `scheduleTurn()` nicht mehr auf — Idle bleibt durchgehend auf `front`, keine Dreh-Kette front→quarter→side mehr während des Wartens. `scheduleDrift()` zielt statt auf einen zufälligen von acht Rand-/Eckpunkten (`edgeSpots()`) immer auf denselben festen Punkt (`rightMidSpot()`: rechter Rand, vertikal mittig). `scheduleTurn()` und die dadurch verwaisten `TURN_WAIT_MIN/MAX` gelöscht, nicht stillgelegt — Scrape-Flow (`parkForScrape`/`endScrape`) nutzt weiter dieselbe Zwischenstufe/Timing (`TURN_STEP_MIN/MAX`) und bleibt unverändert. Per Playwright gegen `ui/tschobbo-test.html` verifiziert: Frame-Zeile über 30s durchgehend `0px` (front), Endposition exakt `innerWidth - DISPLAY - MARGIN, innerHeight/2 - DISPLAY/2`.
**Nicht gebaut:** Kein Parameter/Flag um zwischen "voller Choreografie" und "nur front + rechts mittig" umzuschalten — ersetzt das alte Verhalten ersatzlos, wie verlangt.

## 2026-08-04 — feat(ui): tschobbo stopft quadrate synchron zu gridunitevents

**Was:** Der eine Hook (`ui/app.tsx`, `/api/scrape/stream`-Effect): nach `setScrapeSections(...)` feuert `window.dispatchEvent(new CustomEvent('tschobbo:unit', {detail: event}))`, aber nur wenn `view === 'scrape'` (per `viewRef`, da der Effect nur einmal läuft) — sonst gäbe es keine echten Quadrat-Positionen zum Anfassen. Diese eine Bedingung ist die ganze "v1 reagiert nur auf Scrape"-Beschränkung; Filter/Anschreiben bekommen später denselben Einzeiler in ihren Effects, ohne `ui/tschobbo.js` anzufassen. `tschobbo.js` importiert jetzt `createArms`/`playPush` aus `tschobbo-arms.js`. Erstes Event nach Idle triggert nur die Anfahrt (Dreh-Kette auf `side`, Fahrt an den rechten Rand — halb aus dem Viewport, `innerWidth - DISPLAY/2`), zählt als `busy`; erst das nächste Event löst einen echten Schub aus (`doPush`): letzte `.loadgrid__row` samt Quadraten per `querySelectorAll` gefunden (kein LoadGrid-Umbau, reines Von-außen-Finden), Quadrate sofort auf `opacity:0`/`animation:none` eingefroren (sonst liefe LoadGrids eigene Pop-Animation parallel), Arme strecken sich zur Zeilenmitte, Körper schaltet die 5 `push_body`-Frames durch (~90ms/Frame), am Umkehrpunkt (`onContact`) übernehmen die Quadrate eine eigene, höher-spezifische Slide-Klasse (`.loadgrid__sq.tschobbo-arrive`, per injiziertem `<style>`) mit 340px-Versatz/30ms-Stagger/260ms-Timing — `loadgrid-color` (Zustandsfarbe) läuft unverändert mit. Burst-Regel über eine einzelne `busy`-Flagge, die Anfahrt UND Schub abdeckt — kein Sonderfall für "noch am Anfahren". Vertikales Mitfahren mit der aktiven Zeile (150ms) passiert bei jedem Schub. Scrape-Ende per 5s-Stille-Timer (bei jedem Event zurückgesetzt): zwei Hüpfer, dann zurück zu `front` über dieselbe Zwischenstufe wie im Idle-Drehen, dann `startIdle()`. Per Playwright gegen eine simulierte `.loadgrid__row` verifiziert (echter Scrape-Lauf bräuchte einen laufenden Scraper-Adapter): Anfahrt-Position exakt `innerWidth - 36`, Arme sichtbar streckend während der Extend-Phase, Quadrate eingefroren dann gestaffelt eingeschoben, Burst-Event während laufendem Schub ignoriert, Scrape-Ende-Choreografie ohne Konsolenfehler.
**Nicht gebaut:** Kein Resize-Handling für die Parkposition. `PARK_TRAVEL_MS` (600ms) ist im Auftrag nicht beziffert — an Entrance (400ms) und Drift (3–6s) angelehnt gewählt, siehe Report. Keine Sonderbehandlung, falls der Nutzer während eines laufenden Schubs die Scrape-Ansicht verlässt — der Hook feuert dann einfach nicht mehr, nach 5s Stille (durch Ausbleiben, nicht durch ein Ereignis) begreift sich Tschobbo als fertig.

## 2026-08-04 — feat(ui): tschobbo-sprite-layer mit idle-herumgeistern

**Was:** `ui/tschobbo.js` (Idle-Modul, self-init) + `ui/tschobbo-arms.js` (verbatim aus dem Auftrag, noch ungenutzt — Import kommt erst mit dem Schub in Step 3) + `ui/tschobbo-sheet.png` (von Kevin geliefert, nach `ui/` verschoben). `scripts/ui-server.ts` liefert alle drei über einen neuen Whitelist-Static-Handler (`TSCHOBBO_ASSETS`-Map, feste Pfade) aus, Index-Route bindet `/tschobbo.js` als zweites `<script type="module">` neben `/app.js` ein. Overlay ist reines `position:fixed`-DOM (kein React, kein `<style>`-Tag nötig — Positionierung/Sprite-Frame über Inline-Styles, Settle-Squash über die Web-Animations-API statt CSS-Keyframes), `pointer-events:none` bis auf den Toggle-Button. Idle-Frame-Ticker (8 fps) über `setInterval`, Drift alle 6–14s zu einem randomisierten Rand-/Eckpunkt (3–6s Fahrt), Drehen alle 8–15s zwischen den Ruhezuständen `front`/`side` über die Zwischenstufe `quarter` (150–200ms) — nie direkt front→side. Seele: Reinschlüpfen beim ersten Enable (vom rechten Rand, 400ms ease-out), Settle-Squash nach jeder Drift-Ankunft (180ms). Toggle-Button (unten rechts, `pointer-events:auto`) persistiert `tschobbo.enabled` in `localStorage`, Default an. `prefers-reduced-motion` gewinnt immer: nur ein statischer Front-Frame am Spawnpunkt, keine Timer. Per Playwright verifiziert: Rendering/Position, Toggle aus/an, Reduced-Motion (Position bleibt über 3s unverändert), `localStorage`-Persistenz über Reload.
**Nicht gebaut:** Kein `opts`-Parameter für `initTschobbo()` — nichts zu parametrisieren, das Modul liest `localStorage`/`matchMedia` selbst. Kein Resize-Handling für Drift-/Spawn-Zielpunkte. Kein Hover-Zustand für den Toggle-Button. Schub/Arme/GridUnitEvent-Kopplung ist Step 3.

## 2026-08-04 — docs: tschobbo-einbau entscheidungen

**Was:** Recon für den Tschobbo-Maskottchen-Sprite (Auftrag: LoadGrid-Quadrate synchron zu SSE-`GridUnitEvent` einsammeln). Alle vier Entscheidungsregeln geprüft und in `docs/architecture.md` (Abschnitt "Tschobbo") begründet: (1) Zielposition — volle Choreografie, LoadGrid legt Quadrate bereits vor der Sichtbarkeit ins Layout; (2) Statische Auslieferung — `ui-server.ts` hat keinen generischen Static-Handler, neuer Whitelist-Handler für genau drei Dateien; (3) Script-Muster — ES-Module, wie im Auftrag vorgegeben; (4) Scrape-Zustand — kein global erreichbarer Client-State, Ableitung aus `GridUnitEvent` über einen neuen `CustomEvent`-Hook im bestehenden Scrape-SSE-Effect. Zusätzlich notiert: Kevins GNOME meldete laut `build-log.md` (2026-07-31) bereits einmal `prefers-reduced-motion: reduce` systemweit und hat deshalb schon einmal eine Reduced-Motion-Regel aus `LoadGrid` entfernen lassen — der Tschobbo-Auftrag verlangt Reduced-Motion-Handling als Pflichtteil, wird also gebaut, aber das Risiko für den Live-Test ist dokumentiert statt stillschweigend umgangen.
**Nicht gebaut:** —

## 2026-07-31 — feat(ui): kalender-tab mit monatsblöcken, tages-quadraten und popup-navigation

**Was:** Steps 4 und 5 aus dem Auftrag in einem Commit zusammengefasst — Layout/Hover (Step 4) und Tages-Popup/Pfeiltasten (Step 5) leben in derselben `CalendarView`-Komponente, eine Trennung hätte einen Zwischenstand erzwungen, in dem Klicks auf Tage-Quadrate folgenlos geblieben wären.
Neuer Sidebar-Tab „Kalender" (`ui/app.tsx`, `view === 'calendar'`), lädt `/api/calendar` beim Betreten. `CalendarView`/`CalendarMonth` (neue Modul-Funktionen neben `LoadGrid`) rendern ein 7-Spalten-Wochenraster (Mo–So) je Monat mit Aktivität, neuester zuerst, führende Leerzellen für den Wochentags-Versatz. Farbcodierung nutzt dieselben Tokens wie das Lade-Grid/die Fit-Urteile: `--fit-matched` (blau) für „gesendet", `--ok` (grün, deckt sich mit `.tag--reply`) für „Antwort", diagonaler Verlauf bei beidem am selben Tag. Eigenes Hover-Element (kein natives `title`) zeigt Datum + Zusammenfassung ("5. Juli · 2 gesendet · 1 Antwort"). Klick öffnet ein zentriertes Popup mit den Tageseinträgen (Firma, Titel, farbiger Punkt je Typ); Klick auf einen Eintrag springt zur Job-Detailansicht (`setView('jobs')` + `setFolder('log/gesendet')`, da Kalender-Ereignisse immer aus `gesendet`-Jobs stammen). ←/→ wechselt zum vorigen/nächsten Tag *mit Aktivität* (leere Tage übersprungen), ↑/↓ scrollt die Liste, Esc/Backdrop-Klick schließt. Per Playwright-Screenshots gegen echte, temporär geseedete Jobdaten (danach zurückgesetzt) verifiziert: Diagonal-Split, Hover-Card, Monatsreihenfolge, Pfeiltasten-Sprung über leere Tage hinweg, Klick-Jump zur Detailansicht.
**Nicht gebaut:** Kein rollierendes Zeitfenster/Jahres-Navigation (Monate mit Daten reichen). Kein Auffüllen der letzten Kalenderwoche mit Trailing-Leerzellen. Keine Statusfilter/Suche im Kalender.

## 2026-07-31 — feat(api): read-only /api/calendar aus sent/reply-daten

**Was:** Neue Route `GET /api/calendar` (`scripts/ui-server.ts`) reduziert alle Jobs auf eine flache Ereignisliste `{ date, type: 'sent'|'reply', jobId, title, company }` — ein Eintrag je gesetztem `sentAt`/`replyReceivedAt` (Datum via `.slice(0, 10)`, UTC-Tag aus dem ISO-Zeitstempel). Keine eigene Speicherung, reines Lesen. Gruppierung nach Monat/Woche macht Step 4 in der UI, nicht der Endpoint. Gegen den laufenden Server verifiziert (`curl /api/calendar` → `[]`, da lokal aktuell keine `gesendet`-Jobs existieren).
**Nicht gebaut:** Keine Gruppierung/Aggregation server-seitig — flache Liste reicht, die UI gruppiert selbst.

## 2026-07-31 — feat(mail): sende-datum pro job persistieren

**Was:** Recon für den Bewerbungs-Kalender ergab: kein Sende-Zeitstempel vorhanden, nur der Status-String `gesendet`. `updatedAt` als Ersatz war unsicher, weil `storage.update()` es bei jedem Aufruf neu setzt — auch wenn später `replyReceivedAt` eintrifft (`/api/mail/replies/fetch`), was den Sende-Zeitpunkt überschrieben hätte. Neues `sentAt?: string | null`-Feld auf `Job` (`scrapers/interface.ts`), gesetzt an beiden Stellen, die auf `gesendet` schalten (`scripts/ui-server.ts`: `/api/jobs/:id/send` und `/job/:id/send`) — `storage.update(id, { status: 'gesendet', sentAt: ... })` statt `storage.updateStatus()`.
**Nicht gebaut:** Kein Nachdatieren von Altbestand — bestehende `gesendet`-Jobs ohne `sentAt` bleiben undatiert (lokal aktuell ohnehin keine vorhanden, siehe Recon-Meldung im Auftrag).

## 2026-07-31 — feat(ui): quadrate erscheinen grau, färben sich erst am ende der pop-animation ein

**Was:** Kevin: "mach die quadrate beim erscheinen grau und wenn ... durch ist mach die die passen so blau und den rest gelb". `.loadgrid__sq--done`/`--error` nutzen jetzt eigene Keyframes (`loadgrid-pop-done`/`-error`) statt fixer `background`-Werte: 0–55% grau, ab 100% blau (`#5B8CFF`, "passt" — Filter: Sicher; Scrape: alle gezeigten Quadrate, da nur Kandidaten nach dem Location-Gate überhaupt Quadrate werden) bzw. gelb (`#E8B04B`, "Rest" — Filter: Unsicher/Raus; Anschreiben: fehlgeschlagen, ersetzt das vorherige Rot).
**Nachtrag 1:** Erstes Grau (`var(--line)`, `#2A323F`) war vor dem `--ink`-Hintergrund (`#0E1116`) praktisch unsichtbar — auf `var(--dim)` (`#5E6878`, deutlich heller als der Hintergrund) gewechselt.
**Nachtrag 2 — richtig verstanden:** Kevin meinte nicht "jedes Quadrat färbt sich einzeln kurz nach seinem eigenen Erscheinen ein" (das war Nachtrag 1s Umsetzung), sondern "alle bleiben sichtbar grau, und ERST wenn die ganze Zeile fertig erschienen ist, färben sie sich gemeinsam ein". Umgebaut auf zwei getrennte CSS-Animationen pro Quadrat: `loadgrid-pop` (Erscheinen, pro Quadrat gestaffelt über `--pop-delay`, endet und bleibt grau) + `loadgrid-color` (Graustufe → `--final-color`, verzögert über `--reveal-delay` — für JEDES Quadrat einer Zeile derselbe Wert, nämlich der Zeitpunkt an dem das LETZTE Quadrat der Zeile fertig erschienen ist: `(n-1)*step + POP_DURATION_MS`). Per Playwright-Screenshots bei t=0.6s/2.1s/4.6s an einer 10er-Test-Zeile bestätigt: gestaffelt-grau, dann alle gemeinsam blau.
**Nicht gebaut:** Keine eigenen "abgelehnt vom Location-Gate"-Quadrate für Scrape — nur Kandidaten, die die Gate schon bestanden haben, werden überhaupt als Quadrat gezeigt (unverändert seit Step 4), die Rest-Farbe kommt dort aktuell also nie vor.

## 2026-07-31 — feat(ui): quadrate erscheinen einzeln gestaffelt statt zeilenweise auf einen Schlag

**Was:** Kevin: "das pro Zeile sieht nicht gut aus" — widerspricht dem ursprünglichen YAGNI-Gate im Auftrag ("kein Einzel-Quadrat-Füll-Effekt"), aber auf Wunsch umgesetzt. Rein CSS: `.loadgrid__sq` startet unsichtbar/verkleinert und poppt per `@keyframes loadgrid-pop` (Opacity+Scale) ein, mit `animation-delay` pro Quadrat-Index innerhalb seiner Zeile (`ui/app.tsx` LoadGrid). Die Daten selbst kommen weiterhin als komplette Zeile in einem SSE-Event (keine Änderung an Scrape/Filter/Anschreiben-Anbindung nötig) — nur die Darstellung staffelt sich.
**Nachtrag 1:** Erste Version (45ms Versatz, 220ms Dauer) war laut Kevin "way too fast"/nicht sichtbar — auf 150ms Versatz, 350ms Dauer verlangsamt (10er-Zeile jetzt ~1,7s statt ~0,65s).
**Nachtrag 2:** Kevin: "mach eine zeile auf 4 sek". Fixer Versatz ersetzt durch `ROW_DURATION_MS / squares.length` — 10er-Zeile (Scrape/Filter) füllt sich über ~4s, 1er-Zeile (Anschreiben) erscheint sofort (Versatz bei Index 0 immer 0).
**Nachtrag 3 — Ursache gefunden:** Animation lief bei Kevin nie, trotz aller Timing-Anpassungen — Ursache war die eigene Vorsichtsmaßnahme: die `@media (prefers-reduced-motion:reduce)`-Regel aus Nachtrag 1 hatte die Animation komplett abgeschaltet, weil Kevins GNOME Animationen systemweit deaktiviert hat (`gsettings get org.gnome.desktop.a11y.interface enable-animations` → `false`, mappt im Browser auf `prefers-reduced-motion: reduce`). Regel entfernt — Kevin will die Animation explizit, unabhängig von der Systemeinstellung.
**Nicht gebaut:** Kein Fortschritt bei echten Item-Fertigstellungen selbst (die Datenquelle liefert weiter ganze Zeilen auf einmal) — nur eine visuelle Staffelung des bereits vorhandenen Zeilen-Events. Kein `prefers-reduced-motion`-Support mehr (siehe Nachtrag 3, bewusst entfernt).

## 2026-07-31 — feat(ui): lade-grid bleibt nach abschluss sichtbar, bis manuell geschlossen

**Was:** Kevin: "verschwindet zu schnell" — das Grid wechselte bisher exakt in dem Moment, in dem der Lauf auf "done" kippte, zurück zur Auswahl-Form; nichts blieb zum Nachschauen stehen. Neue geteilte `LoadGridPanel`-Komponente (`ui/app.tsx`, neben `LoadGrid`) für alle drei Ansichten: Anzeigebedingung ist jetzt `running || sections.length > 0` statt nur `running` — das Grid bleibt also nach Abschluss stehen. Ein "Schließen"-Button (nur sichtbar wenn nicht mehr running) leert die jeweilige `sections`-State und schaltet damit zurück zur Auswahl-Form. Ein neuer Lauf leert `sections` ohnehin beim Start (`runScrapeNow`/`runFilterNow`/`runAnschreibenNow`, seit den vorherigen Steps), ersetzt das alte Grid also automatisch. Verifiziert per Playwright gegen einen echten Live-Scrape (karriere.at): Grid blieb nach "Fertig" mit sichtbarem "Schließen"-Button stehen, Klick darauf brachte die Quellen-Auswahl zurück.
**Nicht gebaut:** Kein Timeout/Auto-Ausblenden nach X Sekunden — bewusst rein manuell, wie gewünscht.

## 2026-07-31 — chore(ui): alte progressbar-anzeige durch lade-grid abgelöst

**Was:** In allen drei `dt__body`-Ansichten (Scrape/Filter/Anschreiben) die alten Text-/Balken-Anzeigen entfernt, die neben dem Grid noch liefen: Scrapes per-Quelle-`current/total`-Textliste, Filters "i/total: Titel"-Zeile, Anschreibens Phasen-Text ("Prompt bauen…/Generieren…/Fertig") samt Shimmer-Bar und Current-Zeile. Toter `anschreibenPhase`-Const (seit Step 3 immer `null`) und die jetzt ungenutzte `.fld__bar--live`-CSS-Regel samt `@keyframes fld-shimmer` gelöscht. Übrig bleibt je Ansicht nur "Läuft…" + Grid (oder "Startet…" bis die erste Zeile da ist). Geprüft: Typecheck, 250 Tests, Playwright-Screenshot aller drei Ansichten im Leerlauf-Zustand — rendert fehlerfrei.
**Nicht gebaut:** Die Sidebar-Mini-Balken unter den Nav-Buttons (`.fld__bar` mit `scrapePct`/`filterPct`/`anschreibenPct`) bleiben unangetastet — reine "läuft gerade"-Indikatoren ohne Item-Bezug, kein Platz für ein Grid in der schmalen Sidebar, waren nie Teil der "Lade-Anzeige, dort wo sie lief" (das ist der Hauptbereich). Eine bewusste Abgrenzung, nicht im Auftrag einzeln abgefragt, weil sie nur diese eine Datei betrifft.

## 2026-07-31 — feat(ui): filter-vorgang im lade-grid

**Was:** Filter bekommt entgegen der ursprünglichen Auftrags-Vermutung eine volle UI-Anbindung (Recon Step 1 bestätigte das) — also nicht übersprungen. Drei `createBatcher`-Instanzen in `scripts/ui-server.ts` (eine je Ergebnis-Kategorie: Sicher/Unsicher/Raus statt der im Auftrag genannten zwei "Match/Aussortiert" — der echte Filter-Code liefert drei Ausgänge, `matched`/`uncertain`/`filtered_out`, siehe `lib/filter-decide.ts`; die dritte Kategorie zu unterschlagen wäre ungenau gewesen), je 10 Jobs pro Zeile, über den neuen `filterSse`-Kanal (`/api/filter/stream`, gleiches Muster wie Scrape). Tooltip: Titel — Firma — Ergebnis, kein Aussortier-Grund (YAGNI-Gate im Auftrag). Client: `<LoadGrid sections={filterSections}/>` neben der alten current/total-Zeile. Verifiziert mit einem Wegwerf-Skript gegen `filterJob()` im Regex-Modus (drei Test-Jobs, echte Klassifikation) — Kategorisierung und Batching bestätigt, ohne echte `data/jobs`-Daten anzufassen (aktuell 0 Jobs mit `status:"new"`, ein Live-Lauf über die UI hätte nichts gezeigt).
**Nicht gebaut:** kein Aussortier-Grund im Tooltip (siehe Auftrag). Kein Fehler-Quadrat — ein Filter-Fehler bricht den ganzen Lauf ab (bestehendes Verhalten), es gibt keinen Pro-Job-Fehlerfall.

## 2026-07-31 — feat(ui): anschreiben-generierung im lade-grid mit hover-infos

**Was:** `<LoadGrid sections={anschreibenSections}/>` rendert jetzt in der Anschreiben-Ansicht (`ui/app.tsx`), gespeist von der in Step 3 gebauten SSE-Anbindung. Serverseitig war die eigentliche Arbeit schon in Step 3 erledigt (SSE-Payload + `onItemDone` in `lib/anschreiben-runner.ts`) — dieser Schritt ist die sichtbare Verdrahtung. Verifiziert mit einem Wegwerf-Skript gegen einen Mock-Ollama-Server (kein 3-4-Minuten-Live-Lauf nötig, siehe `test/anschreiben.test.ts`s eigenes `mockChat`-Muster): Erfolgsfall liefert `{tooltip: "Junior Dev — Test GmbH — mistral-small3.2:latest — ~41 Wörter — gespeichert", state: "done"}`, Fehlerfall (Parse-Fehler bei zu kurzer Antwort) liefert `{tooltip: "... — fehlgeschlagen", state: "error"}` — beide Zustände des Grids bestätigt.
**Nicht gebaut:** —

## 2026-07-31 — feat(ui): scrape-fortschritt im lade-grid mit hover-infos

**Was:** `ScraperAdapter.scrape()` bekommt einen vierten optionalen Callback `onUnitDone?: (items: ScrapedJob[]) => void` (`scrapers/interface.ts`) — feuert pro abgeschlossener Grid-Zeile. Bei echter Suchergebnis-Pagination (`devjobs-at.ts`, `ams.ts`, und — beim Implementieren korrigiert — auch `linkedin.ts`, das mit `PAGES=[0,25,50]` ebenfalls echte Seiten abruft, entgegen meiner ursprünglichen Einordnung als "keine Pagination") ist die Zeile eine Suchseite, Titel/Firma/Ort kommen direkt aus dem Parse. Bei den zwei verbleibenden Quellen ohne echte Pagination (`karriere-at.ts`, `jobs-at.ts`) gruppiert `lib/grid-batch.ts` (`createBatcher`, neu, von beiden geteilt) den Job-für-Job-Detail-Abruf in feste 10er-Blöcke. `lib/scrape-runner.ts` reicht `onUnitDone` mit Quellenname durch; `scripts/ui-server.ts` baut daraus `GridUnitEvent`s über den in Step 3 gebauten `scrapeSse`-Kanal (`/api/scrape/stream`), ein Row-Zähler pro Quelle sorgt für eindeutige Keys. Client: `<LoadGrid>` rendert in der Scrape-Ansicht neben der alten current/total-Textliste (die bleibt bis Step 7). Live gegen karriere.at getestet (echter Netzwerk-Scrape, 17 Treffer korrekt in 10+7 gebatcht, Tooltips zeigen reale Titel/Firma/Ort) — Test-Artefakt (1 gespeicherter Job) danach wieder gelöscht.
**Nicht gebaut:** kein Fehler-Quadrat für Scrape — ein gescheiterter Detail-Fetch liefert weiterhin den Basis-Job (siehe bestehendes Verhalten), eine gescheiterte Suchseite hat keine Job-Identität für ein sinnvolles Fehler-Quadrat und wird einfach ausgelassen (keine Zeile für diese Seite). Kein Reconnect-Snapshot (wie Anschreiben-SSE, Step 3).

## 2026-07-31 — refactor(ui): sse-nutzlast von fortschritt auf einheit-fertig+items

**Was:** Die bisherige Anschreiben-SSE (`{phase: 'prompt'|'generating'|'done'}`, `scripts/ui-server.ts`) trug reinen Ollama-Streaming-Fortschritt. Jetzt trägt sie `GridUnitEvent` (`{section, sectionLabel, row, items}`) — ein Event pro abgeschlossenem Grid-Item (Anschreiben: 1 Item/Zeile, da jede Generierung Minuten dauert und eine 10er-Batch-Regel wie bei Filter lange Stille bedeutet hätte, siehe Klärung mit Kevin). `createSseChannel<T>()` ersetzt den anschreiben-spezifischen Client-Set+Broadcast-Code — dieselbe generische Funktion bedient künftig auch Scrape/Filter (Steps 4/6), keine drei Kopien. `lib/anschreiben.ts`/`lib/anschreiben-runner.ts`: `onPhase` (Prompt/Generating/Done-Ticks, auch pro NDJSON-Chunk) komplett entfernt, `onItemDone` liefert stattdessen Titel/Firma/Modell/grobe Wortzahl/gespeichert bzw. "fehlgeschlagen" nach Abschluss eines Jobs. Client sammelt die Events in `anschreibenSections` (State), noch nicht gerendert — das folgt in Step 5.
**Nicht gebaut:** kein Reconnect-Snapshot (wer mittendrin verbindet, sieht nur ab da — Einzelnutzer-Lokaltool, gleiche Toleranz wie beim bestehenden Server-Neustart-Verlust). `anschreibenPhase`/die alte Balken-JSX bleiben unverändert liegen (jetzt tot, da nichts mehr `phase` sendet) — Löschen ist Step 7, nicht hier, sonst kompiliert der noch unveränderte Anschreiben-View-Block nicht.

## 2026-07-31 — feat(ui): einheitliche lade-grid-komponente (abschnitt/zeile/quadrate)

**Was:** `LoadGrid` in `ui/app.tsx` — eine gemeinsame Render-Funktion für alle drei Lade-Anzeigen (Scrape/Filter/Anschreiben), statt drei eigener Implementierungen. Nimmt `LoadGridSection[]` (Abschnitt -> Zeile -> Quadrate); jedes Quadrat ist `done` oder `error`, Hover-Tooltip über natives `title`-Attribut (kein eigenes Tooltip-Bauteil nötig). Mit Dummy-Daten visuell geprüft (Playwright-Screenshot), noch nirgends verdrahtet — das folgt in den nächsten Schritten zusammen mit der SSE-Nutzlast.
**Nicht gebaut:** kein `pending`-Zustand (nur bei Scrape wäre die Gesamtzahl vorab unbekannt gewesen, siehe Recon — Zeile für Zeile nachwachsen reicht für alle drei), keine eigene Tooltip-Komponente (Browser-natives `title` reicht für eine Kurzinfo), keine Sortier-/Filter-Interaktion auf dem Grid.

## 2026-07-17 — chore(config): disable ams source, blocked by anti-bot token + robots.txt

**Was:** `npm run scrape:ams` scheiterte (auch standalone, nicht UI-spezifisch) mit `Timeout ... waiting for event "response"` in allen drei Queries. Debug-Playwright-Run zeigt: AMS liefert für `/api/statusinfo`, `/api/frontend/aem-content`, `/api/frontend/predefined-searches` und `/api/search` jetzt `401 Unauthorized` — jeder Request braucht einen client-seitig signierten `x-ams-access-token`-Header (Algorithmus steckt im minifizierten `main.js`-Bundle), den unser Scraper nicht mitliefert. Zusätzlich verbietet `robots.txt` explizit `Disallow: /public/emps/` für alle User-Agents außer `LinkedInBot` — das ist keine zufällige Frontend-Änderung, sondern eine bewusste Sperre gegen automatisierten Zugriff. Token-Mechanismus wird deshalb nicht nachgebaut (würde robots.txt + Anti-Bot-Schutz gleichzeitig umgehen). `ams` in `config/sources.json` auf `enabled: false`, `scrapers/ams.ts` bleibt unverändert liegen für den Fall, dass AMS den Zugriff wieder öffnet.
**Nicht gebaut:** kein Ersatz-Scraper für AMS-exklusive Inserate — laut AMS speist sich `jobs.ams.at` aus eJob-Room-Selbstbedienung, direkt gemeldeten Firmenanforderungen, aus dem Web aggregierten Firmen-/Behörden-Inseraten und teils sogar Inseraten der deutschen Bundesagentur für Arbeit. Kein 1:1-Ersatzkanal, also nichts Neues gebaut, nur recherchiert.

## 2026-07-17 — feat(storage): give brutal-fit jobs their own subfolder
**Was:** Nachtrag zum vorherigen Schritt — `brutal` blieb im Basisordner statt wie `matched`/`offstack` einen eigenen Unterordner zu bekommen (Kevin: "brutal fehlt noch für die aussortierten"). `JsonStore.dirFor()` routet jetzt alle drei fit-Werte, `allDirs()` kennt `data/jobs/brutal/`. Tests (`save(fit=brutal)`, erweiterter `list()`-Test über alle drei Unterordner) und die Storage-Absätze in `AGENTS.md`/beiden READMEs ergänzt. Die `--data=save`/`--data=unsave`-Zeilen in den READMEs bleiben unverändert — die betreffen nur die Anschreiben-CLI, die brutal-Jobs ohnehin nie einschließt (`fit !== 'brutal'`).
**Nicht gebaut:** —

## 2026-07-17 — refactor(storage): rename sicher/unsicher dirs to matched/offstack
**Was:** Letzter Rest der alten Vokabular-Mischung — die physischen Ordnernamen `data/jobs/sicher/`/`unsicher/` waren noch auf Deutsch benannt, während `fit` längst `matched`/`offstack` heißt. Ordner umbenannt (waren leer, reines `mv`), `JsonStore` folgt: `FIT_DIRS`-Lookup-Map komplett entfernt, da Ordnername jetzt 1:1 dem fit-Wert entspricht (`join(this.dir, job.fit)` statt Übersetzungstabelle). `test/storage.test.ts`, `AGENTS.md`, `README.md`, `README.en.md`, `scripts/anschreiben-model-bench.ts`, `scripts/run-anschreiben.ts` nachgezogen. `lib/filter-llm.ts`s `'unsicher'` (LLM-Kriterien-Antwort `Tri`) und die `Decision.status`-Domäne bewusst NICHT angefasst — andere Vokabular-Ebene, siehe vorheriger Schritt. Die beiden Erwähnungen von `sicher/unsicher` im vorherigen build-log-Eintrag bleiben unverändert (Log, keine Live-Doku).
**Nicht gebaut:** —

## 2026-07-17 — chore(model): remove dead job.match field
**Was:** Nachtrag zum vorherigen Schritt (auf Wunsch erst NACH der Vereinheitlichung geprüft). `Job.match` (`{ok, reason} | null`) wurde nur je auf `null` initialisiert (`lib/normalize.ts`) und nirgends sonst beschrieben — die einzige Leseseite (`scripts/ui-server.ts`, Legacy-HTML-View) konnte den truthy-Zweig nie erreichen. Feld aus `scrapers/interface.ts`, `lib/normalize.ts` und dem toten Render-Zweig entfernt; zugehöriger Test (`match === null`) gelöscht. Datenmigration entfällt — `data/jobs` ist aktuell komplett leer (0 Dateien in allen Unterordnern), nichts trägt den alten Wert.
**Nicht gebaut:** —

## 2026-07-17 — refactor(model): unify fit/status vocabulary
**Was:** `Job.status` und `Job.fit` trugen dasselbe Urteil in zwei verschiedenen Wörtern (`status: 'matched'/'uncertain'/'filtered_out'` vs. `fit: 'match'/'offstack'/'brutal'`) — Kevin hatte das bei einer früheren Kopplung (Commit `5f932c9`) benannt, aber nicht konsolidiert. Jetzt: `JobStatus` verliert die drei Triage-Werte zugunsten eines einzigen `'triaged'`; das Urteil selbst lebt nur noch in `Fit = 'matched' | 'offstack' | 'brutal'` (umbenannt von `'match'`). Physisches Ordner-Routing (`storage/json-store.ts`, sicher/unsicher) und UI-Ordner-Routing (`lib/folders.ts`, jobs/aussortiert) laufen jetzt über `fit` statt `status`. Die `Decision`-Schicht (`lib/filter-decide.ts`, `filter-llm.ts`, `filter-regex.ts`, `filter-types.ts`) bleibt unangetastet — deren `matched`/`uncertain`/`filtered_out` ist ein eigenes, in sich stimmiges Vokabular der Filter-Strategie, nicht dasselbe Feld wie `Job.status`, und wird von `lib/filter.ts` in `fit` übersetzt. Zwei jetzt obsolete One-off-Migrationsskripte (`migrate-fit-from-status.ts`, `migrate-status-fit.ts`, beide auf altem Schema) gelöscht — ersetzt durch eine neue Datenmigration im nächsten Schritt.
**Nicht gebaut:** kein neues Storage-Filter-Feature für `fit` (z.B. `list({fit})`) — `scripts/run-anschreiben.ts` filtert stattdessen in-memory nach dem `list({status:'triaged'})`-Ergebnis, kein Interface-Wachstum für einen einzigen Call-Site.

## 2026-07-17 — chore(data): clear data/jobs/sicher and unsicher (intentional, per Kevin)
**Was:** 145 Job-JSONs aus `data/jobs/sicher/` und `data/jobs/unsicher/` entfernt (144 Deletes + 1 zuvor modifizierte Datei). Verursacht durch mehrere parallel laufende `ui-server.ts`-Prozesse (3 gleichzeitig, seit 11:23 bzw. 11:49) — auf Nachfrage bestätigt: gewollt, nicht versehentlich. Zwei überzählige Prozesspaare beendet, ein sauberer Lauf bleibt aktiv.
**Nicht gebaut:** —

## 2026-07-17 — refactor(anschreiben): extract shared runner, wire into UI server, fix stale test assertions
**Was:** `lib/anschreiben-runner.ts` extrahiert den Anschreiben-Generierungs-Loop aus `scripts/run-anschreiben.ts`, damit `scripts/ui-server.ts` ihn über `POST /api/anschreiben` + `GET /api/anschreiben/status` wiederverwenden kann statt ihn zu duplizieren. `lib/anschreiben.ts` persistiert den `generated`-Status jetzt via `storage.update()` statt `storage.save(job)` (Merge auf aktuellen Diskstand statt Überschreiben — Generierung dauert 3-4 Min, in denen ein Browser-Edit passieren kann). Drei Tests in `test/anschreiben.test.ts` prüften noch das dadurch nicht mehr mutierte lokale `job`-Objekt statt den Storage-Stand — korrigiert.
**Nicht gebaut:** kein Frontend-UI (Button/Polling) für den neuen Endpoint — `ui/app.tsx` hat nur die State-Typen, keine Bedienelemente.
