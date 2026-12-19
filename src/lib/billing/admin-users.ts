import "server-only";

import { sanitizePostgrestOrTerm } from "@/lib/security/postgrest";
import { createAdminClient } from "@/lib/supabase/admin";

export type AdminBanType = "none" | "temporary" | "permanent";

export interface AdminUserListRow {
  id: string;
  email: string;
  full_name: string;
  selected_goal: string | null;
  account_status: string;
  created_at: string;
  is_admin: boolean;
  subscription: {
    plan: string;
    status: string;
    /** 'manual' = administrator entitlement grant (never a customer
     *  payment); 'mock' = verified mock-checkout completion. */
    provider: string | null;
    current_period_start: string | null;
    current_period_end: string | null;
    canceled_at: string | null;
    /** One-trial stamp: set once the account's 72 h trial was activated. */
    trial_activated_at: string | null;
  } | null;
  usage_today: { emails_sent: number; ai_requests: number };
  /** Total emails sent via Auto-Bewerb (at least today's count). */
  emails_sent_total: number;
  /** Number of active (non-archived) applications in Auto-Bewerb. */
  active_companies: number;
  /** Active connected email provider ("gmail" | "outlook"), never tokens. */
  email_provider: string | null;
  /** True when the user had recorded activity or sign-in within 15 minutes. */
  is_online: boolean;
  /** Latest known activity or sign-in ISO timestamp (null if never recorded). */
  last_active_at: string | null;
  /** Effective ban state combining profiles.account_status and auth banned_until. */
  ban_type: AdminBanType;
  /** Expiry ISO timestamp for temporary bans; null when unbanned or permanent. */
  banned_until: string | null;
  /** True when the account currently holds an unexpired active subscription. */
  has_active_plan: boolean;
}

const ONLINE_WINDOW_MS = 15 * 60 * 1000;
const PERMANENT_BAN_THRESHOLD_MS = 365 * 24 * 60 * 60 * 1000;

async function safeRows<T>(
  query: PromiseLike<{ data: unknown; error?: unknown }>,
): Promise<T[]> {
  try {
    const res = await query;
    return Array.isArray(res?.data) ? (res.data as T[]) : [];
  } catch {
    return [];
  }
}

function maxIso(current: string | null, candidate: string | null | undefined): string | null {
  if (!candidate) return current;
  const candidateMs = Date.parse(candidate);
  if (Number.isNaN(candidateMs)) return current;
  if (!current) return candidate;
  const currentMs = Date.parse(current);
  return Number.isNaN(currentMs) || candidateMs > currentMs ? candidate : current;
}

/** Server-side admin user list (bounded to 50 rows, optional email/name
 *  filter). Reads are service-role in a single parallel batch — zero
 *  per-row RPC loops and zero extra load on regular user pages. Never
 *  exposes raw storage or tokens. */
export async function listAdminUsers(
  emailFilter?: string,
): Promise<AdminUserListRow[]> {
  const admin = createAdminClient();
  let query = admin
    .from("profiles")
    .select("id, email, full_name, selected_goal, account_status, created_at")
    .order("created_at", { ascending: false })
    .limit(50);

  const trimmedFilter = emailFilter?.trim() ?? "";
  if (trimmedFilter.length >= 2) {
    // Strip PostgREST delimiters and escape LIKE wildcards so search input can never alter filter syntax.
    const safeTerm = sanitizePostgrestOrTerm(trimmedFilter);
    if (safeTerm.length >= 2) {
      query = query.or(
        `email.ilike.%${safeTerm}%,full_name.ilike.%${safeTerm}%`,
      );
    }
  }

  const { data: profiles, error } = await query;
  if (error || !profiles || profiles.length === 0) return [];

  const ids = profiles.map((profile) => profile.id as string);
  const nowMs = Date.now();
  const todayUtc = new Date(nowMs).toISOString().slice(0, 10);
  const todayStartMs = Date.parse(`${todayUtc}T00:00:00.000Z`);

  type SubRow = {
    user_id: string;
    plan: string;
    status: string;
    provider: string | null;
    current_period_start: string | null;
    current_period_end: string | null;
    canceled_at: string | null;
    trial_activated_at: string | null;
  };
  type UsageRow = {
    user_id: string;
    emails_sent: number | null;
    ai_requests: number | null;
    updated_at?: string | null;
  };
  type SendAttemptRow = {
    user_id: string;
    sent_at: string | null;
  };
  type EmailAccountRow = {
    user_id: string;
    provider: string;
    is_active: boolean;
    last_used_at: string | null;
  };
  type CompanyRow = {
    user_id: string;
    status: string;
    updated_at: string | null;
  };
  type ActivityRow = {
    user_id: string;
    created_at: string;
  };
  type AuthUserMeta = {
    id: string;
    last_sign_in_at?: string | null;
    banned_until?: string | null;
  };

  const authUsersPromise: Promise<AuthUserMeta[]> =
    admin.auth?.admin?.listUsers
      ? admin.auth.admin
          .listUsers({ page: 1, perPage: 200 })
          .then((res) => (res.data?.users as AuthUserMeta[] | undefined) ?? [])
          .catch(() => [])
      : Promise.resolve([]);

  const [
    subRows,
    adminRows,
    usageRows,
    sentAttemptRows,
    emailAccountRows,
    companyRows,
    activityRows,
    authUsers,
  ] = await Promise.all([
    safeRows<SubRow>(
      admin
        .from("subscriptions")
        .select(
          "user_id, plan, status, provider, current_period_start, current_period_end, canceled_at, trial_activated_at",
        )
        .in("user_id", ids),
    ),
    safeRows<{ user_id: string }>(
      admin.from("admins").select("user_id").in("user_id", ids),
    ),
    safeRows<UsageRow>(
      admin
        .from("daily_usage")
        .select("user_id, emails_sent, ai_requests, updated_at")
        .eq("date", todayUtc)
        .in("user_id", ids),
    ),
    safeRows<SendAttemptRow>(
      admin
        .from("auto_bewerb_send_attempts")
        .select("user_id, sent_at")
        .eq("status", "sent")
        .in("user_id", ids),
    ),
    safeRows<EmailAccountRow>(
      admin
        .from("email_accounts")
        .select("user_id, provider, is_active, last_used_at")
        .eq("is_active", true)
        .in("user_id", ids),
    ),
    safeRows<CompanyRow>(
      admin
        .from("auto_bewerb_companies")
        .select("user_id, status, updated_at")
        .in("user_id", ids),
    ),
    safeRows<ActivityRow>(
      admin
        .from("activity_logs")
        .select("user_id, created_at")
        .in("user_id", ids)
        .order("created_at", { ascending: false })
        .limit(250),
    ),
    authUsersPromise,
  ]);

  const subById = new Map(subRows.map((row) => [row.user_id, row]));
  const adminSet = new Set(adminRows.map((row) => row.user_id));
  const authById = new Map(authUsers.map((u) => [u.id, u]));

  const lastActiveById = new Map<string, string | null>();
  const recordActivity = (userId: string, iso: string | null | undefined) => {
    const next = maxIso(lastActiveById.get(userId) ?? null, iso);
    if (next) lastActiveById.set(userId, next);
  };

  for (const u of authUsers) {
    recordActivity(u.id, u.last_sign_in_at);
  }

  const dailyUsageById = new Map<string, { emails_sent: number; ai_requests: number }>();
  for (const row of usageRows) {
    dailyUsageById.set(row.user_id, {
      emails_sent: row.emails_sent ?? 0,
      ai_requests: row.ai_requests ?? 0,
    });
    recordActivity(row.user_id, row.updated_at);
  }

  const autoBewerbTodayById = new Map<string, number>();
  const autoBewerbTotalById = new Map<string, number>();
  for (const row of sentAttemptRows) {
    autoBewerbTotalById.set(
      row.user_id,
      (autoBewerbTotalById.get(row.user_id) ?? 0) + 1,
    );
    if (row.sent_at) {
      recordActivity(row.user_id, row.sent_at);
      const sentMs = Date.parse(row.sent_at);
      if (!Number.isNaN(sentMs) && sentMs >= todayStartMs) {
        autoBewerbTodayById.set(
          row.user_id,
          (autoBewerbTodayById.get(row.user_id) ?? 0) + 1,
        );
      }
    }
  }

  const emailProviderById = new Map<string, string>();
  for (const row of emailAccountRows) {
    if (row.is_active && !emailProviderById.has(row.user_id)) {
      emailProviderById.set(row.user_id, row.provider);
    }
    recordActivity(row.user_id, row.last_used_at);
  }

  const activeCompaniesById = new Map<string, number>();
  for (const row of companyRows) {
    if (row.status !== "sent" && row.status !== "cancelled") {
      activeCompaniesById.set(
        row.user_id,
        (activeCompaniesById.get(row.user_id) ?? 0) + 1,
      );
    }
    recordActivity(row.user_id, row.updated_at);
  }

  for (const row of activityRows) {
    recordActivity(row.user_id, row.created_at);
  }

  return profiles.map((profile) => {
    const id = profile.id as string;
    const sub = subById.get(id) ?? null;
    const accountStatus = profile.account_status as string;
    const authMeta = authById.get(id);

    const legacyUsage = dailyUsageById.get(id) ?? {
      emails_sent: 0,
      ai_requests: 0,
    };
    const autoBewerbToday = autoBewerbTodayById.get(id) ?? 0;
    const emailsSentToday = legacyUsage.emails_sent + autoBewerbToday;
    const emailsSentTotal = Math.max(
      emailsSentToday,
      autoBewerbTotalById.get(id) ?? 0,
    );

    const authBannedIso = authMeta?.banned_until ?? null;
    const authBannedMs = authBannedIso ? Date.parse(authBannedIso) : null;
    const validAuthBannedMs =
      authBannedMs !== null && !Number.isNaN(authBannedMs)
        ? authBannedMs
        : null;

    let banType: AdminBanType = "none";
    let bannedUntil: string | null = null;
    if (validAuthBannedMs !== null && validAuthBannedMs > nowMs) {
      if (validAuthBannedMs - nowMs > PERMANENT_BAN_THRESHOLD_MS) {
        banType = "permanent";
      } else {
        banType = "temporary";
        bannedUntil = authBannedIso;
      }
    } else if (accountStatus === "suspended") {
      if (validAuthBannedMs !== null && validAuthBannedMs <= nowMs) {
        // Temporary ban has already expired in Supabase Auth.
        banType = "none";
      } else {
        banType = "permanent";
      }
    }

    const lastActiveAt = lastActiveById.get(id) ?? null;
    const lastActiveMs = lastActiveAt ? Date.parse(lastActiveAt) : null;
    const isOnline =
      banType === "none" &&
      lastActiveMs !== null &&
      !Number.isNaN(lastActiveMs) &&
      nowMs - lastActiveMs <= ONLINE_WINDOW_MS;

    const subEndMs = sub?.current_period_end
      ? Date.parse(sub.current_period_end)
      : null;
    const hasActivePlan = Boolean(
      sub &&
        sub.plan !== "free" &&
        sub.status === "active" &&
        (subEndMs === null || Number.isNaN(subEndMs) || subEndMs > nowMs),
    );

    return {
      id,
      email: profile.email as string,
      full_name: profile.full_name as string,
      selected_goal: (profile.selected_goal as string | null) ?? null,
      account_status: banType === "none" && accountStatus === "suspended" ? "active" : accountStatus,
      created_at: profile.created_at as string,
      is_admin: adminSet.has(id),
      subscription: sub
        ? {
            plan: sub.plan,
            status: sub.status,
            provider: sub.provider,
            current_period_start: sub.current_period_start,
            current_period_end: sub.current_period_end,
            canceled_at: sub.canceled_at,
            trial_activated_at: sub.trial_activated_at,
          }
        : null,
      usage_today: {
        emails_sent: emailsSentToday,
        ai_requests: legacyUsage.ai_requests,
      },
      emails_sent_total: emailsSentTotal,
      active_companies: activeCompaniesById.get(id) ?? 0,
      email_provider: emailProviderById.get(id) ?? null,
      is_online: isOnline,
      last_active_at: lastActiveAt,
      ban_type: banType,
      banned_until: bannedUntil,
      has_active_plan: hasActivePlan,
    };
  });
}
