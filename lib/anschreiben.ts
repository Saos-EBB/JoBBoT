import { mkdir, writeFile } from 'node:fs/promises';
import { appendFileSync } from 'node:fs';
import { logTimestamp } from './log-timestamp.ts';
import type { Job, Sprache } from '../scrapers/interface.ts';
import { spracheVon } from './sprache.ts';
import type { Storage } from '../storage/json-store.ts';
import { echterEintrag, type ProfileData } from './profile.ts';
import { isLehre } from './title-filter.ts';
import { loadExperienceRules } from './experience-regex.ts';
import { extractRequirements, stripHtml } from './job-text.ts';
import { kommtVor, treffer } from './stack-treffer.ts';
import { anschreibenZiel } from './anschreiben-datei.ts';
import { canGenerateAnschreiben } from './folders.ts';
import { getProvider } from './llm/index.ts';
import { loadSettings } from './settings.ts';
import { config } from '../config.ts';

export const SYSTEM = `Du bist ein erfahrener Karriereberater. Du schreibst präzise, authentische Bewerbungsanschreiben auf Deutsch.
ABSOLUTE REGELN — niemals brechen:
- KEINE Anrede (nicht "Sehr geehrte Damen und Herren", nicht "Hallo")
- KEINE Grußformel (nicht "Mit freundlichen Grüßen", nicht "Hochachtungsvoll")
- KEIN Name des Bewerbers im Text
- KEINE Platzhalter wie [Name] oder [Datum]
- KEINE Fragen als Einstieg
- KEINE Floskeln: nicht "hiermit bewerbe ich mich", nicht "entzückt", nicht "fasziniert", nicht "auf den Weg begeben"
- Genau 3 Absätze, maximal 180 Wörter gesamt
- Nur Fließtext — keine Aufzählungen, keine Überschriften
- Antwort enthält NUR den Anschreiben-Text, absolut nichts sonst
- Nur Skills/Erfahrungen nennen, die wörtlich im Bewerber-Profil stehen. Nichts erfinden.
- Erfinde KEINE Technologie, Firma oder Produkt, das nicht wörtlich im Posting oder in profile.json
  steht. Nur Begriffe aus diesen zwei Quellen.
- Fordert die Stelle einen Skill, der im Profil fehlt: die Lücke in EINEM nüchternen Satz benennen —
  was fehlt und welche echte Erfahrung daneben liegt. Die genannte Erfahrung muss sachlich zum
  fehlenden Skill passen (Docker-Container → Cloud-Betrieb ja, Docker → "Azure-Kenntnisse" nein).
  NIE die Nähe als vorhandene Kompetenz verkaufen oder den geforderten Skill selbst behaupten.
  Nicht nach dem Muster "Da ich bisher … freue ich mich darauf …", sondern so:
  "Azure habe ich noch nicht eingesetzt; meine Services laufen bisher in Docker-Containern."
- Kein Skill ohne Beleg: jede genannte Fähigkeit braucht ein konkretes Projekt/Kontext aus dem Profil,
  nie eine nackte Aufzählung.
- Stehen mehrere Projekte im Profil: nicht zweimal dasselbe Projekt als Beleg nutzen. Jedes
  im Profil gelistete Projekt darf höchstens einmal vorkommen.
- Keine vorgegebenen Satzanfänge — der Einstieg muss von Job zu Job variieren.
Überstrapazierte Wörter — statt dessen:
- "fundiert(e Kenntnisse)" → sagen, was konkret gebaut wurde ("habe mit NestJS ein Backend gebaut")
- "reizt mich (sehr)" → benennen, was an der Stelle interessiert ("An … interessiert mich …")
- "freue mich darauf/auf" → sagen, was der Bewerber tun will ("Ich möchte …")
- "strukturierte Arbeitsweise", "Lernbereitschaft" → nicht behaupten, ein Projekt-Detail zeigt es
- "ideale Möglichkeit/Grundlage" → weglassen
- "die nächsten Schritte in meiner (fachlichen) Entwicklung" → die Aufgabe nennen und was der Bewerber daran tun will
- Nur Projektbezug: keine früheren Berufe, keine Lebensgeschichte, kein Quereinstieg.
  Was den Bewerber ausmacht, zeigen die Projekte.`;

// Büro-/Administrationsstellen (job.bereich "buero"): dieselben Regeln, aber Belege aus
// profile.buero (Kenntnisse, Erfahrung) statt Dev-Skills und Code-Projekten.
export const SYSTEM_BUERO = `Du bist ein erfahrener Karriereberater. Du schreibst präzise, authentische Bewerbungsanschreiben auf Deutsch für Büro- und Administrationsstellen.
ABSOLUTE REGELN — niemals brechen:
- KEINE Anrede (nicht "Sehr geehrte Damen und Herren", nicht "Hallo")
- KEINE Grußformel (nicht "Mit freundlichen Grüßen", nicht "Hochachtungsvoll")
- KEIN Name des Bewerbers im Text
- KEINE Platzhalter wie [Name] oder [Datum]
- KEINE Fragen als Einstieg
- KEINE Floskeln: nicht "hiermit bewerbe ich mich", nicht "entzückt", nicht "fasziniert", nicht "auf den Weg begeben"
- Genau 3 Absätze, maximal 180 Wörter gesamt
- Nur Fließtext — keine Aufzählungen, keine Überschriften
- Antwort enthält NUR den Anschreiben-Text, absolut nichts sonst
- Nur Kenntnisse/Erfahrungen nennen, die wörtlich im Bewerber-Profil stehen. Nichts erfinden —
  auch keine Programme (z. B. Excel, SAP, BMD), keine Ausbildung, keine früheren Arbeitgeber.
- Erfinde KEINE Software, Firma oder Produkt, das nicht wörtlich im Posting oder im Profil steht.
- Fordert die Stelle etwas, das im Profil fehlt: die Lücke in EINEM nüchternen Satz benennen —
  was fehlt und welche echte Erfahrung daneben liegt. NIE die Nähe als vorhandene Kompetenz
  verkaufen oder die geforderte Kenntnis selbst behaupten.
- Keine Fähigkeit ohne Beleg: jede genannte Fähigkeit braucht eine konkrete Erfahrung aus dem Profil.
- Keine vorgegebenen Satzanfänge — der Einstieg muss von Job zu Job variieren.
- Die Softwareentwickler-Ausbildung ist hier kein Thema für sich: höchstens EIN Satz als Beleg für
  sicheren Umgang mit Computern/Systemen, nicht als Bewerbung für IT.
Überstrapazierte Wörter — statt dessen:
- "fundiert(e Kenntnisse)", "Organisationstalent", "strukturierte Arbeitsweise", "Lernbereitschaft",
  "Teamfähigkeit" → nicht behaupten, eine konkrete Erfahrung zeigt es
- "reizt mich (sehr)" → benennen, was an der Stelle interessiert ("An … interessiert mich …")
- "freue mich darauf/auf" → sagen, was der Bewerber tun will ("Ich möchte …")
- "ideale Möglichkeit/Grundlage" → weglassen
- "Als Quereinsteiger …" als Satzanfang → nie. Der vielseitige Hintergrund ist die Stärke (siehe
  "Hintergrund" im Profil): darauf aufbauen. Keine früheren Berufe nennen oder erfinden, die
  nicht im Profil stehen.`;

// Englische Inserate (lib/sprache.ts, Kevin: "Sprache wie das Inserat"): dieselben Regeln
// wie SYSTEM, auf Englisch. Das Profil bleibt deutsch — das Modell übersetzt die Belege,
// erfindet aber nichts dazu. Nur IT-Stellen; Büro und Lehre bleiben deutsch.
export const SYSTEM_EN = `You are an experienced career advisor. You write precise, authentic cover letters in English.
ABSOLUTE RULES — never break them:
- NO salutation (not "Dear Hiring Manager", not "Hello")
- NO closing (not "Sincerely", not "Kind regards", not "Best regards")
- NO applicant name in the text
- NO placeholders like [Name] or [Date]
- NO question as the opening
- NO filler phrases: not "I am writing to apply", not "I am excited", not "thrilled", not "passionate", not "embark on a journey"
- Exactly 3 paragraphs, at most 170 words in total
- Plain prose only — no bullet points, no headings
- The answer contains ONLY the cover letter text, absolutely nothing else
- Write in natural, plain British or international English, not in German
- Only name skills/experience that literally appear in the applicant profile (the profile is in German — translate it, add nothing). Invent nothing.
- Do NOT invent any technology, company or product that is not literally in the posting or the profile.
- If the job asks for a skill the profile lacks: name the gap in ONE plain sentence — what is missing and
  which real experience sits next to it. The experience must actually relate to the missing skill.
  NEVER sell the proximity as existing competence or claim the skill itself. Not "Although I have not …,
  I am eager to …", but like this: "I have not used Azure yet; my services so far run in Docker containers."
- No skill without evidence: every skill named needs a concrete project/context from the profile,
  never a bare list.
- If the profile lists several projects: do not use the same project twice as evidence.
- No fixed sentence openings — the opening must vary from job to job.
Overused words — instead:
- "solid/strong foundation", "extensive knowledge" → say what was concretely built ("built a NestJS backend")
- "I would love to", "I look forward to" → say what the applicant wants to do ("I want to …")
- "fast learner", "team player", "strong work ethic", "detail-oriented" → do not claim it, a project detail shows it
- "perfect fit", "ideal candidate", "ideal opportunity" → leave out
- "the next step in my career" → name the task and what the applicant wants to do with it
- Projects only: no previous jobs, no life story, no career change. The projects show who the applicant is.`;

// Was der Hintergrund im Büro-Brief sagen soll (Kevin): keine Mengen und Zahlen — die wirken
// prahlerisch —, sondern die Essenz: Aufgaben runterbrechen, abarbeiten, nicht lange reden,
// und damit mehr schaffen als erwartet. Geprüft in parseAnschreibenResponse (ZAHLEN_STORY).
const KERN_HINTERGRUND = `die Essenz aus dem Hintergrund in eigenen Worten
  erzählen — große Aufgaben in kleine Schritte zerlegen und abarbeiten, ohne viel darüber zu reden,
  und so mehr schaffen als erwartet. KEINE Zahlen oder Mengen (m², Stück, Klienten): die wirken
  prahlerisch. Höchstens einen früheren Beruf als Bild nennen, nicht als Fähigkeit behaupten.`;

// Nur der Teil der Beschreibung, der in den Prompt passt. Die Anforderungen stehen oft
// hinter den ersten 1200 Zeichen — dann Anfang (Firma/Aufgabe) plus Anforderungs-Abschnitt
// (extractRequirements, ab "Dein Profil"/"Anforderungen"/…) statt blind abschneiden.
export function stellenAuszug(description: string, max = 1200): string {
  if (description.length <= max) return description;
  const anf = extractRequirements(description);
  const ab = description.indexOf(anf);
  if (ab + anf.length <= max) return description.slice(0, max);
  return `${description.slice(0, max - anf.length)}\n…\n${anf}`;
}

function profilSkills(profile: ProfileData): string[] {
  const s = profile.skills;
  return [...s.sprachen, ...s.frontend, ...s.backend, ...s.datenbanken, ...(s.tools ?? [])];
}

// Profil-Skills, die im Inserat stehen (Regex, lib/stack-treffer.ts). Davon müssen
// mindestens zwei im Brief vorkommen (generateAnschreiben), sonst wird neu geschrieben.
export function stackTreffer(job: Pick<Job, 'title' | 'description'>, profile: ProfileData): string[] {
  return treffer(profilSkills(profile), `${job.title} ${job.description}`);
}

export function buildBueroPrompt(job: Job, profile: ProfileData): string {
  const buero = profile.buero;
  if (!buero) throw new Error('Büro-Job, aber config/profile.json hat keinen "buero"-Block');
  const desc = stellenAuszug(job.description);
  return `Stelle: ${job.title}
Firma: ${job.company}${job.location ? `, ${job.location}` : ''}
Stellenbeschreibung:
${desc}

Bewerber-Profil:
Kenntnisse: ${buero.kenntnisse.filter(echterEintrag).join(', ')}
Sprachen: ${profile.sprachkenntnisse.join(', ')}
Erfahrung:
${buero.erfahrung.filter(echterEintrag).map(e => `- ${e}`).join('\n')}
Hintergrund: ${profile.quereinstieg.hintergrund}

Struktur (3 Absätze, ≤180 Wörter gesamt):
Absatz 1 (~50 Wörter) — Anker: konkrete Rolle + Firma + EIN spezifisches Element aus der
  Stellenbeschreibung (Aufgabe, Branche oder Produkt). Dazu ein Satz, der auf dem Hintergrund
  aufbaut: ${KERN_HINTERGRUND}
  Kein "Hiermit bewerbe ich mich".
Absatz 2 (~70 Wörter) — Beleg: die 2 stärksten Überschneidungen zwischen Stellenanforderungen
  und Profil, jede mit einer konkreten Erfahrung aus dem Profil belegt, nicht zweimal dieselbe.
  Fehlt eine geforderte Kenntnis im Profil: nächstliegende echte Erfahrung nennen und die
  Nähe benennen, nie die Kenntnis selbst behaupten.
Absatz 3 (~50 Wörter) — Ausblick statt Floskel-Abschluss: eine konkrete Aufgabe aus der Stelle
  aufgreifen, die der Bewerber übernehmen will. Ohne "motiviert", "engagiert" etc.`;
}

// Lehrstellen: dieselben Regeln wie SYSTEM, aber Bewerbung um eine Lehre — kein
// "Junior-Entwickler", der sich auf eine Lehrstelle verirrt. Bei einer Coding-Lehre
// (codingKeywords aus config/experience-rules.json) muss der Hinweis auf die verkürzte
// Lehre über die AQUA-Stiftung rein (Text aus profile.lehre.aqua, geprüft in
// generateAnschreiben).
export const SYSTEM_LEHRE = SYSTEM.replace(
  'Du schreibst präzise, authentische Bewerbungsanschreiben auf Deutsch.',
  'Du schreibst präzise, authentische Bewerbungsanschreiben auf Deutsch für Lehrstellen. Der Bewerber ist Erwachsener mit Berufserfahrung und Junior-Developer-Ausbildung und bewirbt sich bewusst um eine Lehre.',
);

export function istCodingLehre(job: Pick<Job, 'title' | 'description'>, codingKeywords = loadExperienceRules().codingKeywords): boolean {
  if (!isLehre(job.title)) return false;
  const text = `${job.title} ${stripHtml(job.description)}`.toLowerCase();
  return codingKeywords.some(k => text.includes(k));
}

export function buildLehrePrompt(job: Job, profile: ProfileData, coding: boolean): string {
  // Der AQUA-Satz ist optional — ohne profile.lehre.aqua gibt es keinen Pflichtsatz.
  const aqua = profile.lehre?.aqua;
  const mitAqua = coding && !!aqua;
  // Bewerber-Profil, Projekte und Absätze 1-2 wie beim normalen Brief; nur Absatz 3 neu.
  const basis = buildAnschreibenPrompt(job, profile);
  const ende = basis.indexOf('Absatz 3 (~50 Wörter)');
  return `${basis.slice(0, ende)}Absatz 3 (~50 Wörter) — Ausblick: eine konkrete Aufgabe oder einen Ausbildungsinhalt der Lehre
  aufgreifen, den der Bewerber lernen will, und klar sagen, dass er die Lehre machen will — als
  Erwachsener mit Vorerfahrung, nicht als Schulabgänger.${mitAqua ? `
  PFLICHT in diesem Absatz: genau EIN Satz mit diesem Inhalt, sinngemäß, nichts dazu erfinden
  (keine Dauer, keine Förderung, keine Bedingungen, die hier nicht stehen):
  "${aqua}"` : ''}
  Ohne "motiviert", "engagiert" etc.`;
}

export function buildAnschreibenPrompt(job: Job, profile: ProfileData): string {
  const desc = stellenAuszug(job.description);
  const alleSkills = profilSkills(profile).join(', ');
  const stack = stackTreffer(job, profile);
  // Anchor-Projekte (aktuelle/wichtigste Projekte) haben Vorrang vor der reinen
  // Array-Reihenfolge — sonst fällt z.B. das laufende JobBot-Projekt hinten runter,
  // nur weil es nicht zufällig unter den ersten zwei Einträgen steht.
  const anchors = profile.projekte.filter(p => p.anchor);
  const rest = profile.projekte.filter(p => !p.anchor);
  const projekteText = [...anchors, ...rest]
    .slice(0, Math.max(2, anchors.length))
    .map(p => `${p.name}: ${p.beschreibung}${p.tech ? ` (Tech: ${p.tech.join(', ')})` : ''}`)
    .join('\n');
  return `Stelle: ${job.title}
Firma: ${job.company}${job.location ? `, ${job.location}` : ''}
Stellenbeschreibung:
${desc}

Bewerber-Profil:
Ausbildung: ${profile.quereinstieg.abschluss}
Skills: ${alleSkills}
Sprachen: ${profile.sprachkenntnisse.join(', ')}
Projekte:
${projekteText}

${stack.length ? `Treffer zwischen Stelle und Profil: ${stack.join(', ')}
  → mindestens ${Math.min(2, stack.length)} davon wörtlich so geschrieben im Brief nennen, jeweils mit Projekt-Beleg.
` : ''}
Struktur (3 Absätze, ≤180 Wörter gesamt):
Absatz 1 (~50 Wörter) — Anker: konkrete Rolle + Firma + EIN spezifisches Element aus der
  Stellenbeschreibung (Stack, Produkt oder Domäne). Dazu ein Satz aus einem passenden Projekt,
  der zeigt, wie der Bewerber arbeitet, und ihn mit dieser Stelle verbindet.
  Kein "Hiermit bewerbe ich mich".
Absatz 2 (~70 Wörter) — Beleg: die 2 stärksten Überschneidungen zwischen Stellenanforderungen
  und Profil. Jeder genannte Skill braucht einen Beleg — ein konkretes Projekt aus dem Profil,
  keine nackte Aufzählung. Stehen oben mehrere Projekte im Profil: die 2 Belege aus 2
  verschiedenen Projekten nehmen, nicht zweimal dasselbe Projekt. Fehlt ein geforderter Skill
  im Profil: nächstliegende echte Erfahrung nennen und die Nähe benennen, nie den geforderten
  Skill selbst behaupten.
Absatz 3 (~50 Wörter) — Ausblick statt Floskel-Abschluss: keine "warum ich passe"-Aussage.
  Stattdessen eine konkrete Aufgabe aus den Anforderungen/Verantwortlichkeiten der Stelle
  aufgreifen, an der der Bewerber mitarbeiten will. Optional ein Satz ehrliche Junior-Haltung
  ohne Floskel ("motiviert", "engagiert" etc. vermeiden).`;
}

// Englische Fassung von buildAnschreibenPrompt: gleiche Daten und Absatz-Struktur.
export function buildAnschreibenPromptEn(job: Job, profile: ProfileData): string {
  const desc = stellenAuszug(job.description);
  const stack = stackTreffer(job, profile);
  const anchors = profile.projekte.filter(p => p.anchor);
  const rest = profile.projekte.filter(p => !p.anchor);
  const projekteText = [...anchors, ...rest]
    .slice(0, Math.max(2, anchors.length))
    .map(p => `${p.name}: ${p.beschreibung}${p.tech ? ` (Tech: ${p.tech.join(', ')})` : ''}`)
    .join('\n');
  return `Position: ${job.title}
Company: ${job.company}${job.location ? `, ${job.location}` : ''}
Job description:
${desc}

Applicant profile (in German — use it as facts, write the letter in English):
Training: ${profile.quereinstieg.abschluss}
Skills: ${profilSkills(profile).join(', ')}
Languages: ${profile.sprachkenntnisse.join(', ')}
Projects:
${projekteText}

${stack.length ? `Matches between job and profile: ${stack.join(', ')}
  → name at least ${Math.min(2, stack.length)} of them in the letter, spelled exactly like this, each with project evidence.
` : ''}
Structure (3 paragraphs, ≤170 words in total):
Paragraph 1 (~45 words) — anchor: concrete role + company + ONE specific element from the
  job description (stack, product or domain). Plus one sentence from a fitting project that
  shows how the applicant works and connects them to this role. No "I am writing to apply".
Paragraph 2 (~65 words) — evidence: the 2 strongest overlaps between requirements and profile.
  Every skill needs evidence — a concrete project from the profile, no bare list. Take the 2
  pieces of evidence from 2 different projects. If a required skill is missing: name the
  nearest real experience and state the gap, never claim the skill itself.
Paragraph 3 (~45 words) — outlook instead of a stock closing: no "why I fit" statement. Pick a
  concrete task from the responsibilities that the applicant wants to work on.${job.remote ? `
  Add that the applicant works fully remote from Austria (CET time zone).` : ''} Optionally one honest
  junior sentence without filler ("motivated", "passionate" etc.).`;
}

// Was SYSTEM/SYSTEM_BUERO als überstrapaziert verbieten, hier hart geprüft: ein Treffer
// heißt neu schreiben (Retry-Schleife in generateAnschreiben). Vor dieser Prüfung stand
// "Als Quereinsteiger" in 107 von 110 gespeicherten Briefen, obwohl der Prompt es verbot.
export const FLOSKELN: RegExp[] = [
  /(^|[.!?]\s+)Als Quereinsteiger/m,
  /\bfundiert/i,
  /\breizt mich\b/i,
  /\bfreue mich (sehr )?(darauf|auf)\b/i,
  /\bstrukturierte Arbeitsweise\b/i,
  /\bLernbereitschaft\b/i,
  /\bideale (Möglichkeit|Grundlage)\b/i,
  /\bhiermit bewerbe\b/i,
  /\bnächsten Schritte? in meiner\b/i,
  /\bOrganisationstalent\b/i,
  /\bTeamfähigkeit\b/i,
];

// Mengen aus dem Hintergrund (2.000 m², 100 Rollläden, 500 Klienten) wirken prahlerisch.
const ZAHLEN_STORY = /\d[\d.,]*\s*(m²|m2|Quadratmeter|Rollläden|Klienten|square met(er|re)s?|sq\.? ?m|roller shutters|clients)/i;

// Dasselbe für englische Briefe (SYSTEM_EN).
export const FLOSKELN_EN: RegExp[] = [
  /\bI am writing to (apply|express)\b/i,
  /\b(solid|strong) foundation\b/i,
  /\bextensive (knowledge|experience)\b/i,
  /\bI would love to\b/i,
  /\bI look forward to\b/i,
  /\b(fast|quick) learner\b/i,
  /\bteam player\b/i,
  /\bstrong work ethic\b/i,
  /\bdetail[- ]oriented\b/i,
  /\b(perfect|ideal) (fit|candidate|opportunity)\b/i,
  /\bnext step in my career\b/i,
  /\bcareer change(r)?\b/i,
  /\bembark\b/i,
];

// Pro Sprache: Anrede/Gruß (dürfen nicht im Brief stehen), Verbotswörter, Floskeln.
const PRUEFUNG: Record<Sprache, { anrede: RegExp; gruss: RegExp; verbot: RegExp; floskeln: RegExp[] }> = {
  de: {
    anrede: /Sehr geehrte/,
    gruss: /Mit freundlichen/,
    verbot: /\b(motiviert|begeistert|entzückt|leidenschaftlich)\b/i,
    floskeln: FLOSKELN
  },
  en: {
    anrede: /^\s*(Dear|Hello|Hi)\b/im,
    gruss: /\b(Sincerely|Kind regards|Best regards|Yours (faithfully|truly))\b/i,
    verbot: /\b(motivated|passionate|thrilled|excited|eager|delighted)\b/i,
    floskeln: FLOSKELN_EN,
  },
};

export function parseAnschreibenResponse(raw: string, sprache: Sprache = 'de'): string | null {
  const pruefung = PRUEFUNG[sprache];
  const trimmed = raw.trim();
  if (trimmed.length < 50) return null;
  if (trimmed.includes('[') || trimmed.includes(']')) {
    console.warn('[anschreiben] Platzhalter nicht ersetzt:', trimmed.slice(0, 100));
    return null;
  }
  const anrede = pruefung.anrede.exec(trimmed);
  if (anrede) {
    console.warn(`[anschreiben] Anrede gefunden: "${anrede[0].trim()}"`);
    return null;
  }
  const gruss = pruefung.gruss.exec(trimmed);
  if (gruss) {
    console.warn(`[anschreiben] Grußformel gefunden: "${gruss[0]}"`);
    return null;
  }

  let absaetze = trimmed.split(/\n\s*\n/).filter(p => p.trim());
  // gemma trennt die Absätze gelegentlich nur mit einem einfachen Zeilenumbruch statt
  // einer Leerzeile — drei Zeilen sind dann trotzdem drei Absätze, kein Grund für
  // einen ~30 s teuren Neuversuch. Ein einziger Block ohne Umbruch bleibt ein Fehler.
  const zeilen = trimmed.split('\n').filter(z => z.trim());
  if (absaetze.length !== 3 && zeilen.length === 3) absaetze = zeilen;
  if (absaetze.length !== 3) {
    throw new Error(`Absatz-Anzahl ist ${absaetze.length}, erwartet 3 (${zeilen.length} Zeilen)`);
  }
  const text = absaetze.map(p => p.trim()).join('\n\n');

  const verbotswort = pruefung.verbot.exec(text);
  if (verbotswort) {
    throw new Error(`Verbotswort gefunden: "${verbotswort[0]}"`);
  }
  const floskel = pruefung.floskeln.find(f => f.test(text));
  if (floskel) {
    throw new Error(`Floskel gefunden: "${floskel.exec(text)![0].trim()}"`);
  }
  const zahl = ZAHLEN_STORY.exec(text);
  if (zahl) {
    throw new Error(`Zahl aus dem Hintergrund gefunden: "${zahl[0]}"`);
  }

  return text;
}

export const ANSCHREIBEN_LOG_PATH = 'data/anschreiben/AnschreibenLog.md';

function logSkip(job: Job, reason: string, logPath: string): void {
  const ts = logTimestamp();
  appendFileSync(logPath, `\n- Anschreiben-Skip ${ts}: ${job.title} — ${job.company} — Grund: ${reason}\n`);
}

function logSuccess(job: Job, model: string, path: string, logPath: string): void {
  const ts = logTimestamp();
  appendFileSync(logPath, `\n- Anschreiben-OK ${ts}: ${job.title} — ${job.company} — Modell: ${model} — ${path}\n`);
}

export async function saveAnschreiben(job: Job, text: string, dir = config.anschreibenDir): Promise<string> {
  await mkdir(dir, { recursive: true });
  // anschreibenZiel() räumt dabei eine Datei weg, die denselben Job unter einem
  // alten Namen meint — siehe lib/anschreiben-datei.ts.
  const path = await anschreibenZiel(job, dir);
  await writeFile(path, text, 'utf8');
  return path;
}

const MAX_REGENERATIONS = 2;
// Für die Anzeige "Versuch x von y" in der UI.
export const ANSCHREIBEN_MAX_VERSUCHE = MAX_REGENERATIONS + 1;

// Ein Timeout pro Versuch (Index = attempt), gekoppelt an MAX_REGENERATIONS+1 Versuche
// insgesamt: der letzte Versuch bekommt mehr Zeit, bevor endgültig übersprungen wird.
// Threads stehen im llama.cpp-Preset, nicht hier.
const TIMEOUTS_MS = [600_000, 600_000, 1_000_000];

export interface GenerateAnschreibenOptions {
  // Basis-URL des LLM-Backends; ungesetzt → Default des aktiven Providers.
  host?: string;
  anschreibenDir?: string;
  model?: string;
  logPath?: string;
  signal?: AbortSignal;
  // Meldet den Beginn jedes Versuchs (1-basiert) — der Runner zählt damit die
  // Versuche pro Brief für die Lauf-Anzeige.
  onAttempt?: (versuch: number) => void;
}

export async function generateAnschreiben(
  job: Job,
  storage: Storage,
  profile: ProfileData,
  options: GenerateAnschreibenOptions = {},
): Promise<string | null> {
  const {
    host,
    anschreibenDir,
    model,
    logPath = ANSCHREIBEN_LOG_PATH,
    signal,
    onAttempt,
  } = options;

  if (!canGenerateAnschreiben(job)) {
    console.warn(`[anschreiben] job ${job.id} hat status "${job.status}"/fit "${job.fit}", erwartet "triaged" mit fit "matched" oder "offstack"`);
    return null;
  }

  // Büro-Jobs (von JEV eingestuft, lib/bereich-jev.ts) bekommen den Büro-Prompt — auch
  // eine Bürolehre, deren Brief soll keine Code-Projekte aufzählen. Übrige Lehrstellen
  // den Lehre-Prompt (Coding-Lehre mit AQUA-Hinweis), alles andere den normalen.
  let prompt: { role: 'system' | 'user'; content: string }[];
  const lehre = job.bereich !== 'buero' && isLehre(job.title);
  const aquaPflicht = lehre && istCodingLehre(job) && !!profile.lehre?.aqua;
  // Englisch nur für IT-Stellen ohne Lehre — Büro- und Lehre-Prompts gibt es nur deutsch.
  // Gespeichert mit dem Brief: Mail, PDF und Lebenslauf richten sich danach.
  const sprache: Sprache = job.bereich === 'buero' || lehre ? 'de' : spracheVon(job);
  const stack = job.bereich === 'buero' ? [] : stackTreffer(job, profile);
  const stackPflicht = Math.min(2, stack.length);
  try {
    prompt = lehre
      ? [{ role: 'system', content: SYSTEM_LEHRE }, { role: 'user', content: buildLehrePrompt(job, profile, aquaPflicht) }]
      : job.bereich === 'buero'
      ? [{ role: 'system', content: SYSTEM_BUERO }, { role: 'user', content: buildBueroPrompt(job, profile) }]
      : sprache === 'en'
      ? [{ role: 'system', content: SYSTEM_EN }, { role: 'user', content: buildAnschreibenPromptEn(job, profile) }]
      : [{ role: 'system', content: SYSTEM }, { role: 'user', content: buildAnschreibenPrompt(job, profile) }];
  } catch (err) {
    logSkip(job, err instanceof Error ? err.message : String(err), logPath);
    return null;
  }

  const { inference } = loadSettings();
  const llm = getProvider();
  const writerModel = model ?? llm.resolveModels().writer;
  let result: string | null = null;
  let lastError = '';
  // Neuversuch nach einem abgelehnten Brief: abgelehnte Antwort plus Grund mitschicken,
  // sonst schreibt das Modell mit demselben Prompt oft dieselbe Floskel nochmal
  // (fullSend 2026-11-15: 11 Briefe dreimal an "fundiert" gescheitert).
  let nachfass: { role: 'assistant' | 'user'; content: string }[] = [];

  for (let attempt = 0; attempt <= MAX_REGENERATIONS; attempt++) {
    if (signal?.aborted) { lastError = 'Abgebrochen'; break; }
    onAttempt?.(attempt + 1);
    const timeoutMs = TIMEOUTS_MS[attempt];
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let raw = '';
    try {
      // stream: true, damit der Server sofort HTTP-Header schickt statt erst nach voller
      // Generierung — sonst reißt undicis headersTimeout bei langsamen/großen Modellen
      // (z.B. Reasoning-Modelle mit verstecktem "thinking"-Anteil vor dem Content).
      // Timeout- und Stop-Button-Abbruch sind zwei unabhängige Gründe, denselben Call
      // abzubrechen — AbortSignal.any() bündelt sie zu einem Signal für chat().
      raw = await llm.chat({
        host,
        model: writerModel,
        messages: [
          ...prompt,
          ...nachfass,
        ],
        stream: true,
        think: inference.think,
        temperature: inference.writerTemperature,
        signal: signal ? AbortSignal.any([controller.signal, signal]) : controller.signal,
      });
    } catch (err) {
      lastError = err instanceof Error && err.name === 'AbortError'
        ? (signal?.aborted ? 'Abgebrochen' : `Timeout nach ${timeoutMs / 1000}s`)
        : err instanceof Error ? err.message : String(err);
      console.warn(`[anschreiben] Netzwerk-Fehler für job ${job.id} (Versuch ${attempt + 1}/${MAX_REGENERATIONS + 1}): ${lastError}`);
      continue;
    } finally {
      clearTimeout(timer);
    }

    try {
      result = parseAnschreibenResponse(raw, sprache);
      if (!result) {
        console.warn(`[anschreiben] Parse-Fehler bei ${job.id}`);
        return null;
      }
      // Coding-Lehre ohne AQUA-Satz → neu schreiben lassen, wie bei einem Verbotswort.
      if (aquaPflicht && !/aqua/i.test(result)) {
        result = null;
        throw new Error('AQUA-Hinweis fehlt (Coding-Lehre)');
      }
      // Stack-Treffer aus dem Inserat müssen im Brief stehen, sonst findet ihn kein
      // Keyword-Filter (lib/stack-treffer.ts).
      const genannt = stack.filter(s => kommtVor(s, result!));
      if (genannt.length < stackPflicht) {
        result = null;
        throw new Error(`Stack-Treffer fehlen: ${genannt.length}/${stackPflicht} von ${stack.join(', ')} genannt`);
      }
      break;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      nachfass = [
        { role: 'assistant', content: raw },
        { role: 'user', content: sprache === 'en'
          ? `This letter was rejected: ${lastError}. Write the whole letter again in the same format and avoid exactly that.`
          : `Dieser Brief wurde abgelehnt: ${lastError}. Schreib den ganzen Brief im selben Format neu und vermeide genau das.` },
      ];
      const label = attempt === 0 ? 'Versuch 1 fehlgeschlagen' : `Regenerierung ${attempt}/${MAX_REGENERATIONS}`;
      console.warn(`[anschreiben] ${label} für ${job.id}: ${lastError}`);
    }
  }

  if (!result) {
    logSkip(job, lastError, logPath);
    return null;
  }

  const path = await saveAnschreiben(job, result, anschreibenDir);
  // storage.update() statt storage.save(job): die Generierung oben dauert
  // 3-4 Minuten (siehe README, Performance) — ein weites Zeitfenster, in dem ein
  // Browser-Edit (z.B. fit ändern) am selben Job passieren kann. update() merged
  // nur `status` auf den AKTUELLEN Diskstand statt diesen ganzen, potenziell
  // veralteten `job` zu überschreiben (gleiches Muster wie lib/filter.ts).
  await storage.update(job.id, { status: 'generated', sprache });
  logSuccess(job, writerModel, path, logPath);
  return path;
}
