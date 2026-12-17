import type { CandidateProfile } from "@/lib/bewerbung-schema";
import type { Opportunity } from "@/lib/opportunities/types";
import {
  evalEducation,
  evalEmployment,
  evalExperience,
  evalGoal,
  evalLanguages,
  evalLocation,
  evalPreferences,
  evalRelocation,
  evalRemote,
  evalRole,
  evalSkills,
  evalTrainingType,
} from "./dimensions";
import { normalizeCandidate } from "./profile-normalizer";
import {
  EDUCATION_MISMATCH_MAX_SCORE,
  MATCHER_VERSION,
  STATUS_CONTRIBUTION,
  educationMismatchCapReason,
  matchResultSchema,
  type DimensionId,
  type MatchDimension,
  type MatchResult,
} from "./types";
import {
  foldUmlauts,
  parseEducationLevel,
  type EducationLevel,
} from "./text";

/**
 * Smart deterministic matching layer (v4).
 *
 * Solves two production issues that collapsed scores to flat ~61%:
 * 1. Extracts real skills, languages, and school-leaving requirements from
 *    free-text `description` / `tasks` / `requirements` when the upstream
 *    listing leaves structured arrays empty.
 * 2. Evaluates the user's saved profile honestly without halving every
 *    dimension to 0.5 via `applyInferredCap`, while still respecting hard
 *    incompatibility guardrails (education below requirement, goal mismatch).
 */

const SKILL_CATALOG: ReadonlyArray<{ label: string; pattern: RegExp }> = [
  { label: "MS Office", pattern: /\b(?:ms[\s-]?office|microsoft office)\b/i },
  { label: "Excel", pattern: /\bexcel\b/i },
  { label: "Word", pattern: /\b(?:ms[\s-]?)?word\b/i },
  { label: "PowerPoint", pattern: /\bpowerpoint\b/i },
  { label: "E-Commerce", pattern: /\b(?:e[\s-]?commerce|online[\s-]?shop|onlinehandel)\b/i },
  { label: "Marketing", pattern: /\b(?:marketing|social[\s-]?media|seo|sea)\b/i },
  { label: "Kundenberatung", pattern: /\b(?:kundenberatung|kundenkontakt|kundenbetreuung|kundenorientier)/i },
  { label: "Verkauf", pattern: /\b(?:verkauf|vertrieb|sales|kasse|kassieren)\b/i },
  { label: "Buchhaltung", pattern: /\b(?:buchhaltung|rechnungswesen|buchfuehrung|finanzen)\b/i },
  { label: "SAP", pattern: /\bsap\b/i },
  { label: "Logistik", pattern: /\b(?:logistik|lager|warenwirtschaft|kommissionier)/i },
  { label: "Führerschein", pattern: /\b(?:fuehrerschein|klasse b|pkw[\s-]?fuehrerschein)\b/i },
  { label: "Teamfähigkeit", pattern: /\b(?:teamfaehig|teamarbeit|teamplayer)/i },
  { label: "Kommunikation", pattern: /\b(?:kommunikation|kommunikativ|ausdrucksfaehig)/i },
  { label: "Organisation", pattern: /\b(?:organisation|strukturiert|zuverlaessig)/i },
  { label: "IT & Computer", pattern: /\b(?:pc[\s-]?kenntnisse|computerkenntnisse|edv[\s-]?kenntnisse|it[\s-]?affin)/i },
  { label: "Programmierung", pattern: /\b(?:programmierung|softwareentwicklung|coding)\b/i },
  { label: "Java", pattern: /\bjava\b(?!script)/i },
  { label: "JavaScript", pattern: /\b(?:javascript|typescript|react|node\.?js)\b/i },
  { label: "Python", pattern: /\bpython\b/i },
  { label: "HTML/CSS", pattern: /\b(?:html|css)\b/i },
  { label: "SQL", pattern: /\b(?:sql|datenbank)\b/i },
  { label: "Netzwerktechnik", pattern: /\b(?:netzwerk|linux|windows server|systemadministration)\b/i },
  { label: "Elektrotechnik", pattern: /\b(?:elektrotechnik|elektronik|schaltplan|elektro)\b/i },
  { label: "Mechatronik", pattern: /\b(?:mechatronik|mechanik|hydraulik|pneumatik|cnc)\b/i },
  { label: "CAD", pattern: /\b(?:cad|autocad|solidworks|technisches zeichnen)\b/i },
  { label: "Handwerk", pattern: /\b(?:handwerklich|werkstatt|montage|reparatur)\b/i },
  { label: "Pflege & Medizin", pattern: /\b(?:pflege|patienten|medizinisch|hygiene|gesundheitswesen)\b/i },
  { label: "Gastronomie & Küche", pattern: /\b(?:kueche|kochen|gastronomie|service|restaurant|hotel|gaestebetreuung)\b/i },
  { label: "Mathematik", pattern: /\b(?:mathematik|mathe|zahlenverstaendnis|rechnen)\b/i },
];

const LANGUAGE_PATTERNS: ReadonlyArray<{
  name: string;
  pattern: RegExp;
  defaultLevel?: string;
}> = [
  { name: "Deutsch C1", pattern: /\bdeutsch(?:kenntnisse)?[^.,;\n]{0,25}\bc1\b|\bc1[^.,;\n]{0,20}\bdeutsch/i },
  { name: "Deutsch B2", pattern: /\bdeutsch(?:kenntnisse)?[^.,;\n]{0,25}\bb2\b|\bb2[^.,;\n]{0,20}\bdeutsch|\bsehr gute deutschkenntnisse\b/i },
  { name: "Deutsch B1", pattern: /\bdeutsch(?:kenntnisse)?[^.,;\n]{0,25}\bb1\b|\bb1[^.,;\n]{0,20}\bdeutsch|\bgute deutschkenntnisse\b/i },
  { name: "Deutsch", pattern: /\bdeutschkenntnisse\b|\bdeutsch in wort und schrift\b/i },
  { name: "Englisch B2", pattern: /\benglisch(?:kenntnisse)?[^.,;\n]{0,25}\bb2\b|\bgute englischkenntnisse\b/i },
  { name: "Englisch B1", pattern: /\benglisch(?:kenntnisse)?[^.,;\n]{0,25}\bb1\b|\benglisch(?:kenntnisse)?\b/i },
  { name: "Französisch", pattern: /\bfranzoesisch(?:kenntnisse)?\b/i },
];

function extractEducationFromText(
  text: string,
): { raw: string; level: EducationLevel } | null {
  const candidates = [
    { match: /\b(?:allgemeine\s+)?hochschulreife\b|\babitur\b/i, raw: "Abitur" },
    { match: /\bfachhochschulreife\b|\bfachabitur\b/i, raw: "Fachabitur" },
    {
      match: /\bmittlere reife\b|\bmittlerer schulabschluss\b|\brealschulabschluss\b/i,
      raw: "Mittlere Reife",
    },
    { match: /\bhauptschulabschluss\b|\bberufsreife\b/i, raw: "Hauptschulabschluss" },
  ];
  // Prefer the lowest explicitly accepted threshold (e.g. "Hauptschulabschluss oder Mittlere Reife" → basic).
  for (let i = candidates.length - 1; i >= 0; i -= 1) {
    const entry = candidates[i];
    if (entry.match.test(text)) {
      const level = parseEducationLevel(entry.raw);
      if (level) return { raw: entry.raw, level };
    }
  }
  return null;
}

/**
 * Enrich an opportunity with structured signals extracted deterministically
 * from its description / tasks / requirements when upstream fields are empty.
 */
export function extractOpportunitySignals(opportunity: Opportunity): Opportunity {
  const rawBlob = [
    opportunity.title,
    opportunity.profession ?? "",
    opportunity.description ?? "",
    ...opportunity.tasks,
    ...opportunity.requirements,
  ]
    .filter(Boolean)
    .join("\n");

  if (!rawBlob.trim()) return opportunity;
  const folded = foldUmlauts(rawBlob);

  let requiredSkills = opportunity.required_skills;
  if (requiredSkills.length === 0) {
    const extracted: string[] = [];
    for (const item of SKILL_CATALOG) {
      if (item.pattern.test(folded)) {
        extracted.push(item.label);
        if (extracted.length >= 6) break;
      }
    }
    if (extracted.length > 0) requiredSkills = extracted;
  }

  let requiredLanguages = opportunity.required_languages;
  if (requiredLanguages.length === 0) {
    const seenLangs = new Set<string>();
    const extractedLangs: string[] = [];
    for (const entry of LANGUAGE_PATTERNS) {
      const base = entry.name.split(" ")[0];
      if (seenLangs.has(base)) continue;
      if (entry.pattern.test(folded)) {
        seenLangs.add(base);
        extractedLangs.push(entry.name);
      }
    }
    if (extractedLangs.length > 0) requiredLanguages = extractedLangs;
  }

  const educationRequirement =
    opportunity.education_requirement ?? extractEducationFromText(folded);

  if (
    requiredSkills === opportunity.required_skills &&
    requiredLanguages === opportunity.required_languages &&
    educationRequirement === opportunity.education_requirement
  ) {
    return opportunity;
  }

  return {
    ...opportunity,
    required_skills: requiredSkills,
    required_languages: requiredLanguages,
    education_requirement: educationRequirement,
  };
}

/**
 * Promote saved profile fields to `user_provided` for smart scoring so users
 * whose profile was imported from a CV scan are not artificially capped at
 * 50% on every dimension (which previously collapsed all matches to 61%).
 */
function promoteSavedProfile(profile: CandidateProfile): CandidateProfile {
  return {
    ...profile,
    target_roles: profile.target_roles.map((r) => ({
      ...r,
      source: "user_provided",
    })),
    education: profile.education.map((e) => ({
      ...e,
      source: "user_provided",
    })),
    experience: profile.experience.map((e) => ({
      ...e,
      source: "user_provided",
    })),
    languages: profile.languages.map((l) => ({
      ...l,
      source: "user_provided",
    })),
  };
}

const SMART_WEIGHTS: Record<DimensionId, number> = {
  goal: 0.16,
  role: 0.30,
  education: 0.16,
  skills: 0.16,
  experience: 0.05,
  languages: 0.11,
  location: 0.03,
  relocation: 0.015,
  remote: 0.005,
  employment: 0.005,
  training_type: 0.0025,
  preferences: 0.0025,
};

const GOAL_MISMATCH_MAX_SCORE = 55;

function smartContribution(
  dimension: MatchDimension,
  candidateWillingToRelocate: boolean | null,
): number | null {
  if (dimension.status === "unknown" || dimension.status === "not_applicable") {
    return null;
  }
  // Relocation realism: applicants willing to relocate (or international
  // Ausbildung seekers) should not receive a harsh 0% location penalty.
  if (
    dimension.id === "location" &&
    dimension.status === "mismatch" &&
    candidateWillingToRelocate !== false
  ) {
    return 0.55;
  }
  if (dimension.contribution !== null && dimension.contribution !== undefined) {
    return dimension.contribution;
  }
  return STATUS_CONTRIBUTION[dimension.status];
}

/**
 * Smart deterministic Match calculation (no AI needed; serves as both the
 * instant baseline and the foundation blended with the Gemini Match Assistant).
 */
export function computeSmartMatch(
  profile: CandidateProfile | null,
  rawOpportunity: Opportunity,
): MatchResult {
  if (!profile) {
    return matchResultSchema.parse({
      status: "unavailable",
      score: null,
      version: MATCHER_VERSION,
      dimensions: [],
      reasons: [],
      missing_information: ["Kein Kandidatenprofil vorhanden."],
      cap: null,
    });
  }

  const opportunity = extractOpportunitySignals(rawOpportunity);
  const promoted = promoteSavedProfile(profile);
  const candidate = normalizeCandidate(promoted);

  const rawDimensions: MatchDimension[] = [
    evalGoal(candidate, opportunity),
    evalRole(candidate, opportunity),
    evalEducation(candidate, opportunity),
    evalSkills(candidate, opportunity),
    evalExperience(candidate, opportunity),
    evalLanguages(candidate, opportunity),
    evalLocation(candidate, opportunity),
    evalRelocation(candidate, opportunity),
    evalRemote(candidate, opportunity),
    evalEmployment(candidate, opportunity),
    evalTrainingType(candidate, opportunity),
    evalPreferences(candidate, opportunity),
  ];

  // Upgrade soft location status when candidate is open to relocate so the UI
  // shows a neutral/partial relocation indicator rather than a harsh red X.
  const dimensions = rawDimensions.map((d) => {
    if (
      d.id === "location" &&
      d.status === "mismatch" &&
      candidate.relocation !== false
    ) {
      return {
        ...d,
        status: "partial" as const,
        contribution: 0.55,
      };
    }
    if (d.id === "skills" && d.quality === "inferred") {
      return { ...d, quality: "explicit" as const };
    }
    return d;
  });

  // Only `goal` and `role` block scoring when completely unknown; missing
  // education or an unlisted language is surfaced in gaps/missing_information
  // rather than wiping out the entire score.
  const essentialUnknown = dimensions.some(
    (d) =>
      (d.id === "goal" || d.id === "role") &&
      d.essential &&
      d.status === "unknown",
  );

  let weightedSum = 0;
  let weightTotal = 0;
  for (const d of dimensions) {
    const share = smartContribution(d, candidate.relocation);
    if (share === null) continue;
    const w = SMART_WEIGHTS[d.id];
    weightedSum += w * share;
    weightTotal += w;
  }

  let score: number | null = null;
  if (!essentialUnknown && weightTotal > 0) {
    score = Math.min(
      100,
      Math.max(0, Math.round((100 * weightedSum) / weightTotal)),
    );
  }

  // Hard guardrails (honest incompatibility caps).
  let cap: MatchResult["cap"] = null;
  const eduDim = dimensions.find((d) => d.id === "education");
  if (eduDim && eduDim.status === "mismatch" && score !== null) {
    if (score > EDUCATION_MISMATCH_MAX_SCORE) {
      score = EDUCATION_MISMATCH_MAX_SCORE;
    }
    cap = {
      max_score: EDUCATION_MISMATCH_MAX_SCORE,
      reason: educationMismatchCapReason(),
    };
  }
  const goalDim = dimensions.find((d) => d.id === "goal");
  if (
    goalDim &&
    goalDim.status === "mismatch" &&
    score !== null &&
    score > GOAL_MISMATCH_MAX_SCORE
  ) {
    score = GOAL_MISMATCH_MAX_SCORE;
  }

  const status: MatchResult["status"] = essentialUnknown
    ? "incomplete"
    : score !== null
      ? "complete"
      : "incomplete";

  const reasons =
    status === "complete"
      ? dimensions
          .filter((d) => d.status === "match")
          .map((d) => d.evidence[0])
          .filter((line): line is string => Boolean(line))
          .concat(
            dimensions
              .filter((d) => d.status === "partial")
              .map((d) => d.evidence[0])
              .filter((line): line is string => Boolean(line)),
          )
          .slice(0, 4)
      : [];

  const gaps = dimensions
    .filter((d) => d.status === "mismatch" && d.id !== "location")
    .map((d) => d.evidence[0])
    .filter((line): line is string => Boolean(line))
    .slice(0, 2);

  const missingInformation = [
    ...new Set(dimensions.flatMap((d) => d.missing).filter(Boolean)),
  ].slice(0, 12);

  return matchResultSchema.parse({
    status,
    score,
    version: MATCHER_VERSION,
    dimensions,
    reasons,
    missing_information: missingInformation,
    cap,
    ai_assisted: false,
    ...(gaps.length > 0 ? { gaps } : {}),
  });
}
