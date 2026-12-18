import "server-only";

import {
  ARBEITSAGENTUR_PROVIDER,
  hasRealContactEmail,
} from "@/lib/opportunities/providers/arbeitsagentur";
import type { Opportunity } from "@/lib/opportunities/types";

/**
 * Direct-email yield boosters for Bundesagentur für Arbeit searches:
 *
 *  1. `prioritizeDirectEmailCandidates`: stably orders candidates BEFORE
 *     fetching BA detail records so the bounded worker pool hits listings with
 *     the highest empirical direct-email rate first:
 *       - Tier 3: already carries a verified direct email (0 ms cost)
 *       - Tier 2: direct BA employer posting (`10000-`/`10001-`, no external
 *                 portal redirect) — empirically 67%–90% email rate
 *       - Tier 1: other BA listing without external portal redirect
 *       - Tier 0: BA listing with `aggregator_url` (`externeURL` redirect to
 *                 external ATS/portal form) — empirically ~0% email rate
 *
 *  2. `expandGermanJobSynonyms`: maps a specialty keyword (German, English, or
 *     common shorthand) to up to 2 complementary high-yield German BA search
 *     terms so email scans uncover direct employer ads published under sibling
 *     official German job titles (e.g. `Pflege` → `Altenpflege`, `Pflegefachmann`).
 */

const DIRECT_BA_REF_PREFIX_RE = /^(?:10000|10001)-/;

export function directEmailPriorityTier(item: Opportunity): number {
  if (hasRealContactEmail(item)) return 3;
  if (item.provider !== ARBEITSAGENTUR_PROVIDER) return 1;
  if (item.aggregator_url) return 0;
  if (DIRECT_BA_REF_PREFIX_RE.test(item.external_id)) return 2;
  return 1;
}

/**
 * Stably reorder candidates by expected direct-email probability (highest
 * first). Never drops items; equal-tier items keep their exact original order.
 */
export function prioritizeDirectEmailCandidates(
  items: readonly Opportunity[],
): Opportunity[] {
  if (items.length <= 1) return [...items];
  return items
    .map((item, idx) => ({ item, idx, tier: directEmailPriorityTier(item) }))
    .sort((a, b) => (b.tier !== a.tier ? b.tier - a.tier : a.idx - b.idx))
    .map((entry) => entry.item);
}

interface SynonymFamily {
  triggers: RegExp;
  ausbildung: readonly string[];
  arbeit: readonly string[];
}

const GERMAN_SYNONYM_FAMILIES: readonly SynonymFamily[] = [
  {
    triggers:
      /\b(pflege|pflegefach\w*|altenpflege\w*|krankenpflege\w*|pflegehelfer\w*|gesundheits[-\s]*und\s*krankenpflege|nurs\w*|caregiver)\b/i,
    ausbildung: ["Altenpflege", "Pflegefachmann", "Krankenpflege", "Pflegehelfer"],
    arbeit: ["Altenpfleger", "Pflegefachkraft", "Pflegehelfer", "Krankenpfleger"],
  },
  {
    triggers:
      /\b(mfa|medizinische\s*fachangestellt\w*|arzthelfer\w*|zfa|zahnmedizin\w*|apotheke\w*|pta|pka|physiotherap\w*|medizin)\b/i,
    ausbildung: [
      "Medizinische Fachangestellte",
      "Zahnmedizinische Fachangestellte",
      "Pharmazeutisch",
    ],
    arbeit: [
      "Medizinische Fachangestellte",
      "Zahnmedizinische Fachangestellte",
      "Arzthelfer",
    ],
  },
  {
    triggers:
      /\b(koch|k[oö]chin|k[uü]che\w*|gastronomie|restaurantfach\w*|systemgastronomie|servicekraft|kellner\w*|chef|cook\w*)\b/i,
    ausbildung: ["Koch", "Restaurantfachmann", "Systemgastronomie", "Gastronomie"],
    arbeit: ["Koch", "Küchenhilfe", "Gastronomie", "Servicekraft"],
  },
  {
    triggers: /\b(b[aä]cker\w*|konditor\w*|b[aä]ckerei|metzger\w*|fleischer\w*|lebensmittel)\b/i,
    ausbildung: ["Bäcker", "Konditor", "Bäckereifachverkäufer"],
    arbeit: ["Bäcker", "Konditor", "Verkäufer Bäckerei"],
  },
  {
    triggers: /\b(hotel\w*|hotelfach\w*|hotellerie|rezeption\w*|empfang|hospitality)\b/i,
    ausbildung: ["Hotelfachmann", "Hotelkaufmann", "Restaurantfachmann"],
    arbeit: ["Hotelfachmann", "Rezeptionist", "Hotel"],
  },
  {
    triggers:
      /\b(it|informatik\w*|fachinformatik\w*|software\w*|entwickler\w*|developer|programmier\w*|systemintegration|anwendungsentwicklung|webentwickl\w*|devops|cloud)\b/i,
    ausbildung: [
      "Fachinformatiker",
      "Systemintegration",
      "Anwendungsentwicklung",
      "IT-Systemelektroniker",
    ],
    arbeit: ["Fachinformatiker", "Softwareentwickler", "IT-Administrator", "Systemadministrator"],
  },
  {
    triggers:
      /\b(elektrik\w*|elektronik\w*|elektrotechnik|elektroinstallateur\w*|energie[-\s]*und\s*geb[aä]udetechnik|electrician)\b/i,
    ausbildung: ["Elektroniker", "Elektroinstallateur", "Mechatroniker"],
    arbeit: ["Elektroniker", "Elektriker", "Elektroinstallateur"],
  },
  {
    triggers:
      /\b(mechatronik\w*|kfz|kraftfahrzeug\w*|industriemechanik\w*|zerspanung\w*|metallbau\w*|mechanik\w*|mechanic)\b/i,
    ausbildung: ["Industriemechaniker", "Kfz-Mechatroniker", "Metallbauer", "Mechatroniker"],
    arbeit: ["Mechatroniker", "Industriemechaniker", "Kfz-Mechatroniker"],
  },
  {
    triggers:
      /\b(anlagenmechanik\w*|shk|sanit[aä]r|heizung|klima\w*|k[aä]ltetechnik|klempner\w*|installateur)\b/i,
    ausbildung: ["Anlagenmechaniker", "Sanitär Heizung Klima", "Mechatroniker Kältetechnik"],
    arbeit: ["Anlagenmechaniker", "Heizungsbauer", "Installateur"],
  },
  {
    triggers:
      /\b(logistik\w*|lager\w*|fachlagerist\w*|spedition\w*|berufskraftfahrer\w*|kraftfahrer\w*|kommissionier\w*|logistics|warehouse|driver)\b/i,
    ausbildung: ["Lagerlogistik", "Fachlagerist", "Speditionskaufmann"],
    arbeit: ["Lagerlogistik", "Lagerhelfer", "Fachlagerist", "Kommissionierer"],
  },
  {
    triggers:
      /\b(verk[aä]ufer\w*|einzelhandel\w*|kassierer\w*|supermarkt|handel|gro[sß][-\s]*und\s*au[sß]enhandel|retail|sales)\b/i,
    ausbildung: ["Einzelhandel", "Verkäufer", "Groß- und Außenhandel"],
    arbeit: ["Verkäufer", "Einzelhandel", "Kassierer"],
  },
  {
    triggers:
      /\b(b[uü]ro\w*|b[uü]romanagement|industriekauf\w*|kaufmann|kauffrau|verwaltung\w*|sachbearbeiter\w*|office|admin)\b/i,
    ausbildung: ["Büromanagement", "Industriekaufmann", "Verwaltungsfachangestellte"],
    arbeit: ["Bürokaufmann", "Sachbearbeiter", "Büromanagement"],
  },
  {
    triggers:
      /\b(erzieher\w*|kita|kinderpflege\w*|sozialassist\w*|heilerziehung\w*|sozialp[aä]dagog\w*|p[aä]dagog\w*)\b/i,
    ausbildung: ["Erzieher", "Kinderpfleger", "Sozialassistent", "Heilerziehungspflege"],
    arbeit: ["Erzieher", "Kinderpfleger", "Sozialpädagoge"],
  },
  {
    triggers:
      /\b(bau\w*|maurer\w*|maler\w*|lackierer\w*|tischler\w*|schreiner\w*|zimmerer|dachdecker\w*|fliesenleger\w*|handwerk\w*|construction)\b/i,
    ausbildung: ["Maler Lackierer", "Tischler", "Maurer", "Dachdecker"],
    arbeit: ["Maler Lackierer", "Tischler", "Bauhelfer", "Maurer"],
  },
  {
    triggers: /\b(friseur\w*|kosmetik\w*|beauty|hair)\b/i,
    ausbildung: ["Friseur", "Kosmetiker"],
    arbeit: ["Friseur", "Kosmetiker"],
  },
  {
    triggers: /\b(sicherheit\w*|wachschutz|objektschutz|security)\b/i,
    ausbildung: ["Fachkraft für Schutz und Sicherheit", "Sicherheitskraft"],
    arbeit: ["Sicherheitsmitarbeiter", "Wachschutz", "Objektschutz"],
  },
  {
    triggers: /\b(reinigung\w*|geb[aä]udereiniger\w*|hauswirtschaft\w*|cleaning|housekeeping)\b/i,
    ausbildung: ["Gebäudereiniger", "Hauswirtschafter"],
    arbeit: ["Reinigungskraft", "Gebäudereiniger", "Housekeeping"],
  },
  {
    triggers: /\b(steuer\w*|bank\w*|versicherung\w*|buchhaltung\w*|finanz\w*|accounting)\b/i,
    ausbildung: ["Steuerfachangestellte", "Bankkaufmann", "Versicherungskaufmann"],
    arbeit: ["Steuerfachangestellte", "Buchhalter", "Finanzbuchhaltung"],
  },
  {
    triggers: /\b(marketing|mediengestalt\w*|e-?commerce|grafik|social\s*media|design)\b/i,
    ausbildung: ["Mediengestalter", "E-Commerce", "Marketingkommunikation"],
    arbeit: ["Online Marketing", "Mediengestalter", "E-Commerce"],
  },
  {
    triggers: /\b(immobilien\w*|hausverwaltung|real\s*estate)\b/i,
    ausbildung: ["Immobilienkaufmann", "Büromanagement"],
    arbeit: ["Immobilienkaufmann", "Hausverwaltung"],
  },
];

function normalizeForCompare(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ß/g, "ss")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * Return up to `maxSynonyms` (default 2) complementary German BA search terms
 * for a user keyword, never repeating the original keyword itself.
 */
export function expandGermanJobSynonyms(
  keyword: string,
  goal: "ausbildung" | "arbeit",
  maxSynonyms = 2,
): string[] {
  const trimmed = keyword.trim();
  if (!trimmed || maxSynonyms <= 0) return [];

  const normQuery = normalizeForCompare(trimmed);
  if (!normQuery) return [];

  const synonyms: string[] = [];
  const seen = new Set<string>([normQuery]);

  for (const family of GERMAN_SYNONYM_FAMILIES) {
    if (!family.triggers.test(trimmed)) continue;
    const pool = goal === "ausbildung" ? family.ausbildung : family.arbeit;
    for (const candidate of pool) {
      const normCand = normalizeForCompare(candidate);
      if (!normCand || seen.has(normCand)) continue;
      // Avoid redundant expansion when the candidate is already a substring of the exact query
      // (e.g. "Fachinformatiker Anwendungsentwicklung" already contains "Fachinformatiker" only if identical).
      if (normQuery === normCand) continue;
      seen.add(normCand);
      synonyms.push(candidate);
      if (synonyms.length >= maxSynonyms) return synonyms;
    }
  }

  return synonyms;
}
