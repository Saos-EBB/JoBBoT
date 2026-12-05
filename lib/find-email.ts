import type { Page } from 'playwright';
import { decodeEntitiesOnce } from './normalize-description.ts';

const OBFUSCATIONS: Array<[RegExp, string]> = [
  [/\s*\(at\)\s*|\s*\[at\]\s*/gi, '@'],
  [/\s+at\s+/gi, '@'],
  [/\s*\(dot\)\s*|\s*\[dot\]\s*/gi, '.'],
  [/\s+dot\s+/gi, '.'],
];

const EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;

// Postfächer, die in Stellentexten stehen, aber keine Bewerbung annehmen: Datenschutz,
// Barrierefreiheit/Accommodations, Betrugswarnungen, No-Reply. Nachgemessen an echten
// Remote-Inseraten (2026-11-14): privacy@wayflyer.com, candidateprotection@oneimaging.com,
// reasonableaccommodations@airbnb.com, accommodations@sentry.io — jeweils die einzige
// Adresse im Text. Eine Bewerbung dorthin landet beim falschen Team.
export const KEIN_BEWERBUNGSPOSTFACH = /^(privacy|datenschutz|dsgvo|gdpr|dpo|data-?protection|legal|compliance|security|abuse|fraud|candidateprotection|(reasonable)?accommodations?|accessibility|no-?reply|do-?not-?reply|newsletter|press|presse|media|billing|invoice|rechnung)\b/i;

export function extractFromDescription(description: string): string | null {
  let text = description;
  for (const [pattern, replacement] of OBFUSCATIONS) text = text.replace(pattern, replacement);
  return [...text.matchAll(EMAIL_RE)].map(m => m[0]).find(a => !KEIN_BEWERBUNGSPOSTFACH.test(a)) ?? null;
}

// Kernname einer Firma: Rechtsformen und allgemeine Zusätze weg, Rest zusammengezogen.
// "VectaCore Engineering GmbH" → "vectacore", "Fronius Österreich" → "fronius".
const RECHTSFORM = new Set(['gmbh', 'mbh', 'gesmbh', 'ag', 'kg', 'og', 'eu', 'co', 'se', 'inc', 'ltd', 'llc', 'plc', 'gesellschaft', 'aktiengesellschaft', 'kgaa']);
const ZUSATZ = new Set(['group', 'gruppe', 'holding', 'beteiligungs', 'engineering', 'austria', 'oesterreich', 'osterreich', 'international', 'services']);

export function normalize(name: string): string {
  return name
    .toLowerCase()
    // Kürzel in Klammern am Ende: "Atlas Blech Center GmbH (ABC)", "Österreichische Gesundheitskasse (ÖGK)".
    .replace(/\s*\([^)]*\)\s*$/, '')
    .replace(/ß/g, 'ss').replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/ges\.?\s*m\.?\s*b\.?\s*h\.?/g, ' gmbh ')
    .replace(/\bm\.\s*b\.\s*h\.?/g, ' gmbh ')
    .replace(/\be\.\s*u\.?/g, ' eu ')
    .split(/[^a-z0-9]+/)
    .filter(t => t && !RECHTSFORM.has(t) && !ZUSATZ.has(t))
    .join('');
}

// Nur gleicher Kernname ist ein Treffer. Früher reichte "einer steckt im anderen" — das
// ordnete "Noir" der "Noir Bar Linz e.U." zu und "S&T AG" (Kern "st") einer Agentur,
// deren Name irgendwo "st" enthält (nachgemessen 2026-11-14; Audit 31.10.: falsche
// Adressen). Lieber keine Adresse als die einer fremden Firma.
export function isMatch(scraped: string, candidate: string): boolean {
  const a = normalize(scraped);
  return a !== '' && a === normalize(candidate);
}

const FIRMENABC_DETAIL_RE = /firmenabc\.at\/[a-z0-9-]+_[A-Za-z0-9]+$/;
const MAX_CANDIDATES = 15;

// Knapp, aber mit Reserve: gemessen stehen Ergebnisse und Mail-Link nach unter 100 ms.
const LADEN_MS = 10_000;
const WARTEN_MS = 5_000;
const MAIL_LINK_MS = 1_000;

// firmenabc.at's search needs real form interaction (cookie banner + submit) —
// a hand-built ?sword=... URL returns 0 results (missing TYPO3 session state).
// null = gesucht, nichts gefunden. Wirft, wenn die Suche selbst nicht geklappt hat
// (Timeout, Seite geändert, Sperre) — das darf nicht als "nichts gefunden" gelten.
export async function findViaFirmenabc(page: Page, roh: string): Promise<string | null> {
  // jobs.at liefert Namen mit HTML-Entities ("S&amp;T AG"). Gespeichert bleiben sie so
  // (Titel und Firma bilden die Job-ID, lib/hash.ts — geänderte Namen hießen neue IDs
  // und damit schon gesendete Jobs als "neu"); nur die Suche bekommt den echten Namen.
  const company = decodeEntitiesOnce(roh);
  const match = (await firmenabcKandidaten(page, company)).find(c => isMatch(company, c.text));
  return match ? firmenabcMail(page, match.href) : null;
}

// Trefferliste der firmenabc-Suche (höchstens MAX_CANDIDATES). Auch von
// scripts/one-off/mail-nachpruefung.ts genutzt, um alte Zuordnungen nachzuprüfen.
export async function firmenabcKandidaten(page: Page, company: string): Promise<{ href: string; text: string }[]> {
  await page.goto('https://www.firmenabc.at/', { waitUntil: 'domcontentloaded', timeout: LADEN_MS });
  const necessaryBtn = page.locator('#CybotCookiebotDialogBodyLevelButtonNecessary');
  if (await necessaryBtn.first().isVisible().catch(() => false)) {
    await necessaryBtn.first().click().catch(() => {});
  }
  await page.fill('#whatSearchField', company, { timeout: WARTEN_MS });
  await page.locator('#whatSearchField').press('Enter', { timeout: WARTEN_MS });
  // "8 Firmentreffer bei der Suche nach …" steht auch bei 0 Treffern auf der Seite.
  await page.waitForFunction(() => /\d+ Firmentreffer/.test(document.body.innerText), undefined, { timeout: WARTEN_MS });

  const candidates = await page.locator('a').evaluateAll((as, re) =>
    as.filter(a => new RegExp(re).test((a as HTMLAnchorElement).href))
      .map(a => ({ href: (a as HTMLAnchorElement).href, text: a.textContent?.trim() ?? '' })),
  FIRMENABC_DETAIL_RE.source);

  const seen = new Set<string>();
  return candidates.filter(c => !seen.has(c.href) && seen.add(c.href)).slice(0, MAX_CANDIDATES);
}

// Erste mailto-Adresse einer firmenabc-Detailseite, null wenn keine.
export async function firmenabcMail(page: Page, href: string): Promise<string | null> {
  await page.goto(href, { waitUntil: 'domcontentloaded', timeout: LADEN_MS });
  const mailLink = page.locator('a[href^="mailto:"]');
  // Viele Einträge haben keine Adresse — dann ist nach der kurzen Frist Schluss.
  await mailLink.first().waitFor({ state: 'attached', timeout: MAIL_LINK_MS }).catch(() => {});
  const mailto = await mailLink.evaluateAll(
    as => as.map(a => (a as HTMLAnchorElement).href.replace('mailto:', '')),
  );
  return mailto[0] ?? null;
}

// ── Herold (Gelbe Seiten) ─────────────────────────────────────────────────────
// Zweite Quelle nach firmenabc, nur für österreichische Firmen. Die Trefferliste trägt
// Name, Mailadresse und Website schon selbst (kein Detailabruf nötig). Getestet
// 2026-11-14: 17 von 111 Firmen ohne firmenabc-Adresse, alle Domains passend. Herold
// schaltet Werbung vor die Treffer (Suche "fronius" → zuerst eine PV-Firma) — darum
// zählt nur der strenge Abgleich (isMatch).
export interface HeroldTreffer { name: string; mail: string | null; web: string | null }

export async function heroldKandidaten(page: Page, company: string): Promise<HeroldTreffer[]> {
  await page.goto(`https://www.herold.at/gelbe-seiten/suche/?term=${encodeURIComponent(company)}`, { waitUntil: 'domcontentloaded', timeout: LADEN_MS });
  // WKO sperrte beim Test nach ~15 Abrufen mit "Access Denied" — sieht Herold je so
  // aus, ist das ein Fehler (Bremse), kein "nichts gefunden".
  if (/access denied|forbidden/i.test(await page.title())) throw new Error('Herold: Zugriff gesperrt');
  await page.locator('li.location-search-result').first().waitFor({ state: 'attached', timeout: WARTEN_MS }).catch(() => {});
  return page.locator('li.location-search-result').evaluateAll(lis => lis.slice(0, 20).map(li => {
    const links = [...li.querySelectorAll('a')].map(a => a.getAttribute('href') ?? '');
    const zeilen = (li as HTMLElement).innerText.split('\n').map(z => z.trim()).filter(Boolean);
    return {
      // Erste Zeile ist oft das Etikett "Verifiziert" / "Nicht verifiziert".
      name: (zeilen[0]?.includes('erifiziert') ? zeilen[1] : zeilen[0]) ?? '',
      mail: links.find(h => h.startsWith('mailto:'))?.slice(7) ?? null,
      web: links.find(h => /^https?:/.test(h) && !/herold\.at|maps\.|google|facebook|instagram/.test(h)) ?? null,
    };
  }));
}

// Erster Treffer mit gleichem Kernnamen; Website auch ohne Mailadresse (fürs Impressum).
export function waehleHerold(company: string, treffer: HeroldTreffer[]): HeroldTreffer | null {
  return treffer.find(t => isMatch(company, t.name)) ?? null;
}

export interface FindEmailJob {
  company: string;
  description: string;
  remote?: boolean;
}

// firmenabc antwortet zeitweise sehr langsam (nachgemessen 2026-11-14: einmal 35 s,
// direkt danach 1,5 s). Die Timeouts bleiben knapp; eine gescheiterte Suche wird
// stattdessen nach wachsender Pause wiederholt, höchstens `pausenMs.length + 1` Versuche.
// "Nichts gefunden" (null) ist kein Fehlschlag und wird nicht wiederholt.
export const WIEDERHOL_PAUSEN_MS = [2_000, 6_000];
export function mitWiederholung<A, R>(
  find: (arg: A) => Promise<R>,
  pausenMs: number[] = WIEDERHOL_PAUSEN_MS,
  warte: (ms: number) => Promise<void> = ms => new Promise(r => setTimeout(r, ms)),
): (arg: A) => Promise<R> {
  return async arg => {
    for (let versuch = 0; ; versuch++) {
      try {
        return await find(arg);
      } catch (err) {
        if (versuch >= pausenMs.length) throw err;
        await warte(pausenMs[versuch]);
      }
    }
  };
}

// Mehrere Fehlschläge in Folge heißen meist: firmenabc sperrt oder ist weg. Dann schlägt
// jede weitere Suche sofort fehl, statt für jede Firma die Timeouts abzusitzen.
export const MAX_FEHLER_IN_FOLGE = 3;
export function mitFehlerBremse<A, R>(find: (arg: A) => Promise<R>, max = MAX_FEHLER_IN_FOLGE): (arg: A) => Promise<R> {
  let fehler = 0;
  return async arg => {
    if (fehler >= max) throw new Error(`Suche ausgesetzt nach ${max} Fehlschlägen in Folge`);
    try {
      const r = await find(arg);
      fehler = 0;
      return r;
    } catch (err) {
      fehler++;
      throw err;
    }
  };
}

export const FIRMENABC_USER_AGENT =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
