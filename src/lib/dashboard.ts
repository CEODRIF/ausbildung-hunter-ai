import "server-only";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  checkFeature,
  displayPlanLabel,
  resolveSubscription,
  type FeatureEntitlement,
} from "@/lib/billing/entitlement-service";
import { resolveSubscriptionForRequest } from "@/lib/billing/subscription-cache";
import type { Profile } from "@/lib/auth";
import type { SafeEmailAccount } from "@/lib/email-oauth";
import { getUsageSnapshot, type UsageSnapshot } from "@/lib/email-campaigns";
import {
  buildRecommendationQuery,
  evaluateProfileCompleteness,
  resolveNextAction,
  type NextAction,
  type ProfileCompleteness,
} from "@/lib/dashboard-intelligence";
import {
  MATCHER_VERSION,
  type MatchResult,
} from "@/lib/opportunities/matching";
import { searchOpportunities } from "@/lib/opportunities/search";
import type { Opportunity } from "@/lib/opportunities/types";
import {
  evaluateSnapshotStaleness,
  formatSnapshotDate,
  listSavedOpportunities,
} from "@/lib/opportunities/saved";
import { hasCampaignOwnedContent } from "@/lib/contact-name-support";
import {
  candidateProfileSchema,
  type CandidateProfile,
} from "@/lib/bewerbung-schema";
import {
  AUTO_BEWERB_COMPANY_LIMIT,
  AUTO_BEWERB_RESERVED_STATUSES,
} from "@/lib/auto-bewerb/schema";
import {
  buildActiveCompanyMatchers,
  buildSentOpportunityMatchers,
  isOpportunityAlreadySent,
  toSentOpportunityMatcherSets,
  type AutoBewerbDocTypeRow,
  type CompletedSentCompanyInput,
  type SentOpportunityMatcherSets,
} from "@/lib/opportunities/sent-status";

export type DailyUsage = {
  emails_sent: number;
  ai_requests: number;
  date: string;
};

export type ActivityLog = {
  id: string;
  activity_type: string;
  title: string;
  description: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
};

/** Safe matching summary (all data is the user's own, server-read):
 *  snapshot counts of saved opportunities + the top scored snapshots.
 *  Snapshots are historical — the current match is always recomputed live
 *  on the opportunity detail page. No ranking is fabricated from
 *  insufficient data: only `complete` snapshots with a score are listed. */
export type MatchingSummary = {
  hasCandidateProfile: boolean;
  savedTotal: number;
  completeCount: number;
  incompleteCount: number;
  top: Array<{
    opportunity_key: string;
    title: string | null;
    location: string | null;
    match_score: number;
    saved_at: string;
  }>;
};

/** A recent application = the user's own application draft joined with its
 *  persisted campaign + message state. No synthetic records: every field
 *  comes from rows that actually exist. */
export interface RecentApplication {
  id: string;
  subject: string;
  company: string | null;
  goal: string;
  opportunity_key: string | null;
  opportunity_title: string | null;
  created_at: string;
  updated_at: string;
  has_content: boolean;
  campaign_id: string | null;
  campaign_status: string | null;
  sent_at: string | null;
  /** Live counters maintained by the sending engine (email_campaigns). */
  total_recipients: number | null;
  queued_count: number | null;
  sending_count: number | null;
  sent_count: number | null;
  failed_count: number | null;
  cancelled_count: number | null;
  /** Account the campaign sends from (never a secret — the address only). */
  sender_email: string | null;
  campaign_updated_at: string | null;
}

export interface SavedPreviewItem {
  id: string;
  opportunity_key: string;
  title: string | null;
  company_name: string | null;
  location: string | null;
  match_score: number | null;
  match_status: string | null;
  saved_at: string;
  savedAtLabel: string | null;
  stale: boolean;
  staleReasons: string[];
}

export interface RecommendationItem {
  opportunity: Opportunity;
  match: MatchResult | null;
  saved: boolean;
  inCenter?: boolean;
  alreadySent?: boolean;
}

/** The recommendation layer resolves everything server-side from the
 *  authoritative source (shared cache first, provider on miss) and ranks
 *  with the EXISTING matcher v2 (`sort=match`). It never invents items:
 *  `available=false` + a factual reason triggers an explicit empty state. */
export interface DashboardRecommendations {
  available: boolean;
  blockedReason: "no_profile" | "no_keyword" | "search_failed" | null;
  /** True when the server skipped blocking external job search so the dashboard
   *  renders immediately and `<RecommendationsCard />` fetches `/api/dashboard/recommendations`. */
  pending?: boolean;
  items: RecommendationItem[];
}

/** Display-only subscription summary for the dashboard card.
 *  The label keeps the persisted row's plan identity in historical states
 *  (canceled/expired); the entitlements themselves are decided elsewhere
 *  and NEVER derive from this type. */
export type DashboardSubscription = {
  planLabel: string;
  status: "none" | "active" | "canceled" | "expired";
  provider: string | null;
  periodStartMs: number | null;
  periodEndMs: number | null;
  lookupFailed: boolean;
};

export interface DashboardAutoBewerbSummary {
  hasProfile: boolean;
  activeCompanies: number;
  companyLimit: number;
  remainingSlots: number;
  readyCvs: number;
  readyLetters: number;
  scheduledCount: number;
  sentTotal: number;
}

export type DashboardData = {
  profile: Profile;
  usage: DailyUsage;
  /**
   * Today's e-mail usage snapshot, or NULL when the read failed. A failed
   * read must surface as an honest "unknown" quota state in the UI — the
   * previous fallback fabricated `daily_limit: 0 / remaining: 0`, which
   * told users "0 of 0" while the plan may have had capacity (P0 quota
   * audit, fabricated-zero error states).
   */
  usageSnapshot: UsageSnapshot | null;
  aiLimit: number;
  /**
   * Full AI entitlement (limit/used/remaining/resetsAt/reason) — the
   * canonical source for the dashboard AI indicator. `aiLimit` stays as a
   * scalar convenience (0 on any unknown/disabled state).
   */
  aiEntitlement: FeatureEntitlement;
  /** Display-only subscription state (null = could not be resolved → the
   *  card is omitted rather than guessing). */
  subscription: DashboardSubscription | null;
  activities: ActivityLog[];
  emailAccount: SafeEmailAccount | null;
  hasCompletedScan: boolean;
  matching: MatchingSummary;
  /** The user's latest validated candidate profile (null = none). */
  candidateProfile: CandidateProfile | null;
  completeness: ProfileCompleteness | null;
  nextAction: NextAction;
  savedPreview: SavedPreviewItem[];
  recentApplications: RecentApplication[];
  recommendations: DashboardRecommendations;
  /** Live Application Center (/auto-bewerb) progress summary (fail-soft). */
  autoBewerb: DashboardAutoBewerbSummary | null;
};

export function buildMatchingSummary(
  hasCandidateProfile: boolean,
  saved: Array<{
    opportunity_key: string;
    title: string | null;
    location: string | null;
    match_score: number | null;
    match_status: string | null;
    saved_at: string;
  }>,
): MatchingSummary {
  const complete = saved.filter(
    (row) => row.match_status === "complete" && row.match_score !== null,
  );
  return {
    hasCandidateProfile,
    savedTotal: saved.length,
    completeCount: complete.length,
    incompleteCount: saved.filter((row) => row.match_status === "incomplete")
      .length,
    // Deterministic: score desc, ties by stable opportunity_key.
    top: [...complete]
      .sort(
        (a, b) =>
          (b.match_score ?? 0) - (a.match_score ?? 0) ||
          a.opportunity_key.localeCompare(b.opportunity_key),
      )
      .slice(0, 3)
      .map((row) => ({
        opportunity_key: row.opportunity_key,
        title: row.title,
        location: row.location,
        match_score: row.match_score as number,
        saved_at: row.saved_at,
      })),
  };
}

function scrub(message: string): string {
  return message
    .replace(/Bearer\s+[A-Za-z0-9._~+/-]+/gi, "Bearer [redacted]")
    .replace(
      /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
      "[redacted-jwt]",
    );
}

export async function getDashboardData(userId: string): Promise<DashboardData> {
  const supabase = await createClient();
  const admin = createAdminClient();
  const [
    profileResult,
    usageResult,
    activityResult,
    emailAccountResult,
    scanResult,
    candidateProfileResult,
    savedResult,
    usageSnapshotResult,
    autoBundle,
  ] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", userId).single<Profile>(),
    supabase.rpc("get_or_create_daily_usage").single<DailyUsage>(),
    supabase
      .from("activity_logs")
      .select("id, activity_type, title, description, metadata, created_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(8),
    supabase
      .from("email_accounts")
      .select(
        "id, provider, email, is_active, created_at, updated_at, last_used_at",
      )
      .eq("user_id", userId)
      .eq("is_active", true)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle<SafeEmailAccount>(),
    supabase
      .from("bewerbung_scans")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("status", "completed"),
    supabase
      .from("candidate_profiles")
      .select("profile_json, updated_at")
      .eq("user_id", userId)
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    // Best-effort: the dashboard must not fail if the saved list errors.
    listSavedOpportunities(userId).catch(() => []),
    // Server-side quota (single source of truth — no duplicated logic).
    getUsageSnapshot(userId).catch(() => null),
    // Best-effort live summary + active/sent opportunity matchers of /auto-bewerb.
    loadAutoBewerbBundle(admin, userId).catch(() => null),
  ]);

  // Every strict query failure is logged with the exact PostgREST reason
  // (target + error) before throwing — a broken production access contract
  // (missing RLS policy/grant, missing RPC, missing table) must be
  // diagnosable from the Vercel logs, not only from a generic UI error.
  if (profileResult.error) {
    console.error(
      `[dashboard] query failed target="profiles" error="${scrub(profileResult.error.message)}"`,
    );
    throw new Error("Unable to load your profile.");
  }
  if (usageResult.error) {
    console.error(
      `[dashboard] query failed target="get_or_create_daily_usage" error="${scrub(usageResult.error.message)}"`,
    );
    throw new Error("Unable to load daily usage.");
  }
  if (activityResult.error) {
    console.error(
      `[dashboard] query failed target="activity_logs" error="${scrub(activityResult.error.message)}"`,
    );
    throw new Error("Unable to load recent activity.");
  }
  if (emailAccountResult.error) {
    console.error(
      `[dashboard] query failed target="email_accounts" error="${scrub(emailAccountResult.error.message)}"`,
    );
    throw new Error("Unable to load email account status.");
  }
  if (scanResult.error) {
    console.error(
      `[dashboard] query failed target="bewerbung_scans" error="${scrub(scanResult.error.message)}"`,
    );
    throw new Error("Unable to load scan status.");
  }
  if (candidateProfileResult.error) {
    console.error(
      `[dashboard] query failed target="candidate_profiles" error="${scrub(candidateProfileResult.error.message)}"`,
    );
    throw new Error("Unable to load candidate profile status.");
  }

  // Validate the latest profile server-side; an invalid row means "none".
  let candidateProfile: CandidateProfile | null = null;
  let profileRevision: string | null = null;
  if (candidateProfileResult.data?.profile_json) {
    const parsed = candidateProfileSchema.safeParse(
      candidateProfileResult.data.profile_json,
    );
    if (parsed.success) candidateProfile = parsed.data;
  }
  if (typeof candidateProfileResult.data?.updated_at === "string") {
    profileRevision = candidateProfileResult.data.updated_at;
  }

  // If the user filled or updated their manual profile in /auto-bewerb more
  // recently than candidate_profiles (or has no scanner profile yet), use it
  // so recommendations and Match scores stay synchronized with Step 1.
  if (autoBundle?.autoProfile) {
    const scannerTs = profileRevision ? Date.parse(profileRevision) : 0;
    const autoTs = autoBundle.autoProfile.updatedAt
      ? Date.parse(autoBundle.autoProfile.updatedAt)
      : 0;
    if (
      !candidateProfile ||
      (!Number.isNaN(autoTs) && autoTs > (Number.isNaN(scannerTs) ? 0 : scannerTs))
    ) {
      candidateProfile = autoBundle.autoProfile.profile;
      if (autoBundle.autoProfile.updatedAt) {
        profileRevision = autoBundle.autoProfile.updatedAt;
      }
    }
  }

  const autoBewerb = autoBundle?.summary ?? null;
  const completeness = candidateProfile
    ? evaluateProfileCompleteness(candidateProfile)
    : null;
  const saved = savedResult;
  const savedKeys = new Set(saved.map((row) => row.opportunity_key));
  const matching = buildMatchingSummary(Boolean(candidateProfile), saved);

  // NO zero-fabrication fallback: getUsageSnapshot failure → null → the
  // dashboard renders the shared indicator's honest "unknown" state
  // (P0 quota audit). The legacy `usageResult` row is used only for the
  // "sent today" headline number, which it still reports truthfully.
  const usageSnapshot = usageSnapshotResult;

  // Saved preview with Phase 7 staleness semantics (never silently current).
  const savedPreview: SavedPreviewItem[] = saved.slice(0, 5).map((row) => {
    const staleness = evaluateSnapshotStaleness(row, {
      profileUpdatedAt: profileRevision,
      matcherVersion: MATCHER_VERSION,
    });
    return {
      id: row.id,
      opportunity_key: row.opportunity_key,
      title: row.title,
      company_name: row.company_name,
      location: row.location,
      match_score: row.match_score,
      match_status: row.match_status,
      saved_at: row.saved_at,
      savedAtLabel: formatSnapshotDate(row.saved_at),
      stale: staleness.stale,
      staleReasons: staleness.reasons,
    };
  });

  // Recent applications, recommendations, subscription and AI entitlement are
  // FOUR INDEPENDENT lookups — run them together: the dashboard's latency is
  // now the SLOWEST one (recommendations includes a cached search) instead of
  // their sum. Semantics are unchanged: recommendations never throws (it
  // degrades to an explicit empty state), the subscription lookup keeps its
  // own failure containment (null = card omitted — never a guessed billing
  // state), and a recentApplications failure still fails the page as before.
  const [recentApplications, recommendations, subscription, aiEntitlement] =
    await Promise.all([
      // Campaigns (post-migration) or, pre-migration, the historical draft +
      // campaign/message join.
      loadRecentApplications(admin, userId),
      // Existing search + matcher, filtered to direct-email ("Add to center") offers.
      loadRecommendations(
        candidateProfile,
        userId,
        savedKeys,
        autoBundle?.activeMatcherSets ?? null,
        autoBundle?.sentMatcherSets ?? null,
      ),
      (async () => {
        try {
          const sub = await resolveSubscription(userId);
          return {
            planLabel: displayPlanLabel(sub),
            status: sub.status,
            provider: sub.provider,
            periodStartMs: sub.periodStartMs,
            periodEndMs: sub.periodEndMs,
            lookupFailed: sub.lookupFailed,
          } as DashboardSubscription;
        } catch {
          return null;
        }
      })(),
      // Plan-aware AI limit (billing meter): active plans surface their
      // ai_requests_per_day value. Display-only and honest — there is NO
      // permanent Free plan (removed 2026-10-24, PR #72 revision), so a
      // no-entitlement state or a lookup failure displays 0 (the feature is
      // denied; checkFeature already resolves both to limit 0). An unmetered
      // AI plan (limit null — none in the current catalogue) also displays 0.
      checkFeature(userId, "ai_assistant"),
    ]);
  const hasApplication = recentApplications.some((item) => item.has_content);
  const aiLimit = aiEntitlement.limit ?? 0;

  const nextAction = resolveNextAction({
    hasProfile: Boolean(candidateProfile),
    completeness,
    savedTotal: saved.length,
    hasApplication,
    hasEmailAccount: Boolean(emailAccountResult.data),
  });

  return {
    profile: profileResult.data,
    usage: usageResult.data,
    usageSnapshot,
    aiLimit,
    aiEntitlement,
    subscription,
    activities: (activityResult.data ?? []) as ActivityLog[],
    emailAccount: emailAccountResult.data as SafeEmailAccount | null,
    hasCompletedScan: (scanResult.count ?? 0) > 0,
    matching,
    candidateProfile,
    completeness,
    nextAction,
    savedPreview,
    recentApplications,
    recommendations,
    autoBewerb,
  };
}

/**
 * Last `limit` applications (newest first). Post-migration these are the
 * user's OWN campaigns — self-contained, no draft involvement. Pre-migration
 * (legacy) they are the historical draft + campaign/message join. All reads
 * are user-scoped; nothing is synthesized.
 */
export async function loadRecentApplications(
  admin: ReturnType<typeof createAdminClient>,
  userId: string,
  limit = 5,
): Promise<RecentApplication[]> {
  const owned = await hasCampaignOwnedContent();
  if (owned) return loadRecentCampaigns(admin, userId, limit);
  return loadRecentApplicationsLegacy(admin, userId, limit);
}

/** Draft-free recent applications: the user's five newest campaigns with
 *  their live engine counters and the latest sent-message timestamp. */
async function loadRecentCampaigns(
  admin: ReturnType<typeof createAdminClient>,
  userId: string,
  limit = 5,
): Promise<RecentApplication[]> {
  const { data: campaigns, error } = await admin
    .from("email_campaigns")
    .select(
      "id, status, created_at, updated_at, email_account_id, subject, goal, total_recipients, queued_count, sending_count, sent_count, failed_count, cancelled_count",
    )
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error || !campaigns) return [];
  const rows = campaigns as Array<{
    id: string;
    status: string;
    created_at: string;
    updated_at: string;
    email_account_id: string | null;
    subject: string;
    goal: string;
    total_recipients: number | null;
    queued_count: number | null;
    sending_count: number | null;
    sent_count: number | null;
    failed_count: number | null;
    cancelled_count: number | null;
  }>;
  if (rows.length === 0) return [];

  const senderByAccount = new Map<string, string>();
  const accountIds = [
    ...new Set(
      rows
        .map((row) => row.email_account_id)
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  if (accountIds.length > 0) {
    const { data: accounts } = await admin
      .from("email_accounts")
      .select("id, email_address")
      .in("id", accountIds);
    for (const account of (accounts ?? []) as Array<{
      id: string;
      email_address: string;
    }>)
      senderByAccount.set(account.id, account.email_address);
  }
  const sentAtByCampaign = new Map<string, string | null>();
  const { data: messages } = await admin
    .from("email_messages")
    .select("campaign_id, sent_at")
    .in("campaign_id", rows.map((row) => row.id))
    .not("sent_at", "is", null);
  for (const message of (messages ?? []) as Array<{
    campaign_id: string;
    sent_at: string;
  }>) {
    const current = sentAtByCampaign.get(message.campaign_id) ?? null;
    if (!current || message.sent_at > current) {
      sentAtByCampaign.set(message.campaign_id, message.sent_at);
    }
  }

  return rows.map((row) => ({
    id: row.id,
    subject: row.subject,
    // Opportunity context lives on historical drafts only; campaigns never
    // synthesize one.
    company: null,
    goal: row.goal,
    opportunity_key: null,
    opportunity_title: null,
    created_at: row.created_at,
    updated_at: row.updated_at,
    // A campaign can only exist with content (subject + body are required
    // at creation), so every row counts as "prepared".
    has_content: true,
    campaign_id: row.id,
    campaign_status: row.status,
    sent_at: sentAtByCampaign.get(row.id) ?? null,
    total_recipients: row.total_recipients,
    queued_count: row.queued_count,
    sending_count: row.sending_count,
    sent_count: row.sent_count,
    failed_count: row.failed_count,
    cancelled_count: row.cancelled_count,
    sender_email: row.email_account_id
      ? (senderByAccount.get(row.email_account_id) ?? null)
      : null,
    campaign_updated_at: row.updated_at,
  }));
}

/** Legacy (pre-migration) recent applications: the last `limit` drafts
 *  (newest first) joined with their recipients, campaigns, and
 *  sent-message timestamps. Kept unchanged for the deploy window. */
async function loadRecentApplicationsLegacy(
  admin: ReturnType<typeof createAdminClient>,
  userId: string,
  limit = 5,
): Promise<RecentApplication[]> {
  const { data: drafts, error } = await admin
    .from("application_drafts")
    .select(
      "id, goal, subject, body_text, created_at, updated_at, opportunity_key, opportunity_title, opportunity_company",
    )
    .eq("user_id", userId)
    .order("updated_at", { ascending: false })
    .limit(limit);
  if (error || !drafts || drafts.length === 0) return [];

  const draftIds = drafts.map((draft) => draft.id as string);
  const [recipientsResult, campaignsResult] = await Promise.all([
    admin
      .from("application_draft_recipients")
      .select("draft_id, email, company_name")
      .in("draft_id", draftIds),
    admin
      .from("email_campaigns")
      // Single literal: Supabase's typed client needs a literal select.
      .select(
        "id, draft_id, status, created_at, updated_at, email_account_id, total_recipients, queued_count, sending_count, sent_count, failed_count, cancelled_count",
      )
      .in("draft_id", draftIds)
      .order("updated_at", { ascending: false }),
  ]);

  const campaignRows = (campaignsResult.data ?? []) as Array<{
    id: string;
    draft_id: string;
    status: string;
    created_at: string;
    updated_at: string;
    email_account_id: string | null;
    total_recipients: number | null;
    queued_count: number | null;
    sending_count: number | null;
    sent_count: number | null;
    failed_count: number | null;
    cancelled_count: number | null;
  }>;

  // Sender addresses for those accounts (address only — safe to display).
  const senderByAccount = new Map<string, string>();
  const accountIds = [
    ...new Set(
      campaignRows
        .map((row) => row.email_account_id)
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  if (accountIds.length > 0) {
    const { data: accounts } = await admin
      .from("email_accounts")
      .select("id, email_address")
      .in("id", accountIds);
    for (const account of (accounts ?? []) as Array<{
      id: string;
      email_address: string;
    }>)
      senderByAccount.set(account.id, account.email_address);
  }
  const sentAtByCampaign = new Map<string, string | null>();
  if (campaignRows.length > 0) {
    const { data: messages } = await admin
      .from("email_messages")
      .select("campaign_id, sent_at")
      .in(
        "campaign_id",
        campaignRows.map((row) => row.id),
      )
      .not("sent_at", "is", null);
    for (const message of (messages ?? []) as Array<{
      campaign_id: string;
      sent_at: string;
    }>) {
      const current = sentAtByCampaign.get(message.campaign_id) ?? null;
      if (!current || message.sent_at > current) {
        sentAtByCampaign.set(message.campaign_id, message.sent_at);
      }
    }
  }

  const recipientsByDraft = new Map<
    string,
    Array<{ email: string; company_name: string | null }>
  >();
  for (const recipient of (recipientsResult.data ?? []) as Array<{
    draft_id: string;
    email: string;
    company_name: string | null;
  }>) {
    const list = recipientsByDraft.get(recipient.draft_id) ?? [];
    list.push({ email: recipient.email, company_name: recipient.company_name });
    recipientsByDraft.set(recipient.draft_id, list);
  }

  const campaignByDraft = new Map<string, (typeof campaignRows)[number]>();
  for (const row of campaignRows) {
    if (!campaignByDraft.has(row.draft_id))
      campaignByDraft.set(row.draft_id, row);
  }

  return (drafts as Array<Record<string, unknown>>).map((draft) => {
    const recipients = recipientsByDraft.get(draft.id as string) ?? [];
    const campaignRow = campaignByDraft.get(draft.id as string);
    return {
      id: draft.id as string,
      subject: String(draft.subject ?? ""),
      company:
        (draft.opportunity_company as string | null) ??
        recipients[0]?.company_name ??
        null,
      goal: String(draft.goal ?? ""),
      opportunity_key: (draft.opportunity_key as string | null) ?? null,
      opportunity_title: (draft.opportunity_title as string | null) ?? null,
      created_at: draft.created_at as string,
      updated_at: draft.updated_at as string,
      has_content:
        String(draft.subject ?? "").trim().length > 0 ||
        String(draft.body_text ?? "").trim().length > 0,
      campaign_id: campaignRow?.id ?? null,
      campaign_status: campaignRow?.status ?? null,
      sent_at: campaignRow
        ? (sentAtByCampaign.get(campaignRow.id) ?? null)
        : null,
      total_recipients: campaignRow?.total_recipients ?? null,
      queued_count: campaignRow?.queued_count ?? null,
      sending_count: campaignRow?.sending_count ?? null,
      sent_count: campaignRow?.sent_count ?? null,
      failed_count: campaignRow?.failed_count ?? null,
      cancelled_count: campaignRow?.cancelled_count ?? null,
      sender_email: campaignRow?.email_account_id
        ? (senderByAccount.get(campaignRow.email_account_id) ?? null)
        : null,
      campaign_updated_at: campaignRow?.updated_at ?? null,
    };
  });
}

const RECS_L1_TTL_MS = 3 * 60 * 1000;
const RECS_L1_MAX = 150;
const recommendationsL1Cache = new Map<
  string,
  { expiresAt: number; opportunities: Opportunity[] }
>();

function readCachedRecommendations(
  cacheKey: string,
): Opportunity[] | null {
  if (process.env.VITEST) return null;
  const hit = recommendationsL1Cache.get(cacheKey);
  if (hit && hit.expiresAt > Date.now()) return hit.opportunities;
  if (hit) recommendationsL1Cache.delete(cacheKey);
  return null;
}

function mapRecommendationItems(
  rawResults: Opportunity[],
  savedKeys: Set<string>,
  activeMatcherSets: SentOpportunityMatcherSets | null,
  sentMatcherSets: SentOpportunityMatcherSets | null,
): RecommendationItem[] {
  return rawResults
    .map((opportunity) => ({
      opportunity,
      match: opportunity.match ?? null,
      saved: savedKeys.has(opportunity.id),
      inCenter: activeMatcherSets
        ? isOpportunityAlreadySent(opportunity, activeMatcherSets)
        : false,
      alreadySent: sentMatcherSets
        ? isOpportunityAlreadySent(opportunity, sentMatcherSets)
        : false,
    }))
    .slice(0, 6);
}

async function loadRecommendations(
  candidateProfile: CandidateProfile | null,
  userId: string,
  savedKeys: Set<string>,
  activeMatcherSets: SentOpportunityMatcherSets | null = null,
  sentMatcherSets: SentOpportunityMatcherSets | null = null,
): Promise<DashboardRecommendations> {
  if (!candidateProfile) {
    return { available: false, blockedReason: "no_profile", items: [] };
  }
  const query = buildRecommendationQuery(candidateProfile);
  if (!query) {
    return { available: false, blockedReason: "no_keyword", items: [] };
  }
  try {
    const cacheEnabled = !process.env.VITEST;
    const cacheKey = `${userId}:${query.goal}:${query.keyword}:${query.location}:${query.role}`;
    let rawResults = readCachedRecommendations(cacheKey);

    if (!rawResults) {
      const response = await searchOpportunities(
        query,
        { userId },
        { enrichContact: true, onlyWithEmail: true },
      );
      rawResults = response.results;
      if (cacheEnabled) {
        if (recommendationsL1Cache.size >= RECS_L1_MAX) {
          const oldest = recommendationsL1Cache.keys().next().value;
          if (oldest !== undefined) recommendationsL1Cache.delete(oldest);
        }
        recommendationsL1Cache.set(cacheKey, {
          expiresAt: Date.now() + RECS_L1_TTL_MS,
          opportunities: rawResults,
        });
      }
    }

    const items = mapRecommendationItems(
      rawResults,
      savedKeys,
      activeMatcherSets,
      sentMatcherSets,
    );
    return { available: true, blockedReason: null, items };
  } catch {
    // The source may be unavailable — show an explicit empty state instead
    // of inventing items.
    return { available: false, blockedReason: "search_failed", items: [] };
  }
}

/**
 * Fast single-pass dashboard loader used by `/dashboard` (`page.tsx`).
 *
 * Why it opens 5–10x faster than `getDashboardData`:
 *  1. Runs ONLY the queries actually rendered in `DashboardContent` in ONE
 *     parallel batch (skips dead `activity_logs`, `bewerbung_scans`,
 *     `get_or_create_daily_usage`, `loadRecentApplications`, and removed
 *     `ai_assistant` entitlement checks).
 *  2. Reuses `initialProfile` from `requireActiveUser()` (0 duplicate `profiles`
 *     reads) and `resolveSubscriptionForRequest(userId)` (shared via React.cache
 *     with `DashboardLayout`'s `getPlanGate` → 0 duplicate subscription reads).
 *  3. Never blocks the page on external Bundesagentur / contact-enrichment /
 *     AI Match calls: returns cached recommendations immediately on L1 hit, or
 *     `{ pending: true }` so the page paints in ~300ms while
 *     `/api/dashboard/recommendations` streams the recommended offers.
 *  4. Omits the bulky `ad_raw` text column in `auto_bewerb_companies` and runs
 *     `auto_bewerb_documents` in parallel instead of sequentially.
 */
export async function getDashboardFastData(
  userId: string,
  initialProfile?: Profile | null,
): Promise<DashboardData> {
  const supabase = await createClient();
  const admin = createAdminClient();

  const [
    profileResult,
    emailAccountResult,
    candidateProfileResult,
    savedResult,
    usageSnapshotResult,
    autoBundle,
    subscription,
  ] = await Promise.all([
    initialProfile
      ? Promise.resolve({ data: initialProfile, error: null })
      : supabase.from("profiles").select("*").eq("id", userId).single<Profile>(),
    supabase
      .from("email_accounts")
      .select(
        "id, provider, email, is_active, created_at, updated_at, last_used_at",
      )
      .eq("user_id", userId)
      .eq("is_active", true)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle<SafeEmailAccount>(),
    supabase
      .from("candidate_profiles")
      .select("profile_json, updated_at")
      .eq("user_id", userId)
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    listSavedOpportunities(userId).catch(() => []),
    getUsageSnapshot(userId).catch(() => null),
    loadAutoBewerbSummary(admin, userId, { includeAdRaw: false }).catch(
      () => null,
    ),
    (async () => {
      try {
        const sub = await resolveSubscriptionForRequest(userId);
        return {
          planLabel: displayPlanLabel(sub),
          status: sub.status,
          provider: sub.provider,
          periodStartMs: sub.periodStartMs,
          periodEndMs: sub.periodEndMs,
          lookupFailed: sub.lookupFailed,
        } as DashboardSubscription;
      } catch {
        return null;
      }
    })(),
  ]);

  if (profileResult.error || !profileResult.data) {
    console.error(
      `[dashboard] fast query failed target="profiles" error="${scrub(profileResult.error?.message ?? "missing_profile")}"`,
    );
    throw new Error("Unable to load your profile.");
  }

  let candidateProfile: CandidateProfile | null = null;
  let profileRevision: string | null = null;
  if (!candidateProfileResult.error && candidateProfileResult.data?.profile_json) {
    const parsed = candidateProfileSchema.safeParse(
      candidateProfileResult.data.profile_json,
    );
    if (parsed.success) candidateProfile = parsed.data;
  }
  if (typeof candidateProfileResult.data?.updated_at === "string") {
    profileRevision = candidateProfileResult.data.updated_at;
  }

  if (autoBundle?.autoProfile) {
    const scannerTs = profileRevision ? Date.parse(profileRevision) : 0;
    const autoTs = autoBundle.autoProfile.updatedAt
      ? Date.parse(autoBundle.autoProfile.updatedAt)
      : 0;
    if (
      !candidateProfile ||
      (!Number.isNaN(autoTs) &&
        autoTs > (Number.isNaN(scannerTs) ? 0 : scannerTs))
    ) {
      candidateProfile = autoBundle.autoProfile.profile;
      if (autoBundle.autoProfile.updatedAt) {
        profileRevision = autoBundle.autoProfile.updatedAt;
      }
    }
  }

  const autoBewerb = autoBundle?.summary ?? null;
  const completeness = candidateProfile
    ? evaluateProfileCompleteness(candidateProfile)
    : null;
  const saved = savedResult;
  const savedKeys = new Set(saved.map((row) => row.opportunity_key));
  const matching = buildMatchingSummary(Boolean(candidateProfile), saved);

  const savedPreview: SavedPreviewItem[] = saved.slice(0, 5).map((row) => {
    const staleness = evaluateSnapshotStaleness(row, {
      profileUpdatedAt: profileRevision,
      matcherVersion: MATCHER_VERSION,
    });
    return {
      id: row.id,
      opportunity_key: row.opportunity_key,
      title: row.title,
      company_name: row.company_name,
      location: row.location,
      match_score: row.match_score,
      match_status: row.match_status,
      saved_at: row.saved_at,
      savedAtLabel: formatSnapshotDate(row.saved_at),
      stale: staleness.stale,
      staleReasons: staleness.reasons,
    };
  });

  // Non-blocking recommendations: serve immediately if no profile/keyword or
  // already warm in L1 cache; otherwise mark `pending: true` so the dashboard
  // renders instantly and the client fetches `/api/dashboard/recommendations`.
  let recommendations: DashboardRecommendations;
  if (!candidateProfile) {
    recommendations = {
      available: false,
      blockedReason: "no_profile",
      items: [],
    };
  } else {
    const query = buildRecommendationQuery(candidateProfile);
    if (!query) {
      recommendations = {
        available: false,
        blockedReason: "no_keyword",
        items: [],
      };
    } else {
      const cacheKey = `${userId}:${query.goal}:${query.keyword}:${query.location}:${query.role}`;
      const cached = readCachedRecommendations(cacheKey);
      if (cached) {
        recommendations = {
          available: true,
          blockedReason: null,
          items: mapRecommendationItems(
            cached,
            savedKeys,
            autoBundle?.activeMatcherSets ?? null,
            autoBundle?.sentMatcherSets ?? null,
          ),
        };
      } else {
        recommendations = {
          available: false,
          blockedReason: null,
          pending: true,
          items: [],
        };
      }
    }
  }

  const emailAccount = emailAccountResult.error
    ? null
    : (emailAccountResult.data as SafeEmailAccount | null);

  const nextAction = resolveNextAction({
    hasProfile: Boolean(candidateProfile),
    completeness,
    savedTotal: saved.length,
    hasApplication: Boolean(autoBewerb && autoBewerb.activeCompanies > 0),
    hasEmailAccount: Boolean(emailAccount),
  });

  const todayDate =
    usageSnapshotResult?.date ?? new Date().toISOString().slice(0, 10);

  return {
    profile: profileResult.data,
    usage: {
      emails_sent: usageSnapshotResult?.emails_sent ?? 0,
      ai_requests: 0,
      date: todayDate,
    },
    usageSnapshot: usageSnapshotResult,
    aiLimit: 0,
    aiEntitlement: {
      allowed: false,
      reason: "feature_disabled",
      planId: "free",
      featureId: "ai_assistant",
      limit: 0,
      used: 0,
      remaining: 0,
      resetsAt: null,
      subscriptionExpiresAt: null,
    },
    subscription,
    activities: [],
    emailAccount,
    hasCompletedScan: Boolean(candidateProfileResult.data?.profile_json),
    matching,
    candidateProfile,
    completeness,
    nextAction,
    savedPreview,
    recentApplications: [],
    recommendations,
    autoBewerb,
  };
}

/**
 * Dedicated server helper for `GET /api/dashboard/recommendations`.
 * Loads the user's latest profile + saved/active/sent matchers in parallel and
 * resolves direct-email recommended opportunities (with 3-minute L1 caching).
 */
export async function getDashboardRecommendationsForUser(
  userId: string,
): Promise<DashboardRecommendations> {
  const supabase = await createClient();
  const admin = createAdminClient();

  const [candidateProfileResult, savedResult, autoBundle] = await Promise.all([
    supabase
      .from("candidate_profiles")
      .select("profile_json, updated_at")
      .eq("user_id", userId)
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    listSavedOpportunities(userId).catch(() => []),
    loadAutoBewerbSummary(admin, userId, { includeAdRaw: true }).catch(
      () => null,
    ),
  ]);

  let candidateProfile: CandidateProfile | null = null;
  let profileRevision: string | null = null;
  if (candidateProfileResult.data?.profile_json) {
    const parsed = candidateProfileSchema.safeParse(
      candidateProfileResult.data.profile_json,
    );
    if (parsed.success) candidateProfile = parsed.data;
  }
  if (typeof candidateProfileResult.data?.updated_at === "string") {
    profileRevision = candidateProfileResult.data.updated_at;
  }

  if (autoBundle?.autoProfile) {
    const scannerTs = profileRevision ? Date.parse(profileRevision) : 0;
    const autoTs = autoBundle.autoProfile.updatedAt
      ? Date.parse(autoBundle.autoProfile.updatedAt)
      : 0;
    if (
      !candidateProfile ||
      (!Number.isNaN(autoTs) &&
        autoTs > (Number.isNaN(scannerTs) ? 0 : scannerTs))
    ) {
      candidateProfile = autoBundle.autoProfile.profile;
    }
  }

  const savedKeys = new Set(savedResult.map((row) => row.opportunity_key));
  return loadRecommendations(
    candidateProfile,
    userId,
    savedKeys,
    autoBundle?.activeMatcherSets ?? null,
    autoBundle?.sentMatcherSets ?? null,
  );
}

export function getProfileCompletion(profile: Profile) {
  const fields = [profile.full_name, profile.email, profile.selected_goal];
  return Math.round((fields.filter(Boolean).length / fields.length) * 100);
}

interface DashboardAutoBewerbBundle {
  summary: DashboardAutoBewerbSummary;
  autoProfile: {
    profile: CandidateProfile;
    updatedAt: string | null;
  } | null;
  activeMatcherSets: SentOpportunityMatcherSets;
  sentMatcherSets: SentOpportunityMatcherSets;
}

/**
 * Lightweight, fail-soft summary of the user's live Application Center
 * (`/auto-bewerb`) state, plus active/sent company matchers and the latest
 * manual Step-1 profile. Runs all 4 user-scoped reads in ONE parallel round-trip.
 */
async function loadAutoBewerbBundle(
  admin: ReturnType<typeof createAdminClient>,
  userId: string,
): Promise<DashboardAutoBewerbBundle | null> {
  return loadAutoBewerbSummary(admin, userId, { includeAdRaw: false });
}

async function loadAutoBewerbSummary(
  admin: ReturnType<typeof createAdminClient>,
  userId: string,
  options: { includeAdRaw?: boolean } = {},
): Promise<DashboardAutoBewerbBundle | null> {
  try {
    const companiesQuery = options.includeAdRaw
      ? admin
          .from("auto_bewerb_companies")
          .select("id, status, company, recipient_email, ad_raw, ad_extracted, sent_at")
          .eq("user_id", userId)
      : admin
          .from("auto_bewerb_companies")
          .select("id, status, company, recipient_email, ad_extracted, sent_at")
          .eq("user_id", userId);

    const [profileRes, companiesRes, sentAttemptsRes, docsRes] =
      await Promise.all([
        admin
          .from("auto_bewerb_profiles")
          .select("id, extracted, updated_at")
          .eq("user_id", userId)
          .limit(1)
          .maybeSingle(),
        companiesQuery,
        admin
          .from("auto_bewerb_send_attempts")
          .select("id", { count: "exact", head: true })
          .eq("user_id", userId)
          .eq("status", "sent"),
        admin
          .from("auto_bewerb_documents")
          .select("company_id, doc_type")
          .eq("user_id", userId),
      ]);

    if (profileRes.error || companiesRes.error || sentAttemptsRes.error) {
      return null;
    }

    const profileRow = profileRes.data as {
      id?: string;
      extracted?: unknown;
      updated_at?: string | null;
    } | null;
    let autoProfile: DashboardAutoBewerbBundle["autoProfile"] = null;
    if (profileRow?.extracted) {
      const parsed = candidateProfileSchema.safeParse(profileRow.extracted);
      if (parsed.success) {
        autoProfile = {
          profile: parsed.data,
          updatedAt:
            typeof profileRow.updated_at === "string"
              ? profileRow.updated_at
              : null,
        };
      }
    }

    const reservedSet = new Set<string>(AUTO_BEWERB_RESERVED_STATUSES);
    const allCompanies = Array.isArray(companiesRes.data)
      ? (companiesRes.data as unknown as Array<
          CompletedSentCompanyInput & { status?: string | null }
        >)
      : [];

    const activeIds: string[] = [];
    const activeRows: Omit<CompletedSentCompanyInput, "sent_at">[] = [];
    const sentRows: CompletedSentCompanyInput[] = [];
    let scheduledCount = 0;

    for (const row of allCompanies) {
      const status = typeof row.status === "string" ? row.status : "";
      if (reservedSet.has(status) && typeof row.id === "string") {
        activeIds.push(row.id);
        activeRows.push(row);
        if (status === "scheduled" || status === "sending") {
          scheduledCount += 1;
        }
      } else if (status === "sent") {
        sentRows.push(row);
      }
    }

    let readyCvs = 0;
    let readyLetters = 0;
    const allDocs: AutoBewerbDocTypeRow[] =
      !docsRes.error && Array.isArray(docsRes.data)
        ? (docsRes.data as AutoBewerbDocTypeRow[])
        : [];

    if (activeIds.length > 0 && allDocs.length > 0) {
      const activeIdSet = new Set(activeIds);
      const cvCompanies = new Set<string>();
      const letterCompanies = new Set<string>();
      for (const doc of allDocs) {
        if (typeof doc.company_id !== "string") continue;
        if (!activeIdSet.has(doc.company_id)) continue;
        if (doc.doc_type === "cv") cvCompanies.add(doc.company_id);
        if (doc.doc_type === "cover_letter")
          letterCompanies.add(doc.company_id);
      }
      readyCvs = cvCompanies.size;
      readyLetters = letterCompanies.size;
    }

    const activeCompanies = activeIds.length;
    const sentTotal = Math.max(sentAttemptsRes.count ?? 0, sentRows.length);

    return {
      summary: {
        hasProfile: Boolean(profileRow),
        activeCompanies,
        companyLimit: AUTO_BEWERB_COMPANY_LIMIT,
        remainingSlots: Math.max(0, AUTO_BEWERB_COMPANY_LIMIT - activeCompanies),
        readyCvs,
        readyLetters,
        scheduledCount,
        sentTotal,
      },
      autoProfile,
      activeMatcherSets: toSentOpportunityMatcherSets(
        buildActiveCompanyMatchers(activeRows),
      ),
      sentMatcherSets: toSentOpportunityMatcherSets(
        buildSentOpportunityMatchers(
          sentRows.filter((r) => Boolean(r.sent_at)),
          allDocs,
        ),
      ),
    };
  } catch {
    return null;
  }
}
