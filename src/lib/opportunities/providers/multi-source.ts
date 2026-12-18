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
 *  1. Arbeitnow Germany (`arbeitnow`) — 100% free public JSON API, ZERO API key
 *     required. Always enabled in production; feed pages cached in-process for
 *     15 minutes so searches filter in < 2 ms.
 *  2. Adzuna Germany (`adzuna`) — free German job API (hundreds of thousands of
 *     Ausbildung + Arbeit listings). Activates automatically whenever
 *     `ADZUNA_APP_ID` and `ADZUNA_APP_KEY` are configured.
 *  3. Jooble Germany (`jooble`) — free German job aggregator API. Activates
 *     automatically whenever `JOOBLE_API_KEY` is configured.
 *
 * Every secondary provider runs in parallel with a strict 2.5 s timeout and
 * fails silently on network/rate-limit errors so the primary Bundesagentur
 * search is NEVER slowed down or broken.
 */

export const ARBEITNOW_PROVIDER = "arbeitnow";
export const ADZUNA_PROVIDER = "adzuna";
export const JOOBLE_PROVIDER = "jooble";

const SECONDARY_PROVIDERS = new Set([
  ARBEITNOW_PROVIDER,
  ADZUNA_PROVIDER,
  JOOBLE_PROVIDER,
]);

const ARBEITNOW_URL = "https://www.arbeitnow.com/api/job-board-api";
const ARBEITNOW_FEED_TTL_MS = 15 * 60 * 1000;
const PROVIDER_TIMEOUT_MS = 2_500;

const AUSBILDUNG_SIGNAL_RE =
  /\b(ausbildung|azubi|auszubildend\w*|duales?\s+studium|berufsausbildung|lehrstelle|trainee|praktikum|werkstudent)\b/i;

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
      const pages = [1, 2];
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
// 2. Adzuna Germany (FREE API — auto-enabled with ADZUNA_APP_ID + ADZUNA_APP_KEY)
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
  opts?: { forceInTests?: boolean },
): Promise<SecondaryFetchResult> {
  // Keep existing BA-only unit tests 100% deterministic unless explicitly opted in.
  if (process.env.VITEST && !opts?.forceInTests) {
    return { items: [], extraTotal: 0, activeProviders: [] };
  }

  const [arbeitnow, adzuna, jooble] = await Promise.allSettled([
    fetchArbeitnowOpportunities(params),
    fetchAdzunaOpportunities(params),
    fetchJoobleOpportunities(params),
  ]);

  const items: Opportunity[] = [];
  let extraTotal = 0;
  const activeProviders: string[] = [];

  for (const [name, settled] of [
    [ARBEITNOW_PROVIDER, arbeitnow],
    [ADZUNA_PROVIDER, adzuna],
    [JOOBLE_PROVIDER, jooble],
  ] as const) {
    if (settled.status !== "fulfilled") continue;
    if (settled.value.items.length > 0) {
      activeProviders.push(name);
      items.push(...settled.value.items);
      extraTotal += settled.value.total;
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
      const target = out[existingIdx];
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
      out[existingIdx] = {
        ...target,
        additional_sources: nextSources,
        source_ids: nextSourceIds,
        contact: upgradedContact,
      };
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

  // Interleave up to 8 secondary offers smoothly into the primary page (every
  // 3rd slot) so users immediately see richer multi-source results on page 1,
  // while keeping Bundesagentur offers prominent at the top.
  const merged: Opportunity[] = [];
  let sIdx = 0;
  const maxInterleave = Math.min(uniqueSecondary.length, 8);
  for (let pIdx = 0; pIdx < out.length; pIdx += 1) {
    merged.push(out[pIdx]);
    if ((pIdx + 1) % 3 === 0 && sIdx < maxInterleave) {
      merged.push(uniqueSecondary[sIdx]);
      sIdx += 1;
    }
  }
  while (sIdx < uniqueSecondary.length) {
    merged.push(uniqueSecondary[sIdx]);
    sIdx += 1;
  }

  return { merged, addedCount: uniqueSecondary.length };
}

/**
 * Fallback live resolver for secondary-provider keys when their 6-hour details
 * cache entry has expired. Arbeitnow resolves live from its public JSON feed;
 * Adzuna/Jooble have no single-item lookup API so expired entries return 404.
 */
export async function resolveSecondaryOpportunity(key: string): Promise<Opportunity> {
  const idx = key.indexOf(":");
  const provider = idx > 0 ? key.slice(0, idx) : "";
  if (provider === ARBEITNOW_PROVIDER) {
    const feed = await fetchArbeitnowFeed();
    const hit = feed.find((item) => item.id === key);
    if (hit) return hit;
  }
  throw new OpportunityNotFoundError(
    "This opportunity could not be found or is no longer available.",
  );
}
