import type { IncomingMessage, ServerResponse } from 'node:http';

// SSE statt Polling fürs Lade-Grid: der Server ist plain node:http ohne Build-Step,
// SSE braucht dafür nur einen offen gehaltenen Response-Stream (kein zusätzliches
// Protokoll/Library) — einfacher als Chunked-Transfer selbst zu parsen. Die
// vorhandene /status-Route bleibt für den restlichen (i/total-)Zustand nutzbar.
// Payload ist jetzt "Einheit fertig + ihre Items" statt Prozent-/Phasen-Fortschritt —
// ein Event pro abgeschlossener Zeile (Seite/Batch/Anschreiben-Item), das Frontend
// hängt die Zeile an (siehe ui/app.tsx LoadGrid). Kein Snapshot beim (Re-)Connect —
// Einzelnutzer-Lokaltool, ein mittendrin verbundener Client sieht nur ab da (siehe
// scrapeRun/filterRun/anschreibenRun: ein Server-Neustart verliert genauso).
export interface GridSquare {
  id: string; tooltip: string; state: 'done' | 'error' | 'excluded' | 'matched' | 'offstack' | 'brutal'; url?: string;
  // Nur Anschreiben-Items (lib/anschreiben-runner.ts): für die Liste fertiger Briefe.
  title?: string; company?: string; durationMs?: number; attempts?: number; maxAttempts?: number;
  // Nur Filter-Items: Inhalt der Vorschaukarte beim Hover.
  preview?: GridPreview;
}
export interface GridPreview { title: string; company: string; location?: string | null; salary?: string | null }
// live: die Zeile wächst Punkt für Punkt — ein weiteres Event mit derselben `row`
// ersetzt sie (langsame Läufe wie der JEV-Filter), statt erst als volle Zeile zu kommen.
export interface GridUnitEvent { section: string; sectionLabel: string; row: string; items: GridSquare[]; live?: boolean }

export function createSseChannel<T>() {
  const clients = new Set<ServerResponse>();
  function broadcast(payload: T): void {
    const data = `data: ${JSON.stringify(payload)}\n\n`;
    for (const client of clients) client.write(data);
  }
  return { clients, broadcast };
}

// Öffnet den SSE-Stream und registriert den Client am Kanal — dieselben drei
// Header und dieselbe close-Abmeldung standen vorher einzeln in scrape.ts,
// filter.ts und anschreiben.ts.
export function attachSseClient(req: IncomingMessage, res: ServerResponse, channel: { clients: Set<ServerResponse> }): void {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });
  channel.clients.add(res);
  req.on('close', () => channel.clients.delete(res));
}
