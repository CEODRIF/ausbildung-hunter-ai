import { NextResponse } from "next/server";
import { getCurrentUserAndProfile } from "@/lib/auth";
import {
  BaFetchFailure,
  getOpportunityDetails,
  OpportunityNotFoundError,
  OpportunityProviderError,
} from "@/lib/opportunities/search";
import { checkRateLimit, rateLimitHeaders, tooManyRequests } from "@/lib/rate-limit";

/**
 * Single-offer details for the half-screen detail drawer
 * (src/components/opportunity-detail-drawer.tsx).
 *
 * The drawer opens INSTANTLY from the card data already in memory and then
 * upgrades itself with this payload (description, contact, tasks,
 * requirements, per-user match). It exists so "open an offer" no longer
 * navigates to a new page — the user stays on the search results and the
 * official site is reached only by the explicit "open official page" action.
 *
 * Quota: detail reads are served from the short-lived details cache
 * (resolveOpportunityCached, 15 min) exactly like the server-rendered detail
 * page — viewing details is NOT a metered search operation, so no
 * reserveFeatureOp here. The shared `opportunity_search` rate limit still
 * protects the upstream client id from per-user bursts.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { user, profile } = await getCurrentUserAndProfile();
  if (!user || !profile || profile.account_status !== "active")
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const limited = await checkRateLimit("opportunity_search", user.id);
  if (!limited.allowed) return tooManyRequests(limited);

  const { id } = await params;
  try {
    const details = await getOpportunityDetails(id, { userId: user.id });
    return NextResponse.json(details, {
      headers: rateLimitHeaders(limited),
    });
  } catch (error) {
    if (error instanceof OpportunityNotFoundError)
      return NextResponse.json(
        { error: error.message },
        { status: 404, headers: rateLimitHeaders(limited) },
      );
    if (error instanceof BaFetchFailure)
      return NextResponse.json(
        {
          error: error.message,
          source_status: {
            status: "temporarily_unavailable",
            retryable: error.retryable,
          },
        },
        { status: 502, headers: rateLimitHeaders(limited) },
      );
    if (error instanceof OpportunityProviderError)
      return NextResponse.json(
        { error: error.message },
        { status: 502, headers: rateLimitHeaders(limited) },
      );
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Details failed." },
      { status: 500 },
    );
  }
}
