import { createHash, timingSafeEqual } from "node:crypto";
import { after, NextResponse } from "next/server";
import {
  MAX_BACKGROUND_CHAIN_HOPS,
  MAX_CHAIN_WAIT_WINDOW_MS,
  scheduleAutoBewerbBackgroundDrain,
  triggerAutoBewerbBackgroundDrain,
} from "@/lib/auto-bewerb/background-drain";
import {
  claimAndDispatchDueAutoBewerbAttempts,
  pruneExpiredSendResultsData,
} from "@/lib/auto-bewerb/engine";

/**
 * AUTO BEWERB scheduler tick — durable, browser-independent background dispatch
 * for immediate staggered batches, scheduled morning batches, and temporary retries.
 *
 * Zero-load architecture:
 *   - Fail-closed CRON_SECRET bearer auth (timing-safe, length-independent).
 *   - Bounded work: <= 15 attempts per slice, soft wall budget 45 s (maxDuration 60 s).
 *   - Concurrency-safe: claim_due_auto_bewerb_attempts uses FOR UPDATE SKIP LOCKED
 *     and dispatchAutoBewerbAttempt + reserve_sender_slot are atomic in Postgres,
 *     so overlapping ticks can never double-send.
 *   - Self-chaining background drain (`?async=1&hop=N`): responds 202 immediately
 *     (< 50 ms) after scheduling the bounded 45 s slice inside Next.js `after()`.
 *     Sleeps silently between staggered 15–28 s attempts (0 CPU / 0 DB queries
 *     while waiting) and chains ONE next slice ONLY when an active 'sending'
 *     batch still has queued work due within 120 s (hard cap: 60 hops).
 *   - When idle (no queued in-flight work), exits immediately with zero handoffs.
 *   - Hourly lightweight maintenance: prunes heavy JSONB/text payloads from
 *     sent/cancelled records older than 3 hours without deleting audit counts.
 */
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_ATTEMPTS = 15;
const SOFT_BUDGET_MS = 45_000;
const PRUNE_INTERVAL_MS = 60 * 60 * 1000;
let lastPruneAtMs = 0;

function cronAuthorized(request: Request): boolean {
  const configured = process.env.CRON_SECRET;
  if (!configured || configured.length < 16) return false; // fail closed
  const header = request.headers.get("authorization") ?? "";
  const [scheme, ...rest] = header.split(" ");
  const supplied = rest.join(" ");
  if (scheme?.toLowerCase() !== "bearer" || !supplied) return false;
  const digestConfigured = createHash("sha256").update(configured).digest();
  const digestSupplied = createHash("sha256").update(supplied).digest();
  return timingSafeEqual(digestConfigured, digestSupplied);
}

function parseHop(url: URL): number {
  const raw = Number(url.searchParams.get("hop") ?? "0");
  if (!Number.isFinite(raw) || raw < 0) return 0;
  return Math.min(MAX_BACKGROUND_CHAIN_HOPS, Math.floor(raw));
}

async function runSweepAndChain(hop: number) {
  const startedAt = Date.now();
  const sweep = await claimAndDispatchDueAutoBewerbAttempts(
    MAX_ATTEMPTS,
    SOFT_BUDGET_MS,
    { waitForNextDue: true },
  );
  const sent = sweep.results.filter((r) => r.status === "sent").length;
  const failed = sweep.results.filter((r) => r.status === "failed").length;
  const retried = sweep.results.filter((r) => r.status === "queued").length;

  const shouldChain =
    Boolean(sweep.hasPendingInFlight) &&
    sweep.nextDueInMs !== null &&
    sweep.nextDueInMs !== undefined &&
    sweep.nextDueInMs <= MAX_CHAIN_WAIT_WINDOW_MS &&
    hop < MAX_BACKGROUND_CHAIN_HOPS;

  console.info(
    `[AUTO_BEWERB_SCHEDULER] tick done hop=${hop} window_open=${sweep.windowOpen} recovered=${sweep.recovered} claimed=${sweep.claimed} sent=${sent} failed=${failed} retried=${retried} pending=${Boolean(sweep.hasPendingInFlight)} chain=${shouldChain} elapsed_ms=${
      Date.now() - startedAt
    }`,
  );

  return { sweep, sent, failed, retried, shouldChain, startedAt };
}

export async function GET(request: Request) {
  if (!cronAuthorized(request))
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const url = new URL(request.url);
  const isAsyncHandoff = url.searchParams.get("async") === "1";
  const hop = parseHop(url);
  const requestOrigin = url.origin;

  if (isAsyncHandoff) {
    if (hop > MAX_BACKGROUND_CHAIN_HOPS) {
      return NextResponse.json({ ok: true, accepted: false, reason: "hop_limit" }, { status: 202 });
    }
    try {
      after(async () => {
        try {
          const { shouldChain } = await runSweepAndChain(hop);
          if (shouldChain) {
            await triggerAutoBewerbBackgroundDrain({ hop, requestOrigin });
          }
        } catch (err) {
          console.warn(
            "[AUTO_BEWERB_SCHEDULER] async background slice failed:",
            err instanceof Error ? err.message : "unknown error",
          );
        }
      });
    } catch {
      // Fallback outside Next.js request context (e.g. direct route unit test):
      await runSweepAndChain(hop);
    }
    return NextResponse.json(
      { ok: true, accepted: true, hop, mode: "background" },
      { status: 202 },
    );
  }

  try {
    const { sweep, sent, failed, retried, shouldChain, startedAt } =
      await runSweepAndChain(hop);
    if (shouldChain) {
      scheduleAutoBewerbBackgroundDrain({ hop, requestOrigin });
    }
    const nowMs = Date.now();
    if (nowMs - lastPruneAtMs >= PRUNE_INTERVAL_MS) {
      lastPruneAtMs = nowMs;
      await pruneExpiredSendResultsData(nowMs).catch(() => undefined);
    }
    return NextResponse.json({
      ok: true,
      window_open: sweep.windowOpen,
      sending_window: "24/7",
      recovered: sweep.recovered,
      claimed: sweep.claimed,
      sent,
      failed,
      retried,
      pending_in_flight: Boolean(sweep.hasPendingInFlight),
      background_chained: shouldChain,
      elapsed_ms: Date.now() - startedAt,
    });
  } catch (err) {
    // Never crash the tick: state is durable (Postgres), the next tick
    // continues. Log the error kind only — no user data.
    console.warn(
      "[AUTO_BEWERB_SCHEDULER] tick failed:",
      err instanceof Error ? err.message : "unknown error",
    );
    return NextResponse.json({ ok: false, error: "tick_failed" }, { status: 500 });
  }
}
