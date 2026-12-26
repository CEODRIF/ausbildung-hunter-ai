import { NextResponse } from "next/server";
import { getCurrentUserAndProfile } from "@/lib/auth";
import { getAutoBewerbLiveSendStatus } from "@/lib/auto-bewerb/engine";
import { checkRateLimit, tooManyRequests } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Lightweight live send-status endpoint polled every 2 seconds by Step 7.
 *
 * Returns only the compact company delivery statuses, persisted send stats,
 * send history, capacity, and live sending-window state — never the heavy CV
 * or cover letter payloads — and advances at most one due queued attempt when
 * an active batch is sending (all pacing, window, and dedupe rules stay
 * strictly server-enforced).
 */
export async function GET() {
  const { user, profile } = await getCurrentUserAndProfile();
  if (!user || !profile || profile.account_status !== "active") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const limited = await checkRateLimit("auto_bewerb_status", user.id);
  if (!limited.allowed) {
    return tooManyRequests(limited);
  }
  try {
    const status = await getAutoBewerbLiveSendStatus(user.id);
    return NextResponse.json(status, {
      headers: { "Cache-Control": "no-store, max-age=0" },
    });
  } catch (error) {
    console.error(
      "[auto-bewerb/send-status] failed:",
      error instanceof Error ? error.message : "unknown error",
    );
    return NextResponse.json(
      { error: "Unable to load live send status." },
      { status: 500 },
    );
  }
}
