import "server-only";

import { createHash } from "node:crypto";
import {
  extractEmail,
  hasRealContactEmail,
  OpportunityNotFoundError,
} from "@/lib/opportunities/providers/arbeitsagentur";
import {
  opportunitySchema,
  type Opportunity,
  type OpportunitySearchParams,
} from "@/lib/opportunities/types";

/**
 * Multi-source German job providers aggregated alongside Bundesagentur für Arbeit:
 *
 *  Zero-API-key providers (always enabled in production, L1-cached 15–30 min):
 *   1. Arbeitnow Germany (`arbeitnow`) — 4 cached pages (~1,200 German jobs).
 *   2. Jobicy Germany (`jobicy`) — Germany-eligible remote jobs WITH verified HR email.
 *   3. Remotive Germany/Europe (`remotive`) — Germany/EU remote jobs WITH verified HR email.
 *   4. Verified German Employer Personio XML Feeds (`personio`) — official public
 *      XML feeds of German employers publishing direct HR emails (incl. Ausbildung).
 *   5. Verified German Greenhouse Boards (`greenhouse`) — official public JSON
 *      boards of German companies publishing direct recruiting emails.
 *
 *  Optional free-key providers (auto-activate when env keys are configured):
 *   6. Adzuna Germany (`adzuna`) — `ADZUNA_APP_ID` + `ADZUNA_APP_KEY`.
 *   7. Jooble Germany (`jooble`) — `JOOBLE_API_KEY`.
 *
 * Every secondary provider runs in parallel with a strict 2.5 s timeout and
 * fails silently on network/rate-limit errors so the primary Bundesagentur
 * search is NEVER slowed down or broken.
 */

export const ARBEITNOW_PROVIDER = "arbeitnow";
export const JOBICY_PROVIDER = "jobicy";
export const REMOTIVE_PROVIDER = "remotive";
export const PERSONIO_PROVIDER = "personio";
export const GREENHOUSE_PROVIDER = "greenhouse";
export const ADZUNA_PROVIDER = "adzuna";
export const JOOBLE_PROVIDER = "jooble";

const SECONDARY_PROVIDERS = new Set([
  ARBEITNOW_PROVIDER,
  JOBICY_PROVIDER,
  REMOTIVE_PROVIDER,
  PERSONIO_PROVIDER,
  GREENHOUSE_PROVIDER,
  ADZUNA_PROVIDER,
  JOOBLE_PROVIDER,
]);

const ARBEITNOW_URL = "https://www.arbeitnow.com/api/job-board-api";
const JOBICY_URL = "https://jobicy.com/api/v2/remote-jobs?geo=germany&count=50";
const REMOTIVE_URL = "https://remotive.com/api/remote-jobs?limit=100";
const ARBEITNOW_FEED_TTL_MS = 15 * 60 * 1000;
const REMOTE_BOARD_TTL_MS = 20 * 60 * 1000;
const COMPANY_ATS_TTL_MS = 30 * 60 * 1000;
const PROVIDER_TIMEOUT_MS = 2_500;

const GERMANY_ELIGIBLE_LOCATION_RE =
  /\b(germany|deutschland|dach|europe|europa|emea|eu|worldwide|anywhere|global|berlin|munich|m[uü]nchen|hamburg|frankfurt|k[oö]ln|cologne|stuttgart|d[uü]sseldorf|leipzig|dresden|n[uü]rnberg|hannover|bremen|bonn|essen|dortmund|paderborn)\b/i;

const GERMANY_STRICT_LOCATION_RE =
  /\b(germany|deutschland|berlin|munich|m[uü]nchen|hamburg|frankfurt|k[oö]ln|cologne|stuttgart|d[uü]sseldorf|leipzig|dresden|n[uü]rnberg|hannover|bremen|bonn|essen|dortmund|paderborn|regensburg|augsburg|karlsruhe|mannheim|freiburg|wiesbaden|mainz|kiel|l[uü]beck|rostock|aachen|m[uü]nster|bielefeld|bochum|wuppertal)\b/i;

const AUSBILDUNG_SIGNAL_RE =
  /\b(ausbildung\w*|azubi\w*|auszubildend\w*|duales?\s+studium|berufsausbildung|lehrstelle|trainee|praktikum|werkstudent\w*)\b/i;

const HTML_ENTITY_MAP: Record<string, string> = {
  "&nbsp;": " ",
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&apos;": "'",
  "&auml;": "ä",
  "&ouml;": "ö",
  "&uuml;": "ü",
  "&Auml;": "Ä",
  "&Ouml;": "Ö",
  "&Uuml;": "Ü",
  "&szlig;": "ß",
};

function stripHtml(raw: string | null | undefined): string {
  if (!raw) return "";
  const text = raw
    .replace(/<(?:br|\/p|\/li|\/div|\/h[1-6])\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&[a-z0-9#]+;/gi, (m) => HTML_ENTITY_MAP[m] ?? " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return text;
}

function safeUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 500) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
  } catch {
    /* ignore malformed url */
  }
  return null;
}

function safeIso(raw: unknown): string | null {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    // Arbeitnow returns Unix epoch seconds (e.g. 1734520000).
    const ms = raw > 1e12 ? raw : raw * 1000;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  if (typeof raw === "string" && raw.trim()) {
    const ms = Date.parse(raw.trim());
    return Number.isNaN(ms) ? null : new Date(ms).toISOString();
  }
  return null;
}

function normalizeToken(value: string | null | undefined): string {
  if (!value) return "";
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ß/g, "ss")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function cleanCityName(location: string | null | undefined): string | null {
  if (!location) return null;
  const first = location.split(",")[0]?.trim() ?? "";
  const stripped = first.replace(/^\d{4,5}\s+/, "").trim();
  return stripped ? stripped.slice(0, 160) : null;
}

function matchesFreshness(postedAt: string | null, freshness: OpportunitySearchParams["freshness"]): boolean {
  if (freshness === "any") return true;
  if (!postedAt) return false;
  const ms = Date.parse(postedAt);
  if (Number.isNaN(ms)) return false;
  const ageDays = (Date.now() - ms) / (24 * 60 * 60 * 1000);
  switch (freshness) {
    case "today":
      return ageDays <= 1.2;
    case "yesterday":
      return ageDays >= 0.5 && ageDays <= 2.2;
    case "1w":
      return ageDays <= 7.5;
    case "2w":
      return ageDays <= 14.5;
    case "4w":
      return ageDays <= 30.5;
    default:
      return true;
  }
}

function matchesSearchFilters(item: Opportunity, params: OpportunitySearchParams): boolean {
  if (item.goal !== params.goal) return false;

  const haystack = normalizeToken(
    [
      item.title,
      item.company_name,
      item.profession,
      item.location,
      item.description?.slice(0, 1200),
      ...item.extracted_keywords,
    ]
      .filter(Boolean)
      .join(" "),
  );

  if (params.keyword) {
    const tokens = normalizeToken(params.keyword)
      .split(" ")
      .filter((t) => t.length >= 2);
    if (tokens.length > 0 && !tokens.every((t) => haystack.includes(t))) {
      return false;
    }
  }

  if (params.role) {
    const roleTokens = normalizeToken(params.role)
      .split(" ")
      .filter((t) => t.length >= 2);
    const titleHay = normalizeToken(`${item.title} ${item.profession ?? ""}`);
    if (roleTokens.length > 0 && !roleTokens.every((t) => titleHay.includes(t))) {
      return false;
    }
  }

  if (params.company) {
    const compNorm = normalizeToken(params.company);
    if (compNorm && !normalizeToken(item.company_name).includes(compNorm)) {
      return false;
    }
  }

  const cityTargets =
    params.cities.length > 0
      ? params.cities
      : params.location
        ? [params.location]
        : [];
  if (cityTargets.length > 0) {
    const locNorm = normalizeToken(
      `${item.location ?? ""} ${item.location_detail?.city ?? ""} ${item.location_detail?.region ?? ""}`,
    );
    const cityHit = cityTargets.some((c) => {
      const norm = normalizeToken(c);
      return norm.length >= 2 && locNorm.includes(norm);
    });
    if (!cityHit) return false;
  }

  if (params.home_office === "yes" && item.home_office !== true) return false;
  if (params.salary === "documented" && !item.salary) return false;
  if (params.salary === "missing" && item.salary) return false;
  if (params.employment === "full_time" && item.employment_type && !/vollzeit|full/i.test(item.employment_type)) {
    return false;
  }
  if (params.employment === "part_time" && item.employment_type && !/teilzeit|part/i.test(item.employment_type)) {
    return false;
  }
  if (!matchesFreshness(item.posted_at, params.freshness)) return false;

  return true;
}

function buildOpportunityBase(input: {
  provider: string;
  externalId: string;
  sourceName: string;
  sourceUrl: string;
  applicationUrl?: string | null;
  title: string;
  goal: "ausbildung" | "arbeit";
  companyName: string | null;
  location: string | null;
  region?: string | null;
  description: string | null;
  employmentType?: string | null;
  homeOffice?: boolean | null;
  salary?: Opportunity["salary"];
  postedAt: string | null;
  keywords?: string[];
  email?: string | null;
}): Opportunity | null {
  const safeSrcUrl = safeUrl(input.sourceUrl);
  if (!safeSrcUrl) return null;
  const cleanId = input.externalId.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 110);
  if (!cleanId) return null;

  const desc = input.description?.trim() ? input.description.trim().slice(0, 12_000) : null;
  const email = input.email ?? (desc ? extractEmail(desc) : null);
  const city = cleanCityName(input.location);
  const nowIso = new Date().toISOString();

  const candidate: Opportunity = {
    id: `${input.provider}:${cleanId}`,
    provider: input.provider,
    external_id: cleanId,
    source_name: input.sourceName.slice(0, 160),
    source_url: safeSrcUrl,
    source_type: "job_portal",
    additional_sources: [],
    application_url: safeUrl(input.applicationUrl) ?? safeSrcUrl,
    aggregator_url: null,
    title: input.title.trim().slice(0, 400),
    goal: input.goal,
    stellenangebotsart: input.goal === "ausbildung" ? "4" : "1",
    company_name: input.companyName?.trim().slice(0, 200) || null,
    company_url: null,
    location: input.location?.trim().slice(0, 200) || null,
    location_detail:
      city || input.region
        ? {
            city,
            region: input.region?.trim().slice(0, 160) || null,
            country: "Deutschland",
            postal_code: null,
          }
        : null,
    distance_km: null,
    latitude: null,
    longitude: null,
    profession: input.title.trim().slice(0, 200),
    alternative_professions: [],
    description: desc,
    tasks: [],
    requirements: [],
    employment_type: input.employmentType?.slice(0, 60) ?? null,
    home_office: input.homeOffice ?? null,
    career_change_friendly: null,
    salary: input.salary ?? null,
    training_type: input.goal === "ausbildung" ? "AUSBILDUNG" : null,
    education_requirement: null,
    valid_from: null,
    application_deadline: null,
    posted_at: input.postedAt,
    updated_at: input.postedAt,
    retrieved_at: nowIso,
    contact: email ? { person: null, email, phone: null } : null,
    required_skills: [],
    preferred_skills: [],
    required_languages: [],
    extracted_keywords: (input.keywords ?? [])
      .map((k) => k.trim().slice(0, 120))
      .filter(Boolean)
      .slice(0, 20),
    enrichment: null,
    source_ids: [input.provider],
    match: null,
  };

  const parsed = opportunitySchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

// ---------------------------------------------------------------------------
// 1. Arbeitnow Germany (FREE, ZERO API KEY)
// ---------------------------------------------------------------------------

interface ArbeitnowRawJob {
  slug?: string;
  company_name?: string;
  title?: string;
  description?: string;
  remote?: boolean;
  url?: string;
  tags?: string[];
  job_types?: string[];
  location?: string;
  created_at?: number | string;
}

let arbeitnowFeedCache: { items: Opportunity[]; expiresAt: number } | null = null;
let arbeitnowInFlight: Promise<Opportunity[]> | null = null;

function mapArbeitnowJob(raw: ArbeitnowRawJob): Opportunity | null {
  const slug = typeof raw.slug === "string" ? raw.slug.trim() : "";
  const title = typeof raw.title === "string" ? raw.title.trim() : "";
  const url = typeof raw.url === "string" ? raw.url.trim() : "";
  if (!slug || !title || !url) return null;

  const tags = Array.isArray(raw.tags)
    ? raw.tags.filter((t): t is string => typeof t === "string" && t.trim().length > 0)
    : [];
  const jobTypes = Array.isArray(raw.job_types)
    ? raw.job_types.filter((t): t is string => typeof t === "string" && t.trim().length > 0)
    : [];
  const plainDesc = stripHtml(raw.description);

  const isAusbildung = AUSBILDUNG_SIGNAL_RE.test(
    `${title} ${tags.join(" ")} ${jobTypes.join(" ")}`,
  );
  const employmentType = jobTypes[0] ?? null;

  return buildOpportunityBase({
    provider: ARBEITNOW_PROVIDER,
    externalId: slug,
    sourceName: "Arbeitnow",
    sourceUrl: url,
    title,
    goal: isAusbildung ? "ausbildung" : "arbeit",
    companyName: typeof raw.company_name === "string" ? raw.company_name : null,
    location: typeof raw.location === "string" ? raw.location : null,
    description: plainDesc || null,
    employmentType,
    homeOffice: typeof raw.remote === "boolean" ? raw.remote : null,
    postedAt: safeIso(raw.created_at),
    keywords: [...tags, ...jobTypes],
  });
}

async function fetchArbeitnowFeed(): Promise<Opportunity[]> {
  if (
    !process.env.VITEST &&
    arbeitnowFeedCache &&
    arbeitnowFeedCache.expiresAt > Date.now()
  ) {
    return arbeitnowFeedCache.items;
  }
  if (!process.env.VITEST && arbeitnowInFlight) return arbeitnowInFlight;

  const loader = (async () => {
    try {
      const pages = [1, 2, 3, 4];
      const settled = await Promise.allSettled(
        pages.map(async (page) => {
          const res = await fetch(`${ARBEITNOW_URL}?page=${page}`, {
            headers: { Accept: "application/json" },
            signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
            cache: "no-store",
          });
          if (!res.ok) return [] as ArbeitnowRawJob[];
          const json = (await res.json()) as { data?: unknown };
          return Array.isArray(json.data) ? (json.data as ArbeitnowRawJob[]) : [];
        }),
      );
      const out: Opportunity[] = [];
      const seen = new Set<string>();
      for (const s of settled) {
        if (s.status !== "fulfilled") continue;
        for (const raw of s.value) {
          const mapped = mapArbeitnowJob(raw);
          if (mapped && !seen.has(mapped.id)) {
            seen.add(mapped.id);
            out.push(mapped);
          }
        }
      }
      if (!process.env.VITEST && out.length > 0) {
        arbeitnowFeedCache = {
          items: out,
          expiresAt: Date.now() + ARBEITNOW_FEED_TTL_MS,
        };
      }
      return out;
    } catch {
      return [];
    } finally {
      arbeitnowInFlight = null;
    }
  })();

  if (!process.env.VITEST) arbeitnowInFlight = loader;
  return loader;
}

export async function fetchArbeitnowOpportunities(
  params: OpportunitySearchParams,
): Promise<{ items: Opportunity[]; total: number }> {
  const feed = await fetchArbeitnowFeed();
  const filtered = feed.filter((item) => matchesSearchFilters(item, params));
  return { items: filtered.slice(0, 40), total: filtered.length };
}

// ---------------------------------------------------------------------------
// 2. Jobicy Germany (FREE, ZERO API KEY — verified direct-email jobs only)
// ---------------------------------------------------------------------------

interface JobicyRawJob {
  id?: string | number;
  url?: string;
  jobTitle?: string;
  companyName?: string;
  jobIndustry?: string[];
  jobType?: string[];
  jobGeo?: string;
  jobLevel?: string;
  jobExcerpt?: string;
  jobDescription?: string;
  pubDate?: string;
  salaryMin?: number | string;
  salaryMax?: number | string;
  salaryCurrency?: string;
  salaryPeriod?: string;
}

let jobicyFeedCache: { items: Opportunity[]; expiresAt: number } | null = null;
let jobicyInFlight: Promise<Opportunity[]> | null = null;

function mapJobicyJob(raw: JobicyRawJob): Opportunity | null {
  const id = raw.id != null ? String(raw.id).trim() : "";
  const title = typeof raw.jobTitle === "string" ? stripHtml(raw.jobTitle) : "";
  const url = typeof raw.url === "string" ? raw.url.trim() : "";
  if (!id || !title || !url) return null;

  const plainDesc = stripHtml(raw.jobDescription || raw.jobExcerpt);
  const industries = Array.isArray(raw.jobIndustry)
    ? raw.jobIndustry.filter((s): s is string => typeof s === "string").map(stripHtml)
    : [];
  const types = Array.isArray(raw.jobType)
    ? raw.jobType.filter((s): s is string => typeof s === "string").map(stripHtml)
    : [];
  const isAusbildung = AUSBILDUNG_SIGNAL_RE.test(
    `${title} ${types.join(" ")} ${raw.jobLevel ?? ""}`,
  );

  const rawMin = Number(raw.salaryMin);
  const rawMax = Number(raw.salaryMax);
  const amount =
    Number.isFinite(rawMin) && rawMin > 0
      ? rawMin
      : Number.isFinite(rawMax) && rawMax > 0
        ? rawMax
        : null;
  let salary: Opportunity["salary"] = null;
  if (amount && (!raw.salaryCurrency || raw.salaryCurrency.toUpperCase() === "EUR")) {
    const monthly =
      raw.salaryPeriod?.toLowerCase() === "monthly"
        ? Math.round(amount)
        : Math.round(amount / 12);
    if (monthly > 0) {
      salary = {
        amount: monthly,
        unit: "monthly",
        label: `${new Intl.NumberFormat("de-DE").format(monthly)} € / Monat`,
      };
    }
  }

  const mapped = buildOpportunityBase({
    provider: JOBICY_PROVIDER,
    externalId: id,
    sourceName: "Jobicy Deutschland",
    sourceUrl: url,
    title,
    goal: isAusbildung ? "ausbildung" : "arbeit",
    companyName: typeof raw.companyName === "string" ? stripHtml(raw.companyName) : null,
    location: typeof raw.jobGeo === "string" && raw.jobGeo.trim() ? raw.jobGeo.trim() : "Deutschland (Remote)",
    description: plainDesc || null,
    employmentType: types[0] ?? null,
    homeOffice: true,
    salary,
    postedAt: safeIso(raw.pubDate),
    keywords: [...industries, ...types],
  });

  // Only surface Jobicy offers that carry a verified direct application email.
  return mapped && hasRealContactEmail(mapped) ? mapped : null;
}

async function fetchJobicyFeed(): Promise<Opportunity[]> {
  if (!process.env.VITEST && jobicyFeedCache && jobicyFeedCache.expiresAt > Date.now()) {
    return jobicyFeedCache.items;
  }
  if (!process.env.VITEST && jobicyInFlight) return jobicyInFlight;

  const loader = (async () => {
    try {
      const res = await fetch(JOBICY_URL, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
        cache: "no-store",
      });
      if (!res.ok) return [];
      const json = (await res.json()) as { jobs?: unknown };
      const rows = Array.isArray(json.jobs) ? (json.jobs as JobicyRawJob[]) : [];
      const out: Opportunity[] = [];
      const seen = new Set<string>();
      for (const raw of rows) {
        const mapped = mapJobicyJob(raw);
        if (mapped && !seen.has(mapped.id)) {
          seen.add(mapped.id);
          out.push(mapped);
        }
      }
      if (!process.env.VITEST) {
        jobicyFeedCache = { items: out, expiresAt: Date.now() + REMOTE_BOARD_TTL_MS };
      }
      return out;
    } catch {
      return [];
    } finally {
      jobicyInFlight = null;
    }
  })();

  if (!process.env.VITEST) jobicyInFlight = loader;
  return loader;
}

export async function fetchJobicyOpportunities(
  params: OpportunitySearchParams,
): Promise<{ items: Opportunity[]; total: number }> {
  const feed = await fetchJobicyFeed();
  const filtered = feed.filter((item) => matchesSearchFilters(item, params));
  return { items: filtered.slice(0, 30), total: filtered.length };
}

// ---------------------------------------------------------------------------
// 3. Remotive Germany/Europe (FREE, ZERO API KEY — verified direct-email jobs only)
// ---------------------------------------------------------------------------

interface RemotiveRawJob {
  id?: string | number;
  url?: string;
  title?: string;
  company_name?: string;
  category?: string;
  tags?: string[];
  job_type?: string;
  publication_date?: string;
  candidate_required_location?: string;
  description?: string;
}

let remotiveFeedCache: { items: Opportunity[]; expiresAt: number } | null = null;
let remotiveInFlight: Promise<Opportunity[]> | null = null;

function mapRemotiveJob(raw: RemotiveRawJob): Opportunity | null {
  const id = raw.id != null ? String(raw.id).trim() : "";
  const title = typeof raw.title === "string" ? stripHtml(raw.title) : "";
  const url = typeof raw.url === "string" ? raw.url.trim() : "";
  if (!id || !title || !url) return null;

  const loc = typeof raw.candidate_required_location === "string"
    ? raw.candidate_required_location.trim()
    : "";
  if (loc && !GERMANY_ELIGIBLE_LOCATION_RE.test(loc)) return null;

  const tags = Array.isArray(raw.tags)
    ? raw.tags.filter((t): t is string => typeof t === "string" && t.trim().length > 0)
    : [];
  const plainDesc = stripHtml(raw.description);
  const isAusbildung = AUSBILDUNG_SIGNAL_RE.test(
    `${title} ${raw.job_type ?? ""} ${tags.join(" ")}`,
  );

  const mapped = buildOpportunityBase({
    provider: REMOTIVE_PROVIDER,
    externalId: id,
    sourceName: "Remotive Europa",
    sourceUrl: url,
    title,
    goal: isAusbildung ? "ausbildung" : "arbeit",
    companyName: typeof raw.company_name === "string" ? raw.company_name : null,
    location: loc || "Deutschland / Remote",
    description: plainDesc || null,
    employmentType:
      raw.job_type === "full_time"
        ? "Vollzeit"
        : raw.job_type === "part_time"
          ? "Teilzeit"
          : raw.job_type ?? null,
    homeOffice: true,
    postedAt: safeIso(raw.publication_date),
    keywords: [raw.category ?? "", ...tags].filter(Boolean),
  });

  return mapped && hasRealContactEmail(mapped) ? mapped : null;
}

async function fetchRemotiveFeed(): Promise<Opportunity[]> {
  if (!process.env.VITEST && remotiveFeedCache && remotiveFeedCache.expiresAt > Date.now()) {
    return remotiveFeedCache.items;
  }
  if (!process.env.VITEST && remotiveInFlight) return remotiveInFlight;

  const loader = (async () => {
    try {
      const res = await fetch(REMOTIVE_URL, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
        cache: "no-store",
      });
      if (!res.ok) return [];
      const json = (await res.json()) as { jobs?: unknown };
      const rows = Array.isArray(json.jobs) ? (json.jobs as RemotiveRawJob[]) : [];
      const out: Opportunity[] = [];
      const seen = new Set<string>();
      for (const raw of rows) {
        const mapped = mapRemotiveJob(raw);
        if (mapped && !seen.has(mapped.id)) {
          seen.add(mapped.id);
          out.push(mapped);
        }
      }
      if (!process.env.VITEST) {
        remotiveFeedCache = { items: out, expiresAt: Date.now() + REMOTE_BOARD_TTL_MS };
      }
      return out;
    } catch {
      return [];
    } finally {
      remotiveInFlight = null;
    }
  })();

  if (!process.env.VITEST) remotiveInFlight = loader;
  return loader;
}

export async function fetchRemotiveOpportunities(
  params: OpportunitySearchParams,
): Promise<{ items: Opportunity[]; total: number }> {
  const feed = await fetchRemotiveFeed();
  const filtered = feed.filter((item) => matchesSearchFilters(item, params));
  return { items: filtered.slice(0, 30), total: filtered.length };
}

// ---------------------------------------------------------------------------
// 4. Verified German Employer Personio XML Feeds (FREE, ZERO API KEY)
// ---------------------------------------------------------------------------

interface PersonioCompanyFeed {
  slug: string;
  companyName: string;
  defaultCity: string;
}

/** Curated German employers whose official public Personio XML feeds include
 *  verified direct HR application emails (incl. Ausbildung & Arbeit). */
const PERSONIO_GERMAN_FEEDS: readonly PersonioCompanyFeed[] = [
  { slug: "cargoboard", companyName: "Cargoboard GmbH & Co. KG", defaultCity: "Paderborn" },
  { slug: "vapiano", companyName: "Vapiano Deutschland", defaultCity: "Deutschland" },
  { slug: "holy", companyName: "HOLY Energy GmbH", defaultCity: "Berlin" },
  { slug: "ottonova", companyName: "ottonova Holding AG", defaultCity: "München" },
];

let personioFeedCache: { items: Opportunity[]; expiresAt: number } | null = null;
let personioInFlight: Promise<Opportunity[]> | null = null;

function extractXmlTag(block: string, tag: string): string {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, "i");
  const m = block.match(re);
  if (!m?.[1]) return "";
  return m[1]
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .trim();
}

function parsePersonioXmlPositions(xml: string, feed: PersonioCompanyFeed): Opportunity[] {
  const blocks = xml.split(/<position\b[^>]*>/i).slice(1);
  const out: Opportunity[] = [];

  for (const rawBlock of blocks) {
    const block = rawBlock.split(/<\/position>/i)[0] ?? "";
    const posId = stripHtml(extractXmlTag(block, "id"));
    const title = stripHtml(extractXmlTag(block, "name"));
    if (!posId || !title) continue;

    const office = stripHtml(extractXmlTag(block, "office"));
    const department = stripHtml(extractXmlTag(block, "department"));
    const category = stripHtml(extractXmlTag(block, "recruitingCategory"));
    const employmentTypeRaw = stripHtml(extractXmlTag(block, "employmentType"));
    const schedule = stripHtml(extractXmlTag(block, "schedule"));
    const keywordsRaw = stripHtml(extractXmlTag(block, "keywords"));
    const createdAt = stripHtml(extractXmlTag(block, "createdAt"));
    const applyUrl =
      stripHtml(extractXmlTag(block, "applyUrl")) ||
      `https://${feed.slug}.jobs.personio.de/job/${encodeURIComponent(posId)}`;

    const combinedDesc = extractXmlTag(block, "jobDescriptionCombined");
    const descHtml =
      combinedDesc ||
      Array.from(block.matchAll(/<value>([\s\S]*?)<\/value>/gi))
        .map((m) => m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1"))
        .join("\n\n");
    const plainDesc = stripHtml(descHtml);

    const isAusbildung =
      /trainee|intern|working_student|apprentice/i.test(employmentTypeRaw) ||
      AUSBILDUNG_SIGNAL_RE.test(`${title} ${department} ${category} ${keywordsRaw}`);

    const employmentType =
      /full-time/i.test(schedule)
        ? "Vollzeit"
        : /part-time/i.test(schedule)
          ? "Teilzeit"
          : null;

    const location =
      office && office.toLowerCase() !== feed.companyName.toLowerCase()
        ? office
        : feed.defaultCity;

    const keywords = [
      department,
      category,
      ...keywordsRaw.split(",").map((k) => k.trim()),
    ].filter(Boolean);

    const mapped = buildOpportunityBase({
      provider: PERSONIO_PROVIDER,
      externalId: `${feed.slug}_${posId}`,
      sourceName: `${feed.companyName} · Karriere`,
      sourceUrl: applyUrl,
      applicationUrl: applyUrl,
      title,
      goal: isAusbildung ? "ausbildung" : "arbeit",
      companyName: feed.companyName,
      location,
      description: plainDesc || null,
      employmentType,
      homeOffice: /\b(remote|home\s?office|mobil(?:es)?\s+arbeiten)\b/i.test(
        `${title} ${office} ${plainDesc.slice(0, 600)}`,
      )
        ? true
        : null,
      postedAt: safeIso(createdAt),
      keywords,
    });

    if (mapped && hasRealContactEmail(mapped)) {
      out.push(mapped);
    }
  }

  return out;
}

async function fetchPersonioFeed(): Promise<Opportunity[]> {
  if (!process.env.VITEST && personioFeedCache && personioFeedCache.expiresAt > Date.now()) {
    return personioFeedCache.items;
  }
  if (!process.env.VITEST && personioInFlight) return personioInFlight;

  const loader = (async () => {
    try {
      const settled = await Promise.allSettled(
        PERSONIO_GERMAN_FEEDS.map(async (feed) => {
          const res = await fetch(`https://${feed.slug}.jobs.personio.de/xml`, {
            headers: { Accept: "application/xml, text/xml" },
            signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
            cache: "no-store",
          });
          if (!res.ok) return [] as Opportunity[];
          const xml = await res.text();
          return xml.includes("<position") ? parsePersonioXmlPositions(xml, feed) : [];
        }),
      );
      const out: Opportunity[] = [];
      const seen = new Set<string>();
      for (const s of settled) {
        if (s.status !== "fulfilled") continue;
        for (const item of s.value) {
          if (!seen.has(item.id)) {
            seen.add(item.id);
            out.push(item);
          }
        }
      }
      if (!process.env.VITEST) {
        personioFeedCache = { items: out, expiresAt: Date.now() + COMPANY_ATS_TTL_MS };
      }
      return out;
    } catch {
      return [];
    } finally {
      personioInFlight = null;
    }
  })();

  if (!process.env.VITEST) personioInFlight = loader;
  return loader;
}

export async function fetchPersonioOpportunities(
  params: OpportunitySearchParams,
): Promise<{ items: Opportunity[]; total: number }> {
  const feed = await fetchPersonioFeed();
  const filtered = feed.filter((item) => matchesSearchFilters(item, params));
  return { items: filtered.slice(0, 30), total: filtered.length };
}

// ---------------------------------------------------------------------------
// 5. Verified German Greenhouse Public Boards (FREE, ZERO API KEY)
// ---------------------------------------------------------------------------

interface GreenhouseCompanyBoard {
  slug: string;
  companyName: string;
}

interface GreenhouseRawJob {
  id?: string | number;
  title?: string;
  absolute_url?: string;
  updated_at?: string;
  first_published?: string;
  location?: { name?: string };
  content?: string;
  departments?: Array<{ name?: string }>;
}

const GREENHOUSE_GERMAN_BOARDS: readonly GreenhouseCompanyBoard[] = [
  { slug: "n26", companyName: "N26" },
  { slug: "hellofresh", companyName: "HelloFresh" },
];

let greenhouseFeedCache: { items: Opportunity[]; expiresAt: number } | null = null;
let greenhouseInFlight: Promise<Opportunity[]> | null = null;

function mapGreenhouseJob(
  raw: GreenhouseRawJob,
  board: GreenhouseCompanyBoard,
): Opportunity | null {
  const id = raw.id != null ? String(raw.id).trim() : "";
  const title = typeof raw.title === "string" ? stripHtml(raw.title) : "";
  const url = typeof raw.absolute_url === "string" ? raw.absolute_url.trim() : "";
  const loc = typeof raw.location?.name === "string" ? raw.location.name.trim() : "";
  if (!id || !title || !url) return null;
  if (!loc || !GERMANY_STRICT_LOCATION_RE.test(loc)) return null;

  // Greenhouse encodes HTML entities inside `content` (e.g. `&lt;p&gt;`), so decode twice safely.
  const decodedContent = stripHtml(stripHtml(raw.content));
  const depts = Array.isArray(raw.departments)
    ? raw.departments
        .map((d) => (typeof d?.name === "string" ? d.name.trim() : ""))
        .filter(Boolean)
    : [];
  const isAusbildung = AUSBILDUNG_SIGNAL_RE.test(`${title} ${depts.join(" ")}`);

  const mapped = buildOpportunityBase({
    provider: GREENHOUSE_PROVIDER,
    externalId: `${board.slug}_${id}`,
    sourceName: `${board.companyName} · Karriere`,
    sourceUrl: url,
    applicationUrl: url,
    title,
    goal: isAusbildung ? "ausbildung" : "arbeit",
    companyName: board.companyName,
    location: loc,
    description: decodedContent || null,
    homeOffice: /\bremote\b/i.test(loc) ? true : null,
    postedAt: safeIso(raw.first_published || raw.updated_at),
    keywords: depts,
  });

  return mapped && hasRealContactEmail(mapped) ? mapped : null;
}

async function fetchGreenhouseFeed(): Promise<Opportunity[]> {
  if (!process.env.VITEST && greenhouseFeedCache && greenhouseFeedCache.expiresAt > Date.now()) {
    return greenhouseFeedCache.items;
  }
  if (!process.env.VITEST && greenhouseInFlight) return greenhouseInFlight;

  const loader = (async () => {
    try {
      const settled = await Promise.allSettled(
        GREENHOUSE_GERMAN_BOARDS.map(async (board) => {
          const res = await fetch(
            `https://boards-api.greenhouse.io/v1/boards/${board.slug}/jobs?content=true`,
            {
              headers: { Accept: "application/json" },
              signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
              cache: "no-store",
            },
          );
          if (!res.ok) return [] as Opportunity[];
          const json = (await res.json()) as { jobs?: unknown };
          const rows = Array.isArray(json.jobs) ? (json.jobs as GreenhouseRawJob[]) : [];
          const mapped: Opportunity[] = [];
          for (const raw of rows) {
            const item = mapGreenhouseJob(raw, board);
            if (item) mapped.push(item);
          }
          return mapped;
        }),
      );
      const out: Opportunity[] = [];
      const seen = new Set<string>();
      for (const s of settled) {
        if (s.status !== "fulfilled") continue;
        for (const item of s.value) {
          if (!seen.has(item.id)) {
            seen.add(item.id);
            out.push(item);
          }
        }
      }
      if (!process.env.VITEST) {
        greenhouseFeedCache = { items: out, expiresAt: Date.now() + COMPANY_ATS_TTL_MS };
      }
      return out;
    } catch {
      return [];
    } finally {
      greenhouseInFlight = null;
    }
  })();

  if (!process.env.VITEST) greenhouseInFlight = loader;
  return loader;
}

export async function fetchGreenhouseOpportunities(
  params: OpportunitySearchParams,
): Promise<{ items: Opportunity[]; total: number }> {
  const feed = await fetchGreenhouseFeed();
  const filtered = feed.filter((item) => matchesSearchFilters(item, params));
  return { items: filtered.slice(0, 30), total: filtered.length };
}

// ---------------------------------------------------------------------------
// 6. Adzuna Germany (FREE API — auto-enabled with ADZUNA_APP_ID + ADZUNA_APP_KEY)
// ---------------------------------------------------------------------------

interface AdzunaRawJob {
  id?: string | number;
  title?: string;
  description?: string;
  redirect_url?: string;
  created?: string;
  company?: { display_name?: string };
  location?: { display_name?: string; area?: string[] };
  salary_min?: number;
  salary_max?: number;
  contract_time?: string;
  category?: { label?: string };
}

export async function fetchAdzunaOpportunities(
  params: OpportunitySearchParams,
): Promise<{ items: Opportunity[]; total: number }> {
  const appId = process.env.ADZUNA_APP_ID?.trim();
  const appKey = process.env.ADZUNA_APP_KEY?.trim();
  if (!appId || !appKey) return { items: [], total: 0 };

  const whatParts: string[] = [];
  if (params.keyword) whatParts.push(params.keyword);
  else if (params.role) whatParts.push(params.role);
  if (
    params.goal === "ausbildung" &&
    !AUSBILDUNG_SIGNAL_RE.test(whatParts.join(" "))
  ) {
    whatParts.push("Ausbildung");
  }
  const where =
    params.cities.length === 1
      ? params.cities[0]
      : params.location || "";

  const qs = new URLSearchParams({
    app_id: appId,
    app_key: appKey,
    results_per_page: "25",
  });
  if (whatParts.length > 0) qs.set("what", whatParts.join(" "));
  if (where) qs.set("where", where);

  const page = Math.max(1, Math.min(params.page, 10));
  const url = `https://api.adzuna.com/v1/api/jobs/de/search/${page}?${qs.toString()}`;

  try {
    const res = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
      cache: "no-store",
    });
    if (!res.ok) return { items: [], total: 0 };
    const json = (await res.json()) as { results?: unknown; count?: unknown };
    const rows = Array.isArray(json.results) ? (json.results as AdzunaRawJob[]) : [];
    const total = typeof json.count === "number" && Number.isFinite(json.count) ? json.count : rows.length;

    const items: Opportunity[] = [];
    for (const raw of rows) {
      const id = raw.id != null ? String(raw.id).trim() : "";
      const title = typeof raw.title === "string" ? stripHtml(raw.title) : "";
      const link = typeof raw.redirect_url === "string" ? raw.redirect_url : "";
      if (!id || !title || !link) continue;

      const annual =
        typeof raw.salary_min === "number" && raw.salary_min > 0
          ? raw.salary_min
          : typeof raw.salary_max === "number" && raw.salary_max > 0
            ? raw.salary_max
            : null;
      const monthly = annual ? Math.round(annual / 12) : null;
      const salary =
        monthly && monthly > 0
          ? {
              amount: monthly,
              unit: "monthly" as const,
              label: `${new Intl.NumberFormat("de-DE").format(monthly)} € / Monat`,
            }
          : null;

      const area = Array.isArray(raw.location?.area) ? raw.location.area : [];
      const mapped = buildOpportunityBase({
        provider: ADZUNA_PROVIDER,
        externalId: id,
        sourceName: "Adzuna Deutschland",
        sourceUrl: link,
        title,
        goal: params.goal,
        companyName: raw.company?.display_name ?? null,
        location: raw.location?.display_name ?? null,
        region: area[1] ?? null,
        description: stripHtml(raw.description) || null,
        employmentType:
          raw.contract_time === "full_time"
            ? "Vollzeit"
            : raw.contract_time === "part_time"
              ? "Teilzeit"
              : null,
        salary,
        postedAt: safeIso(raw.created),
        keywords: raw.category?.label ? [raw.category.label] : [],
      });
      if (mapped && matchesSearchFilters(mapped, params)) {
        items.push(mapped);
      }
    }
    return { items, total };
  } catch {
    return { items: [], total: 0 };
  }
}

// ---------------------------------------------------------------------------
// 3. Jooble Germany (FREE API — auto-enabled with JOOBLE_API_KEY)
// ---------------------------------------------------------------------------

interface JoobleRawJob {
  id?: string | number;
  title?: string;
  location?: string;
  snippet?: string;
  salary?: string;
  source?: string;
  type?: string;
  link?: string;
  company?: string;
  updated?: string;
}

export async function fetchJoobleOpportunities(
  params: OpportunitySearchParams,
): Promise<{ items: Opportunity[]; total: number }> {
  const apiKey = process.env.JOOBLE_API_KEY?.trim();
  if (!apiKey) return { items: [], total: 0 };

  const kwParts: string[] = [];
  if (params.keyword) kwParts.push(params.keyword);
  else if (params.role) kwParts.push(params.role);
  if (
    params.goal === "ausbildung" &&
    !AUSBILDUNG_SIGNAL_RE.test(kwParts.join(" "))
  ) {
    kwParts.push("Ausbildung");
  }
  const location =
    params.cities.length === 1
      ? params.cities[0]
      : params.location || "Deutschland";

  try {
    const res = await fetch(`https://de.jooble.org/api/${encodeURIComponent(apiKey)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        keywords: kwParts.join(" "),
        location,
        page: String(Math.max(1, Math.min(params.page, 10))),
      }),
      signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
      cache: "no-store",
    });
    if (!res.ok) return { items: [], total: 0 };
    const json = (await res.json()) as { jobs?: unknown; totalCount?: unknown };
    const rows = Array.isArray(json.jobs) ? (json.jobs as JoobleRawJob[]) : [];
    const total =
      typeof json.totalCount === "number" && Number.isFinite(json.totalCount)
        ? json.totalCount
        : rows.length;

    const items: Opportunity[] = [];
    for (const raw of rows) {
      const title = typeof raw.title === "string" ? stripHtml(raw.title) : "";
      const link = typeof raw.link === "string" ? raw.link.trim() : "";
      if (!title || !link) continue;

      const externalId =
        raw.id != null && String(raw.id).trim()
          ? String(raw.id).trim()
          : createHash("sha256").update(link).digest("hex").slice(0, 24);

      const mapped = buildOpportunityBase({
        provider: JOOBLE_PROVIDER,
        externalId,
        sourceName: raw.source?.trim() ? `Jooble · ${raw.source.trim()}` : "Jooble Deutschland",
        sourceUrl: link,
        title,
        goal: params.goal,
        companyName: typeof raw.company === "string" ? raw.company : null,
        location: typeof raw.location === "string" ? raw.location : null,
        description: stripHtml(raw.snippet) || null,
        employmentType: typeof raw.type === "string" ? raw.type : null,
        postedAt: safeIso(raw.updated),
      });
      if (mapped && matchesSearchFilters(mapped, params)) {
        items.push(mapped);
      }
    }
    return { items, total };
  } catch {
    return { items: [], total: 0 };
  }
}

// ---------------------------------------------------------------------------
// Orchestrator + Cross-Source Deduplication + Secondary Detail Resolution
// ---------------------------------------------------------------------------

export function isSecondaryProviderKey(key: string): boolean {
  const idx = key.indexOf(":");
  if (idx <= 0) return false;
  return SECONDARY_PROVIDERS.has(key.slice(0, idx));
}

export interface SecondaryFetchResult {
  items: Opportunity[];
  extraTotal: number;
  activeProviders: string[];
}

export async function fetchSecondaryOpportunities(
  params: OpportunitySearchParams,
  opts?: { forceInTests?: boolean; onlyWithEmail?: boolean },
): Promise<SecondaryFetchResult> {
  // Keep existing BA-only unit tests 100% deterministic unless explicitly opted in.
  if (process.env.VITEST && !opts?.forceInTests) {
    return { items: [], extraTotal: 0, activeProviders: [] };
  }

  const [arbeitnow, jobicy, remotive, personio, greenhouse, adzuna, jooble] =
    await Promise.allSettled([
      fetchArbeitnowOpportunities(params),
      fetchJobicyOpportunities(params),
      fetchRemotiveOpportunities(params),
      fetchPersonioOpportunities(params),
      fetchGreenhouseOpportunities(params),
      fetchAdzunaOpportunities(params),
      fetchJoobleOpportunities(params),
    ]);

  const items: Opportunity[] = [];
  let extraTotal = 0;
  const activeProviders: string[] = [];

  for (const [name, settled] of [
    [PERSONIO_PROVIDER, personio],
    [GREENHOUSE_PROVIDER, greenhouse],
    [JOBICY_PROVIDER, jobicy],
    [REMOTIVE_PROVIDER, remotive],
    [ARBEITNOW_PROVIDER, arbeitnow],
    [ADZUNA_PROVIDER, adzuna],
    [JOOBLE_PROVIDER, jooble],
  ] as const) {
    if (settled.status !== "fulfilled") continue;
    const providerItems = opts?.onlyWithEmail
      ? settled.value.items.filter(hasRealContactEmail)
      : settled.value.items;
    if (providerItems.length > 0) {
      activeProviders.push(name);
      items.push(...providerItems);
      extraTotal += opts?.onlyWithEmail ? providerItems.length : settled.value.total;
    }
  }

  return { items, extraTotal, activeProviders };
}

function dedupeSignature(item: Opportunity): string {
  const company = normalizeToken(item.company_name);
  const title = normalizeToken(item.title);
  const city = normalizeToken(item.location_detail?.city ?? cleanCityName(item.location));
  return `${company}|${title}|${city}`;
}

function mergeDuplicateIntoTarget(target: Opportunity, sec: Opportunity): Opportunity {
  const nextSources = target.additional_sources.some((s) => s.url === sec.source_url)
    ? target.additional_sources
    : [
        ...target.additional_sources,
        {
          url: sec.source_url,
          source_type: sec.source_type,
          source_name: sec.source_name,
        },
      ].slice(0, 10);
  const nextSourceIds = Array.from(
    new Set([...(target.source_ids ?? []), target.provider, sec.provider]),
  ).slice(0, 10);
  const upgradedContact =
    !hasRealContactEmail(target) && hasRealContactEmail(sec)
      ? sec.contact
      : target.contact;
  return {
    ...target,
    additional_sources: nextSources,
    source_ids: nextSourceIds,
    contact: upgradedContact,
  };
}

/**
 * Merge secondary-provider offers onto primary (Bundesagentur) offers:
 *  - Deduplicates matching `(company, title, city)` across providers.
 *  - Preserves primary row as authoritative, appending secondary source metadata
 *    into `additional_sources` and `source_ids`, and back-filling a real contact
 *    email if the secondary source published one that the primary lacked.
 *  - Ranks unique secondary offers with real contact emails first, then newest.
 */
export function mergeOpportunitiesWithDedupe(
  primary: readonly Opportunity[],
  secondary: readonly Opportunity[],
): { merged: Opportunity[]; addedCount: number } {
  if (secondary.length === 0) {
    return { merged: [...primary], addedCount: 0 };
  }

  const out: Opportunity[] = primary.map((item) => ({ ...item }));
  const indexById = new Map<string, number>();
  const indexBySig = new Map<string, number>();

  for (let i = 0; i < out.length; i += 1) {
    indexById.set(out[i].id, i);
    const sig = dedupeSignature(out[i]);
    if (sig !== "||") indexBySig.set(sig, i);
  }

  const uniqueSecondary: Opportunity[] = [];
  for (const sec of secondary) {
    if (indexById.has(sec.id)) continue;
    const sig = dedupeSignature(sec);
    const existingIdx = sig !== "||" ? indexBySig.get(sig) : undefined;

    if (existingIdx !== undefined) {
      if (existingIdx < out.length) {
        out[existingIdx] = mergeDuplicateIntoTarget(out[existingIdx], sec);
      } else {
        const secPos = existingIdx - out.length;
        uniqueSecondary[secPos] = mergeDuplicateIntoTarget(uniqueSecondary[secPos], sec);
      }
      continue;
    }

    indexById.set(sec.id, out.length + uniqueSecondary.length);
    if (sig !== "||") indexBySig.set(sig, out.length + uniqueSecondary.length);
    uniqueSecondary.push(sec);
  }

  // Prioritize unique secondary offers that have a direct contact email, then newest.
  uniqueSecondary.sort((a, b) => {
    const aMail = hasRealContactEmail(a) ? 1 : 0;
    const bMail = hasRealContactEmail(b) ? 1 : 0;
    if (aMail !== bMail) return bMail - aMail;
    const aTs = a.posted_at ? Date.parse(a.posted_at) : 0;
    const bTs = b.posted_at ? Date.parse(b.posted_at) : 0;
    return bTs - aTs;
  });

  // Interleave up to 10 secondary offers smoothly into the primary page (every
  // 2nd slot while email-bearing offers remain, then every 3rd slot) so users
  // immediately see more "Add to application" email offers right on page 1.
  const merged: Opportunity[] = [];
  let sIdx = 0;
  const maxInterleave = Math.min(uniqueSecondary.length, 10);
  for (let pIdx = 0; pIdx < out.length; pIdx += 1) {
    merged.push(out[pIdx]);
    if (sIdx < maxInterleave) {
      const nextIsEmail = hasRealContactEmail(uniqueSecondary[sIdx]);
      const cadence = nextIsEmail ? 2 : 3;
      if ((pIdx + 1) % cadence === 0) {
        merged.push(uniqueSecondary[sIdx]);
        sIdx += 1;
      }
    }
  }
  while (sIdx < uniqueSecondary.length) {
    merged.push(uniqueSecondary[sIdx]);
    sIdx += 1;
  }

  return { merged, addedCount: uniqueSecondary.length };
}

/**
 * Fallback live resolver for secondary-provider keys when their cached details
 * entry has expired. All zero-key providers resolve live from their L1-cached
 * public feeds; Adzuna/Jooble have no single-item lookup API so expired entries
 * return 404.
 */
export async function resolveSecondaryOpportunity(key: string): Promise<Opportunity> {
  const idx = key.indexOf(":");
  const provider = idx > 0 ? key.slice(0, idx) : "";
  const feedLoaders: Record<string, () => Promise<Opportunity[]>> = {
    [ARBEITNOW_PROVIDER]: fetchArbeitnowFeed,
    [JOBICY_PROVIDER]: fetchJobicyFeed,
    [REMOTIVE_PROVIDER]: fetchRemotiveFeed,
    [PERSONIO_PROVIDER]: fetchPersonioFeed,
    [GREENHOUSE_PROVIDER]: fetchGreenhouseFeed,
  };
  const loader = feedLoaders[provider];
  if (loader) {
    const feed = await loader();
    const hit = feed.find((item) => item.id === key);
    if (hit) return hit;
  }
  throw new OpportunityNotFoundError(
    "This opportunity could not be found or is no longer available.",
  );
}
