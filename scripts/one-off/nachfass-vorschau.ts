// Zeigt den Newsletter-Nachfass für einen erfundenen Job, mit echter config/neuigkeiten.json
// und echter Git-Historie. Read-only, verschickt nichts. Aufruf:
//   npx tsx scripts/one-off/nachfass-vorschau.ts 2026-10-20 [de|en]
import { composeFollowUp } from '../../mail/gmail.ts';
import { loadProfile } from '../../lib/profile.ts';

const seit = process.argv[2] ?? '2026-10-20';
const sprache = (process.argv[3] === 'en' ? 'en' : 'de') as 'de' | 'en';
const job = { id: 'vorschau', title: 'Junior Developer', company: 'Beispiel GmbH', email: 'hr@beispiel.test', sentAt: `${seit}T09:00:00.000Z`, sprache } as never;
const mail = await composeFollowUp(job, loadProfile());
console.log(`Betreff: ${mail.subject}\n\n${mail.text}`);
