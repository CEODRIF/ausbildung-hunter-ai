/**
 * Manual CV profile builder & mandatory completeness validator (Step 1).
 *
 * Pure, isomorphic (client + server + tests): no DOM, no React, no Supabase.
 * Every required section matches the standard German Ausbildung CV structure
 * (Personal/Contact, Profil/Summary, Berufserfahrung, Ausbildung & Studium,
 * Kenntnisse, Sprachen) so downstream CV generation (Step 4) and Cover Letters
 * (Step 5) always have complete, user-verified facts without AI CV parsing errors.
 */
import type { CandidateProfile } from "@/lib/bewerbung-schema";
import { isValidEmail } from "@/lib/auto-bewerb/schema";

export type ManualProfileMissingField =
  | "full_name"
  | "professional_title"
  | "gender"
  | "email"
  | "phone"
  | "location"
  | "nationality"
  | "date_of_birth"
  | "driving_license"
  | "summary"
  | "experience"
  | "education"
  | "skills"
  | "languages";

export interface ManualProfileValidation {
  valid: boolean;
  missing: ManualProfileMissingField[];
  completedSections: number;
  totalSections: number;
}

export function createEmptyManualProfile(): CandidateProfile {
  return {
    candidate: {
      full_name: null,
      gender: null,
      nationality: null,
      date_of_birth: null,
      driving_license: null,
      location: null,
      country: null,
      current_location: null,
      target_location: [],
      contact: {
        email: null,
        phone: null,
        linkedin: null,
      },
    },
    summary: null,
    goal: "ausbildung",
    education: [
      {
        school: null,
        university: null,
        degree: null,
        field_of_study: null,
        location: null,
        start_date: null,
        graduation_year: null,
        description: null,
        education_level: null,
        source: "user_provided",
      },
    ],
    training: [],
    experience: [
      {
        job_title: "",
        company: null,
        location: null,
        responsibilities: [],
        start_date: null,
        end_date: null,
        type: "employment",
        source: "user_provided",
      },
    ],
    skills: {
      technical: [],
      software_tools: [],
      marketing: [],
      it: [],
      soft: [],
    },
    languages: [
      {
        language: "",
        level: null,
        level_is_inferred: false,
        source: "user_provided",
      },
    ],
    preferences: {
      target: "ausbildung",
      preferred_job_titles: [],
      preferred_industries: [],
      preferred_locations: [],
      willing_to_relocate: null,
      remote_hybrid_preference: null,
    },
    target_roles: [],
    strengths: [],
    missing_information: [],
    potential_concerns: [],
    keywords: [],
  };
}

const hasText = (v: string | number | null | undefined): boolean =>
  v !== null && v !== undefined && String(v).trim().length > 0;

/**
 * Validate that every mandatory section of the candidate's manual CV profile
 * is filled before saving.
 */
export function validateManualProfile(profile: CandidateProfile): ManualProfileValidation {
  const missing: ManualProfileMissingField[] = [];
  const c = profile.candidate;

  // Section 1: Personal & contact
  if (!hasText(c?.full_name)) missing.push("full_name");
  if (!hasText(profile.target_roles?.[0]?.role)) missing.push("professional_title");
  if (c?.gender !== "male" && c?.gender !== "female") missing.push("gender");
  const email = (c?.contact?.email ?? "").trim();
  if (!email || !isValidEmail(email)) missing.push("email");
  if (!hasText(c?.contact?.phone)) missing.push("phone");
  if (!hasText(c?.current_location ?? c?.location)) missing.push("location");
  if (!hasText(c?.nationality)) missing.push("nationality");
  if (!hasText(c?.date_of_birth)) missing.push("date_of_birth");
  if (!hasText(c?.driving_license)) missing.push("driving_license");

  const personalDone = missing.length === 0;

  // Section 2: Profil / Summary
  const summaryDone = (profile.summary ?? "").trim().length >= 20;
  if (!summaryDone) missing.push("summary");

  // Section 3: Berufserfahrung / Experience
  const experienceDone = (profile.experience ?? []).some(
    (ex) =>
      hasText(ex.job_title) &&
      hasText(ex.company) &&
      hasText(ex.start_date) &&
      (ex.responsibilities ?? []).some((r) => hasText(r)),
  );
  if (!experienceDone) missing.push("experience");

  // Section 4: Ausbildung & Studium / Education
  const educationDone = (profile.education ?? []).some(
    (ed) =>
      hasText(ed.degree) &&
      hasText(ed.school ?? ed.university) &&
      hasText(ed.graduation_year ?? ed.start_date),
  );
  if (!educationDone) missing.push("education");

  // Section 5: Kenntnisse / Skills
  const allSkills = [
    ...(profile.skills?.technical ?? []),
    ...(profile.skills?.software_tools ?? []),
    ...(profile.skills?.it ?? []),
    ...(profile.skills?.soft ?? []),
    ...(profile.skills?.marketing ?? []),
  ].filter((s) => hasText(s));
  const skillsDone = allSkills.length > 0;
  if (!skillsDone) missing.push("skills");

  // Section 6: Sprachen / Languages
  const languagesDone = (profile.languages ?? []).some(
    (l) => hasText(l.language) && hasText(l.level),
  );
  if (!languagesDone) missing.push("languages");

  const completedSections = [
    personalDone,
    summaryDone,
    experienceDone,
    educationDone,
    skillsDone,
    languagesDone,
  ].filter(Boolean).length;

  return {
    valid: missing.length === 0,
    missing,
    completedSections,
    totalSections: 6,
  };
}

/**
 * Cleanly trims and removes empty placeholder entries from a manual profile
 * draft before validation or submission (shared between Auto-Bewerb Step 1
 * and the Bewerbung Scanner).
 */
export function normalizeManualProfile(raw: CandidateProfile): CandidateProfile {
  const normalized: CandidateProfile = structuredClone(raw);
  normalized.candidate.location =
    normalized.candidate.current_location ?? normalized.candidate.location ?? null;
  normalized.candidate.current_location = normalized.candidate.location;
  normalized.experience = (normalized.experience ?? [])
    .map((ex) => ({
      ...ex,
      responsibilities: (ex.responsibilities ?? [])
        .map((r) => r.trim())
        .filter(Boolean),
    }))
    .filter(
      (ex) =>
        ex.job_title.trim().length > 0 || (ex.company ?? "").trim().length > 0,
    );
  normalized.education = (normalized.education ?? []).filter(
    (ed) =>
      (ed.degree ?? "").trim().length > 0 ||
      (ed.school ?? ed.university ?? "").trim().length > 0,
  );
  normalized.skills = {
    technical: (normalized.skills?.technical ?? []).map((x) => x.trim()).filter(Boolean),
    software_tools: (normalized.skills?.software_tools ?? []).map((x) => x.trim()).filter(Boolean),
    marketing: (normalized.skills?.marketing ?? []).map((x) => x.trim()).filter(Boolean),
    it: (normalized.skills?.it ?? []).map((x) => x.trim()).filter(Boolean),
    soft: (normalized.skills?.soft ?? []).map((x) => x.trim()).filter(Boolean),
  };
  normalized.languages = (normalized.languages ?? []).filter(
    (l) => l.language.trim().length > 0,
  );
  normalized.target_roles = (normalized.target_roles ?? []).filter(
    (r) => r.role.trim().length > 0,
  );
  for (const ed of normalized.education) {
    if (
      typeof ed.graduation_year === "string" &&
      /^\d{4}$/.test(ed.graduation_year.trim())
    ) {
      ed.graduation_year = Number(ed.graduation_year.trim());
    }
  }
  return normalized;
}

/**
 * Compact plain-text summary of the candidate's verified manual profile for
 * lightweight analytical enrichment (target roles, strengths, keywords).
 */
export function formatManualProfileForScan(
  profile: CandidateProfile,
  goal: "ausbildung" | "arbeit",
): string {
  const lines: string[] = [];
  const c = profile.candidate;
  lines.push(`Goal: ${goal}`);
  if (c.full_name) lines.push(`Name: ${c.full_name}`);
  if (profile.target_roles?.[0]?.role) {
    lines.push(`Desired Title / Field: ${profile.target_roles[0].role}`);
  }
  if (c.current_location ?? c.location) {
    lines.push(`Location: ${c.current_location ?? c.location}`);
  }
  if (c.nationality) lines.push(`Nationality: ${c.nationality}`);
  if (c.driving_license) lines.push(`Driving License: ${c.driving_license}`);
  if (profile.summary) lines.push(`Summary: ${profile.summary}`);

  if (profile.experience.length > 0) {
    lines.push("Experience:");
    for (const ex of profile.experience) {
      const period = [ex.start_date, ex.end_date].filter(Boolean).join(" - ");
      lines.push(
        `- ${ex.job_title}${ex.company ? ` @ ${ex.company}` : ""}${period ? ` (${period})` : ""}: ${ex.responsibilities.join("; ")}`,
      );
    }
  }
  if (profile.education.length > 0) {
    lines.push("Education:");
    for (const ed of profile.education) {
      const inst = ed.school ?? ed.university ?? "";
      const period = [ed.start_date, ed.graduation_year].filter(Boolean).join(" - ");
      lines.push(
        `- ${ed.degree ?? ""}${ed.field_of_study ? ` (${ed.field_of_study})` : ""}${inst ? ` @ ${inst}` : ""}${period ? ` [${period}]` : ""}`,
      );
    }
  }
  const skills = [
    ...profile.skills.technical,
    ...profile.skills.software_tools,
    ...profile.skills.it,
    ...profile.skills.marketing,
    ...profile.skills.soft,
  ];
  if (skills.length > 0) lines.push(`Skills: ${skills.join(", ")}`);
  if (profile.languages.length > 0) {
    lines.push(
      `Languages: ${profile.languages.map((l) => `${l.language}${l.level ? ` (${l.level})` : ""}`).join(", ")}`,
    );
  }
  return lines.join("\n");
}

/**
 * Deterministic, evidence-based profile analysis derived strictly from the
 * candidate's verified manual data. Used both as a fallback when AI is
 * unavailable and to guarantee zero missing sections on the scanner result page.
 */
export function buildDeterministicManualScanEnrichment(
  profile: CandidateProfile,
  goal: "ausbildung" | "arbeit",
): Pick<
  CandidateProfile,
  | "target_roles"
  | "strengths"
  | "missing_information"
  | "potential_concerns"
  | "keywords"
  | "preferences"
> {
  const primaryTitle = profile.target_roles?.[0]?.role?.trim() ?? "";
  const targetRoles: CandidateProfile["target_roles"] = [];
  const seenRoles = new Set<string>();
  const pushRole = (
    role: string,
    reason: string,
    source: "user_provided" | "ai_extracted",
  ) => {
    const clean = role.trim();
    if (!clean || seenRoles.has(clean.toLowerCase())) return;
    seenRoles.add(clean.toLowerCase());
    targetRoles.push({ role: clean, reason, source });
  };

  if (primaryTitle) {
    pushRole(
      primaryTitle,
      goal === "ausbildung"
        ? `Direkt angegebenes Berufsziel für eine Ausbildung im Bereich ${primaryTitle}.`
        : `Direkt angegebenes Berufsziel im Bereich ${primaryTitle}.`,
      "user_provided",
    );
  }
  for (const ex of profile.experience.slice(0, 2)) {
    if (ex.job_title.trim()) {
      pushRole(
        ex.job_title,
        `Praktische Erfahrung als ${ex.job_title}${ex.company ? ` bei ${ex.company}` : ""}.`,
        "ai_extracted",
      );
    }
  }

  const strengths: string[] = [];
  if (profile.experience.length > 0) {
    const first = profile.experience[0];
    strengths.push(
      `Praktische Berufserfahrung als ${first.job_title}${first.company ? ` bei ${first.company}` : ""}${profile.experience.length > 1 ? ` (+${profile.experience.length - 1} weitere Stationen)` : ""}.`,
    );
  }
  if (profile.education.length > 0) {
    const ed = profile.education[0];
    const label = [ed.degree, ed.field_of_study].filter(Boolean).join(" – ");
    const inst = ed.school ?? ed.university;
    if (label || inst) {
      strengths.push(
        `Bildungsabschluss: ${label || "Ausbildung"}${inst ? ` (${inst})` : ""}.`,
      );
    }
  }
  const allSkills = [
    ...profile.skills.technical,
    ...profile.skills.software_tools,
    ...profile.skills.it,
    ...profile.skills.marketing,
    ...profile.skills.soft,
  ].filter(Boolean);
  if (allSkills.length > 0) {
    strengths.push(
      `Relevante Fach- und Methodenkenntnisse: ${allSkills.slice(0, 6).join(", ")}.`,
    );
  }
  if (profile.languages.length > 0) {
    const langSummary = profile.languages
      .map((l) => (l.level ? `${l.language} (${l.level})` : l.language))
      .join(", ");
    strengths.push(`Sprachkenntnisse: ${langSummary}.`);
  }

  const missingInfo: string[] = [];
  if (!profile.candidate.contact.linkedin?.trim()) {
    missingInfo.push("Kein LinkedIn-Profil angegeben (optional).");
  }
  if ((profile.candidate.target_location ?? []).length === 0) {
    missingInfo.push("Kein bevorzugter Zielort in Deutschland angegeben.");
  }

  const concerns: string[] = [];
  const germanLang = profile.languages.find((l) =>
    /deutsch|german|allemand|الألمانية|المان/i.test(l.language),
  );
  if (!germanLang) {
    concerns.push(
      "Deutschkenntnisse sind im Profil nicht ausdrücklich aufgeführt — für Bewerbungen in Deutschland sehr wichtig.",
    );
  } else if (germanLang.level && /\b(a1|a2)\b/i.test(germanLang.level)) {
    concerns.push(
      `Aktuelles Deutschniveau (${germanLang.level}) liegt unter B1/B2 — für viele Betriebe in Deutschland ist mindestens B1/B2 erforderlich.`,
    );
  }

  const keywordSet = new Set<string>();
  const addKw = (v: string | null | undefined) => {
    const clean = (v ?? "").trim();
    if (clean.length >= 2 && clean.length <= 60) keywordSet.add(clean);
  };
  addKw(primaryTitle);
  for (const ex of profile.experience) {
    addKw(ex.job_title);
    addKw(ex.company);
  }
  for (const ed of profile.education) {
    addKw(ed.degree);
    addKw(ed.field_of_study);
  }
  for (const s of allSkills) addKw(s);
  for (const l of profile.languages) {
    addKw(l.level ? `${l.language} ${l.level}` : l.language);
  }

  return {
    target_roles: targetRoles.slice(0, 5),
    strengths: strengths.slice(0, 6),
    missing_information: missingInfo,
    potential_concerns: concerns,
    keywords: Array.from(keywordSet).slice(0, 18),
    preferences: {
      ...profile.preferences,
      target: goal,
      preferred_job_titles: primaryTitle
        ? Array.from(
            new Set([primaryTitle, ...(profile.preferences?.preferred_job_titles ?? [])]),
          )
        : (profile.preferences?.preferred_job_titles ?? []),
    },
  };
}
