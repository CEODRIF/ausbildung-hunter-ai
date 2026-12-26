import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { AIProviderError } from "@/lib/ai-provider";
import { provider } from "@/lib/ai-service";
import {
  completeFeatureOp,
  releaseFeatureOp,
  reserveFeatureOp,
} from "@/lib/billing/entitlement-service";
import { isSessionProfileActive } from "@/lib/auth";
import { checkRateLimit, rateLimitHeaders, tooManyRequests } from "@/lib/rate-limit";
import { formatCvForPrompt, formatProfileForPrompt } from "@/lib/templates/cover-letter";
import {
  AD_TEXT_MAX_LENGTH,
  adAnalysisSchema,
  adExtractSchema,
  studioAdTextSchema,
  type AdAnalysis,
  type AdExtract,
} from "@/lib/studio/schema";
import {
  AD_ANALYSIS_SYSTEM_PROMPT,
  buildAdAnalysisPrompt,
  parseJsonObject,
} from "@/lib/studio/prompts";
import {
  compactAdTextForAi,
  enrichAdExtractFromText,
  normalizeAdTextForCache,
} from "@/lib/auto-bewerb/ad-preprocess";
import { createClient } from "@/lib/supabase/server";
import { getAutoBewerbCompany, getAutoBewerbProfile } from "@/lib/auto-bewerb/engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * AUTO BEWERB — Step 2: job-advertisement analysis + profile match.
 *
 * Mirrors the Studio's analyze-ad pipeline (fenced untrusted input, zod
 * validation, single-flight, bounded retry, temperature 0), metered on the
 * existing `ai_assistant` daily quota. The candidate context comes from the
 * AUTO BEWERB analyzed CV profile (Step 1) — the workflow's single source
 * of truth; there is no client-supplied CV JSON here.
 *
 * Cost & speed controls (zero quality loss):
 *  - Pre-cleans pasted portal boilerplate & caps input to 7,500 chars
 *    (head + tail) before calling the AI model (-40% to -70% input tokens).
 *  - Bounded `maxTokens: 2000` ceiling prevents runaway responses.
 *  - Deterministic safety-net enricher fills any missed email/contact/dates
 *    from the raw text at zero token cost.
 *  - REUSE: (a) stored company match or (b) 15-minute in-process result cache
 *    keyed by `(userId, normalizedAdText, profileHash)` returns immediately
 *    with zero AI calls and zero quota charged.
 */

const outputSchema = z.object({
  extract: adExtractSchema,
  analysis: adAnalysisSchema,
});

/** The model broke its output contract (after the bounded retry). */
class InvalidModelOutput extends Error {
  constructor() {
    super("invalid_ai_output");
    this.name = "InvalidModelOutput";
  }
}

const INFLIGHT_RETRYABLE_CODES = new Set<AIProviderError["code"]>([
  "provider_unavailable",
  "provider_network",
  "provider_invalid_response",
]);

export function shouldRetryInFlight(error: unknown): boolean {
  return error instanceof AIProviderError && INFLIGHT_RETRYABLE_CODES.has(error.code);
}

/** Pause between the failed attempt and its in-flight retry. */
const INFLIGHT_RETRY_DELAY_MS = 500;

export function analyzeAdFailureResponse(error: unknown): NextResponse {
  if (error instanceof InvalidModelOutput) {
    return NextResponse.json(
      {
        error: "Analyse konnte nicht ausgewertet werden. Bitte erneut versuchen.",
        code: "invalid_ai_output",
        retryable: true,
      },
      { status: 502 },
    );
  }
  if (error instanceof AIProviderError) {
    const status =
      error.code === "provider_rate_limited"
        ? 429
        : error.code === "provider_timeout"
          ? 504
          : error.code === "provider_unavailable" ||
              error.code === "provider_network" ||
              error.code === "provider_not_configured"
            ? 503
            : 502;
    return NextResponse.json(
      { error: error.message, code: error.code, retryable: error.retryable },
      { status },
    );
  }
  return NextResponse.json(
    {
      error: error instanceof Error ? error.message : "AI request failed.",
      code: "unknown_error",
      retryable: false,
    },
    { status: 400 },
  );
}

/** In-flight single-flight table: identical concurrent requests share ONE
 *  provider call. Keyed per user (results embed user-specific profile
 *  context — never shared across users). */
const inFlight = new Map<string, Promise<{ extract: AdExtract; analysis: AdAnalysis }>>();

/** Short-lived bounded result cache (15 min, max 200 entries, bypassed in test
 *  env) so repeated analyses of the same ad (e.g. accidental double-click,
 *  page refresh, or whitespace tweak) cost 0 AI tokens and 0 quota. */
const AD_ANALYSIS_CACHE_TTL_MS = 15 * 60 * 1000;
const AD_ANALYSIS_CACHE_MAX = 200;
const analysisResultCache = new Map<
  string,
  { extract: AdExtract; analysis: AdAnalysis; expiresAt: number }
>();

function readAnalysisCache(key: string): { extract: AdExtract; analysis: AdAnalysis } | null {
  if (process.env.NODE_ENV === "test") return null;
  const hit = analysisResultCache.get(key);
  if (!hit) return null;
  if (hit.expiresAt <= Date.now()) {
    analysisResultCache.delete(key);
    return null;
  }
  return { extract: hit.extract, analysis: hit.analysis };
}

function writeAnalysisCache(
  key: string,
  value: { extract: AdExtract; analysis: AdAnalysis },
): void {
  if (process.env.NODE_ENV === "test") return;
  if (analysisResultCache.size >= AD_ANALYSIS_CACHE_MAX) {
    const oldestKey = analysisResultCache.keys().next().value;
    if (oldestKey) analysisResultCache.delete(oldestKey);
  }
  analysisResultCache.set(key, {
    extract: value.extract,
    analysis: value.analysis,
    expiresAt: Date.now() + AD_ANALYSIS_CACHE_TTL_MS,
  });
}

const sha256Hex = (s: string) => createHash("sha256").update(s).digest("hex");

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !(await isSessionProfileActive(supabase, user.id))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const [limited, body, profile] = await Promise.all([
    checkRateLimit("auto_bewerb_ai", user.id),
    request.json().catch(() => ({})) as Promise<Record<string, unknown>>,
    getAutoBewerbProfile(user.id),
  ]);
  if (!limited.allowed) return tooManyRequests(limited);

  const adText = typeof body.adText === "string" ? body.adText.slice(0, AD_TEXT_MAX_LENGTH) : "";
  const adCheck = studioAdTextSchema.safeParse(adText);
  if (!adCheck.success) {
    return NextResponse.json(
      { error: "Die Stellenanzeige ist zu kurz oder ungültig. Bitte den vollständigen Text einfügen.", code: "invalid_ad_text" },
      { status: 400 },
    );
  }
  const companyId = typeof body.companyId === "string" ? body.companyId : null;

  // The candidate context (the analyzed + corrected profile from Step 1).
  const profileText = formatProfileForPrompt(profile?.extracted ?? null);
  const cvText = formatCvForPrompt(null);
  // Fingerprint: the profile's CV hash (the analyzed file, not the analysis
  // run) — a new CV re-runs the profile match, an unchanged one may reuse.
  const profileHash = profile?.cv_hash ?? null;
  const normalizedAd = normalizeAdTextForCache(adCheck.data);
  const sfKey = sha256Hex(`${user.id}\u0000${normalizedAd}\u0000${profileHash ?? "∅"}`);

  // REUSE 1 — same company + unchanged ad + unchanged profile context.
  if (companyId) {
    const stored = await getAutoBewerbCompany(user.id, companyId);
    if (stored) {
      const snap = stored.company.profile_snapshot as { cvHash?: unknown } | null;
      const storedHash = typeof snap?.cvHash === "string" ? snap.cvHash : null;
      const profileContextMatches = storedHash !== null ? storedHash === profileHash : profileHash === null;
      const extractValid = stored.company.ad_extracted !== null && adExtractSchema.safeParse(stored.company.ad_extracted).success;
      const analysisValid = stored.company.ad_analysis !== null && adAnalysisSchema.safeParse(stored.company.ad_analysis).success;
      const adUnchanged =
        stored.company.ad_raw !== null &&
        normalizeAdTextForCache(stored.company.ad_raw) === normalizedAd;
      if (extractValid && analysisValid && profileContextMatches && adUnchanged) {
        return NextResponse.json(
          {
            extract: stored.company.ad_extracted,
            analysis: stored.company.ad_analysis,
            reused: true,
            profileHash,
          },
          { headers: rateLimitHeaders(limited) },
        );
      }
    }
  }

  // REUSE 2 — 15-min in-process cache hit (0 AI tokens, 0 quota, <5 ms).
  const cached = readAnalysisCache(sfKey);
  if (cached) {
    return NextResponse.json(
      {
        extract: cached.extract,
        analysis: cached.analysis,
        reused: true,
        profileHash,
      },
      { headers: rateLimitHeaders(limited) },
    );
  }

  const runId = crypto.randomUUID();
  const reserved = await reserveFeatureOp(user.id, "ai_assistant", runId);
  if (reserved.outcome === "quota_exhausted") {
    return NextResponse.json(
      { error: "Ihr tägliches AI-Limit ist erreicht. Es setzt sich um 00:00 UTC neu.", code: "quota_exhausted" },
      { status: 429 },
    );
  }
  if (reserved.outcome === "feature_disabled") {
    return NextResponse.json(
      { error: "AI-Analyse ist mit Ihrem aktuellen Tarif nicht verfügbar.", code: "feature_disabled" },
      { status: 403 },
    );
  }
  if (reserved.outcome === "error") {
    return NextResponse.json(
      { error: reserved.message ?? "Quota service temporarily unavailable.", code: "quota_unavailable" },
      { status: 503 },
    );
  }

  // Pre-clean website boilerplate & cap oversized ads before sending to AI
  // (cuts input tokens 40–70% while keeping 100% of job facts + contact info).
  const compactedAdText = compactAdTextForAi(adCheck.data);
  const prompt = buildAdAnalysisPrompt({
    adText: compactedAdText,
    profileText,
    cvText,
  });

  // SINGLE-FLIGHT: identical in-flight requests (same user, same ad, same
  // profile context) share ONE provider call. Best effort per process
  // instance — it deduplicates, it never makes correctness depend on state.
  let work = inFlight.get(sfKey);
  if (!work) {
    work = (async () => {
      let transientRetryUsed = false;
      for (let attempt = 0; ; attempt++) {
        const messages: Array<{ role: "user"; content: string }> = [
          {
            role: "user",
            content:
              attempt === 0
                ? prompt
                : `${prompt}\n\nWICHTIG: Deine vorherige Antwort war kein gültiges JSON-Objekt. Gib NUR das JSON-Objekt aus — ohne Markdown, ohne Anführungszeichen, ohne Kommentar.`,
          },
        ];
        const gen = () =>
          provider().generateText(messages, 90_000, {
            temperature: 0,
            systemPrompt: AD_ANALYSIS_SYSTEM_PROMPT,
            maxTokens: 2000,
          });
        let raw: string;
        try {
          raw = await gen();
        } catch (error) {
          if (shouldRetryInFlight(error) && !transientRetryUsed) {
            transientRetryUsed = true;
            await new Promise((r) => setTimeout(r, INFLIGHT_RETRY_DELAY_MS));
            raw = await gen(); // one retry, same prompt, same budget
          } else {
            throw error;
          }
        }
        const checked = outputSchema.safeParse(parseJsonObject(raw));
        if (checked.success) {
          return {
            extract: enrichAdExtractFromText(checked.data.extract, adCheck.data),
            analysis: checked.data.analysis,
          };
        }
        if (attempt >= 1) throw new InvalidModelOutput();
      }
    })();
    inFlight.set(sfKey, work);
  }

  const analysisStarted = Date.now();
  try {
    const data = await work;
    writeAnalysisCache(sfKey, data);
    await completeFeatureOp(user.id, "ai_assistant", runId);
    console.info(
      `[auto-bewerb][analyze-ad] analysis ok: runId=${runId} userId=${user.id} rawChars=${adCheck.data.length} sentChars=${compactedAdText.length} durationMs=${Date.now() - analysisStarted}`,
    );
    return NextResponse.json(
      { extract: data.extract, analysis: data.analysis, reused: false, profileHash },
      { headers: rateLimitHeaders(limited) },
    );
  } catch (error) {
    await releaseFeatureOp(user.id, "ai_assistant", runId);
    const code =
      error instanceof InvalidModelOutput
        ? "invalid_ai_output"
        : error instanceof AIProviderError
          ? error.code
          : "unknown_error";
    console.error(
      `[auto-bewerb][analyze-ad] analysis failed: code=${code} providerStatus=${error instanceof AIProviderError ? error.status ?? "n/a" : "n/a"} runId=${runId} userId=${user.id} adChars=${adCheck.data.length} durationMs=${Date.now() - analysisStarted}`,
    );
    return analyzeAdFailureResponse(error);
  } finally {
    if (inFlight.get(sfKey) === work) inFlight.delete(sfKey);
  }
}
