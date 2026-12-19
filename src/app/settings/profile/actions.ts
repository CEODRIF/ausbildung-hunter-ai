"use server";

import { isSessionProfileActive } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { createRecoveryEmailClient } from "@/lib/supabase/recovery";
import {
  hasApplicantProfileColumns,
  hasProfileAvatarColumn,
  hasProfileAvatarUrlColumn,
} from "@/lib/contact-name-support";
import {
  AVATAR_UPLOAD_MAX_BYTES,
  detectAvatarImageType,
  isProfileAvatarId,
  validateDisplayName,
} from "@/lib/profile-avatars";
import { validateApplicantProfile } from "@/lib/bewerbung-automation";
import {
  getPasswordResetCallbackUrl,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
} from "@/lib/auth-recovery";
import { checkRateLimit } from "@/lib/rate-limit";

/**
 * Result of a profile-identity update. `error` values are STABLE CODES
 * (not messages): the client maps them to translated UI copy, and the
 * server never leaks Supabase/Postgres error text to the browser.
 */
export type ProfileIdentityResult =
  | { ok: true }
  | {
      ok: false;
      error: "invalid_name" | "invalid_avatar" | "unauthorized" | "failed";
    };

/**
 * Updates the CURRENT session user's own display name and avatar.
 *
 * Security model (mirrors the repo's server-action patterns):
 *
 *  - The acting user comes EXCLUSIVELY from the Supabase session
 *    (`auth.getUser()`). The form data carries NO user id and the update
 *    is constrained with `.eq("id", user.id)` — a client cannot address
 *    any other profile, ever.
 *  - The write goes through the service-role admin client, which is
 *    REQUIRED: the `protect_profile_system_fields` trigger locks
 *    `full_name` for the `authenticated` role. Service role is the
 *    established exception (same pattern as onboarding / candidate
 *    corrections); it is scoped to the single session-user row and
 *    touches only `full_name` + `avatar`.
 *  - `avatar` is allowlist-validated (`isProfileAvatarId`) — only the 10
 *    canonical gallery identifiers can be stored; arbitrary URLs, file
 *    names or markup are rejected. The database CHECK constraint
 *    (migration 20261111000000) enforces the same allowlist as a second
 *    line of defence.
 *  - Email, account status, daily limit, goal and every other column are
 *    never part of the patch — no side effects on auth/subscription.
 *  - Deploy-before-migration safety: while the `avatar` column is not
 *    (yet) in the database, an avatar value is DROPPED (name still
 *    saved) instead of failing the whole request; the UI hides the
 *    picker in that window via hasProfileAvatarColumn().
 *
 * Form fields: `fullName` (string, required) and `avatar` ("" = keep
 * current value, otherwise one of the 10 allowlisted identifiers).
 */
export async function updateProfileIdentity(
  formData: FormData,
): Promise<ProfileIdentityResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !(await isSessionProfileActive(supabase, user.id))) {
    return { ok: false, error: "unauthorized" };
  }

  // ---- display name (always available: full_name has existed forever)
  const name = validateDisplayName(formData.get("fullName"));
  if (!name.ok) return { ok: false, error: "invalid_name" };

  // ---- avatar (closed allowlist; empty string = "keep current")
  const rawAvatar = typeof formData.get("avatar") === "string"
    ? formData.get("avatar")
    : "";
  if (rawAvatar !== "" && !isProfileAvatarId(rawAvatar)) {
    return { ok: false, error: "invalid_avatar" };
  }

  const avatarSupported = await hasProfileAvatarColumn();
  const patch: Record<string, unknown> = { full_name: name.value };
  if (rawAvatar !== "") {
    if (!avatarSupported) {
      // Column missing (migration pending): keep the request alive for the
      // name, drop the avatar — the picker is not rendered in this window.
      return (await writeIdentity(user.id, patch))
        ? { ok: true }
        : { ok: false, error: "failed" };
    }
    patch.avatar = rawAvatar;
  }

  return await writeIdentity(user.id, patch)
    ? { ok: true }
    : { ok: false, error: "failed" };
}

/**
 * Result of an applicant-profile update. STABLE CODES, never server text:
 *
 *   - `invalid_profile`  — one or more of the seven fields missing/whitespace
 *                          or malformed (email syntax / phone shape / length);
 *   - `columns_pending`  — code deployed before the 20261114000000 migration
 *                          (the UI hides the form in this window);
 *   - `unauthorized` / `failed` — session / write problems.
 */
export type ApplicantProfileResult =
  | { ok: true }
  | { ok: false; error: "invalid_profile" | "columns_pending" | "unauthorized" | "failed" };

/**
 * Saves the seven mandatory applicant fields (the full header of a
 * generated Anschreiben PDF) for the CURRENT session user.
 *
 * Security model (identical to updateProfileIdentity):
 *  - the acting user comes EXCLUSIVELY from `auth.getUser()`; the update is
 *    constrained with `.eq("id", user.id)` via the service-role client —
 *    a client can never address another profile;
 *  - ALL seven fields are validated server-side (validateApplicantProfile —
 *    the same pure rules the UI uses); a save with any missing/whitespace
 *    value is REJECTED wholesale: the profile is all-or-nothing, so an
 *    existing complete profile can never be degraded by a partial write,
 *    and no value is ever overwritten with "" or a fabricated default;
 *  - values are normalized (whitespace collapsed, trimmed) before the
 *    length/syntax checks;
 *  - while the migration is pending the action reports `columns_pending`
 *    instead of writing half a row (the page hides the form then);
 *  - full_name + email are part of the same atomic write — they come from
 *    the same form the user just saw, so nothing is silently changed
 *    behind the scenes (they were already editable/visible on this page).
 */
export async function updateApplicantProfile(
  formData: FormData,
): Promise<ApplicantProfileResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !(await isSessionProfileActive(supabase, user.id))) {
    return { ok: false, error: "unauthorized" };
  }

  const supported = await hasApplicantProfileColumns();
  if (!supported) return { ok: false, error: "columns_pending" };

  const check = validateApplicantProfile({
    fullName: formData.get("fullName"),
    street: formData.get("street"),
    postalCode: formData.get("postalCode"),
    city: formData.get("city"),
    country: formData.get("country"),
    email: formData.get("email"),
    phone: formData.get("phone"),
  });
  if (!check.ok) return { ok: false, error: "invalid_profile" };

  const { value } = check;
  const ok = await writeIdentity(user.id, {
    full_name: value.fullName,
    email: value.email,
    street: value.street,
    postal_code: value.postalCode,
    city: value.city,
    country: value.country,
    phone: value.phone,
  });
  return ok ? { ok: true } : { ok: false, error: "failed" };
}

/**
 * Result of an avatar update. STABLE CODES, never server text:
 *
 *   - `invalid_file`      — no file / unreadable file in the upload;
 *   - `unsupported_type`  — the CONTENT is not a jpeg/png/webp image
 *                           (magic bytes, not the browser's mime hint);
 *   - `file_too_large`    — above the app ceiling (bucket: 2,097,152 B);
 *   - `invalid_avatar`    — a gallery identifier outside the 10-id allowlist;
 *   - `columns_pending`   — the needed profiles column is not migrated yet;
 *   - `unauthorized` / `failed` — session / write problems.
 */
export type ProfileAvatarResult =
  | { ok: true }
  | {
      ok: false;
      error:
        | "invalid_file"
        | "unsupported_type"
        | "file_too_large"
        | "invalid_avatar"
        | "columns_pending"
        | "unauthorized"
        | "failed";
    };

/** Public bucket created by migration 20261013000000 (Phase 19). */
const AVATAR_BUCKET = "avatars";

/**
 * Updates the CURRENT session user's avatar photo / gallery avatar.
 *
 * Security model (identical to updateProfileIdentity):
 *  - the acting user comes EXCLUSIVELY from `auth.getUser()`; the write is
 *    constrained with `.eq("id", user.id)` via the service-role client;
 *  - the storage path is BUILT FROM the session user id — no client input
 *    ever reaches the object key, so no path traversal and no cross-user
 *    overwrites (`avatars/{userId}/avatar.{ext}`);
 *  - uploads are validated by MAGIC BYTES (jpeg/png/webp) and a size
 *    ceiling below the bucket's own 2 MiB limit — the browser's mime hint
 *    is never trusted;
 *  - the upload UPSERTS the single object path, so replacing a photo leaves
 *    no orphan objects behind;
 *  - exactly ONE avatar source is stored at a time: a photo upload clears
 *    the gallery identifier and a gallery pick clears the photo URL, so
 *    resolveUserAvatar's priority order can never hide a newer choice;
 *  - deploy-before-migration safety: each column is written only when its
 *    probe says it exists (hasProfileAvatarUrlColumn / hasProfileAvatarColumn);
 *    a missing column reports `columns_pending` instead of a failed write.
 *
 * Form fields: `mode` ("upload" | "gallery" | "remove"), `file` (upload)
 * or `avatar` (gallery: one of the 10 allowlisted identifiers).
 */
export async function updateProfileAvatar(
  formData: FormData,
): Promise<ProfileAvatarResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !(await isSessionProfileActive(supabase, user.id))) {
    return { ok: false, error: "unauthorized" };
  }

  const mode = typeof formData.get("mode") === "string" ? formData.get("mode") : null;
  const urlSupported = await hasProfileAvatarUrlColumn();
  const gallerySupported = await hasProfileAvatarColumn();

  if (mode === "upload") {
    if (!urlSupported) return { ok: false, error: "columns_pending" };
    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) {
      return { ok: false, error: "invalid_file" };
    }
    if (file.size > AVATAR_UPLOAD_MAX_BYTES) {
      return { ok: false, error: "file_too_large" };
    }
    let buffer: ArrayBuffer;
    try {
      buffer = await file.arrayBuffer();
    } catch {
      return { ok: false, error: "invalid_file" };
    }
    // Content over hint: the magic bytes decide the stored type.
    const detected = detectAvatarImageType(buffer);
    if (!detected) return { ok: false, error: "unsupported_type" };

    const storage = createAdminClient().storage.from(AVATAR_BUCKET);
    const path = `${user.id}/avatar.${detected.ext}`;
    const { error: uploadError } = await storage.upload(path, buffer, {
      contentType: detected.mime,
      upsert: true,
    });
    if (uploadError) return { ok: false, error: "failed" };

    const { data: publicUrlData } = storage.getPublicUrl(path);
    const publicUrl = publicUrlData?.publicUrl;
    if (!publicUrl) return { ok: false, error: "failed" };

    // One source at a time: the photo replaces any gallery pick.
    const patch: Record<string, unknown> = { avatar_url: publicUrl };
    if (gallerySupported) patch.avatar = null;
    return (await writeIdentity(user.id, patch))
      ? { ok: true }
      : { ok: false, error: "failed" };
  }

  if (mode === "gallery") {
    if (!gallerySupported) return { ok: false, error: "columns_pending" };
    const rawAvatar = typeof formData.get("avatar") === "string" ? formData.get("avatar") : "";
    if (!isProfileAvatarId(rawAvatar)) {
      return { ok: false, error: "invalid_avatar" };
    }
    const patch: Record<string, unknown> = { avatar: rawAvatar };
    if (urlSupported) patch.avatar_url = null;
    return (await writeIdentity(user.id, patch))
      ? { ok: true }
      : { ok: false, error: "failed" };
  }

  if (mode === "remove") {
    if (!urlSupported && !gallerySupported) {
      return { ok: false, error: "columns_pending" };
    }
    const patch: Record<string, unknown> = {};
    if (urlSupported) patch.avatar_url = null;
    if (gallerySupported) patch.avatar = null;
    const written =
      Object.keys(patch).length === 0 || (await writeIdentity(user.id, patch));
    // Best-effort cleanup of the uploaded object (never blocks the response).
    try {
      const storage = createAdminClient().storage.from(AVATAR_BUCKET);
      const { data: objects } = await storage.list(user.id);
      const paths = (objects ?? []).map((o) => `${user.id}/${o.name}`);
      if (paths.length > 0) await storage.remove(paths);
    } catch {
      /* orphan cleanup is optional — the row already points nowhere */
    }
    return written ? { ok: true } : { ok: false, error: "failed" };
  }

  return { ok: false, error: "invalid_file" };
}

/**
 * Service-role UPDATE constrained to the session user's own row,
 * returning true only when exactly that row was modified.
 */
async function writeIdentity(
  userId: string,
  patch: Record<string, unknown>,
): Promise<boolean> {
  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("profiles")
      .update(patch)
      .eq("id", userId)
      .select("id");
    if (error) return false;
    // Row must exist AND belong to the session user (eq() guarantees the
    // scope; an empty result means the profile row is missing entirely).
    return Array.isArray(data) && data.length > 0;
  } catch {
    return false;
  }
}

export type PasswordChangeResult =
  | { ok: true }
  | {
      ok: false;
      error:
        | "unauthorized"
        | "invalid_current"
        | "too_short"
        | "too_long"
        | "mismatch"
        | "same_password"
        | "rate_limited"
        | "failed";
    };

/**
 * Changes the CURRENT session user's password after verifying their current
 * password via Supabase Auth. All error values are STABLE CODES so the client
 * renders localized copy without leaking raw Supabase errors.
 */
export async function changeAccountPassword(
  formData: FormData,
): Promise<PasswordChangeResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !user.email || !(await isSessionProfileActive(supabase, user.id))) {
    return { ok: false, error: "unauthorized" };
  }

  try {
    const limited = await checkRateLimit("login", `pwd_change:${user.id}`);
    if (!limited.allowed) return { ok: false, error: "rate_limited" };
  } catch {
    // Fail-open per rate-limiter policy.
  }

  const currentPassword =
    typeof formData.get("currentPassword") === "string"
      ? (formData.get("currentPassword") as string)
      : "";
  const newPassword =
    typeof formData.get("newPassword") === "string"
      ? (formData.get("newPassword") as string)
      : "";
  const confirmPassword =
    typeof formData.get("confirmPassword") === "string"
      ? (formData.get("confirmPassword") as string)
      : "";

  if (!currentPassword) return { ok: false, error: "invalid_current" };
  if (newPassword.length < PASSWORD_MIN_LENGTH)
    return { ok: false, error: "too_short" };
  if (newPassword.length > PASSWORD_MAX_LENGTH)
    return { ok: false, error: "too_long" };
  if (newPassword !== confirmPassword) return { ok: false, error: "mismatch" };
  if (newPassword === currentPassword)
    return { ok: false, error: "same_password" };

  const { error: verifyError } = await supabase.auth.signInWithPassword({
    email: user.email,
    password: currentPassword,
  });
  if (verifyError) {
    return { ok: false, error: "invalid_current" };
  }

  const { error: updateError } = await supabase.auth.updateUser({
    password: newPassword,
  });
  if (updateError) {
    const lower = updateError.message.toLowerCase();
    if (
      lower.includes("same") ||
      lower.includes("different from the old password")
    ) {
      return { ok: false, error: "same_password" };
    }
    return { ok: false, error: "failed" };
  }

  return { ok: true };
}

export type ProfilePasswordResetResult =
  | { ok: true }
  | { ok: false; error: "unauthorized" | "rate_limited" | "failed" };

/**
 * Sends a password-recovery email directly to the CURRENT session user's
 * verified account email, pointing at `/api/auth/recovery`.
 */
export async function sendProfilePasswordResetEmail(): Promise<ProfilePasswordResetResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !user.email || !(await isSessionProfileActive(supabase, user.id))) {
    return { ok: false, error: "unauthorized" };
  }

  try {
    const limited = await checkRateLimit(
      "verify_resend",
      `pwd_reset:${user.id}`,
    );
    if (!limited.allowed) return { ok: false, error: "rate_limited" };
  } catch {
    // Fail-open per rate-limiter policy.
  }

  const recoveryClient = createRecoveryEmailClient();
  const { error } = await recoveryClient.auth.resetPasswordForEmail(
    user.email,
    {
      redirectTo: getPasswordResetCallbackUrl(),
    },
  );
  if (error) return { ok: false, error: "failed" };

  return { ok: true };
}

