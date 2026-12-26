import "server-only";

import { after } from "next/server";

/**
 * AUTO BEWERB — Zero-Load Server-Side Background Drain Handoff.
 *
 * Allows a user to start an application batch and immediately close the browser
 * or navigate away while the server finishes every remaining email at the
 * enforced 15–28 s adaptive Inbox-Safe rhythm.
 *
 * Design guarantees:
 *  - ZERO idle load: nothing runs unless an active 'sending' batch actually has
 *    remaining queued attempts due soon (<= 120 s).
 *  - ZERO request latency for the caller: uses Next.js `after()` to fire a
 *    lightweight authenticated handoff (`?async=1&hop=N`) to
 *    `/api/cron/auto-bewerb-scheduler`, which immediately returns 202 Accepted
 *    (< 50 ms) after scheduling its own bounded 45 s work slice via `after()`.
 *  - Double-send impossible: every email is claimed atomically in Postgres via
 *    `FOR UPDATE SKIP LOCKED` + `reserve_sender_slot`.
 *  - Bounded chain: hard cap at `MAX_BACKGROUND_CHAIN_HOPS` (60 slices ≈ 45 min,
 *    comfortably draining 100 companies) so a misbehaving row can never loop.
 */

export const MAX_BACKGROUND_CHAIN_HOPS = 180;
/** Only chain another background slice when the next queued attempt is due soon
 *  (covers 15–42 s drip, 20–35 s micro-pauses, and transient retry backoffs up
 *  to 3 minutes). Future scheduled batches (tomorrow 07:30) stay asleep in
 *  Postgres until the cron wakes them — zero wasted serverless ticks. */
export const MAX_CHAIN_WAIT_WINDOW_MS = 180_000;

export function resolveAppOrigin(requestOrigin?: string | null): string | null {
  const trustedCandidates = [
    process.env.NEXT_PUBLIC_SITE_URL,
    process.env.SITE_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : null,
    process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : null,
  ];

  // Only fall back to caller-supplied requestOrigin in non-production
  // (localhost dev/tests) or when no server-configured origin exists, so a
  // spoofed Host / X-Forwarded-Host header can never redirect CRON_SECRET to
  // an untrusted host.
  const candidates =
    process.env.NODE_ENV === "production"
      ? trustedCandidates
      : [...trustedCandidates, requestOrigin];

  for (const raw of candidates) {
    const trimmed = String(raw ?? "").trim().replace(/\/+$/, "");
    if (!trimmed) continue;
    try {
      const url = new URL(trimmed);
      const isSafeLocal =
        url.protocol === "http:" &&
        (url.hostname === "localhost" || url.hostname === "127.0.0.1");
      if (url.protocol === "https:" || isSafeLocal) {
        return url.origin;
      }
    } catch {
      /* ignore malformed env value */
    }
  }
  return null;
}

export async function triggerAutoBewerbBackgroundDrain(options?: {
  hop?: number;
  requestOrigin?: string | null;
}): Promise<boolean> {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16) return false;
  const currentHop = Math.max(0, Math.floor(options?.hop ?? 0));
  if (currentHop >= MAX_BACKGROUND_CHAIN_HOPS) return false;
  const origin = resolveAppOrigin(options?.requestOrigin);
  if (!origin) return false;

  const nextHop = currentHop + 1;
  const url = `${origin}/api/cron/auto-bewerb-scheduler?async=1&hop=${nextHop}`;
  try {
    const res = await fetch(url, {
      method: "GET",
      headers: { authorization: `Bearer ${secret}` },
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** Schedule a zero-latency background drain handoff inside Next.js `after()`.
 *  Safe no-op outside a Next.js request lifecycle (e.g. unit tests). */
export function scheduleAutoBewerbBackgroundDrain(options?: {
  hop?: number;
  requestOrigin?: string | null;
}): void {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16) return;
  const currentHop = Math.max(0, Math.floor(options?.hop ?? 0));
  if (currentHop >= MAX_BACKGROUND_CHAIN_HOPS) return;
  if (!resolveAppOrigin(options?.requestOrigin)) return;

  try {
    after(async () => {
      await triggerAutoBewerbBackgroundDrain(options);
    });
  } catch {
    /* outside Next.js request scope (e.g. Vitest) — harmless no-op */
  }
}

let lastCoalescedDrainKickMs = 0;
const COALESCED_DRAIN_COOLDOWN_MS = 10_000;

/** Direct self-healing background drain kick with a 10 s in-process cooldown
 *  (safe to await inside an already-running Next.js `after()` callback). */
export async function triggerAutoBewerbBackgroundDrainCoalesced(options?: {
  hop?: number;
  requestOrigin?: string | null;
}): Promise<boolean> {
  const now = Date.now();
  if (now - lastCoalescedDrainKickMs < COALESCED_DRAIN_COOLDOWN_MS) return false;
  lastCoalescedDrainKickMs = now;
  return triggerAutoBewerbBackgroundDrain(options);
}

/** Self-healing background drain kick scheduled via Next.js `after()`. */
export function scheduleAutoBewerbBackgroundDrainCoalesced(options?: {
  hop?: number;
  requestOrigin?: string | null;
}): void {
  const now = Date.now();
  if (now - lastCoalescedDrainKickMs < COALESCED_DRAIN_COOLDOWN_MS) return;
  lastCoalescedDrainKickMs = now;
  scheduleAutoBewerbBackgroundDrain(options);
}
