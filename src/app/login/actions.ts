"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import {
  AUTH_RATE_LIMIT_MESSAGE,
  checkRateLimit,
  clientIpKey,
} from "@/lib/rate-limit";
import { createClient } from "@/lib/supabase/server";
import { safeReturnTo } from "@/lib/return-to";

/** Shown when the credentials are right but the email was never confirmed. */
const EMAIL_NOT_CONFIRMED =
  "Your email address is not confirmed yet. Click the verification link we sent you, or request a new one.";

/** Safe generic response for password reset (never enumerates emails). */
const RESET_SENT_MESSAGE =
  "If an account exists for that email, we sent a password reset link.";

/** Default post-sign-in destination. */
const DEFAULT_DESTINATION = "/dashboard";

function getPasswordResetCallbackUrl(): string | undefined {
  const appUrl = process.env.APP_URL?.trim().replace(/\/+$/, "");
  return appUrl ? `${appUrl}/auth/callback?next=/reset-password` : undefined;
}

export async function login(
  _previousState: { error?: string; needsVerification?: boolean },
  formData: FormData,
) {
  const parsed = z
    .object({
      email: z.string().trim().email("Enter a valid email address."),
      password: z.string().min(1, "Enter your password."),
    })
    .safeParse({
      email: formData.get("email"),
      password: formData.get("password"),
    });
  if (!parsed.success)
    return {
      error:
        parsed.error.issues[0]?.message ?? "Check your details and try again.",
    };

  try {
    // Per-IP cap on sign-in attempts (fail-open without an IP header).
    // Supabase Auth applies its own per-IP limits for signInWithPassword on
    // top of this; both only ever see the hashed key, never the address.
    const ipKey = await clientIpKey("login");
    if (ipKey) {
      const limited = await checkRateLimit("login", ipKey);
      if (!limited.allowed) return { error: AUTH_RATE_LIMIT_MESSAGE };
    }
  } catch {
    // The limiter must never block a legitimate sign-in (fail-open).
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) {
    // "Email not confirmed" is only returned when the PASSWORD WAS CORRECT, so
    // telling the user about that discloses nothing they do not already know —
    // and it is the only way they can recover (the generic "incorrect" message
    // left confirmed-less users with no idea what to fix).
    if (error.message.toLowerCase().includes("not confirmed"))
      return { error: EMAIL_NOT_CONFIRMED, needsVerification: true };
    return { error: "Email or password is incorrect." };
  }
  // returnTo crosses a client round trip (hidden field), so it is re-validated
  // HERE, not just on the login page: only an allowlisted same-origin job
  // search path is honored, everything else falls back to the dashboard.
  redirect(safeReturnTo(formData.get("returnTo")) ?? DEFAULT_DESTINATION);
}

/**
 * Initiates a Supabase password-recovery email with per-IP rate limiting
 * and non-enumerating success response.
 */
export async function requestPasswordReset(
  _previousState: { error?: string; success?: string },
  formData: FormData,
) {
  const parsed = z
    .object({
      email: z.string().trim().email("Enter a valid email address."),
    })
    .safeParse({ email: formData.get("email") });

  if (!parsed.success) {
    return {
      error:
        parsed.error.issues[0]?.message ?? "Enter a valid email address.",
    };
  }

  try {
    const ipKey = await clientIpKey("verify_resend");
    if (ipKey) {
      const limited = await checkRateLimit("verify_resend", ipKey);
      if (!limited.allowed) return { error: AUTH_RATE_LIMIT_MESSAGE };
    }
  } catch {
    // Fail-open per rate-limiter policy.
  }

  try {
    const supabase = await createClient();
    await supabase.auth.resetPasswordForEmail(parsed.data.email, {
      redirectTo: getPasswordResetCallbackUrl(),
    });
  } catch {
    // Always return the generic response to avoid email enumeration.
  }

  return { success: RESET_SENT_MESSAGE };
}

export async function logout() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
