import "server-only";

import { createHash } from "node:crypto";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  candidateProfileSchema,
  type CandidateProfile,
} from "@/lib/bewerbung-schema";
import {
  BaFetchFailure,
  OpportunityNotFoundError,
  OpportunityProviderError,
  fetchOpportunityWindow,
  hasRealContactEmail,
  resolveOpportunity,
} from "@/lib/opportunities/providers/arbeitsagentur";
import {
  fetchSecondaryOpportunities,
  isSecondaryProviderKey,
  mergeOpportunitiesWithDedupe,
  resolveSecondaryOpportunity,
} from "@/lib/opportunities/providers/multi-source";
import {
  expandGermanJobSynonyms,
  prioritizeDirectEmailCandidates,
} from "@/lib/opportunities/providers/email-boost";
import { computeSmartMatch } from "@/lib/opportunities/matching/smart-match";
import { applySmartMatchBatch } from "@/lib/opportunities/matching/ai-match-assistant";
import {
  EMAIL_SCAN_LIMIT,
  OPPORTUNITY_SCHEMA_VERSION,
  opportunitySchema,
  usesScanWindow,
  type EmailScanResponse,
  type Opportunity,
  type OpportunitySearchParams,
  type OpportunitySearchResponse,
  type OpportunityWindow,
  type SourceStatus,
} from "@/lib/opportunities/types";

export {
  BaFetchFailure,
  OpportunityNotFoundError,
  OpportunityProviderError,
};

const CACHE_TTL_MS = 5 * 60 * 1000;
/** Degraded (partially failed) windows are cached much shorter so the cache
 *  self-heals as soon as the upstream recovers. */
const DEGRADED_CACHE_TTL_MS = 60 * 1000;
/** Details cache (2 h): job contact emails rarely change within hours, so
 *  re-scanning specialties and flipping pages becomes near-instant. */
const DETAILS_CACHE_TTL_MS = 2 * 60 * 60 * 1000;
/** Email-scan cache (15 min): switching back to a specialty or toggling the
 *  filter returns immediately from the shared cache. */
const EMAIL_SCAN_CACHE_TTL_MS = 15 * 60 * 1000;
export const BA_SOURCE_ID = "bundesagentur";

/**
 * Shared cache payload. MUST stay user-independent: no user ids, no
 * candidate profiles, no match data — matching happens after the cache read.
 *
 * v3: `mode` distinguishes true upstream pagination (window = one page) from
 * bounded server-side windows (window = filtered/sorted set, page-independent,
 * so turning pages never re-hits the provider).
 * v4: payload shape unchanged — `match` stays null in the shared window; the
 * explainable MatchResult is attached only in-memory, per user.
 */
const freshnessCountsSchema = z.object({
  any: z.number().int().min(0),
  today: z.number().int().min(0),
  yesterday: z.number().int().min(0),
  week: z.number().int().min(0),
  twoWeeks: z.number().int().min(0),
  fourWeeks: z.number().int().min(0),
});
const filterCountsSchema = z.object({
  freshness: freshnessCountsSchema,
  beginn: z.object({
    any: z.number().int().min(0),
    from_now: z.number().int().min(0),
    months: z.array(
      z.object({
        month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
        count: z.number().int().min(0),
      }),
    ),
  }),
});
const cachePayloadSchema = z.object({
  mode: z.enum(["upstream", "scan"]),
  window: z.array(opportunitySchema),
  total: z.number().int().min(0),
  scan_truncated: z.boolean(),
  exhausted: z.boolean(),
  /** Partial window from a mid-scan upstream failure. `default(false)` keeps
   *  older cached payloads valid (they were never degraded). */
  degraded: z.boolean().default(false),
  /** Real per-option counts (scan mode); v8 payloads always carry the field. */
  filter_counts: filterCountsSchema.nullable().default(null),
  generated_at: z.string(),
});
type CachePayload = z.infer<typeof cachePayloadSchema>;

const emailScanCacheSchema = z.object({
  results: z.array(opportunitySchema),
  scanned: z.number().int().min(0),
  total: z.number().int().min(0),
  exhausted: z.boolean(),
  offset: z.number().int().min(0).default(0),
  next_offset: z.number().int().min(0).nullable().default(null),
  generated_at: z.string(),
});
type EmailScanCachePayload = z.infer<typeof emailScanCacheSchema>;

function providerQueryHash(params: OpportunitySearchParams, withPage: boolean) {
  const providerQuery: Record<string, unknown> = {
    provider: "arbeitsagentur",
    goal: params.goal,
    keyword: params.keyword,
    role: params.role,
    company: params.company,
    location: params.location,
    radius: params.radius ?? null,
    cities: params.cities,
    beginn: params.beginn,
    freshness: params.freshness,
    sort: params.sort,
    employment: params.employment,
    training_type: params.training_type,
    home_office: params.home_office,
    salary: params.salary,
    // contact_email is deliberately NOT in the key: the server no longer
    // filters by it (the source listing carries no contact data — the filter
    // is a client-side view over the enriched page), so email=any and
    // email=available share ONE cached window and toggling is a cache hit.
    distance_max: params.distance_max ?? null,
    pageSize: params.pageSize,
  };
  if (withPage) providerQuery.page = params.page;
  return createHash("sha256")
    .update(JSON.stringify(providerQuery))
    .digest("hex");
}

/**
 * Cache key = version + mode + hash of the provider search query only.
 * `match` (and therefore any profile-derived data) is deliberately excluded
 * so the shared cache can never contain or leak user-specific results.
 * Upstream mode is per-page; scan mode is page-independent (the window).
 */
export function buildCacheKey(params: OpportunitySearchParams): string {
  const scan = usesScanWindow(params);
  return scan
    ? `v${OPPORTUNITY_SCHEMA_VERSION}:scan:${providerQueryHash(params, false)}`
    : `v${OPPORTUNITY_SCHEMA_VERSION}:page:${providerQueryHash(params, true)}`;
}

/** User-independent cache key for a specialty's "Add to application only" scan. */
export function buildEmailScanCacheKey(
  params: OpportunitySearchParams,
  offset = 0,
): string {
  const base = `v${OPPORTUNITY_SCHEMA_VERSION}:email-scan:${providerQueryHash(
    { ...params, pageSize: EMAIL_SCAN_PAGE_SIZE },
    false,
  )}`;
  return offset > 0 ? `${base}:off${offset}` : base;
}

const isL1CacheEnabled = () => !process.env.VITEST;

interface L1Entry<T> {
  value: T;
  expiresAt: number;
}

const L1_WINDOW_MAX = 120;
const L1_DETAILS_MAX = 1200;
const L1_DETAILS_TTL_MS = 30 * 60 * 1000;
const L1_EMAIL_SCAN_MAX = 60;
const L1_PROFILE_MAX = 200;
const L1_PROFILE_TTL_MS = 60 * 1000;
const windowL1Cache = new Map<string, L1Entry<CachePayload>>();
const detailsL1Cache = new Map<string, L1Entry<Opportunity>>();
const emailScanL1Cache = new Map<string, L1Entry<EmailScanCachePayload>>();
const profileL1Cache = new Map<string, L1Entry<CandidateProfile | null>>();
const inFlightWindows = new Map<string, Promise<CachePayload>>();

function l1Get<T>(cache: Map<string, L1Entry<T>>, key: string): T | null {
  if (!isL1CacheEnabled()) return null;
  const entry = cache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    cache.delete(key);
    return null;
  }
  return entry.value;
}

function l1Set<T>(
  cache: Map<string, L1Entry<T>>,
  key: string,
  value: T,
  ttlMs: number,
  maxSize: number,
): void {
  if (!isL1CacheEnabled()) return;
  if (cache.size >= maxSize) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, { value, expiresAt: Date.now() + ttlMs });
}

async function readCachedPayload(key: string): Promise<CachePayload | null> {
  const mem = l1Get(windowL1Cache, key);
  if (mem) return mem;
  const admin = createAdminClient();
  // Column is `results` (jsonb) per supabase/migrations/20260927060000_opportunities.sql.
  const { data, error } = await admin
    .from("opportunity_cache")
    .select("results")
    .eq("cache_key", key)
    .eq("schema_version", OPPORTUNITY_SCHEMA_VERSION)
    .gte("expires_at", new Date().toISOString())
    .maybeSingle();
  if (error || !data || !data.results) return null;
  const parsed = cachePayloadSchema.safeParse(data.results);
  if (!parsed.success) return null;
  l1Set(
    windowL1Cache,
    key,
    parsed.data,
    parsed.data.degraded ? DEGRADED_CACHE_TTL_MS : CACHE_TTL_MS,
    L1_WINDOW_MAX,
  );
  return parsed.data;
}

async function writeCachedPayload(
  key: string,
  payload: CachePayload,
  ttlMs: number = CACHE_TTL_MS,
) {
  l1Set(windowL1Cache, key, payload, ttlMs, L1_WINDOW_MAX);
  const persist = async () => {
    const admin = createAdminClient();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + ttlMs).toISOString();
    // Run opportunistic expired-row cleanup in parallel with the upsert so it
    // never adds a second sequential round-trip to uncached searches.
    const [, upsertResult] = await Promise.all([
      admin
        .from("opportunity_cache")
        .delete()
        .or(
          `expires_at.lt.${now.toISOString()},schema_version.lt.${OPPORTUNITY_SCHEMA_VERSION}`,
        ),
      admin.from("opportunity_cache").upsert({
        cache_key: key,
        provider: "arbeitsagentur",
        normalized_query: key,
        results: payload,
        expires_at: expiresAt,
        schema_version: OPPORTUNITY_SCHEMA_VERSION,
      }),
    ]);
    if (upsertResult.error)
      console.error("[opportunities] cache write failed:", upsertResult.error.message);
  };
  if (process.env.VITEST) {
    await persist();
  } else {
    void persist().catch(() => {});
  }
}

/** Fetch (or read from the shared cache) the user-independent window. */
async function fetchWindow(
  params: OpportunitySearchParams,
): Promise<CachePayload> {
  const key = buildCacheKey(params);
  const cached = await readCachedPayload(key);
  if (cached) return cached;
  const existing = inFlightWindows.get(key);
  if (existing) return existing;
  const pending = (async () => {
    try {
      const shouldFetchSecondary = params.page === 1 || usesScanWindow(params);
      const [baWindow, secondary] = await Promise.all([
        fetchOpportunityWindow(params),
        shouldFetchSecondary
          ? fetchSecondaryOpportunities(params)
          : Promise.resolve({ items: [], extraTotal: 0, activeProviders: [] }),
      ]);
      let mergedWindow = baWindow.window;
      let mergedTotal = baWindow.total;
      if (secondary.items.length > 0) {
        const { merged, addedCount } = mergeOpportunitiesWithDedupe(
          baWindow.window,
          secondary.items,
        );
        mergedWindow = merged;
        mergedTotal = baWindow.total + Math.max(addedCount, secondary.extraTotal);
        void writeCachedDetailsBatch(
          secondary.items.map((item) => ({ id: item.id, opportunity: item })),
        );
      }
      const payload = cachePayloadSchema.parse({
        ...baWindow,
        window: mergedWindow,
        total: mergedTotal,
        generated_at: new Date().toISOString(),
      });
      // A degraded window is real but partial: cache it briefly so the failure
      // does not amplify into repeated upstream scans, short enough that the
      // cache self-heals quickly once the source recovers.
      await writeCachedPayload(
        key,
        payload,
        baWindow.degraded ? DEGRADED_CACHE_TTL_MS : CACHE_TTL_MS,
      );
      return payload;
    } finally {
      inFlightWindows.delete(key);
    }
  })();
  inFlightWindows.set(key, pending);
  return pending;
}

/**
 * The cached, user-independent window WITHOUT per-user matching and without
 * page slicing — for programmatic consumers (Company & Email Discovery)
 * that need the full filtered set, not one UI page.
 *
 * Same shared cache, same provider call, same failure semantics as
 * `searchOpportunities`; the returned window never carries `match` data
 * (it is null in the shared payload by design).
 */
export async function fetchOpportunityWindowCached(
  params: OpportunitySearchParams,
): Promise<OpportunityWindow> {
  const payload = await fetchWindow(params);
  return {
    mode: payload.mode,
    window: payload.window,
    total: payload.total,
    scan_truncated: payload.scan_truncated,
    exhausted: payload.exhausted,
    degraded: payload.degraded,
    filter_counts: payload.filter_counts,
  };
}

/** The authenticated user's latest VALIDATED candidate profile, fetched
 *  server-side (never browser-supplied). Invalid/foreign JSON → null.
 *  Exported for reuse by the AI search pipeline (same source of truth —
 *  no second profile-lookup implementation). */
export async function getCandidateProfile(
  userId: string,
): Promise<CandidateProfile | null> {
  if (isL1CacheEnabled()) {
    const cached = profileL1Cache.get(userId);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value;
    }
  }
  const admin = createAdminClient();
  const [scannerRes, autoRes] = await Promise.all([
    admin
      .from("candidate_profiles")
      .select("profile_json, updated_at")
      .eq("user_id", userId)
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    Promise.resolve(
      admin
        .from("auto_bewerb_profiles")
        .select("extracted, updated_at")
        .eq("user_id", userId)
        .limit(1)
        .maybeSingle(),
    ).catch(() => ({ data: null })),
  ]);

  const scannerRow = scannerRes?.data as {
    profile_json?: unknown;
    updated_at?: string | null;
  } | null;
  const autoRow = autoRes?.data as {
    extracted?: unknown;
    updated_at?: string | null;
  } | null;

  const scannerParsed = scannerRow?.profile_json
    ? candidateProfileSchema.safeParse(scannerRow.profile_json)
    : null;
  const autoParsed = autoRow?.extracted
    ? candidateProfileSchema.safeParse(autoRow.extracted)
    : null;

  const scannerProfile = scannerParsed?.success ? scannerParsed.data : null;
  const autoProfile = autoParsed?.success ? autoParsed.data : null;

  let resolved: CandidateProfile | null;
  if (scannerProfile && autoProfile) {
    const scannerTs = scannerRow?.updated_at
      ? Date.parse(scannerRow.updated_at)
      : 0;
    const autoTs = autoRow?.updated_at ? Date.parse(autoRow.updated_at) : 0;
    resolved =
      !Number.isNaN(autoTs) && autoTs > (Number.isNaN(scannerTs) ? 0 : scannerTs)
        ? autoProfile
        : scannerProfile;
  } else {
    resolved = scannerProfile ?? autoProfile;
  }
  l1Set(profileL1Cache, userId, resolved, L1_PROFILE_TTL_MS, L1_PROFILE_MAX);
  return resolved;
}

/**
 * `sort=match` ordering (documented, deterministic):
 * - complete matches first, by score descending (ties by stable id);
 * - incomplete matches after all complete ones (stable id order) — an
 *   incomplete match carries NO score and is never ranked as a perfect
 *   match;
 * - (match: null cannot occur here — a candidate profile exists.)
 */
function compareByMatch(a: Opportunity, b: Opportunity): number {
  const aComplete = a.match?.status === "complete";
  const bComplete = b.match?.status === "complete";
  if (aComplete !== bComplete) return aComplete ? -1 : 1;
  if (aComplete && bComplete) {
    const diff = (b.match?.score ?? 0) - (a.match?.score ?? 0);
    if (diff !== 0) return diff;
  }
  if (a.id === b.id) return 0;
  return a.id < b.id ? -1 : 1;
}

/** Bounded contact enrichment for the CURRENT page only (1 single concurrent wave). */
const CONTACT_ENRICH_MAX_ITEMS = 20;
const CONTACT_ENRICH_CONCURRENCY = 20;
const EMAIL_SCAN_ENRICH_CONCURRENCY = 28;
const PAGE_ENRICH_DEADLINE_MS = 3000;
const BATCH_DETAIL_FETCH_OPTIONS = {
  timeoutMs: 2200,
  maxAttempts: 1,
  deadlineMs: 2800,
  backoffBaseMs: 120,
  label: "details",
} as const;

async function readCachedDetailsBatch(
  ids: readonly string[],
): Promise<Map<string, Opportunity>> {
  const found = new Map<string, Opportunity>();
  if (ids.length === 0) return found;
  const keyToId = new Map<string, string>();
  for (const id of ids) {
    const key = detailsCacheKey(id);
    const mem = l1Get(detailsL1Cache, key);
    if (mem) {
      found.set(id, mem);
    } else {
      keyToId.set(key, id);
    }
  }
  if (keyToId.size === 0) return found;
  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("opportunity_cache")
      .select("cache_key, results")
      .in("cache_key", [...keyToId.keys()])
      .eq("schema_version", OPPORTUNITY_SCHEMA_VERSION)
      .gte("expires_at", new Date().toISOString());
    if (error || !Array.isArray(data)) return found;
    for (const row of data as Array<{ cache_key?: unknown; results?: unknown }>) {
      if (typeof row.cache_key !== "string" || !row.results) continue;
      const id = keyToId.get(row.cache_key);
      if (!id) continue;
      const parsed = opportunitySchema.safeParse(row.results);
      if (parsed.success) {
        found.set(id, parsed.data);
        l1Set(
          detailsL1Cache,
          row.cache_key,
          parsed.data,
          L1_DETAILS_TTL_MS,
          L1_DETAILS_MAX,
        );
      }
    }
  } catch {
    // Cache failure must never break contact enrichment.
  }
  return found;
}

async function writeCachedDetailsBatch(
  entries: ReadonlyArray<{ id: string; opportunity: Opportunity }>,
): Promise<void> {
  if (entries.length === 0) return;
  for (const { id, opportunity } of entries) {
    l1Set(
      detailsL1Cache,
      detailsCacheKey(id),
      opportunity,
      L1_DETAILS_TTL_MS,
      L1_DETAILS_MAX,
    );
  }
  const persist = async () => {
    try {
      const admin = createAdminClient();
      const expiresAt = new Date(Date.now() + DETAILS_CACHE_TTL_MS).toISOString();
      const rows = entries.map(({ id, opportunity }) => ({
        cache_key: detailsCacheKey(id),
        provider: opportunity.provider || "arbeitsagentur",
        normalized_query: detailsCacheKey(id),
        results: opportunity,
        expires_at: expiresAt,
        schema_version: OPPORTUNITY_SCHEMA_VERSION,
      }));
      const { error } = await admin.from("opportunity_cache").upsert(rows);
      if (error)
        console.error(
          "[opportunities] details batch cache write failed:",
          error.message,
        );
    } catch (error) {
      console.error(
        "[opportunities] details batch cache write failed:",
        error instanceof Error ? error.message : String(error),
      );
    }
  };
  if (process.env.VITEST) {
    await persist();
  } else {
    void persist();
  }
}

async function resolveAnyOpportunity(
  key: string,
  batchFast = false,
): Promise<Opportunity> {
  if (isSecondaryProviderKey(key)) {
    return resolveSecondaryOpportunity(key);
  }
  return batchFast
    ? resolveOpportunity(key, BATCH_DETAIL_FETCH_OPTIONS)
    : resolveOpportunity(key);
}

async function resolveOpportunityDeduped(
  key: string,
  batchFast = false,
): Promise<Opportunity> {
  const inFlight = inFlightDetails.get(key);
  if (inFlight) return inFlight;
  const pending = (async () => {
    try {
      return await resolveAnyOpportunity(key, batchFast);
    } finally {
      inFlightDetails.delete(key);
    }
  })();
  inFlightDetails.set(key, pending);
  return pending;
}

/** Merge rich detail-record fields onto a listing card without discarding the
 *  listing's own identity/match metadata. Used by both contact enrichment and
 *  email-only scans so the Match engine sees real skills, languages, education
 *  requirements, and working-time metadata from the already-fetched details. */
function mergeDetailsIntoListing(
  item: Opportunity,
  details: Opportunity,
): Opportunity {
  return {
    ...item,
    contact: details.contact ?? item.contact,
    enrichment: details.enrichment ?? item.enrichment,
    description: item.description ?? details.description,
    tasks: item.tasks.length > 0 ? item.tasks : details.tasks,
    education_requirement:
      item.education_requirement ?? details.education_requirement,
    required_skills:
      item.required_skills.length > 0
        ? item.required_skills
        : details.required_skills,
    preferred_skills:
      item.preferred_skills.length > 0
        ? item.preferred_skills
        : details.preferred_skills,
    required_languages:
      item.required_languages.length > 0
        ? item.required_languages
        : details.required_languages,
    requirements:
      item.requirements.length > 0 ? item.requirements : details.requirements,
    employment_type: item.employment_type ?? details.employment_type,
    home_office: item.home_office ?? details.home_office,
    salary: item.salary ?? details.salary,
    extracted_keywords:
      item.extracted_keywords.length > 0
        ? item.extracted_keywords
        : details.extracted_keywords,
    alternative_professions:
      item.alternative_professions.length > 0
        ? item.alternative_professions
        : details.alternative_professions,
  };
}

/**
 * Attach the source-documented contact block (e-mail, phone, person) AND
 * richer match-relevant detail fields to a batch of items using ONE batch
 * cache read, bounded concurrent detail fetches for cache misses, and ONE
 * batch cache write.
 *
 * Returns how many items were actually checked (cached or resolved before an
 * optional wall-clock deadline) alongside the enriched list so callers never
 * miscount unchecked items after a deadline cutoff.
 */
async function enrichContactBatch(
  results: Opportunity[],
  opts: { concurrency: number; deadline?: number; batchFast?: boolean },
): Promise<{ items: Opportunity[]; checkedCount: number; stoppedByDeadline: boolean }> {
  if (results.length === 0) {
    return { items: results, checkedCount: 0, stoppedByDeadline: false };
  }
  const cached = await readCachedDetailsBatch(results.map((r) => r.id));
  const detailById = new Map<string, Opportunity>();
  const missing: Opportunity[] = [];
  let checkedCount = 0;

  for (const item of results) {
    if (isSecondaryProviderKey(item.id)) {
      // Secondary-provider rows already include full description & extracted
      // contact email from the listing API — no per-item network round-trip.
      checkedCount += 1;
      detailById.set(item.id, cached.get(item.id) ?? item);
      continue;
    }
    const hit = cached.get(item.id);
    if (hit) {
      checkedCount += 1;
      detailById.set(item.id, hit);
    } else {
      missing.push(item);
    }
  }

  const freshWrites: Array<{ id: string; opportunity: Opportunity }> = [];
  let next = 0;
  let stoppedByDeadline = false;

  async function worker(): Promise<void> {
    while (next < missing.length) {
      if (opts.deadline !== undefined && Date.now() >= opts.deadline) {
        stoppedByDeadline = true;
        return;
      }
      const item = missing[next];
      next += 1;
      try {
        const details = await resolveOpportunityDeduped(item.id, opts.batchFast);
        checkedCount += 1;
        freshWrites.push({ id: item.id, opportunity: details });
        detailById.set(item.id, details);
      } catch {
        // Graceful degradation — an unresolvable detail simply has no email.
        checkedCount += 1;
      }
    }
  }

  if (missing.length > 0) {
    await Promise.all(
      Array.from(
        { length: Math.min(opts.concurrency, missing.length) },
        () => worker(),
      ),
    );
    if (freshWrites.length > 0) {
      await writeCachedDetailsBatch(freshWrites);
    }
  }

  if (detailById.size === 0) {
    return { items: results, checkedCount, stoppedByDeadline };
  }
  const enriched = results.map((item) => {
    const details = detailById.get(item.id);
    return details ? mergeDetailsIntoListing(item, details) : item;
  });
  return { items: enriched, checkedCount, stoppedByDeadline };
}

/**
 * Attach the source-documented contact block (e-mail, phone, person) and
 * match-relevant details to the page's items so the UI can distinguish offers
 * that are applicable BY E-MAIL AND score them with full requirements/skills.
 */
async function enrichContactForPage(
  results: Opportunity[],
  maxItems: number = CONTACT_ENRICH_MAX_ITEMS,
): Promise<Opportunity[]> {
  const targets = results.slice(0, maxItems);
  if (targets.length === 0) return results;
  const { items } = await enrichContactBatch(targets, {
    concurrency: CONTACT_ENRICH_CONCURRENCY,
    deadline: Date.now() + PAGE_ENRICH_DEADLINE_MS,
    batchFast: true,
  });
  if (results.length <= maxItems) return items;
  return [...items, ...results.slice(maxItems)];
}

/**
 * Server-side opportunity search for an authenticated user.
 *
 * Flow: provider → shared (user-independent) cache → normalized window →
 * authenticated candidate profile → optional detail enrichment → matching
 * engine → user-specific results. The per-user match is computed AFTER the
 * cache read (and after detail enrichment when enabled) and is never written
 * back to the cache.
 *
 * `options.enrichContact` (OPT-IN, default off): attach the source-documented
 * contact block + richer detail fields to the current page's items before
 * matching so cards display both "Add to application center" eligibility and
 * multi-dimension Match scores.
 *
 * `options.onlyWithEmail` (OPT-IN, default off): return ONLY offers that have
 * a real application email (eligible for the "Add to application center"
 * button), preferring an instant cached email-scan hit when available and
 * otherwise enriching a bounded batch in parallel.
 */
export async function searchOpportunities(
  params: OpportunitySearchParams,
  auth: { userId: string } | null,
  options: { enrichContact?: boolean; onlyWithEmail?: boolean } = {},
): Promise<OpportunitySearchResponse> {
  // Fast path for email-only recommendations (e.g. dashboard): check the 15m
  // shared email-scan cache in parallel with the candidate profile before
  // touching upstream search windows.
  const emailScanCacheKey = options.onlyWithEmail
    ? buildEmailScanCacheKey(
        { ...params, page: 1, pageSize: EMAIL_SCAN_PAGE_SIZE, contact_email: "any" },
        0,
      )
    : null;

  const [initialPayload, candidate, cachedEmailScan] = await Promise.all([
    fetchWindow(params),
    params.match && auth ? getCandidateProfile(auth.userId) : Promise.resolve(null),
    emailScanCacheKey
      ? readCachedEmailScan(emailScanCacheKey)
      : Promise.resolve(null),
  ]);
  let payload = initialPayload;

  // If the caller only wants direct-email ("Add to application center") offers
  // and we already have a warm email-scan cache for this specialty, serve from
  // it immediately with full per-user Smart + Gemini AI Match scoring & ranking.
  if (options.onlyWithEmail && cachedEmailScan && cachedEmailScan.results.length > 0) {
    const emailCandidates = cachedEmailScan.results.filter(hasRealContactEmail);
    let emailMatched = candidate
      ? await applySmartMatchBatch(candidate, emailCandidates.slice(0, Math.max(params.pageSize, 12)))
      : emailCandidates;
    if (candidate && params.sort === "match") {
      emailMatched = [...emailMatched].sort(compareByMatch);
    }
    return {
      results: emailMatched.slice(0, params.pageSize),
      page: 1,
      total: emailCandidates.length,
      scan_truncated: false,
      mode: "scan",
      match_available: candidate !== null,
      filter_counts: null,
    };
  }

  // Stale upstream page (an old shared URL, or a page beyond the source
  // total): the source returns an EMPTY page while total > 0 — that would
  // render "N results" over an empty list. Self-heal by serving page 1
  // (one extra window read, usually a cache hit; bounded, never a loop).
  // A genuinely empty source (total = 0) needs no healing.
  let healedToFirst = false;
  if (
    payload.mode === "upstream" &&
    payload.window.length === 0 &&
    payload.total > 0 &&
    params.page > 1
  ) {
    payload = await fetchWindow({ ...params, page: 1 });
    healedToFirst = true;
  }

  const matchAvailable = candidate !== null;
  const filter_counts = payload.filter_counts ?? null;

  let window = payload.window;
  if (matchAvailable && candidate && params.sort === "match") {
    window = window
      .map((opportunity) => ({
        ...opportunity,
        match: computeSmartMatch(candidate, opportunity),
      }))
      .sort(compareByMatch);
  }

  // Email-only bounded collection (cold cache): prioritize direct BA employer
  // listings (no external portal redirect) before slicing up to 45 candidates,
  // harvest verified email-bearing secondary offers, and blend 1 complementary
  // German synonym query in parallel when a keyword is provided.
  if (options.onlyWithEmail) {
    const prioritizedWindow = prioritizeDirectEmailCandidates(window);
    const candidatePool = prioritizedWindow.slice(0, 45);
    const topSynonym =
      !process.env.VITEST && params.keyword
        ? expandGermanJobSynonyms(params.keyword, params.goal, 1)[0] ?? null
        : null;
    const [enrichedPool, secondaryEmail, synonymPayload] = await Promise.all([
      enrichContactForPage(candidatePool, 45),
      fetchSecondaryOpportunities(params, { onlyWithEmail: true }),
      topSynonym
        ? fetchWindow({ ...params, keyword: topSynonym, page: 1, pageSize: 25 }).catch(() => null)
        : Promise.resolve(null),
    ]);
    let directOnly = enrichedPool.filter(hasRealContactEmail);
    if (synonymPayload && synonymPayload.window.length > 0) {
      const seenIds = new Set(candidatePool.map((c) => c.id));
      const synCandidates = prioritizeDirectEmailCandidates(
        synonymPayload.window.filter((item) => !seenIds.has(item.id)),
      ).slice(0, 15);
      if (synCandidates.length > 0) {
        const { items: enrichedSyn } = await enrichContactBatch(synCandidates, {
          concurrency: 15,
          deadline: Date.now() + 1_800,
          batchFast: true,
        });
        const synEmails = enrichedSyn.filter(hasRealContactEmail);
        if (synEmails.length > 0) {
          const { merged } = mergeOpportunitiesWithDedupe(directOnly, synEmails);
          directOnly = merged.filter(hasRealContactEmail);
        }
      }
    }
    if (secondaryEmail.items.length > 0) {
      const { merged } = mergeOpportunitiesWithDedupe(directOnly, secondaryEmail.items);
      directOnly = merged.filter(hasRealContactEmail);
      void writeCachedDetailsBatch(
        secondaryEmail.items.map((item) => ({ id: item.id, opportunity: item })),
      );
    }
    if (matchAvailable && candidate) {
      directOnly = await applySmartMatchBatch(candidate, directOnly);
      if (params.sort === "match") {
        directOnly = [...directOnly].sort(compareByMatch);
      }
    }
    const sources: SourceStatus[] | undefined = payload.degraded
      ? [{ source: BA_SOURCE_ID, status: "degraded", retryable: true }]
      : undefined;
    return {
      results: directOnly.slice(0, params.pageSize),
      page: 1,
      total: directOnly.length,
      scan_truncated: payload.scan_truncated,
      mode: payload.mode,
      match_available: matchAvailable,
      filter_counts,
      ...(sources ? { sources } : {}),
    };
  }

  // Scan mode is page-independent: the window IS the full filtered set, so an
  // out-of-range page (e.g. a stale page after the user edited the query)
  // would slice to an EMPTY list while total says otherwise. Clamp to the
  // last reachable page — the response always carries real rows.
  const effectivePage = healedToFirst
    ? 1
    : payload.mode === "scan"
      ? Math.min(
          params.page,
          Math.max(1, Math.ceil(window.length / params.pageSize)),
        )
      : params.page;
  const start =
    payload.mode === "upstream" ? 0 : (effectivePage - 1) * params.pageSize;
  const sliced = window.slice(start, start + params.pageSize);
  // Present only when the official source delivered partial data: the UI
  // shows a small non-blocking notice, never a full failure, for a degraded
  // window (the results it carries are real, just incomplete).
  const sources: SourceStatus[] | undefined = payload.degraded
    ? [{ source: BA_SOURCE_ID, status: "degraded", retryable: true }]
    : undefined;

  const pageItems = options.enrichContact
    ? await enrichContactForPage(sliced)
    : sliced;

  // Always run Smart + Gemini AI Match on the visible page items (after detail
  // enrichment when enabled) so skills, languages, education, and job text
  // produce accurate, well-differentiated scores.
  if (matchAvailable && candidate) {
    let rescored = await applySmartMatchBatch(candidate, pageItems);
    if (params.sort === "match") {
      rescored = [...rescored].sort(compareByMatch);
    }
    return {
      results: rescored,
      page: effectivePage,
      total: payload.total,
      scan_truncated: payload.scan_truncated,
      mode: payload.mode,
      match_available: true,
      filter_counts,
      ...(sources ? { sources } : {}),
    };
  }
  return {
    results: pageItems,
    page: effectivePage,
    total: payload.total,
    scan_truncated: payload.scan_truncated,
    mode: payload.mode,
    match_available: matchAvailable,
    filter_counts,
    ...(sources ? { sources } : {}),
  };
}

async function readCachedEmailScan(
  key: string,
): Promise<EmailScanCachePayload | null> {
  const mem = l1Get(emailScanL1Cache, key);
  if (mem) return mem;
  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("opportunity_cache")
      .select("results")
      .eq("cache_key", key)
      .eq("schema_version", OPPORTUNITY_SCHEMA_VERSION)
      .gte("expires_at", new Date().toISOString())
      .maybeSingle();
    if (error || !data || !data.results) return null;
    const parsed = emailScanCacheSchema.safeParse(data.results);
    if (!parsed.success) return null;
    l1Set(
      emailScanL1Cache,
      key,
      parsed.data,
      EMAIL_SCAN_CACHE_TTL_MS,
      L1_EMAIL_SCAN_MAX,
    );
    return parsed.data;
  } catch {
    return null;
  }
}

async function writeCachedEmailScan(
  key: string,
  payload: EmailScanCachePayload,
  ttlMs: number = EMAIL_SCAN_CACHE_TTL_MS,
): Promise<void> {
  l1Set(emailScanL1Cache, key, payload, ttlMs, L1_EMAIL_SCAN_MAX);
  const persist = async () => {
    try {
      const admin = createAdminClient();
      const expiresAt = new Date(Date.now() + ttlMs).toISOString();
      const { error } = await admin.from("opportunity_cache").upsert({
        cache_key: key,
        provider: "arbeitsagentur",
        normalized_query: key,
        results: payload,
        expires_at: expiresAt,
        schema_version: OPPORTUNITY_SCHEMA_VERSION,
      });
      if (error)
        console.error("[opportunities] email-scan cache write failed:", error.message);
    } catch {
      // Cache writes are best-effort.
    }
  };
  if (process.env.VITEST) {
    await persist();
  } else {
    void persist();
  }
}

/**
 * Bounded "which offers can I apply to BY E-MAIL" scan.
 *
 * The source's search listing carries NO contact data (the e-mail lives on the
 * details record), so "show me only the e-mail offers" cannot be a search
 * filter — it walks the user's CURRENT specialty search (same query, filters
 * and sort), collecting ONLY the offers whose details document a real
 * application e-mail: exactly the offers that carry the "Add to application"
 * button.
 *
 * Performance & reliability:
 * - L1 in-memory + 15-min Supabase email-scan cache + 2-hour details cache;
 * - uses BA's native 50-item listing pages (4 requests per 200 offers) and
 *   overlaps fetching pages 2..4 WITH enriching page 1;
 * - unified 28-worker detail enrichment pool with crisp 2.2s per-item timeout
 *   and 16s soft deadline so slow stragglers never stall the 200-offer scan.
 */
export const EMAIL_SCAN_PAGE_SIZE = 50;
export const EMAIL_SCAN_MAX_PAGES = EMAIL_SCAN_LIMIT / EMAIL_SCAN_PAGE_SIZE;
const EMAIL_SCAN_DEADLINE_MS = 16_000;

export async function scanEmailOffers(
  params: OpportunitySearchParams,
  auth: { userId: string } | null,
  options: { offset?: number; enableSynonymsInTests?: boolean } = {},
): Promise<EmailScanResponse> {
  const offset = Math.max(0, Math.floor(options.offset ?? 0));
  const startPageNumber = Math.floor(offset / EMAIL_SCAN_PAGE_SIZE) + 1;
  const scanParams: OpportunitySearchParams = {
    ...params,
    page: startPageNumber,
    pageSize: EMAIL_SCAN_PAGE_SIZE,
    contact_email: "any",
  };
  const cacheKey = buildEmailScanCacheKey(scanParams, offset);
  const [cachedScan, candidate] = await Promise.all([
    readCachedEmailScan(cacheKey),
    params.match && auth ? getCandidateProfile(auth.userId) : Promise.resolve(null),
  ]);
  const matchAvailable = candidate !== null;

  const finalize = async (raw: {
    results: Opportunity[];
    scanned: number;
    total: number;
    exhausted: boolean;
    offset: number;
    next_offset: number | null;
  }): Promise<EmailScanResponse> => {
    if (!candidate) {
      return {
        results: raw.results,
        scanned: raw.scanned,
        total: raw.total,
        exhausted: raw.exhausted,
        match_available: false,
        offset: raw.offset,
        next_offset: raw.next_offset,
      };
    }
    let matched = await applySmartMatchBatch(candidate, raw.results);
    if (params.sort === "match") matched = [...matched].sort(compareByMatch);
    return {
      results: matched,
      scanned: raw.scanned,
      total: raw.total,
      exhausted: raw.exhausted,
      match_available: matchAvailable,
      offset: raw.offset,
      next_offset: raw.next_offset,
    };
  };

  if (cachedScan) {
    return finalize(cachedScan);
  }

  const found: Opportunity[] = [];
  const seen = new Set<string>();
  let scanned = 0;
  let total = 0;
  let exhausted = false;
  let incomplete = false;
  const deadline = Date.now() + EMAIL_SCAN_DEADLINE_MS;

  const collectBatch = async (
    batch: Opportunity[],
    batchOpts?: { countTowardsScanned?: boolean },
  ): Promise<boolean> => {
    const fresh: Opportunity[] = [];
    for (const item of batch) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      fresh.push(item);
    }
    if (fresh.length === 0) return false;
    // Prioritize direct BA employer postings (no external portal redirect) so
    // the bounded worker pool maximizes real emails before any soft deadline.
    const ordered = prioritizeDirectEmailCandidates(fresh);
    const { items, checkedCount, stoppedByDeadline } = await enrichContactBatch(
      ordered,
      { concurrency: EMAIL_SCAN_ENRICH_CONCURRENCY, deadline, batchFast: true },
    );
    if (batchOpts?.countTowardsScanned !== false) {
      scanned += checkedCount;
    }
    for (const item of items) {
      if (hasRealContactEmail(item)) {
        found.push(item.match ? { ...item, match: null } : item);
      }
    }
    if (stoppedByDeadline && batchOpts?.countTowardsScanned !== false) {
      incomplete = true;
    }
    return stoppedByDeadline;
  };

  const synonymKeywords =
    offset === 0 &&
    params.keyword &&
    (!process.env.VITEST || options.enableSynonymsInTests)
      ? expandGermanJobSynonyms(params.keyword, params.goal, 2)
      : [];

  // Fire complementary German synonym listing fetches immediately in the
  // background so their network latency is completely hidden behind primary
  // BA detail enrichment and can never delay page 1.
  const synonymPromise: Promise<PromiseSettledResult<CachePayload>[]> =
    synonymKeywords.length > 0
      ? Promise.allSettled(
          synonymKeywords.map((syn) =>
            fetchWindow({ ...scanParams, keyword: syn, page: 1 }),
          ),
        )
      : Promise.resolve([]);

  const [firstPayload, secondaryEmail] = await Promise.all([
    fetchWindow(scanParams),
    offset === 0
      ? fetchSecondaryOpportunities(scanParams, { onlyWithEmail: true })
      : Promise.resolve({ items: [], extraTotal: 0, activeProviders: [] }),
  ]);
  total = firstPayload.total;

  // Immediately register verified email-bearing secondary offers (zero detail
  // fetch cost) so users always get extra "Add to application" offers alongside BA.
  if (secondaryEmail.items.length > 0) {
    void writeCachedDetailsBatch(
      secondaryEmail.items.map((item) => ({ id: item.id, opportunity: item })),
    );
    for (const item of secondaryEmail.items) {
      if (seen.has(item.id) || !hasRealContactEmail(item)) continue;
      seen.add(item.id);
      found.push(item.match ? { ...item, match: null } : item);
    }
  }

  if (firstPayload.mode === "scan") {
    // Scan mode already fetched & filtered the entire specialty window once:
    // feed all up-to-200 candidates into ONE smooth 28-worker pool (1 batch
    // cache read + 1 batch cache write, zero chunk-boundary stalls).
    const candidates = firstPayload.window.slice(offset, offset + EMAIL_SCAN_LIMIT);
    await collectBatch(candidates);
    exhausted =
      !incomplete &&
      scanned >= candidates.length &&
      offset + candidates.length >= firstPayload.window.length;
  } else {
    // Upstream mode: overlap fetching remaining pages (2..4) WITH enriching
    // page 1 so listing network latency is completely hidden behind enrichment.
    const totalPages = Math.max(1, Math.ceil(total / EMAIL_SCAN_PAGE_SIZE));
    const endPage = Math.min(
      startPageNumber + EMAIL_SCAN_MAX_PAGES - 1,
      totalPages,
    );
    const remainingPages: number[] = [];
    if (firstPayload.window.length >= EMAIL_SCAN_PAGE_SIZE) {
      for (let p = startPageNumber + 1; p <= endPage; p += 1) {
        remainingPages.push(p);
      }
    }

    const [stoppedFirst, remainingSettled] = await Promise.all([
      collectBatch(firstPayload.window),
      remainingPages.length > 0
        ? Promise.allSettled(
            remainingPages.map((page) => fetchWindow({ ...scanParams, page })),
          )
        : Promise.resolve([] as PromiseSettledResult<CachePayload>[]),
    ]);

    if (
      !stoppedFirst &&
      (firstPayload.window.length < EMAIL_SCAN_PAGE_SIZE || offset + scanned >= total)
    ) {
      exhausted = true;
    } else if (!stoppedFirst && remainingSettled.length > 0) {
      let waveStopped = false;
      let hitShortPage = false;
      const waveItems: Opportunity[] = [];
      for (const entry of remainingSettled) {
        if (entry.status === "rejected") {
          const err = entry.reason;
          if (err instanceof BaFetchFailure && err.retryable && scanned > 0) {
            incomplete = true;
            waveStopped = true;
            break;
          }
          throw err;
        }
        total = entry.value.total;
        waveItems.push(...entry.value.window);
        if (entry.value.window.length < EMAIL_SCAN_PAGE_SIZE) {
          hitShortPage = true;
        }
      }
      if (!waveStopped && waveItems.length > 0 && Date.now() < deadline) {
        const stoppedByTime = await collectBatch(waveItems);
        if (stoppedByTime) waveStopped = true;
      } else if (Date.now() >= deadline) {
        incomplete = true;
        waveStopped = true;
      }
      if (!waveStopped && (hitShortPage || offset + scanned >= total)) {
        exhausted = true;
      }
    }
  }

  // Enrich up to 60 highest-priority direct BA employer listings from the
  // complementary German synonym queries (e.g. Pflege → Altenpflege + Pflegefachmann)
  // whenever remaining time budget permits, without altering primary BA pagination.
  if (synonymKeywords.length > 0 && Date.now() < deadline - 1_500) {
    const synonymSettled = await synonymPromise;
    const synRaw: Opportunity[] = [];
    for (const entry of synonymSettled) {
      if (entry.status !== "fulfilled") continue;
      for (const item of entry.value.window) {
        if (!seen.has(item.id)) synRaw.push(item);
      }
    }
    if (synRaw.length > 0 && Date.now() < deadline - 800) {
      const topSynCandidates = prioritizeDirectEmailCandidates(synRaw).slice(0, 60);
      await collectBatch(topSynCandidates, { countTowardsScanned: false });
    }
  }

  const nextOffset =
    !exhausted && offset + scanned < total && offset + scanned < 10_000
      ? offset + scanned
      : null;

  const cacheable: EmailScanCachePayload = {
    results: found,
    scanned,
    total,
    exhausted,
    offset,
    next_offset: nextOffset,
    generated_at: new Date().toISOString(),
  };
  await writeCachedEmailScan(
    cacheKey,
    cacheable,
    incomplete ? DEGRADED_CACHE_TTL_MS : EMAIL_SCAN_CACHE_TTL_MS,
  );
  return finalize(cacheable);
}

/** In-flight detail promises (per process): concurrent lookups for the same
 *  opportunity share ONE provider call instead of re-hitting BA. */
const inFlightDetails = new Map<string, Promise<Opportunity>>();

function detailsCacheKey(key: string): string {
  return `v${OPPORTUNITY_SCHEMA_VERSION}:details:${key}`;
}

async function readCachedDetails(key: string): Promise<Opportunity | null> {
  const cacheKey = detailsCacheKey(key);
  const mem = l1Get(detailsL1Cache, cacheKey);
  if (mem) return mem;
  try {
    const admin = createAdminClient();
    // Column is `results` (jsonb) per
    // supabase/migrations/20260927060000_opportunities.sql.
    const { data, error } = await admin
      .from("opportunity_cache")
      .select("results")
      .eq("cache_key", cacheKey)
      .eq("schema_version", OPPORTUNITY_SCHEMA_VERSION)
      .gte("expires_at", new Date().toISOString())
      .maybeSingle();
    if (error || !data || !data.results) return null;
    const parsed = opportunitySchema.safeParse(data.results);
    if (!parsed.success) return null;
    l1Set(
      detailsL1Cache,
      cacheKey,
      parsed.data,
      L1_DETAILS_TTL_MS,
      L1_DETAILS_MAX,
    );
    return parsed.data;
  } catch {
    // The cache is an optimization — a cache failure must never break the
    // lookup itself.
    return null;
  }
}

async function writeCachedDetails(key: string, opportunity: Opportunity) {
  const cacheKey = detailsCacheKey(key);
  l1Set(detailsL1Cache, cacheKey, opportunity, L1_DETAILS_TTL_MS, L1_DETAILS_MAX);
  try {
    const admin = createAdminClient();
    const now = new Date();
    const { error } = await admin.from("opportunity_cache").upsert({
      cache_key: cacheKey,
      provider: opportunity.provider || "arbeitsagentur",
      normalized_query: cacheKey,
      results: opportunity,
      expires_at: new Date(now.getTime() + DETAILS_CACHE_TTL_MS).toISOString(),
      schema_version: OPPORTUNITY_SCHEMA_VERSION,
    });
    if (error)
      console.error(
        "[opportunities] details cache write failed:",
        error.message,
      );
  } catch (error) {
    console.error(
      "[opportunities] details cache write failed:",
      error instanceof Error ? error.message : String(error),
    );
  }
}

/**
 * Resolve the canonical opportunity, served from the short-lived details
 * cache (15 min) when fresh. The cached record is exactly what the source
 * published (email, contact, description) — nothing is inferred. Not-found
 * and provider failures are NOT cached and propagate unchanged.
 */
export async function resolveOpportunityCached(
  key: string,
): Promise<Opportunity> {
  const cached = await readCachedDetails(key);
  if (cached) return cached;
  const inFlight = inFlightDetails.get(key);
  if (inFlight) return inFlight;
  const pending = (async () => {
    try {
      const opportunity = await resolveAnyOpportunity(key);
      await writeCachedDetails(key, opportunity);
      return opportunity;
    } finally {
      inFlightDetails.delete(key);
    }
  })();
  inFlightDetails.set(key, pending);
  return pending;
}

const BATCH_RESOLVE_CONCURRENCY = 8;

/**
 * Batch-resolve multiple opportunities for fast bulk transfers into the
 * Application Center:
 *  1. Reads ALL cached details in ONE L1 + Supabase batch query
 *     (`readCachedDetailsBatch`), so already-displayed search cards resolve in
 *     milliseconds with zero upstream calls.
 *  2. Fetches any cache misses concurrently (bounded at 8) with a single
 *     transient fallback retry when the upstream source briefly blips.
 *  3. Writes freshly fetched records back in one batch upsert.
 *
 * Returns a Map of resolved opportunities; missing/failed keys are simply
 * omitted so callers can report per-item availability cleanly.
 */
export async function resolveOpportunitiesCachedBatch(
  keys: readonly string[],
): Promise<Map<string, Opportunity>> {
  const uniqueKeys = [...new Set(keys.filter((k) => k.length >= 3 && k.length <= 200))];
  if (uniqueKeys.length === 0) return new Map();

  const resolved = await readCachedDetailsBatch(uniqueKeys);
  const missing = uniqueKeys.filter((k) => !resolved.has(k));
  if (missing.length === 0) return resolved;

  const freshlyFetched: Array<{ id: string; opportunity: Opportunity }> = [];
  let cursor = 0;

  const worker = async () => {
    while (cursor < missing.length) {
      const idx = cursor;
      cursor += 1;
      const key = missing[idx];
      try {
        const opp = await resolveOpportunityDeduped(key, true);
        resolved.set(key, opp);
        freshlyFetched.push({ id: key, opportunity: opp });
      } catch (err) {
        // Retry once on transient provider/network failures (never on 404).
        if (err instanceof OpportunityNotFoundError) continue;
        try {
          const opp = await resolveAnyOpportunity(key);
          resolved.set(key, opp);
          freshlyFetched.push({ id: key, opportunity: opp });
        } catch {
          // Leave unresolved — caller maps missing entries to opportunity_unavailable.
        }
      }
    }
  };

  await Promise.all(
    Array.from(
      { length: Math.min(BATCH_RESOLVE_CONCURRENCY, missing.length) },
      () => worker(),
    ),
  );

  if (freshlyFetched.length > 0) {
    await writeCachedDetailsBatch(freshlyFetched);
  }

  return resolved;
}

export interface OpportunityDetailsResult {
  opportunity: Opportunity;
  match_available: boolean;
}

/**
 * Fetch the canonical opportunity (via the short-lived details cache) and,
 * when the user has a candidate profile, compute the match. Classification
 * (Ausbildung vs Arbeit) always comes from the source record — never from
 * query params.
 *
 * Performance: the opportunity lookup and the profile lookup are INDEPENDENT
 * — they run in parallel (previously sequential: a cold details cache waited
 * for the full BA detail call AND then for the profile round-trip).
 */
export async function getOpportunityDetails(
  id: string,
  auth: { userId: string } | null,
): Promise<OpportunityDetailsResult> {
  if (!auth) throw new Error("Not authorized.");
  const [opportunity, candidate] = await Promise.all([
    resolveOpportunityCached(id),
    getCandidateProfile(auth.userId),
  ]);
  if (!candidate) return { opportunity, match_available: false };
  const [matched] = await applySmartMatchBatch(candidate, [opportunity]);
  return {
    opportunity: matched ?? opportunity,
    match_available: true,
  };
}
