import { BEREICH_WAHLEN, bekannterBereich, type BereichWahl } from '../lib/bereich-wahl.ts';
import type { Job } from '../scrapers/interface.ts';

// Bereichsauswahl der Filter- und Anschreiben-Ansicht (lib/bereich-wahl.ts).
export { BEREICH_WAHLEN, type BereichWahl };
export const BEREICH_LABEL: Record<BereichWahl, string> = { it: 'IT', buero: 'Büro', remote: 'Remote', alle: 'Alle' };

// Für die Zählzeile vor dem Start: wie viele passen sicher, wie viele muss JEV erst einstufen.
export function bereichZaehlung(jobs: Pick<Job, 'remote' | 'bereich'>[], wahl: BereichWahl): { passend: number; offen: number } {
  let passend = 0, offen = 0;
  for (const j of jobs) {
    const b = bekannterBereich(j, wahl);
    if (b === true) passend++;
    else if (b === null) offen++;
  }
  return { passend, offen };
}
