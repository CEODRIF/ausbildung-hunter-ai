import { NextResponse } from "next/server";
import { getCurrentUserAndProfile } from "@/lib/auth";
import {
  BaFetchFailure,
  OpportunityProviderError,
  searchOpportunities,
} from "@/lib/opportunities/search";
import { searchParamsSchema } from "@/lib/opportunities/types";
import {
  checkRateLimit,
  clientIpKey,
  rateLimitHeaders,
  tooManyRequests,
} from "@/lib/rate-limit";

/**
 * Public result-COUNT for the landing hero search (type → "N Angebote").
 *
 * COUNT ONLY — this route deliberately never returns offer data: the landing
 * page shows how many jobs match the visitor's field, and viewing the offers
 * itself requires a sign-in (the hero sends signed-out visitors to
 * /login?returnTo=/opportunities?q=…). Keeping the listing behind the gate is
 * the product rule this endpoint exists to support.
 *
 * Cost controls:
 *   - visitors are capped per hashed client IP when anonymous (fail-open
 *     without an IP header, e.g. local dev — same posture as the auth flows)
 *     and per user id when signed in; the metered `opportunity_search` quota
 *     is NEVER touched by the landing preview;
 *   - the underlying window comes from the shared 5-minute cache, so repeated
 *     counts for the same query are cache hits, not upstream calls;
 *   - pageSize 1 + page 1: the response only needs the source `total`.
 *
 * Upstream failures degrade to a 502 the client swallows — the hero simply
 * hides its count panel instead of breaking the landing page.
 */
function hasSupabaseAuthCookie(cookieHeader: string | null): boolean {
  if (!cookieHeader) return false;
  return /(?:^|;\s*)sb-[^=;]+=/i.test(cookieHeader);
}

export async function GET(request: Request) {
  // Anonymous landing visitors have no Supabase session cookie — skip the
  // Supabase Auth network round-trip on every keystroke and rate-limit by IP.
  const shouldCheckAuth =
    process.env.NODE_ENV === "test" ||
    hasSupabaseAuthCookie(request.headers.get("cookie"));
  const user = shouldCheckAuth
    ? (await getCurrentUserAndProfile()).user
    : null;

  const raw = new URL(request.url).searchParams;
  const query = (raw.get("q") ?? "").trim();
  if (query.length < 2) {
    return NextResponse.json(
      { error: "Query too short.", code: "too_short" },
      { status: 400 },
    );
  }

  let params;
  try {
    // Ausbildung is the landing's promise ("Finde deine Ausbildung") — the
    // count always describes that market, and no other filter is accepted, so
    // the count and the post-login search stay one predictable query.
    params = searchParamsSchema.parse({
      goal: "ausbildung",
      keyword: query,
      page: 1,
      pageSize: 1,
    });
  } catch {
    return NextResponse.json(
      { error: "Invalid query.", code: "invalid_query" },
      { status: 400 },
    );
  }

  // The landing preview NEVER consumes the metered `opportunity_search` quota
  // (that budget belongs to the real search page) — it gets its own counter,
  // keyed by the user id when signed in and by the hashed client IP otherwise.
  const limitKey = user ? user.id : await clientIpKey("landing_search_count");
  const limited = limitKey
    ? await checkRateLimit("landing_search_count", limitKey)
    : { allowed: true, count: 0, limit: 20, retryAfterSeconds: 0 };
  if (!limited.allowed) return tooManyRequests(limited);

  try {
    const result = await searchOpportunities(params, null);
    return NextResponse.json(
      // Count only — no results, no filter breakdowns, no offer fields.
      { q: query, count: result.total },
      {
        headers: {
          // The window cache already holds 5 minutes server-side; caching 2 min
          // at the CDN edge shields Vercel Functions from identical repeat queries.
          "cache-control": "public, s-maxage=120, stale-while-revalidate=300",
          ...rateLimitHeaders(limited),
        },
      },
    );
  } catch (error) {
    if (
      error instanceof BaFetchFailure ||
      error instanceof OpportunityProviderError
    ) {
      return NextResponse.json(
        { error: "Search temporarily unavailable.", code: "upstream" },
        { status: 502 },
      );
    }
    return NextResponse.json(
      { error: "Count unavailable.", code: "failed" },
      { status: 500 },
    );
  }
}
