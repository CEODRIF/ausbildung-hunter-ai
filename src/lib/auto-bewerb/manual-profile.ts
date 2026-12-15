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
