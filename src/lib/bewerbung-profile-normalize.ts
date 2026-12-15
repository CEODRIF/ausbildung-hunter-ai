/**
 * Pure normalization layer between the AI's raw JSON text and the strict
 * candidateProfileSchema (Bewerbung Scanner).
 *
 * Why: the scanner prompt requests an exact snake_case shape, but LLMs
 * deviate in harmless, structural ways — code fences, surrounding
 * commentary, wrapper objects (`profile`/`data`/`candidateProfile`),
 * camelCase keys, comma-strings instead of arrays, missing optional
 * fields, invalid enum values. The strict schema (which stays the final
 * security/type boundary) then rejects the WHOLE profile on any one of
 * these. This module coerces structure only:
 *
 *   - extracts the JSON object from fenced/surrounded text
 *   - unwraps common wrapper objects (incl. German "Profil"/"Lebenslauf")
 *   - maps camelCase keys to the schema's snake_case keys
 *   - maps GERMAN key names a model may use ("Berufserfahrung",
 *     "Zielpositionen", "Tätigkeit", "Zeitraum", …) to the canonical
 *     schema keys — VALUES are never translated or altered
 *   - converts malformed optional arrays to arrays/empty arrays
 *   - drops invalid array entries instead of failing the profile
 *   - normalizes invalid experience types to "employment"
 *   - coerces known booleans/years from common string forms
 *   - keeps the SCAN GOAL authoritative from the server row (never the AI)
 *   - NEVER invents personal facts (only truncation, nulling, dropping,
 *     and backfilling a value that already exists in the same entry)
 *   - NEVER interprets document content (the untrusted-reference-material
 *     security model in the prompt is unchanged)
 */

export type ProfileGoal = "ausbildung" | "arbeit";

type PlainObject = Record<string, unknown>;

const isPlainObject = (value: unknown): value is PlainObject =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;

/** Trim + hard cap (preserves data, never invents). null for non-strings. */
const strOrNull = (value: unknown, max = 500): string | null => {
  if (isNonEmptyString(value)) return value.trim().slice(0, max);
  if (typeof value === "number" && Number.isFinite(value))
    return String(value).slice(0, max);
  return null;
};

/** Array of strings; a comma/semicolon string becomes one entry per part. */
const strArray = (value: unknown, max = 200): string[] => {
  const items: unknown[] = Array.isArray(value)
    ? value
    : isNonEmptyString(value)
      ? value.split(/[,;]/)
      : [];
  return items.filter(isNonEmptyString).map((s) => (s as string).trim().slice(0, max));
};

const boolOrNull = (value: unknown): boolean | null => {
  if (typeof value === "boolean") return value;
  if (value === "yes" || value === "true" || value === "ja" || value === 1)
    return true;
  if (value === "no" || value === "false" || value === "nein" || value === 0)
    return false;
  return null;
};

const boolOrFalse = (value: unknown): boolean =>
  value === true || value === "true" || value === 1;

const validSource = (value: unknown): "ai_extracted" | "user_provided" =>
  value === "user_provided" ? "user_provided" : "ai_extracted";

const gradYear = (value: unknown): number | string | null => {
  if (typeof value === "number" && Number.isInteger(value))
    return value >= 1900 && value <= 2100 ? value : String(value);
  if (isNonEmptyString(value)) {
    const trimmed = value.trim();
    if (/^\d{4}$/.test(trimmed) && +trimmed >= 1900 && +trimmed <= 2100)
      return +trimmed;
    return trimmed.slice(0, 20);
  }
  return null;
};

/** 1) Extract the JSON object from fenced or commentary-surrounded text. */
export function extractJsonObject(raw: string): unknown {
  const text = String(raw ?? "");
  const candidates: string[] = [];
  const fence = text.match(/```[a-zA-Z0-9_-]*\s*([\s\S]*?)```/);
  if (fence) candidates.push(fence[1]);
  const first = text.indexOf("{");
  const last = text.lastIndexOf("}");
  if (first !== -1 && last > first) candidates.push(text.slice(first, last + 1));
  candidates.push(text.trim());
  for (const candidate of candidates) {
    try {
      const value = JSON.parse(candidate);
      if (isPlainObject(value)) return value;
    } catch {
      /* try the next candidate */
    }
  }
  // Last resort: string-aware balanced-brace scan of the first object.
  const start = text.indexOf("{");
  if (start !== -1) {
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = start; i < text.length; i++) {
      const ch = text[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (ch === "\\") escaped = true;
        else if (ch === '"') inString = false;
        continue;
      }
      if (ch === '"') inString = true;
      else if (ch === "{") depth++;
      else if (ch === "}" && --depth === 0) {
        try {
          const value = JSON.parse(text.slice(start, i + 1));
          if (isPlainObject(value)) return value;
        } catch {
          break;
        }
      }
    }
  }
  throw new Error("AI response contained no parseable JSON object");
}

const WRAPPER_KEYS = new Set([
  "candidateprofile",
  "candidate_profile",
  "profile",
  "profil",
  "data",
  "result",
  "response",
  "output",
  "lebenslauf",
  "cv",
  "bewerbungsprofil",
]);

/** 2) Unwrap common single-key wrapper objects (max 3 levels). */
export function unwrapProfile(data: unknown): unknown {
  let current: unknown = data;
  for (let depth = 0; depth < 3; depth++) {
    if (!isPlainObject(current)) return current;
    const node: PlainObject = current;
    const key = Object.keys(node).find(
      (k) => WRAPPER_KEYS.has(k.toLowerCase()) && isPlainObject(node[k]),
    );
    if (!key) return current;
    current = node[key];
  }
  return current;
}

const KEY_ALIASES: Record<string, string> = { linked_in: "linkedin" };
const toSnake = (key: string) =>
  key
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase();

/** 3) Recursively map camelCase keys to the schema's snake_case keys. */
export function snakeKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(snakeKeys);
  if (!isPlainObject(value)) return value;
  const out: PlainObject = {};
  for (const [key, val] of Object.entries(value)) {
    const snake = toSnake(key);
    out[KEY_ALIASES[snake] ?? snake] = snakeKeys(val);
  }
  return out;
}

// ---------------------------------------------------------------------------
// German key compatibility (safety layer).
//
// The prompt demands the exact English snake_case keys, but a model that
// "thinks in German" can still answer with German section/entry keys
// ("Berufserfahrung", "Zielpositionen", "Tätigkeit", "Zeitraum", …) even
// when every VALUE is correct. Without a mapping, normalizeProfile reads
// only the canonical keys and the whole section silently becomes [] —
// exactly the production symptom (Berufserfahrung/Zielfunktionen empty).
//
// These aliases MOVE an alias value into the canonical key only when the
// canonical key is absent. They never override present data, never touch
// VALUES, and never invent content. Keys are matched in snake_case
// lowercase (umlauts intact — snakeKeys only lowercases, it never
// transliterates).
// ---------------------------------------------------------------------------

const TOP_KEY_ALIASES: Record<string, string> = {
  // experience
  berufserfahrung: "experience",
  "beruflicher werdegang": "experience",
  "berufliche erfahrung": "experience",
  "praktische erfahrung": "experience",
  "arbeitserfahrung": "experience",
  "work experience": "experience",
  jobs: "experience",
  // training (Ausbildung/Weiterbildung as CV section)
  ausbildung: "training",
  "weiterbildungen": "training",
  // education
  bildung: "education",
  schulbildung: "education",
  "abschlüsse": "education",
  abschluesse: "education",
  studium: "education",
  // languages
  sprachkenntnisse: "languages",
  sprachen: "languages",
  // skills
  kenntnisse: "skills",
  fähigkeiten: "skills",
  fahigkeiten: "skills",
  // target roles
  zielfunktionen: "target_roles",
  zielposition: "target_roles",
  zielpositionen: "target_roles",
  "gewünschte position": "target_roles",
  "gewuenschte position": "target_roles",
  "gewünschte positionen": "target_roles",
  zielberuf: "target_roles",
  zielberufe: "target_roles",
  // prose sections
  stärken: "strengths",
  staerken: "strengths",
  "fehlende informationen": "missing_information",
  "fehlende angaben": "missing_information",
  lücken: "missing_information",
  luecken: "missing_information",
  "mögliche bedenken": "potential_concerns",
  "moegliche bedenken": "potential_concerns",
  bedenken: "potential_concerns",
  "schlüsselwörter": "keywords",
  "schluesselwoerter": "keywords",
  "schlüsselworte": "keywords",
  "schlagwörter": "keywords",
  schlagworte: "keywords",
  // candidate
  kandidat: "candidate",
  "persönliche daten": "candidate",
  personendaten: "candidate",
  "personal data": "candidate",
};

const CANDIDATE_KEY_ALIASES: Record<string, string> = {
  name: "full_name",
  "vollständiger name": "full_name",
  "vollstaendiger name": "full_name",
  "full name": "full_name",
  ort: "location",
  wohnort: "location",
  standort: "location",
  land: "country",
  linkedin: "linkedin",
};

const CONTACT_KEY_ALIASES: Record<string, string> = {
  "e-mail": "email",
  email: "email",
  mail: "email",
  telefon: "phone",
  telefonnummer: "phone",
  "telefon nr": "phone",
};

const EXPERIENCE_KEY_ALIASES: Record<string, string> = {
  tätigkeit: "job_title",
  taetigkeit: "job_title",
  stellenbezeichnung: "job_title",
  position: "job_title",
  rolle: "job_title",
  stelle: "job_title",
  job: "job_title",
  beruf: "job_title",
  titel: "job_title",
  unternehmen: "company",
  arbeitgeber: "company",
  firma: "company",
  betrieb: "company",
  aufgaben: "responsibilities",
  verantwortlichkeiten: "responsibilities",
  aufgabenbeschreibung: "responsibilities",
  tasks: "responsibilities",
  beginn: "start_date",
  start: "start_date",
  von: "start_date",
  ende: "end_date",
  "end date": "end_date",
  bis: "end_date",
  beschäftigungsart: "type",
  beschaftigungsart: "type",
  typ: "type",
};

const EDUCATION_KEY_ALIASES: Record<string, string> = {
  hochschule: "university",
  universität: "university",
  universitaet: "university",
  schule: "school",
  abschluss: "degree",
  diplom: "degree",
  titel: "degree",
  fachrichtung: "field_of_study",
  studiengang: "field_of_study",
  richtung: "field_of_study",
  fach: "field_of_study",
  major: "field_of_study",
  jahr: "graduation_year",
  abschlussjahr: "graduation_year",
  stufe: "education_level",
  niveau: "education_level",
};

const TRAINING_KEY_ALIASES: Record<string, string> = {
  titel: "name",
  bezeichnung: "name",
  kurs: "name",
  zertifikat: "name",
  anbieter: "provider",
  träger: "provider",
  traeger: "provider",
  institut: "provider",
};

const LANGUAGE_KEY_ALIASES: Record<string, string> = {
  sprache: "language",
  niveau: "level",
  stufe: "level",
  sprachniveau: "level",
};

const TARGET_ROLE_KEY_ALIASES: Record<string, string> = {
  position: "role",
  rolle: "role",
  stelle: "role",
  zielposition: "role",
  begründung: "reason",
  begruendung: "reason",
  begrundung: "reason",
};

const SKILLS_KEY_ALIASES: Record<string, string> = {
  fachkenntnisse: "technical",
  "technische kenntnisse": "technical",
  software: "software_tools",
  edv: "software_tools",
  "edv-kenntnisse": "software_tools",
  softwarekenntnisse: "software_tools",
  marketingkenntnisse: "marketing",
  "it-kenntnisse": "it",
  "softwarekenntnisse / it": "it",
  "soziale kompetenzen": "soft",
  "soft skills": "soft",
  kompetenzen: "soft",
  faehigkeiten: "soft",
};

/** Move alias keys into canonical keys (only when the canonical is absent). */
function applyAliases(
  node: PlainObject,
  aliases: Record<string, string>,
): PlainObject {
  for (const [alias, canonical] of Object.entries(aliases)) {
    if (node[canonical] === undefined && node[alias] !== undefined) {
      node[canonical] = node[alias];
      delete node[alias];
    }
  }
  return node;
}

/** Split a German "Zeitraum" value ("2025–2026", "seit 2024", "2024")
 *  into [start, end]. Pure decomposition of an existing value. */
function splitZeitraum(value: unknown): [string | null, string | null] {
  if (!isNonEmptyString(value)) return [null, null];
  const v = value.trim();
  const seit = v.match(/^seit\s+(\d{4})/i);
  if (seit) return [seit[1], null];
  const range = v.match(/^(\S+)\s*[–—-]\s*(\S+)$/);
  if (range) return [range[1], range[2]];
  return [v, null];
}

/** German/English experience-type words → schema enum. */
function experienceType(
  value: unknown,
): "employment" | "internship" | "freelance" | "other" {
  switch (value) {
    case "employment":
    case "internship":
    case "freelance":
    case "other":
      return value;
  }
  const v = String(value ?? "").toLowerCase().trim();
  if (/^(werkstudent(in)?|praktikum|intern(ship)?|trainee|student)/.test(v))
    return "internship";
  if (/^(selbstständig|selbststaendig|freiberuflich|freelanc\w*|solo)/.test(v))
    return "freelance";
  return "employment";
}

/** 4) Structural coercion toward the schema shape (see module header). */
export function normalizeProfile(
  raw: unknown,
  goal: ProfileGoal,
): unknown {
  // Fail loudly on non-objects: silently treating garbage as {} would let
  // an unparseable response masquerade as an (empty) profile.
  if (!isPlainObject(raw)) {
    throw new Error("AI profile is not a JSON object");
  }
  // German/mixed key compatibility FIRST (moves alias values into the
  // canonical keys; never overrides, never touches values).
  const data = applyAliases(raw, TOP_KEY_ALIASES);
  const p: PlainObject = {};

  let candidate = isPlainObject(data.candidate)
    ? data.candidate
    : null;
  if (candidate) {
    candidate = applyAliases(candidate, CANDIDATE_KEY_ALIASES);
    // Models often put E-Mail/Telefon directly on the candidate object
    // instead of inside "contact" — normalize those keys here too.
    candidate = applyAliases(candidate, CONTACT_KEY_ALIASES);
  }

  // Compatibility: some models FLATTEN the candidate at the top level
  // ("name", "email", "telefon", …) instead of a "candidate" object.
  // Synthesize one from the fields that are actually present.
  if (!candidate) {
    const flat: PlainObject = {};
    for (const key of [
      "full_name",
      "name",
      "location",
      "ort",
      "wohnort",
      "country",
      "land",
      "email",
      "e-mail",
      "phone",
      "telefon",
      "linkedin",
    ]) {
      if (data[key] !== undefined) {
        flat[CONTACT_KEY_ALIASES[key] ?? CANDIDATE_KEY_ALIASES[key] ?? key] = data[key];
      }
    }
    if (Object.keys(flat).length > 0) candidate = flat;
  }

  if (candidate) {
    let contact = isPlainObject(candidate.contact)
      ? applyAliases(candidate.contact, CONTACT_KEY_ALIASES)
      : null;
    // email/phone may sit directly on the candidate object — move them
    // into contact (compatibility, no invention).
    if (candidate.email !== undefined || candidate.phone !== undefined || candidate.linkedin !== undefined) {
      contact = {
        ...(contact ?? {}),
        ...(candidate.email !== undefined ? { email: candidate.email } : {}),
        ...(candidate.phone !== undefined ? { phone: candidate.phone } : {}),
        ...(candidate.linkedin !== undefined
          ? { linkedin: candidate.linkedin }
          : {}),
      };
      delete candidate.email;
      delete candidate.phone;
      delete candidate.linkedin;
    }
    const candidateOut: PlainObject = {
      full_name: strOrNull(candidate.full_name),
      location: strOrNull(candidate.location),
      country: strOrNull(candidate.country),
      current_location: strOrNull(candidate.current_location),
      target_location: strArray(candidate.target_location),
    };
    if (candidate.gender === "male" || candidate.gender === "female") candidateOut.gender = candidate.gender;
    if (contact)
      candidateOut.contact = {
        email: strOrNull(contact.email),
        phone: strOrNull(contact.phone),
        linkedin: strOrNull(contact.linkedin),
      };
    p.candidate = candidateOut;
  }

  // The scan goal comes from the server row — never from the model.
  p.goal = goal;

  if (Array.isArray(data.education)) {
    p.education = data.education
      .filter(isPlainObject)
      .map((e) => {
        const entry = applyAliases(e, EDUCATION_KEY_ALIASES);
        return {
          school: strOrNull(entry.school),
          university: strOrNull(entry.university),
          degree: strOrNull(entry.degree),
          field_of_study: strOrNull(entry.field_of_study),
          graduation_year: gradYear(entry.graduation_year),
          education_level: strOrNull(entry.education_level),
          source: validSource(entry.source),
        };
      });
  }

  if (Array.isArray(data.training)) {
    p.training = data.training
      .filter(isPlainObject)
      .map((t) => {
        const entry = applyAliases(t, TRAINING_KEY_ALIASES);
        return {
          name: isNonEmptyString(entry.name)
            ? entry.name.trim().slice(0, 300)
            : null,
          provider: strOrNull(entry.provider),
          year: strOrNull(entry.year),
          source: validSource(entry.source),
        };
      })
      // `name` is required by the schema — entries without it are dropped.
      .filter((t) => t.name !== null);
  }

  if (Array.isArray(data.experience)) {
    p.experience = data.experience
      .filter(isPlainObject)
      .map((x) => {
        const entry = applyAliases(x, EXPERIENCE_KEY_ALIASES);
        let start = strOrNull(entry.start_date);
        let end = strOrNull(entry.end_date);
        // A single "Zeitraum" value ("2025–2026", "seit 2024", "2024")
        // decomposes into start/end — pure split of an existing value.
        if (start === null || end === null) {
          const [zs, ze] = splitZeitraum(
            entry.zeitraum ?? entry.zeit ?? entry.period ?? entry.dauer,
          );
          if (start === null) start = zs;
          if (end === null) end = ze;
        }
        return {
          job_title: isNonEmptyString(entry.job_title)
            ? entry.job_title.trim().slice(0, 300)
            : null,
          company: strOrNull(entry.company),
          responsibilities: strArray(entry.responsibilities),
          start_date: start,
          end_date: end,
          type: experienceType(entry.type),
          source: validSource(entry.source),
        };
      })
      // `job_title` is required by the schema — entries without it drop.
      .filter((x) => x.job_title !== null);
  }

  const skills = isPlainObject(data.skills)
    ? applyAliases(data.skills, SKILLS_KEY_ALIASES)
    : {};
  p.skills = {
    technical: strArray(skills.technical),
    software_tools: strArray(skills.software_tools),
    marketing: strArray(skills.marketing),
    it: strArray(skills.it),
    soft: strArray(skills.soft),
  };

  if (Array.isArray(data.languages)) {
    p.languages = data.languages
      .filter(isPlainObject)
      .map((l) => {
        const entry = applyAliases(l, LANGUAGE_KEY_ALIASES);
        return {
          language: isNonEmptyString(entry.language)
            ? entry.language.trim().slice(0, 100)
            : null,
          level: isNonEmptyString(entry.level)
            ? entry.level.trim().slice(0, 50)
            : null,
          level_is_inferred: boolOrFalse(entry.level_is_inferred),
          source: validSource(entry.source),
        };
      })
      // `language` is required by the schema.
      .filter((l) => l.language !== null);
  }

  const preferences = isPlainObject(data.preferences) ? data.preferences : null;
  if (preferences) {
    p.preferences = {
      target:
        preferences.target === "ausbildung" || preferences.target === "arbeit"
          ? preferences.target
          : null,
      preferred_job_titles: strArray(preferences.preferred_job_titles),
      preferred_industries: strArray(preferences.preferred_industries),
      preferred_locations: strArray(preferences.preferred_locations),
      willing_to_relocate: boolOrNull(preferences.willing_to_relocate),
      remote_hybrid_preference: strOrNull(preferences.remote_hybrid_preference),
    };
  }

  if (Array.isArray(data.target_roles)) {
    p.target_roles = data.target_roles
      .filter(isPlainObject)
      .map((r) => {
        const entry = applyAliases(r, TARGET_ROLE_KEY_ALIASES);
        const role = isNonEmptyString(entry.role)
          ? entry.role.trim().slice(0, 200)
          : null;
        // Backfill from a value that already exists in the same entry.
        const reason = isNonEmptyString(entry.reason)
          ? entry.reason.trim().slice(0, 500)
          : role;
        return { role, reason, source: validSource(entry.source) };
      })
      .filter((r) => r.role !== null && r.reason !== null);
  }

  p.strengths = strArray(data.strengths);
  p.missing_information = strArray(data.missing_information);
  p.potential_concerns = strArray(data.potential_concerns);
  p.keywords = strArray(data.keywords);

  return p;
}

/** Full pipeline: raw AI text → schema-ready object (throws if no JSON). */
export function normalizeAiProfileResponse(
  raw: string,
  goal: ProfileGoal,
): unknown {
  const data = snakeKeys(unwrapProfile(extractJsonObject(raw)));
  return normalizeProfile(data, goal);
}

// ---------------------------------------------------------------------------
// Completeness gate (deterministic) — backstop against a "successful" scan
// that silently returns an almost-empty profile for a substantial CV.
//
// The gate never fabricates data. It only (a) decides whether a profile is
// suspiciously sparse relative to the document, (b) names the empty sections
// for a controlled retry pass, and (c) picks the more complete of two
// genuine model outputs. All inputs are the already-schema-validated shape.
// ---------------------------------------------------------------------------

export type ProfileLike = {
  education?: unknown[];
  training?: unknown[];
  experience?: unknown[];
  languages?: unknown[];
  target_roles?: unknown[];
  skills?: Record<string, unknown>;
};

/** Document length (chars) below which sparsity is not judged. A real
 *  Lebenslauf extracts to well above this; tiny notes legitimately can't. */
export const SPARSE_MIN_DOC_CHARS = 800;
/** At or below this many primary entries, a substantial doc is "sparse". */
export const SPARSE_MAX_ENTRIES = 2;

const len = (v: unknown): number => (Array.isArray(v) ? v.length : 0);

function skillsCount(skills: Record<string, unknown> | undefined): number {
  if (!skills) return 0;
  return Object.values(skills).reduce<number>(
    (n, arr) => n + (Array.isArray(arr) ? arr.length : 0),
    0,
  );
}

/** Total number of primary factual entries in a profile. */
export function primaryEntryCount(profile: ProfileLike): number {
  return (
    len(profile.education) +
    len(profile.training) +
    len(profile.experience) +
    len(profile.languages) +
    len(profile.target_roles) +
    skillsCount(profile.skills as Record<string, unknown> | undefined)
  );
}

/**
 * True when the document is substantial yet the profile is nearly empty.
 * This is the "suspiciously sparse" signal that triggers a controlled retry.
 */
export function isSuspiciouslySparse(
  profile: ProfileLike,
  docChars: number,
): boolean {
  if (docChars < SPARSE_MIN_DOC_CHARS) return false;
  return primaryEntryCount(profile) <= SPARSE_MAX_ENTRIES;
}

/** Names of the primary sections that came back empty (for the retry prompt). */
export function emptyPrimarySections(
  profile: ProfileLike,
): string[] {
  const out: string[] = [];
  if (len(profile.education) === 0) out.push("education (Bildung)");
  if (len(profile.training) === 0) out.push("training (Ausbildung)");
  if (len(profile.experience) === 0) out.push("experience (Berufserfahrung)");
  if (skillsCount(profile.skills as Record<string, unknown> | undefined) === 0)
    out.push("skills (Kenntnisse)");
  if (len(profile.languages) === 0) out.push("languages (Sprachen)");
  if (len(profile.target_roles) === 0) out.push("target_roles (Zielfunktionen)");
  return out;
}

/** Pick the more complete of two genuine profiles (never fabricate). */
export function pickMoreComplete(
  a: ProfileLike,
  b: ProfileLike,
): ProfileLike {
  return primaryEntryCount(a) >= primaryEntryCount(b) ? a : b;
}
