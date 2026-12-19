# Feature-Map

Kurz und auf Verhaltensebene. Jeder Bereich beantwortet dieselben vier Fragen. Ein neues Feature
kommt im selben PR hier rein. Details stehen in der [README](../README.md).

**Grundprüfung für jede Änderung:** `npm test` (node:test, ~870 Tests) · `npm run typecheck`.
Einen Lint gibt es nicht.

**Frischer Clone:** `npm ci`, dann `cp config/profile.example.json config/profile.json`.
Ohne `config/profile.json` startet die UI nicht. Ohne `.env` läuft alles außer Gmail.

## Storage / Health
- **Was es gibt:** Jobs als JSON-Dateien unter `data/jobs/` (JsonStore), Lifecycle siehe README „Job-Lifecycle“.
- **Wie man hinkommt:** `npm run dev` (Health + Job-Anzahl), `npm run smoke` (End-to-end-Lifecycle).
- **Wie man es prüft:** `npm run smoke` → `✓ Storage smoke OK`; `npm run dev` → `✓ Bereit.`
- **Was gern lügt:** echte Daten in `data/` sind gitignored. Ein frischer Clone zeigt 0 Jobs, das ist kein Fehler.

## Pipeline (CLI)
- **Was es gibt:** Scrape (5 Portale) → Filter (regex oder lokales LLM) → Anschreiben → Gmail-Entwurf; Remote-Pipeline.
- **Wie man hinkommt:** `npm run scrape[:<quelle>]`, `npm run filter[:regex|:all]`, `npm run anschreiben`, `npm run remote`.
- **Wie man es prüft:** offline nur `npm run filter:regex`. Scrape braucht Netz, Anschreiben/Filter-LLM brauchen
  den llama-server (`npm run check`).
- **Was gern lügt:** Portale ändern ihr HTML. Ein Scrape mit 0 Treffern kann ein kaputter Scraper sein,
  nicht „keine Jobs“.

## UI-Server und Job-Liste
- **Was es gibt:** `node:http`-Server + React-SPA, JSON-API unter `/api/…`.
- **Wie man hinkommt:** `npm run build:ui`, dann `npm run ui -- --port=<n>` → `http://localhost:<n>`.
- **Wie man es prüft:** `curl -s -o /dev/null -w '%{http_code}' http://localhost:<n>/` → `200`;
  `curl -s http://localhost:<n>/api/jobs` → JSON-Array.
- **Was gern lügt:** kein Hot-Reload. Nach Änderungen an `ui/app.tsx` erst `npm run build:ui`, sonst sieht man den alten Stand.

## Pipeline aus der UI (Scrape, Filter, Duplikate, Anschreiben, Nachfassen)
- **Was es gibt:** Sidebar-Gruppe „Pipeline“ startet die Läufe im Hintergrund, Fortschritt per Polling.
- **Wie man hinkommt:** Sidebar → Pipeline → Eintrag; API `POST /api/scrape`, `GET /api/scrape/status` (analog `filter`).
- **Wie man es prüft:** POST antwortet sofort mit `runId`, Status-Route zeigt Fortschritt bis fertig.
- **Was gern lügt:** ein zweiter Lauf, während einer läuft, bekommt `409` (`already-running` bzw. `blocked`). Das ist der Pipeline-Lock, kein Fehler.

## Einstellungsseite „Suche“
- **Was es gibt:** `config/sources.json` (Suchgebiet pro Portal) und `config/location.json` (Umkreis) im Browser editierbar.
- **Wie man hinkommt:** Sidebar → Suche; Schema unter `GET /api/config/schema`.
- **Wie man es prüft:** `curl … /api/config/schema` → `200` + JSON. Nach dem Speichern liegt die Vorfassung als `config/*.json.bak`.
- **Was gern lügt:** „Ort“ meint zwei Dinge. Das Suchgebiet geht ans Portal, der Umkreis filtert erst nach dem Scrapen.

## Gmail (Entwurf, Senden, Sync, Nachfassen)
- **Was es gibt:** editierbare Mail-Vorschau pro freigegebenem Job → Gmail-Entwurf; Nachfassen nach 3 Tagen; rückwirkender Sync.
- **Wie man hinkommt:** `.env` mit `GMAIL_USER` + `GMAIL_APP_PASSWORD` (App-Passwort, kein OAuth), dann UI.
- **Wie man es prüft:** ohne `.env` muss die UI laufen und nur Entwurf/Senden mit klarer Fehlermeldung scheitern.
- **Was gern lügt:** die Nachfass-Uhr läuft ab dem letzten Kontakt, nicht ab `sentAt`.

## Kalender
- **Was es gibt:** Gesendet / nachgefasst / Antwort / Absage pro Tag, neuester Monat zuerst.
- **Wie man hinkommt:** Sidebar → Kalender.
- **Wie man es prüft:** ein Job mit `sentAt` taucht am richtigen Tag auf, Klick öffnet das Tages-Popup.
- **Was gern lügt:** jeder Nachfass ist ein eigener Eintrag, mehrere am selben Tag sind kein Duplikat.

## Tschobbo-Chat (im Aufbau)
- **Was es gibt:** Chat mit dem lokalen Modell, liest Jobs und startet Läufe auf Zuruf.
- **Wie man hinkommt:** Knopf „Tschobbo“ unten rechts in der UI. Braucht den llama-server.
- **Wie man es prüft:** `npm run check` grün, dann eine Frage wie „wie viele Jobs habe ich?“.
- **Was gern lügt:** ohne laufendes Modell antwortet nichts. Das ist kein UI-Fehler.
