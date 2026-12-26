import "server-only";

import { createHash } from "node:crypto";
import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Phase 12 — API abuse protection.
 *
 * Fixed-window rate limits enforced in Postgres (migration
 * 20261002000000_rate_limits.sql): atomic, shared across app instances,
 * no external dependency. Each scope is keyed `scope:<user_id>` — the user
 * id always comes from the authenticated session, never the request body.
 *
 * Fail-open policy (documented): if the limiter RPC itself errors, the
 * request is allowed. The limiter is protection, not a security gate —
 * every protected route keeps its own authn/authz, and a limiter outage
 * must never take the product down for everyone.
 */

export interface RateLimitResult {
  allowed: boolean;
  /** Requests consumed in the current window (including this one). */
  count: number;
  limit: number;
  /** Seconds until the current window resets (0 when allowed). */
  retryAfterSeconds: number;
}

export type RateLimitScope =
  | "ai_chat"
  | "ai_search"
  | "opportunity_search"
  // Bounded "which offers are applicable by e-mail" scan: one run walks the
  // first result pages AND resolves each offer's details — the heavy batch
  // sibling of opportunity_search (same rationale as ai_search: its own
  // budget, 4/min).
  | "opportunity_email_scan"
  | "opportunity_save"
  | "deckblatt_generate"
  | "email_oauth"
  | "account_export"
  | "account_delete"
  | "admin_actions"
  // Expensive AI / upload endpoints that previously had no burst protection
  // (their daily quota is a separate, DB-side gate; this only caps bursts).
  | "ai_upload"
  | "ai_generate_file"
  | "scanner_scan"
  // AI Bewerbung Studio generation endpoints (ad analysis, CV generation,
  // email drafting, AI quality pass). Each request is a paid AI call; the
  // per-feature DAILY quota (ai_assistant / resume_ai / email_drafts meters)
  // is the real gate — this only caps bursts.
  | "studio_ai"
   // AUTO BEWERB (/auto-bewerb) AI endpoints (ad analysis, CV generation,
   // letter + email drafting). Same cost profile as studio_ai — the
   // per-feature DAILY quota is the real gate, this only caps bursts.
   | "auto_bewerb_ai"
  // PAGE-level DAILY caps for the two bulk generators. They exist
  // INDEPENDENTLY of the plan: a plan can be unlimited while the page still
  // stops at its own daily ceiling (owner decision 2026-12-01 — the page,
  // not the plan, governs here).
  | "auto_bewerb_cv_daily"
  | "auto_bewerb_letter_daily"
   // Paid third-party web lookups issued by the Germany copilot chat.
   | "web_search"
   // Unauthenticated auth flows — keyed by a hashed client IP, never a user id
  // (there is no session yet). See clientIpKey().
  | "register"
  | "login"
  | "verify_resend"
  | "auth_recovery"
  | "auto_bewerb_send"
  // Public landing-page result-count lookup: anonymous (hashed client IP).
  // One request per keystroke-burst against the shared BA client id — 20/min
  // is far above interactive typing (the client debounces) yet caps scraping.
  | "landing_search_count"
  | "pdf_export"
  | "ai_conversations"
  | "scanner_manage"
  | "dashboard_recommendations"
  | "auto_bewerb_status"
  | "mcp_request"
  | "mcp_token_manage";

/**
 * Per-scope budgets. Rationale:
 * - ai_chat: paid AI calls per user — 20/min keeps interactive use smooth
 *   while capping burst cost.
 * - opportunity_search: the BA API is shared under a public client id;
 *   10/min per user keeps aggregate upstream usage far below provider
 *   abuse thresholds.
 * - opportunity_email_scan: one run walks the first result pages and resolves
 *   up to 200 details (cached) — heavy batch work, 4/min like ai_search.
 * - opportunity_save: each save re-resolves the offer from the source.
 * - ai_search: one run = an AI planning call + a bounded batch of upstream
 *   search + per-result detail fetches (export re-runs the batch without AI).
  *   4/min caps the heavy batch work per user; it shares no budget with the
  *   per-page opportunity_search limiter.
  * - deckblatt_generate: one request = a slow (10–90 s) diffusion-model
  *   image generation. The 2/day quota is the real gate (DB-side, atomic);
  *   3/min only stops burst spam while the provider is failing (each failed
  *   attempt refunds the quota).
  * - email_oauth: OAuth initiations are cheap but a proxying vector; 5/min.
 * - account_export / account_delete: sensitive GDPR operations, 1 h window.
  * - admin_actions: plan/admin mutations; 30/min is generous for humans.
  */
export const RATE_LIMITS: Record<
  RateLimitScope,
  { max: number; windowSeconds: number }
> = {
  ai_chat: { max: 20, windowSeconds: 60 },
  ai_search: { max: 4, windowSeconds: 60 },
  opportunity_search: { max: 10, windowSeconds: 60 },
  // One scan = up to 10 cached page reads + ≤ 200 details lookups (cached,
  // shared). 10/min matches opportunity_search so users can switch between
  // specialties smoothly while still capping abusive bursts.
  opportunity_email_scan: { max: 10, windowSeconds: 60 },
  // 60/min supports brisk manual clicking and saving/adding offers while
  // still capping automated abuse (active application center is separately
  // capped at 100 companies server-side).
  opportunity_save: { max: 60, windowSeconds: 60 },
  deckblatt_generate: { max: 3, windowSeconds: 60 },
  email_oauth: { max: 5, windowSeconds: 60 },
  account_export: { max: 2, windowSeconds: 3600 },
  account_delete: { max: 5, windowSeconds: 3600 },
  admin_actions: { max: 30, windowSeconds: 60 },
  // ai_upload: each upload is buffered in memory and content-sniffed, then
  // stored. 30 per 10 min is far above interactive use while capping an
  // authenticated flood of 10 MB bodies.
  ai_upload: { max: 30, windowSeconds: 600 },
  // ai_generate_file: one request = a paid AI file generation + a storage
  // write. 15 per 10 min.
  ai_generate_file: { max: 15, windowSeconds: 600 },
  // scanner_scan: one request = up to 10 documents analysed by the vision
  // model in a single synchronous run. 6 per 10 min.
  scanner_scan: { max: 6, windowSeconds: 600 },
  // studio_ai: paid Studio AI calls (see scope comment above).
  studio_ai: { max: 10, windowSeconds: 60 },
   // auto_bewerb_ai: paid AUTO BEWERB AI calls (see scope comment above).
   auto_bewerb_ai: { max: 10, windowSeconds: 60 },
  // Page ceilings: 100 generations per user per rolling 24 h window, applied
  // to every plan (unlimited plans included) — the page's own guard.
  auto_bewerb_cv_daily: { max: 100, windowSeconds: 86400 },
  auto_bewerb_letter_daily: { max: 100, windowSeconds: 86400 },
  // web_search: one live lookup per question that needs current information.
  // Generous for a real conversation, but a cap on third-party spend.
  web_search: { max: 20, windowSeconds: 600 },
   // Unauthenticated auth flows (per client IP, 10-minute window). These are a
  // thin app-level layer on top of Supabase Auth's own built-in limits — they
  // stop invitation-code brute force and signup/login/resend spam from a
  // single origin without getting in the way of legitimate humans (8 signups,
  // 15 sign-ins or 5 resends per 10 minutes is far above normal use).
  register: { max: 8, windowSeconds: 600 },
  login: { max: 15, windowSeconds: 600 },
  verify_resend: { max: 5, windowSeconds: 600 },
  auth_recovery: { max: 15, windowSeconds: 600 },
  // Application batch / company send actions: caps rapid duplicate clicks and
  // scripted dispatch floods (per-day automation quota is the primary gate).
  auto_bewerb_send: { max: 20, windowSeconds: 60 },
  // Anonymous landing count lookups: generous for debounced typing, tight
  // enough to stop a script walking the BA source through the public page.
  landing_search_count: { max: 20, windowSeconds: 60 },
  // On-demand PDF rendering (preview + download): 30/min caps CPU floods.
  pdf_export: { max: 30, windowSeconds: 60 },
  // AI conversations CRUD & generated file downloads: 60/min.
  ai_conversations: { max: 60, windowSeconds: 60 },
  // Bewerbung-scanner item PATCH/DELETE: 30/min.
  scanner_manage: { max: 30, windowSeconds: 60 },
  // Dashboard deferred vacancy recommendations loader: 20/min.
  dashboard_recommendations: { max: 20, windowSeconds: 60 },
  // AUTO-Bewerb Step 7 live send-status poll (every 2s = 30/min max): 60/min
  // leaves headroom for two open tabs while capping automated polling abuse.
  auto_bewerb_status: { max: 120, windowSeconds: 60 },
  // Remote MCP Server (/api/mcp) per authenticated user: 60/min supports fluid
  // multi-step AI tool calls while protecting Supabase & Vercel Free quotas.
  mcp_request: { max: 60, windowSeconds: 60 },
  // Creating / revoking personal MCP keys from /settings/mcp.
  mcp_token_manage: { max: 20, windowSeconds: 60 },
};

export function rateLimitKey(scope: RateLimitScope, userId: string): string {
  return `${scope}:${userId}`;
}

/**
 * Key for the UNAUTHENTICATED auth flows (register / login / verify resend),
 * where no session exists yet.
 *
 * The caller's IP is read from the proxy headers and hashed (sha256, scoped)
 * before it is used as a limiter key: the limiter table then holds no raw IP
 * address, which keeps it free of personal data. Returns null when the
 * deployment provides no usable IP header (e.g. local `next dev`) — callers
 * must then FAIL OPEN rather than lump every visitor into one shared bucket.
 */
export async function clientIpKey(
  scope: RateLimitScope,
): Promise<string | null> {
  const headerStore = await headers();
  const forwarded = headerStore.get("x-forwarded-for");
  const raw =
    forwarded?.split(",")[0]?.trim() ||
    headerStore.get("x-real-ip")?.trim() ||
    "";
  if (!raw) return null;
  return createHash("sha256").update(`rwl:${scope}:${raw}`).digest("hex").slice(0, 40);
}

/** User-facing message for every unauthenticated-flow limiter denial. */
export const AUTH_RATE_LIMIT_MESSAGE =
  "Too many attempts from this device. Please wait a few minutes and try again.";

export async function checkRateLimit(
  scope: RateLimitScope,
  userId: string,
): Promise<RateLimitResult> {
  const { max, windowSeconds } = RATE_LIMITS[scope];
  try {
    const admin = createAdminClient();
    const { data, error } = (await admin.rpc("check_rate_limit", {
      limit_key: rateLimitKey(scope, userId),
      max_requests: max,
      window_seconds: windowSeconds,
    })) as {
      data: {
        allowed: boolean;
        count: number;
        limit: number;
        retry_after: number;
      } | null;
      error: { message: string } | null;
    };
    if (error || !data) {
      // Fail-open (see file header).
      return { allowed: true, count: 0, limit: max, retryAfterSeconds: 0 };
    }
    return {
      allowed: data.allowed === true,
      count: Number(data.count) || 0,
      limit: Number(data.limit) || max,
      retryAfterSeconds: Number(data.retry_after) || 0,
    };
  } catch {
    // Fail-open (see file header): any unexpected error in the limiter
    // path must degrade to "allowed", never to a 500 for all users.
    return { allowed: true, count: 0, limit: max, retryAfterSeconds: 0 };
  }
}

/** `x-ratelimit-*` headers for allowed responses (standard, non-secret). */
export function rateLimitHeaders(
  result: RateLimitResult,
): Record<string, string> {
  return {
    "x-ratelimit-limit": String(result.limit),
    "x-ratelimit-remaining": String(Math.max(0, result.limit - result.count)),
  };
}

/** Canonical 429 response for denied requests. */
export function tooManyRequests(result: RateLimitResult): NextResponse {
  return NextResponse.json(
    { error: "Too many requests. Please slow down and try again shortly." },
    {
      status: 429,
      headers: {
        "retry-after": String(Math.max(1, result.retryAfterSeconds)),
        ...rateLimitHeaders(result),
      },
    },
  );
}
