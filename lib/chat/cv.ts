import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { ATTACHMENT_PATH } from '../attachment.ts';

const run = promisify(execFile);

// Text des hochgeladenen Lebenslaufs (data/attachments/lebenslauf.pdf) über pdftotext
// aus poppler-utils. -layout hält Spalten zusammen, sonst mischen sich Zeitleiste und
// Beschreibung zeilenweise.
export async function lebenslaufText(path = ATTACHMENT_PATH): Promise<string> {
  try {
    const { stdout } = await run('pdftotext', ['-layout', '-enc', 'UTF-8', path, '-'], { maxBuffer: 5 * 1024 * 1024 });
    // Spalten-Layout bringt lange Leerzeichen-Läufe — die kosten nur Tokens.
    return stdout.replace(/[ \t]+\n/g, '\n').replace(/ {3,}/g, '  ').replace(/\n{3,}/g, '\n\n').trim();
  } catch (err) {
    const e = err as NodeJS.ErrnoException;
    if (e.code === 'ENOENT' && e.path === 'pdftotext') throw new Error('pdftotext fehlt — poppler-utils installieren');
    if (/No such file|Couldn't open/i.test(String((err as { stderr?: string }).stderr ?? e.message))) throw new Error('Kein Lebenslauf hochgeladen (Seitenleiste → Anhang)');
    throw err;
  }
}
