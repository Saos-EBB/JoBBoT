# Formular-Panel

Schwebendes Fenster im Browser für Bewerbungen über Online-Formulare (Personio, Softgarden, Workday …).
Es zeigt alles zum Ausfüllen: Kontaktdaten, das Anschreiben (ganz oder als Kurzfassung) und die PDFs
(Anschreiben, Lebenslauf, Tech-Infos). **Es schickt nie selbst ab**, den Absenden-Knopf drückst du.

## Einrichten

1. ScriptCat (oder Violentmonkey/Tampermonkey) im Browser installieren.
2. In ScriptCat: Dashboard → **+** → neues Skript, Inhalt von `userscript/jobbot-formular.user.js` einfügen, speichern.
   Beim ersten Zugriff auf `127.0.0.1` fragt ScriptCat nach der Verbindungserlaubnis (`@connect`): **dauerhaft erlauben**.
3. `npm run ui` muss laufen. Das Skript spricht `http://127.0.0.1:3000` an; ein anderer Port lässt sich im
   Skript-Speicher unter `server` setzen.

## Benutzen

- In der JoBBoT-UI im Job auf **Formular öffnen** (Jobs ohne Mailadresse) oder **Formular-Panel** (Kopfzeile) klicken.
  Das Inserat öffnet sich, und der Job ist am Server **aktiv**.
- Auf jeder Seite erscheint rechts der Reiter „JoBBoT“. **Alt+J** blendet das Panel ein und aus, auch ohne
  aktiven Job (dann über die Suche).
- Felder: der Knopf **Kopieren** legt den Wert in die Zwischenablage.
- Dateien: **📎 In Upload** legt das PDF direkt ins Upload-Feld (bei mehreren Feldern wählst du eines aus,
  Mauszeiger drüber markiert es auf der Seite). Bei Dropzones den Chip aus dem Panel draufziehen;
  **⬇** lädt herunter.
- Nach dem Absenden: **✓ Abgeschickt** setzt den Job auf `gesendet` mit `sentAt` und `sentVia: 'formular'`.
  Der AMS-Nachweis zeigt dann „Online-Formular“.

## Technik

- Server: `scripts/routes/formular.ts` (`/api/formular/aktiv`, `/suche`, `/:id`, `/:id/anhang/:art`,
  `/:id/abgeschickt`), Inhalt aus `lib/formular.ts`, PDFs einzeln über `baueAnhang()` in `lib/versand-anhaenge.ts`.
- Jede Anfrage braucht den Header `X-Jobbot-Formular`. Fremde Seiten können ihn nicht ohne
  CORS-Preflight setzen, und der Server beantwortet keinen Preflight.
- Das Userscript nutzt `GM_xmlhttpRequest` (kein CORS, kein Mixed Content) und läuft im Shadow DOM.
- Der UI-Server bindet nur noch an `127.0.0.1`; `UI_HOST=0.0.0.0` öffnet ihn bewusst fürs Netz.

## Noch nicht drin

- Automatisches Befüllen der Formularfelder (Zuordnung über `autocomplete`/`name`/Label).
- Gehaltswunsch und Eintrittsdatum (stehen noch in keiner Config).
