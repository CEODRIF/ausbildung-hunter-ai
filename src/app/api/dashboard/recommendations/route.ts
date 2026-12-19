import { NextResponse } from "next/server";
import { requireActiveUser } from "@/lib/auth";
import { getDashboardRecommendationsForUser } from "@/lib/dashboard";
import { checkRateLimit, tooManyRequests } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/**
 * GET /api/dashboard/recommendations
 *
 * Non-blocking loader for the Dashboard's "Recommended Vacancies" card so
 * `/dashboard` itself paints immediately without waiting on external
 * Bundesagentur search / contact enrichment / AI match scoring.
 */
export async function GET() {
  const current = await requireActiveUser();
  if (!current) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const limited = await checkRateLimit(
    "dashboard_recommendations",
    current.user.id,
  );
  if (!limited.allowed) {
    return tooManyRequests(limited);
  }

  try {
    const recommendations = await getDashboardRecommendationsForUser(
      current.user.id,
    );
    return NextResponse.json(recommendations, {
      headers: {
        "Cache-Control": "private, max-age=120",
      },
    });
  } catch {
    return NextResponse.json(
      {
        available: false,
        blockedReason: "search_failed",
        items: [],
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  }
}
