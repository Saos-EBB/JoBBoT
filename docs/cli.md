# CLI

Alle Befehle aus `package.json`, Stand 2026-11-22.

**Schalter richtig übergeben:**
- Lange Schalter (`--bereich=it`) brauchen bei npm ein `--` davor, sonst schluckt npm sie: `npm run filter -- --bereich=it`.
- Kurze Schalter (`-10`, `-x`, `-regex`, `'-!scrape'`) gehen ohne `--`.
- Schalter mit `!` in der bash immer in einfache Anführungszeichen: `'-!scrape'`. Ohne Quotes liest die bash `!scrape` als History-Ersetzung.

## Komplette Pipeline

| Befehl | Was er tut |
|---|---|
| `npm run remote -10` | Remote-Pipeline bis Gmail-**Entwurf**, sendet nie |

**Schalter für remote:** `-- --mail=mit|ohne|egal` (Default `egal`).

## Einzelschritte

| Befehl | Was er tut |
|---|---|
| `npm run scrape` | alle Standort-Portale; Mailsuche läuft nebenher, JEV filtert jedes fertige Portal. `-regex` = Regex statt JEV |
| `npm run scrape:remote` | nur die Remote-Portale |
| `npm run scrape:karriere` / `:devjobs` / `:linkedin` / `:ams` / `:jobs` | ein einzelnes Portal |
| `npm run filter` | filtert neue Jobs mit dem Modus aus `config/settings.json` |
| `npm run filter:regex` | Regex-Filter |
| `npm run filter:all` | alle Jobs neu filtern, nicht nur neue |
| `npm run anschreiben` | Anschreiben für passende Jobs |
| `npm run duplicates` | Duplikate finden |
| `npm run label` | Fit-Labels von Hand vergeben (40 Jobs, `-- --n=60` für mehr) |

**Schalter für filter:**
- `-- --source=regex|nimble` wählt den Filter (`nimble` = JEV).
- `-- --scope=new|all` wählt, welche Jobs drankommen.
- `-- --bereich=it|buero|remote|alle` beschränkt auf einen Bereich.

**Schalter für anschreiben:**
- `-- --bereich=it|buero|remote|alle` beschränkt auf einen Bereich.
- `-- --limit=10` begrenzt die Anzahl.
- `-- --data=save|unsave` nimmt nur matched bzw. nur offstack.

## UI, Build, Wartung

| Befehl | Was er tut |
|---|---|
| `npm run ui` | Web-UI (braucht `.env`) |
| `npm run build:ui` | Frontend neu bauen, danach UI neu starten |
| `npm run build:lebenslauf` | alle Lebenslauf-PDFs neu bauen (allgemein, 6 deutsche und 6 englische Fassungen) |
| `npm run dev` | Health-Check: LLM, Modelle, Storage |
| `npm run check` | prüft, ob llama-server läuft und die Modelle da sind |
| `npm run smoke` | Storage-Smoke-Test |
| `npm test` / `npm run test:watch` | Tests (einmal / im Watch-Modus) |
| `npm run typecheck` | Typecheck |
| `npm run recon:karriere` | karriere.at-Fixtures für Tests holen |
| `npm run install:browsers` | Chromium für Playwright installieren |

## Einmal-Skripte

Diese laufen mit `npx tsx scripts/one-off/<datei>`:

- `nachfass-vorschau.ts 2026-10-20 [de|en]`: Vorschau einer Nachfass-Mail
