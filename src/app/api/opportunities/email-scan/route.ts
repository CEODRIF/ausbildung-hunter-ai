import { NextResponse } from "next/server";
import {
  completeFeatureOp,
  releaseFeatureOp,
  reserveFeatureOp,
} from "@/lib/billing/entitlement-service";
import { getCurrentUserAndProfile } from "@/lib/auth";
import {
  BA_SOURCE_ID,
  BaFetchFailure,
  OpportunityProviderError,
  scanEmailOffers,
} from "@/lib/opportunities/search";
import { parseSearchRouteParams } from "@/lib/opportunities/search-route-params";
import {
  checkRateLimit,
  rateLimitHeaders,
  tooManyRequests,
} from "@/lib/rate-limit";

/**
 * "Show me only the offers I can apply to BY E-MAIL" — bounded server-side
 * scan over the user's current search (see scanEmailOffers).
 *
 * The source's search listing carries no contact data, so this is NOT a
 * filter on the search: it walks the first result pages (cached) and resolves
 * each offer's details (15-min cache) to collect the real e-mail offers.
 *
 * Billing/rate rules mirror the search route:
 * - one user action = ONE quota operation (`opportunity_search` meter),
 *   reserved after validation and released on failure;
 * - its own burst limiter (`opportunity_email_scan`, 4/min) because one run
 *   is batch work — the heavy sibling of the per-page search limiter.
 */
export const maxDuration = 60;

export async function GET(request: Request) {
  const { user, profile } = await getCurrentUserAndProfile();
  if (!user || !profile || profile.account_status !== "active")
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const limited = await checkRateLimit("opportunity_email_scan", user.id);
  if (!limited.allowed) return tooManyRequests(limited);

  const raw = new URL(request.url).searchParams;
  let params;
  try {
    params = parseSearchRouteParams(raw);
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Invalid search parameters.",
      },
      { status: 400 },
    );
  }

  const runId = crypto.randomUUID();
  const reserved = await reserveFeatureOp(
    user.id,
    "opportunity_search",
    runId,
  );
  if (reserved.outcome === "quota_exhausted") {
    return NextResponse.json(
      {
        error: "Opportunity search limit reached. It resets daily (UTC).",
        code: "quota_exhausted",
      },
      { status: 429, headers: rateLimitHeaders(limited) },
    );
  }
  if (reserved.outcome === "feature_disabled") {
    return NextResponse.json(
      {
        error: "Opportunity search is not available on your current plan.",
        code: "feature_disabled",
      },
      { status: 403 },
    );
  }
  if (reserved.outcome === "error") {
    return NextResponse.json(
      {
        error: reserved.message ?? "Quota service temporarily unavailable.",
        code: "quota_unavailable",
      },
      { status: 503 },
    );
  }

  const rawOffset = raw.get("offset");
  let offset = 0;
  if (rawOffset !== null && rawOffset.trim() !== "") {
    const parsedOffset = Number(rawOffset);
    if (!Number.isInteger(parsedOffset) || parsedOffset < 0 || parsedOffset >= 10_000) {
      return NextResponse.json(
        { error: "Invalid offset parameter." },
        { status: 400 },
      );
    }
    offset = parsedOffset;
  }

  try {
    const result =
      offset > 0
        ? await scanEmailOffers(params, { userId: user.id }, { offset })
        : await scanEmailOffers(params, { userId: user.id });
    // Success: the reservation becomes a consumed operation.
    await completeFeatureOp(user.id, "opportunity_search", runId);
    return NextResponse.json(result, { headers: rateLimitHeaders(limited) });
  } catch (error) {
    // A failed scan never consumes quota (same rule as a failed search).
    await releaseFeatureOp(user.id, "opportunity_search", runId).catch(
      () => undefined,
    );
    if (error instanceof BaFetchFailure) {
      // Transient official-source failure AFTER controlled retries: the
      // client keeps its previous results and offers a no-reload retry.
      return NextResponse.json(
        {
          error: error.message,
          source_status: {
            source: BA_SOURCE_ID,
            status: "temporarily_unavailable",
            retryable: error.retryable,
          },
        },
        { status: 502, headers: rateLimitHeaders(limited) },
      );
    }
    if (error instanceof OpportunityProviderError)
      return NextResponse.json({ error: error.message }, { status: 502 });
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Search failed." },
      { status: 500 },
    );
  }
}
