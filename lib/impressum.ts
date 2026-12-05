import { fetchPage } from './fetch-page.ts';
import { KEIN_BEWERBUNGSPOSTFACH } from './find-email.ts';
import type { PageFetcher } from './offline-check.ts';

// Impressum als Adressquelle (Kevin, 2026-11-14): Österreichische Firmen müssen auf
// ihrer Website eine Mailadresse nennen (§5 ECG). Die Adresse kommt so von der Firma
// selbst statt aus einem Namensvergleich in einem Verzeichnis. Getestet an 111
// Standort- und 133 Remote-Firmen ohne Adresse: brauchbar, aber ohne Filter greift man
// privacy@, sportsponsoring@, support@, press@ — darum Ausschluss + Rangfolge.

// Zusätzlich zu den Postfächern, die nie Bewerbungen annehmen (find-email.ts):
// Kundendienst, Vertrieb, Presse, Partner — dort landet eine Bewerbung falsch.
const KEIN_POSTFACH_IMPRESSUM = /^(support|help|helpdesk|kundenservice|customer\w*|service|sales|verkauf|vertrieb|success|commercial|partner\w*|sponsoring|sportsponsoring|marketing|events?|webmaster|admin|hostmaster|postmaster)\b/i;
// Rang 0 = Bewerbung, Rang 1 = allgemeines Postfach. Alles andere (vorname.nachname@ …)
// wird nicht genommen: ob die Person Bewerbungen will, weiß man nicht.
const BEWERBUNG = /^(bewerbung(en)?|jobs?|karriere|career(s)?|hr|recruiting|recruitment|talent|people|personal|apply)\b/i;
const ALLGEMEIN = /^(office|info|hello|hallo|hi|contact|kontakt|mail|team|welcome|post|zentrale)\b/i;

const EMAIL = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const KEINE_ADRESSE = /\.(png|jpe?g|gif|svg|webp)$/i;

// Hauptdomain ohne Subdomain: jobs.voestalpine.com → voestalpine.com. Für .co.at,
// .co.uk & Co. drei Teile.
export function hauptDomain(domain: string): string {
  const t = domain.toLowerCase().replace(/^www\./, '').split('.');
  return t.slice(t.length > 2 && ['co', 'or', 'ac', 'gv'].includes(t[t.length - 2]) ? -3 : -2).join('.');
}

// Nimmt dieses Postfach Bewerbungen an? Gilt auch für Herold-Treffer
// (kundenservice-at@jysk.at, kd.west.at@hoval.com kamen von dort).
export function istBewerbungsPostfach(email: string): boolean {
  return !KEIN_BEWERBUNGSPOSTFACH.test(email) && !KEIN_POSTFACH_IMPRESSUM.test(email) && !/^kd\./i.test(email);
}

// Beste Bewerbungsadresse aus den Adressen einer Seite: nur die eigene Domain (auch
// Subdomains), nie ausgeschlossene Postfächer, Bewerbung vor allgemein.
export function waehlePostfach(adressen: string[], domain: string): string | null {
  const haupt = hauptDomain(domain);
  const eigene = [...new Set(adressen.map(a => a.toLowerCase().replace(/^u003e/, '')))]
    .filter(a => !KEINE_ADRESSE.test(a))
    .filter(a => { const d = a.split('@')[1] ?? ''; return d === haupt || d.endsWith('.' + haupt); })
    .filter(istBewerbungsPostfach);
  return eigene.find(a => BEWERBUNG.test(a)) ?? eigene.find(a => ALLGEMEIN.test(a)) ?? null;
}

// Plattformen und Fremdseiten, die in Stellentexten verlinkt sind, aber nicht die Firma
// sind: Jobportale, Bewerbungssysteme (ATS), Social Media, Technik-Domains.
const KEINE_FIRMENSEITE = /karriere\.at|linkedin|jobs\.at|devjobs|ams\.at|stepstone|indeed|xing|google|facebook|instagram|youtube|twitter|x\.com|tiktok|lnkd|bit\.ly|remoteok|remotive|weworkremotely|jobicy|himalayas|arbeitnow|greenhouse|lever\.co|workable|ashbyhq|smartrecruiters|recruitee|personio|bamboohr|teamtailor|workday|icims|jobvite|breezy|wellfound|angel\.co|github|notion\.site|typeform|calendly|glassdoor|crunchbase|w3\.org|schema\.org|gstatic|cloudflare|herold\.at|wko\.at|firmenabc/i;
const DOMAIN_IM_TEXT = /\b(?:https?:\/\/)?(?:www\.)?([a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:at|com|de|eu|io|net|org|ch|co|ai|dev|app|tech|uk|nl|se|es|fr|it|pl))\b/gi;

// Website der Firma aus dem Stellentext: erste Domain, die keine Plattform ist und zur
// Firma passt (`passt`, in der Kette lib/mail-check.ts adresseZurFirma).
export function websiteAusText(text: string, passt: (domain: string) => boolean): string | null {
  for (const m of text.matchAll(DOMAIN_IM_TEXT)) {
    if (m.index && text[m.index - 1] === '@') continue; // Teil einer Mailadresse
    const d = m[1].toLowerCase();
    if (!KEINE_FIRMENSEITE.test(d) && passt(d)) return d;
  }
  return null;
}

const PFADE = ['/impressum', '/imprint', '/kontakt', '/contact', '/legal', '/'];

// Bewerbungsadresse von der Website: feste Pfade nacheinander, erste brauchbare gewinnt.
// null = nichts Brauchbares (auch: Seite nicht erreichbar) — kein Fehler, die Website
// ist kein Verzeichnis, das "gesperrt" sein kann.
// null = alle Seiten gelesen, keine passende Adresse. Wirft, wenn dabei ein Abruf
// gescheitert ist (Netz/Timeout, 429, 5xx): Trench Group bekam so am 2026-11-14 ein
// "keine", obwohl contact@ im Impressum steht. Ein 404 heißt nur, die Seite gibt es nicht.
export async function findViaImpressum(domain: string, fetcher: PageFetcher = fetchPage): Promise<string | null> {
  let gescheitert: number | null = null;
  for (const pfad of PFADE) {
    const r = await fetcher(`https://${domain}${pfad}`);
    if (!r.ok) {
      if (r.status === 0 || r.status === 429 || r.status >= 500) gescheitert = r.status;
      continue;
    }
    const treffer = waehlePostfach([...r.html.matchAll(EMAIL)].map(m => m[0]), domain);
    if (treffer) return treffer;
  }
  if (gescheitert !== null) throw new Error(`Impressum ${domain}: Abruf gescheitert (Status ${gescheitert})`);
  return null;
}
