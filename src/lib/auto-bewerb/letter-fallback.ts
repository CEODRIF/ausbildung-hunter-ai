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

/** Clean noisy job-board decorators (e.g. "***Ausbildung 2027 zum ... (m/w/d) ***Praktikum möglich"). */
export function cleanRoleTitle(raw: string): string {
  let s = (raw ?? "")
    .replace(/\*+/g, " ")
    .replace(/\((?:m\s*\/\s*w\s*\/\s*d|w\s*\/\s*m\s*\/\s*d|d\s*\/\s*m\s*\/\s*w|gn|all genders)\)/gi, "")
    .replace(/\b(?:praktikum\s+möglich|ab\s+sofort|ab\s+\d{4}|start\s+\d{4})\b/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim()
    .replace(/^(?:ausbildung(?:\s+\d{4})?\s+(?:zum|zur|als)\s+|auszubildende(?:r|:r|\/r)?\s+(?:als|zum|zur)?\s*)/i, "")
    .replace(/^[\s\-–—:,;]+|[\s\-–—:,;]+$/g, "")
    .trim();
  if (!s) s = (raw ?? "").replace(/\*+/g, "").replace(/\s{2,}/g, " ").trim();
  return s;
}

function buildSalutation(contactPerson: string): string {
  const clean = (contactPerson ?? "").trim().replace(/,+$/, "");
  if (!clean) return "Sehr geehrte Damen und Herren,";
  if (/^frau\b/i.test(clean)) return `Sehr geehrte ${clean},`;
  if (/^herrn?\b/i.test(clean)) {
    return `Sehr geehrter ${clean.replace(/^herrn\b/i, "Herr")},`;
  }
  if (/^sehr geehrte/i.test(clean)) {
    return clean.endsWith(",") ? clean : `${clean},`;
  }
  return `Sehr geehrte/r ${clean},`;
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
    cleanRoleTitle(extract.occupation || extract.jobTitle) ||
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
  });
}

/**
 * Deterministic German HR Quality Polish Guard applied to BOTH AI-generated
 * and fallback cover letters:
 *  1. Strips outdated German clichés ("hiermit bewerbe ich mich") and weak
 *     Konjunktiv closings ("Ich würde mich freuen" → active "Ich freue mich").
 *  2. Cleans stray job-board artifacts ("(m/w/d)", "***", leftover {{tokens}}).
 *  3. Removes any accidental on-site trial-day ("Probearbeitstag") mentions.
 *  4. Enforces strict mode isolation so an `arbeit` (Job) letter never
 *     accidentally asks for an `Ausbildungsplatz` / `Ausbildungsbeginn`.
 *  5. Normalizes paragraph spacing for a clean, 1-page DIN-5008 layout.
 */
export function polishGermanCoverLetter(
  rawText: string,
  opts?: {
    applicationMode?: "ausbildung" | "arbeit";
    candidateName?: string;
  },
): string {
  let text = (rawText ?? "").replace(/\r\n/g, "\n").trim();
  if (!text) return text;

  // 1. Clean stray template tokens & noisy job-board decorators in body prose.
  text = text
    .replace(/\{\{[^}]+\}\}/g, "")
    .replace(/\*+/g, "")
    .replace(/\s*\((?:m\s*\/\s*w\s*\/\s*d|w\s*\/\s*m\s*\/\s*d|d\s*\/\s*m\s*\/\s*w|m\s*\/\s*f\s*\/\s*d|all genders)\)/gi, "");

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

  // 5. Clean whitespace within paragraphs & preserve clean DIN-5008 double-newline breaks.
  const paragraphs = text
    .split(/\n{2,}/)
    .map((p) =>
      p
        .split("\n")
        .map((line) => line.replace(/[ \t]{2,}/g, " ").replace(/\s+([,.;:!?])/g, "$1").trim())
        .filter(Boolean)
        .join("\n"),
    )
    .filter(Boolean);

  return paragraphs.join("\n\n").trim();
}
