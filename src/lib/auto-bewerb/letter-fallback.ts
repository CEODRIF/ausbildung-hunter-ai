/**
 * AUTO BEWERB — Step 5: deterministic template-based German cover-letter
 * renderer (zero AI tokens).
 *
 * Used automatically whenever the AI provider is temporarily unavailable,
 * rate-limited, or times out — so Step 5 never blocks the user with
 * "The AI provider is temporarily unavailable." and consumes ZERO AI quota
 * on fallback.
 *
 * Strict fact-preservation contract:
 * - Built directly FROM the matched original template (Bewerbungsvorlagen_50).
 * - Fills ONLY verified facts from the candidate's reviewed profile, the
 *   company's ad extraction, and matched requirements from `ad_analysis`.
 * - Never invents schools, degrees, years, ages, internships, portal names,
 *   website visits, or unverified company facts.
 * - Never leaves raw `{{variable}}` or `[placeholder]` tokens in the output.
 * - Produces a clean, natural German letter (~200–280 words) that fits
 *   comfortably on ONE A4 page in the DIN-5008 PDF renderer.
 */
import type { CandidateProfile } from "@/lib/bewerbung-schema";
import type { CoverLetterTemplate } from "./letter-templates";
import type { AdExtract } from "./schema";

export interface DeterministicLetterInput {
  template: CoverLetterTemplate;
  extract: AdExtract;
  analysis: {
    matched: Array<{ requirement: string; note?: string }>;
    transferable: Array<{ requirement: string; note?: string }>;
    missing: Array<{ requirement: string; note?: string }>;
  } | null;
  profile: CandidateProfile;
  candidateName: string;
  applyingFromAbroad?: boolean;
}

export type ApplicantGender = "male" | "female" | null | undefined;

const UMLAUT_FOLD = (s: string) =>
  s.toLowerCase().replace(/ä/g, "a").replace(/ö/g, "o").replace(/ü/g, "u");

/** Common German Ausbildung & Arbeit single-gender occupation pairs [male, female]. */
const SINGLE_GENDER_ROLE_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ["Medizinischer Fachangestellter", "Medizinische Fachangestellte"],
  ["Zahnmedizinischer Fachangestellter", "Zahnmedizinische Fachangestellte"],
  ["Tiermedizinischer Fachangestellter", "Tiermedizinische Fachangestellte"],
  ["Pharmazeutisch-kaufmännischer Angestellter", "Pharmazeutisch-kaufmännische Angestellte"],
  ["Pharmazeutisch-technischer Assistent", "Pharmazeutisch-technische Assistentin"],
  ["Operationstechnischer Assistent", "Operationstechnische Assistentin"],
  ["Anästhesietechnischer Assistent", "Anästhesietechnische Assistentin"],
  ["Medizinisch-technischer Assistent", "Medizinisch-technische Assistentin"],
  ["Steuerfachangestellter", "Steuerfachangestellte"],
  ["Rechtsanwaltsfachangestellter", "Rechtsanwaltsfachangestellte"],
  ["Notarfachangestellter", "Notarfachangestellte"],
  ["Verwaltungsfachangestellter", "Verwaltungsfachangestellte"],
  ["Sozialversicherungsfachangestellter", "Sozialversicherungsfachangestellte"],
  ["Justizfachangestellter", "Justizfachangestellte"],
  ["Sport- und Fitnesskaufmann", "Sport- und Fitnesskauffrau"],
  ["Kfz-Mechatroniker", "Kfz-Mechatronikerin"],
  ["Kraftfahrzeugmechatroniker", "Kraftfahrzeugmechatronikerin"],
  ["Anlagenmechaniker", "Anlagenmechanikerin"],
  ["Industriemechaniker", "Industriemechanikerin"],
  ["Zerspanungsmechaniker", "Zerspanungsmechanikerin"],
  ["Konstruktionsmechaniker", "Konstruktionsmechanikerin"],
  ["Feinwerkmechaniker", "Feinwerkmechanikerin"],
  ["Werkzeugmechaniker", "Werkzeugmechanikerin"],
  ["Verfahrensmechaniker", "Verfahrensmechanikerin"],
  ["Produktionsmechaniker", "Produktionsmechanikerin"],
  ["Mechatroniker", "Mechatronikerin"],
  ["Mechaniker", "Mechanikerin"],
  ["Elektroniker", "Elektronikerin"],
  ["Elektriker", "Elektrikerin"],
  ["Fachinformatiker", "Fachinformatikerin"],
  ["Softwareentwickler", "Softwareentwicklerin"],
  ["Webentwickler", "Webentwicklerin"],
  ["Altenpfleger", "Altenpflegerin"],
  ["Krankenpfleger", "Krankenpflegerin"],
  ["Gesundheits- und Krankenpfleger", "Gesundheits- und Krankenpflegerin"],
  ["Heilerziehungspfleger", "Heilerziehungspflegerin"],
  ["Kinderpfleger", "Kinderpflegerin"],
  ["Tierpfleger", "Tierpflegerin"],
  ["Pflegehelfer", "Pflegehelferin"],
  ["Erzieher", "Erzieherin"],
  ["Verkäufer", "Verkäuferin"],
  ["Einkäufer", "Einkäuferin"],
  ["Bäcker", "Bäckerin"],
  ["Konditor", "Konditorin"],
  ["Fleischer", "Fleischerin"],
  ["Metzger", "Metzgerin"],
  ["Friseur", "Friseurin"],
  ["Koch", "Köchin"],
  ["Arzt", "Ärztin"],
  ["Kellner", "Kellnerin"],
  ["Tischler", "Tischlerin"],
  ["Schreiner", "Schreinerin"],
  ["Maler", "Malerin"],
  ["Lackierer", "Lackiererin"],
  ["Maurer", "Maurerin"],
  ["Dachdecker", "Dachdeckerin"],
  ["Fliesenleger", "Fliesenlegerin"],
  ["Zimmerer", "Zimmerin"],
  ["Klempner", "Klempnerin"],
  ["Installateur", "Installateurin"],
  ["Schlosser", "Schlosserin"],
  ["Stuckateur", "Stuckateurin"],
  ["Glaser", "Glaserin"],
  ["Raumausstatter", "Raumausstatterin"],
  ["Gärtner", "Gärtnerin"],
  ["Florist", "Floristin"],
  ["Landwirt", "Landwirtin"],
  ["Forstwirt", "Forstwirtin"],
  ["Hauswirtschafter", "Hauswirtschafterin"],
  ["Gebäudereiniger", "Gebäudereinigerin"],
  ["Augenoptiker", "Augenoptikerin"],
  ["Optiker", "Optikerin"],
  ["Hörakustiker", "Hörakustikerin"],
  ["Zahntechniker", "Zahntechnikerin"],
  ["Chemikant", "Chemikantin"],
  ["Pharmakant", "Pharmakantin"],
  ["Mediengestalter", "Mediengestalterin"],
  ["Fotograf", "Fotografin"],
  ["Buchhändler", "Buchhändlerin"],
  ["Fachlagerist", "Fachlageristin"],
  ["Lagerist", "Lageristin"],
  ["Disponent", "Disponentin"],
  ["Kommissionierer", "Kommissioniererin"],
  ["Berufskraftfahrer", "Berufskraftfahrerin"],
  ["Sachbearbeiter", "Sachbearbeiterin"],
  ["Mitarbeiter", "Mitarbeiterin"],
  ["Rezeptionist", "Rezeptionistin"],
  ["Maschinen- und Anlagenführer", "Maschinen- und Anlagenführerin"],
  ["Quereinsteiger", "Quereinsteigerin"],
  ["Praktikant", "Praktikantin"],
  ["Werkstudent", "Werkstudentin"],
  ["Auszubildender", "Auszubildende"],
  ["Ingenieur", "Ingenieurin"],
  ["Techniker", "Technikerin"],
  ["Assistent", "Assistentin"],
  ["Helfer", "Helferin"],
];

/** Universal safe German occupational compound suffixes [masculine, feminine]. */
const UNIVERSAL_SUFFIX_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ["fachangestellter", "fachangestellte"],
  ["angestellter", "angestellte"],
  ["mechatroniker", "mechatronikerin"],
  ["mechaniker", "mechanikerin"],
  ["elektroniker", "elektronikerin"],
  ["informatiker", "informatikerin"],
  ["techniker", "technikerin"],
  ["entwickler", "entwicklerin"],
  ["pfleger", "pflegerin"],
  ["therapeut", "therapeutin"],
  ["sanitäter", "sanitäterin"],
  ["laborant", "laborantin"],
  ["assistent", "assistentin"],
  ["berater", "beraterin"],
  ["betreuer", "betreuerin"],
  ["gestalter", "gestalterin"],
  ["administrator", "administratorin"],
  ["koordinator", "koordinatorin"],
  ["spezialist", "spezialistin"],
  ["manager", "managerin"],
  ["leiter", "leiterin"],
  ["fahrer", "fahrerin"],
  ["helfer", "helferin"],
  ["bauer", "bauerin"],
  ["pädagoge", "pädagogin"],
  ["ingenieur", "ingenieurin"],
  ["architekt", "architektin"],
  ["ökonom", "ökonomin"],
  ["lehrer", "lehrerin"],
  ["trainer", "trainerin"],
  ["planer", "planerin"],
  ["prüfer", "prüferin"],
  ["händler", "händlerin"],
  ["zusteller", "zustellerin"],
  ["mitarbeiter", "mitarbeiterin"],
  ["fachkraft", "fachkraft"],
];

function escapeRegExpLiteral(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function isFeminineCounterpartOf(masc: string, fem: string): boolean {
  if (!/in$/i.test(fem) || fem.length <= 3) return false;
  const femStem = UMLAUT_FOLD(fem.slice(0, -2));
  const mascFold = UMLAUT_FOLD(masc);
  return femStem === mascFold || femStem === mascFold.replace(/e$/, "");
}

/**
 * Resolve dual-gender and single-gender German job titles strictly to the
 * applicant's gender from Step 1 (e.g. "Pflegefachfrau / Pflegefachmann" →
 * "Pflegefachfrau" for female, "Pflegefachmann" for male; "Kaufmann/-frau" →
 * "Kauffrau" / "Kaufmann"; "Koch / Köchin" → "Köchin" / "Koch").
 * Preserves non-gender specialty slashes (e.g. "Anwendungsentwicklung /
 * Systemintegration") and returns the input unchanged when gender is unset.
 */
export function applyApplicantGenderToRole(
  role: string,
  gender?: ApplicantGender,
): string {
  if (gender !== "male" && gender !== "female") return role;
  let out = role;

  // 0. Normalize spaced German compounds like "Pflege Fachfrau / Pflege Fachmann" → "Pflegefachfrau / Pflegefachmann"
  out = out.replace(/\b(Pflege|Hotel|Restaurant|Bank|Büro|Industrie|Einzelhandels|Großhandels)\s+(fach(?:frau|mann)|kauf(?:frau|mann))\b/giu, (_, p: string, s: string) => `${p}${s.toLowerCase()}`);

  // 1. Abbreviated -mann/-frau & -frau/-mann compounds (e.g. "Kaufmann/-frau", "Pflegefachfrau / -mann")
  out = out.replace(
    /(\p{L}+?)mann\s*\/\s*-?\s*frau\b/giu,
    (_, stem: string) => `${stem}${gender === "female" ? "frau" : "mann"}`,
  );
  out = out.replace(
    /(\p{L}+?)frau\s*\/\s*-?\s*mann\b/giu,
    (_, stem: string) => `${stem}${gender === "female" ? "frau" : "mann"}`,
  );

  // 2. Full-word -mann / -frau & -frau / -mann pairs (e.g. "Pflegefachfrau / Pflegefachmann")
  out = out.replace(
    /(\p{L}+?)mann\s*\/\s*(\p{L}+?)frau\b/giu,
    (full, s1: string, s2: string) =>
      s1.toLowerCase() === s2.toLowerCase()
        ? gender === "female"
          ? `${s2}frau`
          : `${s1}mann`
        : full,
  );
  out = out.replace(
    /(\p{L}+?)frau\s*\/\s*(\p{L}+?)mann\b/giu,
    (full, s1: string, s2: string) =>
      s1.toLowerCase() === s2.toLowerCase()
        ? gender === "female"
          ? `${s1}frau`
          : `${s2}mann`
        : full,
  );

  // 3. Two-word gendered adjective+noun pairs (e.g. "Medizinische Fachangestellte / Medizinischer Fachangestellter")
  out = out.replace(
    /([\p{L}-]+e)r\s+([\p{L}-]+e)r\s*\/\s*([\p{L}-]+e)\s+([\p{L}-]+e)\b/giu,
    (full, a1: string, a2: string, b1: string, b2: string) =>
      a1.toLowerCase() === b1.toLowerCase() && a2.toLowerCase() === b2.toLowerCase()
        ? gender === "female"
          ? `${b1} ${b2}`
          : `${a1}r ${a2}r`
        : full,
  );
  out = out.replace(
    /([\p{L}-]+e)\s+([\p{L}-]+e)\s*\/\s*([\p{L}-]+e)r\s+([\p{L}-]+e)r\b/giu,
    (full, a1: string, a2: string, b1: string, b2: string) =>
      a1.toLowerCase() === b1.toLowerCase() && a2.toLowerCase() === b2.toLowerCase()
        ? gender === "female"
          ? `${a1} ${a2}`
          : `${b1}r ${b2}r`
        : full,
  );

  // 4. Full-word masculine / feminine pairs ("Koch / Köchin", "Fachinformatiker / Fachinformatikerin",
  //    "Angestellte / Angestellter", in either order) — leaves specialty slashes untouched!
  out = out.replace(
    /([\p{L}-]{3,})\s*\/\s*([\p{L}-]{3,})/gu,
    (full, a: string, b: string) => {
      if (isFeminineCounterpartOf(a, b)) return gender === "female" ? b : a;
      if (isFeminineCounterpartOf(b, a)) return gender === "female" ? a : b;
      if (a.toLowerCase() === `${b.toLowerCase()}r`) return gender === "female" ? b : a;
      if (b.toLowerCase() === `${a.toLowerCase()}r`) return gender === "female" ? a : b;
      return full;
    },
  );

  // 5. Compact gender notations: "Medizinische/r", "Fachinformatiker/in", "*in", ":in", "(in)", Binnen-I
  out = out.replace(
    /(\p{L}+)e\s*\/\s*r\b/gu,
    (_, stem: string) => (gender === "female" ? `${stem}e` : `${stem}er`),
  );
  out = out.replace(
    /([\p{L}-]{3,}?)(?:\/-?|\s*\/\s*-|[*_:])in\b/giu,
    (_, stem: string) => {
      if (gender === "male") return stem;
      if (/^koch$/i.test(stem)) return stem[0] === "K" ? "Köchin" : "köchin";
      if (/^arzt$/i.test(stem)) return stem[0] === "A" ? "Ärztin" : "ärztin";
      return `${stem}in`;
    },
  );
  out = out.replace(
    /([\p{L}-]{3,}?)\(in\)\b/giu,
    (_, stem: string) => (gender === "female" ? `${stem}in` : stem),
  );
  out = out.replace(
    /([\p{L}-]{3,}?)In\b/gu,
    (_, stem: string) => (gender === "female" ? `${stem}in` : stem),
  );

  // 6. Single-gender harmonization:
  //    a) -fachmann <-> -fachfrau, -kaufmann <-> -kauffrau, Pflegefachperson -> Pflegefachfrau/mann
  if (gender === "female") {
    out = out
      .replace(/(\p{L}*(?:fach|kauf))mann\b/giu, "$1frau")
      .replace(/\bPflegefachperson\b/gu, "Pflegefachfrau");
  } else {
    out = out
      .replace(/(\p{L}*(?:fach|kauf))frau\b/giu, "$1mann")
      .replace(/\bPflegefachperson\b/gu, "Pflegefachmann");
  }

  //    b) Curated single-gender German occupation pairs (only whole-word matches)
  for (const [masc, fem] of SINGLE_GENDER_ROLE_PAIRS) {
    const source = gender === "female" ? masc : fem;
    const target = gender === "female" ? fem : masc;
    const re = new RegExp(`(?<!\\p{L})${escapeRegExpLiteral(source)}(?!\\p{L})`, "gu");
    out = out.replace(re, target);
  }

  //    c) Universal German occupational compound suffixes (covers thousands of IHK/HWK titles)
  for (const [mascSuf, femSuf] of UNIVERSAL_SUFFIX_PAIRS) {
    if (mascSuf === femSuf) continue;
    const source = gender === "female" ? mascSuf : femSuf;
    const target = gender === "female" ? femSuf : mascSuf;
    const re = new RegExp(`(\\p{L}+)${escapeRegExpLiteral(source)}(?!\\p{L})`, "gu");
    out = out.replace(re, `$1${target}`);
  }

  return out.replace(/\s{2,}/g, " ").trim();
}

/** Clean noisy job-board decorators (e.g. "Koch/ Köchin (m/w/d) - Ausbildung 2026",
 *  "***Ausbildung 2027 zum ... (m/w/d) ***Praktikum möglich", emojis like 👍)
 *  and optionally inflect dual-gender / single-gender German titles to match
 *  the applicant's gender from Step 1. */
export function cleanRoleTitle(raw: string, gender?: ApplicantGender): string {
  let s = (raw ?? "")
    // Strip stray emojis & pictographs scraped from job ads (e.g. 👍, 🔥, ⭐)
    .replace(/[\p{Extended_Pictographic}\u2600-\u27BF\uFE0F\u200D]/gu, " ")
    // Strip decorative stars (e.g. "***Ausbildung***") while preserving single German gender-star "*in"
    .replace(/\*{2,}|(?<!\p{L})\*|\*(?!in\b)/giu, " ")
    // Gender markers in parentheses/brackets or standalone at end
    .replace(
      /\s*[\(\[](?:m\s*\/\s*w\s*\/\s*d(?:\s*\/\s*x)?|w\s*\/\s*m\s*\/\s*d(?:\s*\/\s*x)?|d\s*\/\s*m\s*\/\s*w|d\s*\/\s*w\s*\/\s*m|m\s*\/\s*d\s*\/\s*w|m\s*\/\s*w\s*\/\s*div\.?|w\s*\/\s*m\s*\/\s*div\.?|m\s*\/\s*f\s*\/\s*d|m\s*\/\s*w\s*\/\s*x|w\s*\/\s*m\s*\/\s*x|gn|all\s+genders|divers)[\)\]]/gi,
      "",
    )
    .replace(/\b(?:m\s*\/\s*w\s*\/\s*d|w\s*\/\s*m\s*\/\s*d|d\s*\/\s*m\s*\/\s*w)\b/gi, "")
    // Trailing / separated Ausbildung, year, start-date, or schedule tags
    .replace(
      /(?:\s*[-–—|,]\s*|\s+)(?:duale\s+)?ausbildung(?:splatz|sstelle|sbeginn|sstart)?(?:\s+(?:ab\s+)?(?:20\d{2}(?:\s*\/\s*20\d{2})?|\d{2}\.\d{2}\.20\d{2}))?\s*$/i,
      "",
    )
    .replace(
      /\b(?:praktikum\s+möglich|ab\s+sofort|ab\s+\d{1,2}\.\d{1,2}\.20\d{2}|zum\s+\d{1,2}\.\d{1,2}\.20\d{2}|ab\s+20\d{2}|start\s+20\d{2}|in\s+vollzeit|in\s+teilzeit|vollzeit\s*\/\s*teilzeit|vollzeit|teilzeit|festanstellung|unbefristet)\b/gi,
      "",
    )
    .replace(/\s{2,}/g, " ")
    .trim()
    // Leading application/Ausbildung boilerplate (after trim so leading stars/spaces never block ^)
    .replace(
      /^(?:bewerbung\s+(?:um\s+(?:eine\s+ausbildung|einen\s+ausbildungsplatz|eine\s+ausbildungsstelle)\s+)?(?:als|zum|zur)\s+|(?:duale\s+)?ausbildung(?:\s+20\d{2}(?:\s*\/\s*20\d{2})?)?\s+(?:zum|zur|als)\s+|ausbildungsplatz(?:\s+20\d{2})?\s+(?:als|zum|zur)\s+|auszubildende(?:r|:r|\/r)?\s+(?:als|zum|zur)?\s*|azubi\s+(?:als|zum|zur)\s+)/i,
      "",
    )
    // Trailing standalone year or year range (e.g. "- 2026", "2026/2027")
    .replace(/(?:\s*[-–—|,]\s*|\s+)20\d{2}(?:\s*\/\s*20?\d{2})?\s*$/g, "")
    // Normalize asymmetrical slash spacing between full words ("Koch/ Köchin" → "Koch / Köchin")
    // while keeping compact gender suffixes like "Medizinische/r" and "Fachinformatiker/in" intact.
    .replace(/(?<=\p{L}{2,})\s*\/\s*(?!in\b)(?=-?\p{L}{2,})/gu, " / ")
    .replace(/\s{2,}/g, " ")
    .trim()
    .replace(/^[\s\-–—|:,;/]+|[\s\-–—|:,;/]+$/g, "")
    .trim();
  if (!s) {
    s = (raw ?? "")
      .replace(/[\p{Extended_Pictographic}\u2600-\u27BF\uFE0F\u200D]/gu, " ")
      .replace(/\*+/g, "")
      .replace(/(?<=\p{L}{2,})\s*\/\s*(?!in\b)(?=-?\p{L}{2,})/gu, " / ")
      .replace(/\s{2,}/g, " ")
      .trim();
  }
  return applyApplicantGenderToRole(s, gender);
}

const GENERIC_CONTACT_WORDS = new Set([
  "personalabteilung",
  "personalwesen",
  "personal",
  "bewerbungsteam",
  "bewerbung",
  "bewerbungen",
  "recruiting",
  "recruitingteam",
  "hr",
  "team",
  "verwaltung",
  "geschäftsführung",
  "ausbildungsleitung",
  "ausbildung",
  "sekretariat",
  "zentrale",
  "service",
  "abteilung",
  "büro",
  "office",
  "info",
  "kontakt",
  "damen",
  "herren",
  "ansprechpartner",
  "ansprechpartnerin",
  "unbekannt",
  "nicht",
  "angegeben",
]);

const ACADEMIC_TITLE_RE = /^(?:prof\.?|dr\.?|dr\.-ing\.?|dipl\.?-[a-zäöü]+\.?|med\.?|rer\.?|nat\.?|phil\.?|jur\.?|habil\.?)$/i;
const NOBILIARY_PARTICLES = new Set(["von", "van", "de", "der", "den", "des", "zu", "zum", "zur", "vom", "del", "della", "la", "le"]);

/**
 * Extract the formal German surname (+ any academic titles) from the part
 * after "Herr"/"Frau".
 *   "Axel Lobinger"           → "Lobinger"
 *   "Markus Woida"            → "Woida"
 *   "Dr. Axel Lobinger"       → "Dr. Lobinger"
 *   "Prof. Dr. Anna Schmidt"  → "Prof. Dr. Schmidt"
 *   "Maria Risse-Müller"      → "Risse-Müller"
 *   "Ursula von der Leyen"    → "von der Leyen"
 *   "Lobinger"                → "Lobinger"
 */
function extractFormalSurname(rawAfterSalutation: string): string {
  const tokens = rawAfterSalutation
    .replace(/[,:;]+$/g, "")
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);
  if (tokens.length === 0) return "";

  const titles: string[] = [];
  let idx = 0;
  while (idx < tokens.length && ACADEMIC_TITLE_RE.test(tokens[idx])) {
    titles.push(tokens[idx]);
    idx++;
  }
  const nameTokens = tokens.slice(idx);
  if (nameTokens.length === 0) return "";
  if (nameTokens.length === 1) {
    return [...titles, nameTokens[0]].join(" ");
  }

  // Keep nobiliary particles immediately preceding the last name ("von der Leyen").
  let surnameStart = nameTokens.length - 1;
  while (surnameStart > 0 && NOBILIARY_PARTICLES.has(nameTokens[surnameStart - 1].toLowerCase())) {
    surnameStart--;
  }
  const surname = nameTokens.slice(surnameStart).join(" ");
  return [...titles, surname].join(" ");
}

/**
 * Build a formal German DIN-5008 salutation from a documented contact person:
 *   "Herr Axel Lobinger"      → "Sehr geehrter Herr Lobinger,"
 *   "Herr Markus Woida"       → "Sehr geehrter Herr Woida,"
 *   "Frau Dr. Maria Schmidt"  → "Sehr geehrte Frau Dr. Schmidt,"
 *   "Personalabteilung" / ""  → "Sehr geehrte Damen und Herren,"
 *   "Axel Lobinger" (no Mr/Ms)→ "Guten Tag Axel Lobinger," (never guesses gender)
 */
export function buildGermanSalutation(contactPerson: string | null | undefined): string {
  const clean = (contactPerson ?? "")
    .replace(/^(?:ansprechpartner(?:in)?|kontakt(?:person)?|z\.?\s*hd\.?)\s*[:\-–]?\s*/i, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[,:;]+$/, "");
  if (!clean) return "Sehr geehrte Damen und Herren,";

  const wordsLower = clean
    .toLowerCase()
    .replace(/[.,:;()\-–—/]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  if (wordsLower.length === 0 || wordsLower.some((w) => GENERIC_CONTACT_WORDS.has(w))) {
    return "Sehr geehrte Damen und Herren,";
  }

  if (/^sehr geehrte/i.test(clean)) {
    return clean.endsWith(",") ? clean : `${clean},`;
  }

  const frauMatch = clean.match(/^(?:frau|fr\.)\s+(.+)$/i);
  if (frauMatch) {
    const surname = extractFormalSurname(frauMatch[1]);
    return surname ? `Sehr geehrte Frau ${surname},` : "Sehr geehrte Damen und Herren,";
  }

  const herrMatch = clean.match(/^(?:herrn?|hr\.)\s+(.+)$/i);
  if (herrMatch) {
    const surname = extractFormalSurname(herrMatch[1]);
    return surname ? `Sehr geehrter Herr ${surname},` : "Sehr geehrte Damen und Herren,";
  }

  // Real person name without Herr/Frau (2–4 plausible name tokens, no digits/symbols):
  // never guess gender — use modern formal German "Guten Tag <Full Name>,".
  if (/^[\p{L}][\p{L}\p{Mn}'.\- ]{2,60}$/u.test(clean) && clean.split(/\s+/).length >= 2 && clean.split(/\s+/).length <= 4) {
    return `Guten Tag ${clean},`;
  }

  return "Sehr geehrte Damen und Herren,";
}

function buildSalutation(contactPerson: string): string {
  return buildGermanSalutation(contactPerson);
}

/** Detect whether a saved Auto-Bewerb cover letter belongs to Arbeit (pages 17–32)
 *  or Ausbildung (pages 1–16), falling back to the user's profile preference. */
export function detectLetterApplicationMode(
  letter?: { templatePage?: number | null; templateId?: string | null } | null,
  profileTarget?: string | null,
): "ausbildung" | "arbeit" {
  const page = letter?.templatePage ?? 0;
  const tplId = letter?.templateId ?? "";
  if (page >= 17 || /^tpl-(?:1[7-9]|2[0-9]|3[0-2])-/.test(tplId)) {
    return "arbeit";
  }
  if ((page >= 1 && page <= 16) || /^tpl-(?:0[1-9]|1[0-6])-/.test(tplId)) {
    return "ausbildung";
  }
  return profileTarget === "arbeit" ? "arbeit" : "ausbildung";
}

/**
 * Build a clean German DIN-5008 Anschreiben subject line (no "(m/w/d)", no
 * "- Ausbildung 2026" trailing noise, clear distinction between Ausbildung
 * and Arbeit):
 *   Ausbildung + "Koch/ Köchin (m/w/d) - Ausbildung 2026"
 *     → "Bewerbung um eine Ausbildung als Koch / Köchin"
 *   Arbeit + "Koch/ Köchin (m/w/d) Vollzeit"
 *     → "Bewerbung als Koch / Köchin"
 */
export function buildCoverLetterSubject(opts: {
  extract?: Partial<AdExtract> | null;
  applicationMode: "ausbildung" | "arbeit";
  gender?: ApplicantGender;
}): string {
  const rawTitle = (opts.extract?.jobTitle ?? "").trim();
  const rawOcc = (opts.extract?.occupation ?? "").trim();
  let role = cleanRoleTitle(rawTitle, opts.gender);
  if (!role || /^ausbildung(?:splatz)?$/i.test(role)) {
    role = cleanRoleTitle(rawOcc, opts.gender);
  }
  if (/^ausbildung(?:splatz)?$/i.test(role)) {
    role = "";
  }

  if (opts.applicationMode === "arbeit") {
    return role ? `Bewerbung als ${role}` : "Bewerbung als Fachkraft";
  }
  return role
    ? `Bewerbung um eine Ausbildung als ${role}`
    : "Bewerbung um einen Ausbildungsplatz";
}

export interface ResolvedCompanyHeader {
  companyName: string;
  contactPerson: string;
  companyAddress: string;
}

const CONTACT_LINE_IN_AD_RE =
  /^(?:ansprechpartner(?:in)?|kontakt(?:person)?)\s*[:\-–]\s*(.+)$/im;
const STREET_IN_AD_RE =
  /\b([A-ZÄÖÜ][A-Za-zÄÖÜäöüß.\- ]{2,42}(?:straße|strasse|str\.|weg|platz|allee|ring|damm|gasse|ufer|chaussee|pfad)\s+\d+[a-zA-Z]?(?:\s*[-–/]\s*\d+[a-zA-Z]?)?)\b/;
const PLZ_CITY_IN_AD_RE =
  /\b(?:D-)?(\d{5})\s+([A-ZÄÖÜ][A-Za-zÄÖÜäöüß.\- ]{1,38})/;

/**
 * Assemble complete, clean DIN-5008 company header lines from verified stored
 * ad fields (`extract.company`, `extract.contactPerson`, `extract.companyAddress`,
 * `extract.location`, and explicit documented lines in `adRaw`). Never invents.
 */
export function resolveCompanyHeaderInfo(opts: {
  extract?: Partial<AdExtract> | null;
  companyFallback?: string | null;
  adRaw?: string | null;
}): ResolvedCompanyHeader {
  const companyName = (opts.extract?.company || opts.companyFallback || "").trim();
  const rawAd = (opts.adRaw ?? "").replace(/\r\n/g, "\n");

  // 1) Contact person: prefer structured extract, fall back to explicit documented
  //    "Ansprechpartner: ..." / "Kontakt: ..." line in adRaw.
  let contactPerson = (opts.extract?.contactPerson ?? "").trim();
  if (/^(?:nicht angegeben|unbekannt|k\.?\s*a\.?|-|—)$/i.test(contactPerson)) {
    contactPerson = "";
  }
  if (!contactPerson && rawAd) {
    const m = rawAd.match(CONTACT_LINE_IN_AD_RE);
    if (m?.[1]) {
      const candidate = m[1].split(/[|,;\n]/)[0].trim();
      if (candidate && candidate.length <= 80 && !/@/.test(candidate) && !/\d{4,}/.test(candidate)) {
        contactPerson = candidate;
      }
    }
  }

  // 2) Address lines: split on newlines, semicolons, commas, AND pipes (`|`),
  //    deduplicate company/contact repetition, normalize "D-89129" → "89129",
  //    and fill missing PLZ+City from `extract.location` or explicit ad lines.
  const normKey = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
  const companyNorm = normKey(companyName);
  const contactNorm = normKey(contactPerson);

  const lines: string[] = [];
  const pushLine = (rawLine: string) => {
    const cleaned = rawLine
      .replace(/\s+/g, " ")
      .trim()
      .replace(/^D-(\d{5}\b)/i, "$1")
      .trim();
    if (!cleaned) return;
    const k = normKey(cleaned);
    if (companyNorm && k === companyNorm) return;
    if (contactNorm && k === contactNorm) return;
    if (lines.some((existing) => normKey(existing) === k)) return;
    lines.push(cleaned);
  };

  for (const part of (opts.extract?.companyAddress ?? "").split(/[\n;,|]+/)) {
    pushLine(part);
  }

  const hasPostal = () => lines.some((l) => /\b\d{5}\b/.test(l));
  const hasStreet = () =>
    lines.some((l) =>
      /(?:straße|strasse|str\.|weg|platz|allee|ring|damm|gasse|ufer|chaussee|pfad)\s+\d+/i.test(l) ||
      (!/\b\d{5}\b/.test(l) && /\d/.test(l)),
    );

  // If street is missing, check for an explicit German street address in adRaw
  if (!hasStreet() && rawAd) {
    const sm = rawAd.match(STREET_IN_AD_RE);
    if (sm?.[1]) {
      const streetCandidate = sm[1].replace(/\s+/g, " ").trim();
      if (streetCandidate.length >= 6 && streetCandidate.length <= 60) {
        // Place street BEFORE any PLZ+City line (DIN 5008 order)
        const existingCopy = [...lines];
        lines.length = 0;
        pushLine(streetCandidate);
        for (const ex of existingCopy) pushLine(ex);
      }
    }
  }

  // Fill PLZ + City from extract.location if address is empty or lacks a 5-digit PLZ
  const location = (opts.extract?.location ?? "").trim();
  if (location && (lines.length === 0 || !hasPostal())) {
    const locParts = location.split(/[\n;|]+/).map((p) => p.trim()).filter(Boolean);
    const primaryLoc = locParts[0] ?? "";
    if (primaryLoc && !lines.some((l) => normKey(l).includes(normKey(primaryLoc)))) {
      pushLine(primaryLoc);
    }
  }

  // Final factual fallback: explicit PLZ + City line in adRaw if still missing postal code
  if (!hasPostal() && rawAd) {
    const pm = rawAd.match(PLZ_CITY_IN_AD_RE);
    if (pm) {
      const cityPart = pm[2].split(/[,;\n|]/)[0].trim();
      if (cityPart) pushLine(`${pm[1]} ${cityPart}`);
    }
  }

  return {
    companyName,
    contactPerson,
    companyAddress: lines.slice(0, 4).join("\n"),
  };
}

function formatEducationParagraph(profile: CandidateProfile): string | null {
  const edu = (profile.education ?? []).find(
    (e) => Boolean(e.degree?.trim() || e.school?.trim() || e.university?.trim()),
  );
  const loc = (profile.candidate?.location ?? profile.candidate?.current_location ?? "").trim();
  if (!edu) return null;
  const degree = (edu.degree ?? "").trim();
  const field = (edu.field_of_study ?? "").trim();
  const school = (edu.school ?? edu.university ?? "").trim();
  const year = edu.graduation_year != null ? String(edu.graduation_year).trim() : "";

  const parts: string[] = [];
  if (degree && school && year) {
    parts.push(`Im Jahr ${year} habe ich meinen Abschluss (${degree}${field ? ` im Bereich ${field}` : ""}) an der Einrichtung ${school} erworben.`);
  } else if (degree && school) {
    parts.push(`Meinen Bildungsabschluss (${degree}${field ? ` im Bereich ${field}` : ""}) habe ich an der Einrichtung ${school} absolviert.`);
  } else if (degree && year) {
    parts.push(`Im Jahr ${year} habe ich meinen Abschluss (${degree}${field ? ` im Bereich ${field}` : ""}) erfolgreich erreicht.`);
  } else if (degree) {
    parts.push(`Ich verfüge über den Abschluss ${degree}${field ? ` (${field})` : ""}.`);
  } else if (school) {
    parts.push(`Meine schulische Ausbildung habe ich an der Einrichtung ${school}${loc ? ` in ${loc}` : ""} absolviert.`);
  }
  return parts.length > 0 ? parts.join(" ") : null;
}

function formatExperienceParagraph(profile: CandidateProfile): string | null {
  const exps = profile.experience ?? [];
  if (exps.length === 0) return null;
  const internship = exps.find((e) => e.type === "internship");
  const primary = internship ?? exps[0];
  const title = primary.job_title.trim();
  const company = primary.company?.trim() ?? "";
  const resp = (primary.responsibilities ?? [])
    .map((r) => r.trim())
    .filter(Boolean)
    .slice(0, 2);

  if (internship) {
    const base = company
      ? `Während meines Praktikums als ${title} bei ${company} konnte ich erste praktische Erfahrungen im Berufsalltag sammeln.`
      : `Während meines Praktikums als ${title} konnte ich erste praktische Erfahrungen im Berufsalltag sammeln.`;
    return resp.length > 0
      ? `${base} Dabei habe ich insbesondere Aufgaben wie ${resp.join(" sowie ")} kennengelernt.`
      : base;
  }
  const base = company
    ? `Durch meine Tätigkeit als ${title} bei ${company} bringe ich bereits wertvolle praktische Erfahrung mit.`
    : `Durch meine Tätigkeit als ${title} bringe ich bereits wertvolle praktische Erfahrung mit.`;
  return resp.length > 0
    ? `${base} Zu meinen Schwerpunkten zählten unter anderem ${resp.join(" sowie ")}.`
    : base;
}

function formatFitSentence(
  analysis: DeterministicLetterInput["analysis"],
  profile: CandidateProfile,
): string | null {
  const matched = (analysis?.matched ?? [])
    .map((m) => m.requirement.trim())
    .filter(Boolean)
    .slice(0, 3);
  if (matched.length > 0) {
    return `Für die ausgeschriebene Stelle bringe ich insbesondere Kenntnisse in den Bereichen ${matched.join(", ")} mit.`;
  }
  const skills = [
    ...(profile.skills?.technical ?? []),
    ...(profile.skills?.it ?? []),
    ...(profile.skills?.software_tools ?? []),
  ]
    .map((s) => s.trim())
    .filter(Boolean);
  const unique = [...new Set(skills)].slice(0, 3);
  if (unique.length > 0) {
    return `Zu meinen fachlichen Stärken zählen unter anderem ${unique.join(", ")}.`;
  }
  return null;
}

function formatLanguageSentence(profile: CandidateProfile): string | null {
  const langs = (profile.languages ?? [])
    .filter((l) => l.language?.trim())
    .map((l) => (l.level?.trim() ? `${l.language.trim()} (${l.level.trim()})` : l.language.trim()))
    .slice(0, 3);
  if (langs.length === 0) return null;
  return `Darüber hinaus verfüge ich über Sprachkenntnisse in ${langs.join(", ")}.`;
}

function replaceCaseInsensitive(haystack: string, needle: string, replacement: string): string {
  if (!needle || !replacement) return haystack;
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return haystack.replace(new RegExp(escaped, "gi"), replacement);
}

/**
 * Render a complete, natural German cover letter directly from the selected
 * original template and verified candidate + company facts.
 */
export function buildDeterministicTemplateLetter(
  input: DeterministicLetterInput,
): string {
  const { template, extract, analysis, profile, candidateName } = input;
  const targetRole =
    cleanRoleTitle(extract.occupation || extract.jobTitle, profile.candidate?.gender) ||
    template.profession;
  const companyName = (extract.company ?? "").trim();
  const startDate = (extract.startDate ?? "").trim() || "zum nächstmöglichen Termin";
  const salutation = buildSalutation(extract.contactPerson ?? "");

  const rawParas = template.text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  // Extract closing from the template (last paragraph).
  const templateClosing =
    rawParas.length > 1 && /grüß|grüss|grüße|grüsse/i.test(rawParas[rawParas.length - 1])
      ? rawParas[rawParas.length - 1]
      : "Mit freundlichen Grüßen";
  const bodyTemplates = rawParas.slice(1, rawParas.length - 1);

  const eduPara = formatEducationParagraph(profile);
  const expPara = formatExperienceParagraph(profile);
  const fitSentence = formatFitSentence(analysis, profile);
  const langSentence = formatLanguageSentence(profile);

  const outParas: string[] = [salutation];
  let insertedEdu = false;
  let insertedExp = false;
  let insertedCompany = false;

  const realDuty = (extract.responsibilities ?? [])
    .map((r) => r.trim().replace(/[.;]+$/, ""))
    .find((r) => r.length >= 8 && r.length <= 120);
  const realNote = (extract.companyNotes ?? [])
    .map((n) => n.trim().replace(/[.;]+$/, ""))
    .find((n) => n.length >= 8 && n.length <= 120);
  const companyReferenceText =
    realDuty ||
    (extract.technicalSkills ?? []).map((s) => s.trim()).filter(Boolean).slice(0, 2).join(" und ") ||
    `die praxisnahe ${template.context === "ausbildung" ? "Ausbildung" : "Tätigkeit"} als ${targetRole}`;
  const companyReputationText =
    realNote ||
    (companyName
      ? `die praxisnahe Ausrichtung und die vielfältigen Aufgaben bei ${companyName}`
      : "die praxisnahe Ausrichtung und die vielfältigen Aufgaben in Ihrem Betrieb");

  for (let i = 0; i < bodyTemplates.length; i++) {
    let para = bodyTemplates[i];

    // Adapt template's original profession to this company's target role.
    if (template.profession && template.profession.toLowerCase() !== "auszubildender" && template.profession.toLowerCase() !== "fachkraft") {
      para = replaceCaseInsensitive(para, template.profession, targetRole);
    }

    // Substitute verified start date & grounded company/ad references in-place.
    para = para.replace(/\{\{earliest_start_date\}\}/g, startDate);
    if (para.includes("{{company_reference}}")) {
      para = para.replace(/\{\{company_reference\}\}/g, companyReferenceText);
    }
    if (para.includes("{{company_reputation}}")) {
      para = para.replace(/\{\{company_reputation\}\}/g, companyReputationText);
      if (companyName && para.includes(companyName)) insertedCompany = true;
    }

    // Handle source/portal placeholders without inventing a portal name.
    if (/\{\{application_source\}\}|Agentur für Arbeit/i.test(para)) {
      para = companyName
        ? `die ausgeschriebene ${template.context === "ausbildung" ? "Ausbildung" : "Position"} als ${targetRole} bei ${companyName} verbindet genau die fachlichen Aufgaben, in denen ich meine Stärken gezielt einbringen möchte.`
        : `die ausgeschriebene ${template.context === "ausbildung" ? "Ausbildung" : "Position"} als ${targetRole} verbindet genau die fachlichen Aufgaben, in denen ich meine Stärken gezielt einbringen möchte.`;
      insertedCompany = true;
    } else if (i === 0 && companyName && !para.includes(companyName)) {
      const replaced = para.replace(/in Ihrem (Betrieb|Unternehmen|Haus)/i, `bei ${companyName}`);
      if (replaced !== para) {
        para = replaced;
      } else {
        para = `${para} Die ausgeschriebene ${template.context === "ausbildung" ? "Ausbildung" : "Position"} als ${targetRole} bei ${companyName} entspricht genau meinem Ziel.`;
      }
      insertedCompany = true;
    }

    // Education/school placeholder paragraph → verified profile education (+ experience if combined) or omit.
    if (/\{\{(school_name|class_year|graduation_year|school_degree|age|city)\}\}/.test(para)) {
      const hasInternToken = /\{\{internship_company\}\}/.test(para);
      if (eduPara && !insertedEdu) {
        outParas.push(eduPara);
        insertedEdu = true;
      }
      if (hasInternToken && expPara && !insertedExp) {
        outParas.push(expPara);
        insertedExp = true;
      }
      continue;
    }

    // Internship / experience placeholder paragraph → verified experience or omit.
    if (/\{\{(internship_company|previous_occupation|relevant_experience)\}\}/.test(para)) {
      if (expPara && !insertedExp) {
        outParas.push(expPara);
        insertedExp = true;
      }
      continue;
    }

    // Strip any leftover placeholders defensively.
    if (/\{\{[^}]+\}\}|\[[^\]]+\]/.test(para)) {
      para = para
        .replace(/\{\{[^}]+\}\}/g, "")
        .replace(/\[[^\]]+\]/g, "")
        .replace(/\s{2,}/g, " ")
        .trim();
      if (para.length < 25) continue;
    }

    outParas.push(para);
  }

  // Ensure verified profile education / experience / matched fit appear in the letter.
  const insertAt = Math.min(2, outParas.length);
  const extras: string[] = [];
  if (eduPara && !insertedEdu) extras.push(eduPara);
  if (expPara && !insertedExp) extras.push(expPara);
  const fitBlock = [fitSentence, langSentence].filter(Boolean).join(" ");
  if (fitBlock) extras.push(fitBlock);
  if (input.applyingFromAbroad) {
    const germanEntry = (profile.languages ?? []).find((l) =>
      /^(deutsch|german|allemand)$/i.test((l.language ?? "").trim()),
    );
    const deLevel = (germanEntry?.level ?? "").trim();
    extras.push(
      deLevel
        ? `Auf meinen Umzug nach Deutschland bereite ich mich gezielt vor; meine Deutschkenntnisse (${deLevel}) sowie meine volle örtliche Flexibilität bilden dafür eine verlässliche Grundlage.`
        : "Auf einen Umzug nach Deutschland bin ich vollständig vorbereitet und bringe volle örtliche Flexibilität sowie eine langfristige Perspektive für Ihr Unternehmen mit.",
    );
  }
  if (!insertedCompany && companyName) {
    extras.push(
      `Die ausgeschriebene ${template.context === "ausbildung" ? "Ausbildung" : "Position"} als ${targetRole} bei ${companyName} überzeugt mich besonders, da ich meine Stärken gezielt in Ihrem Team einbringen möchte.`,
    );
  }
  if (extras.length > 0) {
    // Insert right before the closing-availability paragraph so structure stays natural.
    const pos = outParas.length >= 3 ? outParas.length - 1 : insertAt;
    outParas.splice(pos, 0, ...extras);
  }

  outParas.push(templateClosing);
  outParas.push(candidateName.trim() || "[Ihr Name]");

  return polishGermanCoverLetter(outParas.join("\n\n"), {
    applicationMode: template.context === "erfahrung" ? "arbeit" : "ausbildung",
    candidateName,
    contactPerson: extract.contactPerson,
  });
}

const SALUTATION_LINE_RE =
  /^(?:sehr\s+geehrte(?:r|\/r)?\s+[^.!?\n]{2,90}|guten\s+tag(?:\s+[^.!?\n]{2,80})?|hallo\s+[^.!?\n]{2,80})[,!]?$/i;
const BETREFF_LINE_RE = /^(?:betreff|bewerbung(?:\s+um|\s+als))\s*[:\-–]?\s+.+$/i;
const CLOSING_LINE_RE =
  /^(?:mit\s+freundlichen\s+grüßen|freundliche\s+grüße|viele\s+grüße|herzliche\s+grüße|hochachtungsvoll)[,.!]?$/i;

/**
 * Deterministic German HR Quality Polish Guard applied to BOTH AI-generated
 * and fallback cover letters — AND re-applied defensively at PDF render time
 * so even already-saved letters render cleanly:
 *  0. Strips ANY stray letterhead / sender / recipient / email / phone / date /
 *     Betreff block output BEFORE the salutation (the PDF folio renderer draws
 *     the DIN-5008 letterhead separately — duplicating it inside the body
 *     breaks layout and pushes the signature onto page 2).
 *  1. Enforces the personalized German DIN-5008 salutation ("Sehr geehrter Herr
 *     Lobinger," / "Sehr geehrte Frau Müller,") whenever `contactPerson` is
 *     documented — never leaving "Sehr geehrte Damen und Herren," when a real
 *     contact person is known.
 *  2. Strips outdated German clichés ("hiermit bewerbe ich mich") and weak
 *     Konjunktiv closings ("Ich würde mich freuen" → active "Ich freue mich").
 *  3. Cleans stray job-board artifacts ("(m/w/d)", "***", leftover {{tokens}}).
 *  4. Removes any accidental on-site trial-day ("Probearbeitstag") mentions.
 *  5. Enforces strict mode isolation so an `arbeit` (Job) letter never
 *     accidentally asks for an `Ausbildungsplatz` / `Ausbildungsbeginn`.
 *  6. Normalizes paragraph spacing (salutation, body, closing, signature) for a
 *     clean, 1-page DIN-5008 layout.
 */
export function polishGermanCoverLetter(
  rawText: string,
  opts?: {
    applicationMode?: "ausbildung" | "arbeit";
    candidateName?: string;
    contactPerson?: string | null;
  },
): string {
  let text = (rawText ?? "").replace(/\r\n/g, "\n").trim();
  if (!text) return text;

  // 0a. Strip any stray letterhead / address / email / phone / date / Betreff
  //     lines that the model occasionally outputs BEFORE the salutation.
  const allLines = text.split("\n");
  const maxHeaderScan = Math.min(allLines.length, 22);
  let salutationLineIdx = -1;
  for (let i = 0; i < maxHeaderScan; i++) {
    const trimmed = allLines[i].trim();
    if (trimmed && SALUTATION_LINE_RE.test(trimmed)) {
      salutationLineIdx = i;
      break;
    }
  }
  if (salutationLineIdx > 0) {
    text = allLines.slice(salutationLineIdx).join("\n").trim();
  }

  // 1. Clean stray template tokens & noisy job-board decorators in body prose.
  text = text
    .replace(/\{\{[^}]+\}\}/g, "")
    .replace(/\*+/g, "")
    .replace(
      /\s*[\(\[](?:m\s*\/\s*w\s*\/\s*d(?:\s*\/\s*x)?|w\s*\/\s*m\s*\/\s*d(?:\s*\/\s*x)?|d\s*\/\s*m\s*\/\s*w|m\s*\/\s*w\s*\/\s*div\.?|m\s*\/\s*f\s*\/\s*d|all genders)[\)\]]/gi,
      "",
    );

  // 2. Replace outdated German HR clichés and weak Konjunktiv with confident active German.
  text = text
    .replace(/\bHiermit bewerbe ich mich\b/g, "Ich bewerbe mich")
    .replace(/\bhiermit bewerbe ich mich\b/g, "ich bewerbe mich")
    .replace(/\bIch würde mich sehr freuen\b/g, "Ich freue mich sehr")
    .replace(/\bIch würde mich freuen\b/g, "Ich freue mich")
    .replace(/\bwürde ich mich sehr freuen\b/g, "freue ich mich sehr")
    .replace(/\bwürde ich mich freuen\b/g, "freue ich mich");

  // 3. Remove any accidental Probearbeitstag / Probetag clauses.
  text = text.replace(
    /[^.!?\n]*\b(?:probearbeitstag|probearbeit|probetag|hospitation)\b[^.!?\n]*[.!?]?/gi,
    "",
  );

  // 4. Mode isolation: in regular job ("arbeit") mode, replace accidental Ausbildung terms.
  if (opts?.applicationMode === "arbeit") {
    text = text
      .replace(/\beinen Ausbildungsplatz\b/g, "eine Position")
      .replace(/\bein Ausbildungsplatz\b/g, "eine Position")
      .replace(/\bAusbildungsplatz\b/g, "Position")
      .replace(/\bAusbildungsstelle\b/g, "Stelle")
      .replace(/\bAusbildungsbetrieb\b/g, "Unternehmen")
      .replace(/\bAusbildungsbeginn\b/g, "Einstieg")
      .replace(/\bAusbildungsstart\b/g, "Einstieg")
      .replace(/\bAuszubildender\b/g, "Mitarbeiter")
      .replace(/\bAuszubildende\b/g, "Mitarbeiterin")
      .replace(/\bdie Ausbildung\b/g, "die Tätigkeit")
      .replace(/\beine Ausbildung\b/g, "eine Anstellung")
      .replace(/\bmeiner Ausbildung\b/g, "meiner Tätigkeit");
  }

  // 5. Split into clean DIN-5008 paragraphs & ensure salutation / closing /
  //    signature are never glued to body prose with a single newline.
  const rawParagraphs = text
    .split(/\n{2,}/)
    .map((p) =>
      p
        .split("\n")
        .map((line) => line.replace(/[ \t]{2,}/g, " ").replace(/\s+([,.;:!?])/g, "$1").trim())
        .filter(Boolean),
    )
    .filter((lines) => lines.length > 0);

  const paragraphs: string[] = [];
  for (let pIdx = 0; pIdx < rawParagraphs.length; pIdx++) {
    const lines = rawParagraphs[pIdx];
    // Separate salutation if glued to the first body paragraph with a single \n
    if (pIdx === 0 && lines.length > 1 && SALUTATION_LINE_RE.test(lines[0])) {
      paragraphs.push(lines[0]);
      const rest = lines.slice(1).join(" ").trim();
      if (rest) paragraphs.push(rest);
      continue;
    }
    // Separate closing ("Mit freundlichen Grüßen") + signature if glued with a single \n
    if (lines.length === 2 && CLOSING_LINE_RE.test(lines[0])) {
      paragraphs.push(lines[0].replace(/,$/, ""));
      paragraphs.push(lines[1]);
      continue;
    }
    // Drop any stray standalone "Betreff: ..." line accidentally emitted in the body
    if (pIdx <= 1 && lines.length === 1 && BETREFF_LINE_RE.test(lines[0]) && lines[0].length < 110) {
      continue;
    }
    paragraphs.push(lines.join("\n"));
  }

  // 6. Enforce personalized DIN-5008 salutation when contactPerson is known
  //    (replaces generic "Sehr geehrte Damen und Herren," or awkward first+last
  //    form "Sehr geehrter Herr Axel Lobinger," with "Sehr geehrter Herr Lobinger,").
  if (paragraphs.length > 0 && opts?.contactPerson) {
    const expectedSalutation = buildGermanSalutation(opts.contactPerson);
    if (expectedSalutation !== "Sehr geehrte Damen und Herren,") {
      if (SALUTATION_LINE_RE.test(paragraphs[0])) {
        paragraphs[0] = expectedSalutation;
      } else if (paragraphs.length >= 2) {
        paragraphs.unshift(expectedSalutation);
      }
    }
  } else if (paragraphs.length > 0 && SALUTATION_LINE_RE.test(paragraphs[0]) && !/[,!]$/.test(paragraphs[0])) {
    paragraphs[0] = `${paragraphs[0]},`;
  }

  return paragraphs.join("\n\n").trim();
}
