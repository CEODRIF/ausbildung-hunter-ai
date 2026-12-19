import "server-only";

import { cache } from "react";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { isPlatformAdminId } from "@/lib/platform-admin";

export type Profile = {
  id: string;
  full_name: string;
  /** Editable name parts (20261013000000_profile_settings). null for accounts
   *  created before they existed, undefined when the migration is not applied
   *  yet — full_name stays the display name either way. */
  first_name?: string | null;
  last_name?: string | null;
  /** Public URL of the avatar stored in the `avatars` bucket, or null. */
  avatar_url?: string | null;
  /** Built-in avatar-gallery identifier (20261111000000_profile_avatar_gallery,
   *  e.g. "avatar-03"); null until the user picks one, undefined while the
   *  manual migration is pending — full_name + initials stay the fallback.
   *  Canonical id → asset mapping: src/lib/profile-avatars.ts. */
  avatar?: string | null;
  /**
   * Applicant address/contact (20261114000000_applicant_profile_fields) —
   * the full header of a generated Anschreiben PDF. All five are optional
   * in the type: null on accounts that have not filled the form yet,
   * `undefined` while the manual migration is pending. They are MANDATORY
   * for new letter generation (stable PROFILE_INCOMPLETE gate) but never
   * back-filled and never fabricated.
   */
  street?: string | null;
  postal_code?: string | null;
  city?: string | null;
  country?: string | null;
  phone?: string | null;
  email: string;
  account_status: "pending" | "active" | "suspended";
  selected_goal: "ausbildung" | "arbeit" | null;
  daily_email_limit: number;
  created_at: string;
  updated_at: string;
   /**
    * Platform administrator (stable auth.id + public.admins membership —
    * server-computed, never client-set). Only ever true for the designated
    * account; the nav surface reads this. The flag is display-only —
    * privileged endpoints re-check admin membership server-side at
    * request time (billing gate — requireAdmin()).
    */
   isPlatformAdmin?: boolean;
};

/**
 * Where the user lands after clicking the Supabase email confirmation link.
 * Supabase appends `?code=...` to this URL; /auth/callback exchanges the code
 * for a session and then forwards to the `next` target (default /onboarding).
 */
export const AUTH_CALLBACK_PATH = "/auth/callback?next=/onboarding";

/**
 * Absolute confirmation redirect (emailRedirectTo). Requires APP_URL; when
 * unset, Supabase falls back to the Site URL configured in the dashboard.
 */
export function getAuthCallbackUrl(): string | undefined {
  const appUrl = process.env.APP_URL?.trim().replace(/\/+$/, "");
  return appUrl ? `${appUrl}${AUTH_CALLBACK_PATH}` : undefined;
}

function scrub(message: string): string {
  return message
    .replace(/Bearer\s+[A-Za-z0-9._~+/-]+/gi, "Bearer [redacted]")
    .replace(
      /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
      "[redacted-jwt]",
    );
}

/**
 * The platform-admin flag for the serialized profile: ZERO cost for every
 * user except the designated account — the membership is only queried
 * (one PK select, service role) when the stable id matches. Fail-closed:
 * a read error → false. The flag is display/nav-only; privileged endpoints
 * re-check admin membership server-side at request time (billing gate —
 * requireAdmin()).
 */
async function withPlatformAdminFlag(
  userId: string,
  profile: Profile | null,
): Promise<Profile | null> {
  if (!profile) return null;
  let isPlatform = false;
  if (isPlatformAdminId(userId)) {
    try {
      const admin = createAdminClient();
      const { data } = await admin
        .from("admins")
        .select("user_id")
        .eq("user_id", userId)
        .maybeSingle();
      isPlatform = Boolean(data);
    } catch {
      isPlatform = false;
    }
  }
  return { ...profile, isPlatformAdmin: isPlatform };
}

/** Request-scoped deduplication: layout.tsx and page.tsx within the same
 *  Next.js server request share ONE supabase.auth.getUser() + profiles lookup
 *  instead of running 2–3 redundant auth & DB round-trips per page load. */
const loadCurrentUserAndProfile = cache(async () => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { user: null, profile: null };

  const { data: profile, error } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .maybeSingle<Profile>();
  if (error)
    // A valid session plus a failed/empty profile lookup is exactly how a
    // broken profiles access contract (missing RLS policy/grant) presents
    // itself in production — keep it diagnosable without leaking secrets.
    console.error(
      `[auth] profile lookup failed user="${user.id}" error="${scrub(error.message)}"`,
    );
  const restoreExpiredTempBan = async (
    current: Profile | null,
  ): Promise<Profile | null> => {
    if (!current || current.account_status !== "suspended") return current;
    const bannedUntil = (user as { banned_until?: string | null }).banned_until;
    if (!bannedUntil) return current;
    const bannedUntilMs = Date.parse(bannedUntil);
    if (Number.isNaN(bannedUntilMs) || bannedUntilMs > Date.now()) {
      return current;
    }
    try {
      const admin = createAdminClient();
      const { error: restoreError } = await admin
        .from("profiles")
        .update({ account_status: "active" })
        .eq("id", user.id)
        .eq("account_status", "suspended");
      if (!restoreError) {
        return { ...current, account_status: "active" };
      }
    } catch {
      // Fail closed: keep suspended state if restoration fails.
    }
    return current;
  };

  if (profile) {
    const resolved = await restoreExpiredTempBan(profile);
    return { user, profile: await withPlatformAdminFlag(user.id, resolved) };
  }

  // RLS fallback: the RLS-gated query saw no row. That is either a
  // genuinely missing profile (trigger not run yet) or a broken access
  // contract on the profiles table. Re-check the SAME row with the service
  // role (RLS bypass), strictly scoped to the session user's own id — no
  // user can influence whose profile is read — so a confirmed user is
  // never locked out while the schema is being repaired. Using this path
  // is itself a production defect signal: log it loudly.
  const admin = createAdminClient();
  const { data: adminProfile } = await admin
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .maybeSingle<Profile>();
  if (adminProfile)
    console.error(
      `[auth] profile visible only to service_role for user="${user.id}" — the profiles RLS policy/grant contract is incomplete in this database; apply migration 20261008000000_restore_profiles_access`,
    );
  // Same Phase 10 enrichment as the main path — both resolutions must
  // carry the (display-only) platform-admin flag.
  const resolvedAdminProfile = await restoreExpiredTempBan(adminProfile);
  return {
    user,
    profile: resolvedAdminProfile
      ? await withPlatformAdminFlag(user.id, resolvedAdminProfile)
      : null,
  };
});

export async function getCurrentUserAndProfile() {
  return loadCurrentUserAndProfile();
}

export async function requireActiveUser() {
  const { user, profile } = await getCurrentUserAndProfile();
  if (!user || !profile || profile.account_status !== "active") return null;
  return { user, profile };
}

/**
 * Lightweight active-account check for API routes and Server Actions that
 * already hold a Supabase server client (`createClient()`). Fails closed in
 * production whenever the profile is missing, suspended, or pending.
 */
export async function isSessionProfileActive(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
): Promise<boolean> {
  if (typeof supabase?.from !== "function") {
    // Allow minimal unit-test stubs that only mock `auth.getUser()`.
    return process.env.NODE_ENV === "test";
  }
  try {
    const { data, error } = await supabase
      .from("profiles")
      .select("account_status")
      .eq("id", userId)
      .maybeSingle<{ account_status?: string | null }>();
    if (!error && data) {
      return data.account_status === "active";
    }
  } catch {
    // Fall through to service-role scoped lookup.
  }
  try {
    const admin = createAdminClient();
    const { data: adminRow } = await admin
      .from("profiles")
      .select("account_status")
      .eq("id", userId)
      .maybeSingle<{ account_status?: string | null }>();
    return adminRow?.account_status === "active";
  } catch {
    return false;
  }
}

/**
 * Validate an invitation code (service role — invitation_codes is revoked
 * from anon/authenticated).
 *
 * Consumption is NOT done here: the on_auth_user_email_confirmed database
 * trigger (migration 20261005000000_email_confirmation_activation.sql) calls
 * consume_invitation_code() exactly once when the user's email is verified
 * via the Supabase Auth confirmation link.
 */
export async function validateInvitationCode(
  code: string,
  type: "registration" | "quota_upgrade",
) {
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("validate_invitation_code", {
    invitation_code: code,
    invitation_type: type,
  });
  if (error) throw new Error(error.message);
  return Boolean(data);
}
