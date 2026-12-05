// Schicht 1 des Chats: klare, kurze Befehle ("sync mal gmail", "filter mit jev") werden
// ohne Modell erkannt und direkt zur Zustimmungskarte. Ein falscher Treffer kostet nur
// ein "Nein" — darum reichen einfache Stichwörter. Alles andere (Fragen, lange Sätze,
// Verneinungen) geht an Gemma.

export interface KeywordHit {
  tool: string;
  args: Record<string, unknown>;
}

const MAX_CHARS = 60;
const NEGATION = /\b(nicht|kein|keine|keinen|nein|stop|stopp)\b/;

export function matchKeyword(input: string): KeywordHit | null {
  const text = input.trim().toLowerCase();
  if (!text || text.length > MAX_CHARS || text.includes('?') || NEGATION.test(text)) return null;

  if (/\b(scrape|scrapen|scrap)\b/.test(text)) return { tool: 'start_scrape', args: {} };
  if (/\bfilter/.test(text)) {
    return {
      tool: 'start_filter',
      args: { mode: /\b(jev|nimble)\b/.test(text) ? 'nimble' : 'regex', scope: /\b(alle|all|neu bewerten)\b/.test(text) ? 'all' : 'new' },
    };
  }
  if (/\b(gmail|sync|synchronisier\w*)\b/.test(text)) return { tool: 'gmail_sync', args: {} };
  if (/\banschreiben\b|\bbriefe\b/.test(text)) return { tool: 'start_anschreiben', args: {} };
  return null;
}
