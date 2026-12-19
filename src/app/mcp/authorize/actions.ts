"use server";

import { z } from "zod";
import { getCurrentUserAndProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import {
  AUTH_RATE_LIMIT_MESSAGE,
  checkRateLimit,
  clientIpKey,
} from "@/lib/rate-limit";
import {
  issueAuthorizationCode,
  resolveOAuthClient,
} from "@/lib/mcp/oauth";
import { normalizeMcpScopes } from "@/lib/mcp/tokens";

export async function signInForMcpOAuth(
  _prev: { error?: string; ok?: boolean },
  formData: FormData,
): Promise<{ error?: string; ok?: boolean }> {
  const parsed = z
    .object({
      email: z.string().trim().email("Enter a valid email address."),
      password: z.string().min(1, "Enter your password."),
    })
    .safeParse({
      email: formData.get("email"),
      password: formData.get("password"),
    });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Check your details." };
  }

  try {
    const ipKey = await clientIpKey("login");
    if (ipKey) {
      const limited = await checkRateLimit("login", ipKey);
      if (!limited.allowed) return { error: AUTH_RATE_LIMIT_MESSAGE };
    }
  } catch {
    /* fail-open */
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) {
    return { error: "Email or password is incorrect." };
  }
  return { ok: true };
}

export async function approveMcpOAuthAction(input: {
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  state: string;
  permission: "full" | "prepare" | "readonly";
}): Promise<{ ok: true; redirectUrl: string } | { ok: false; error: string }> {
  const { user, profile } = await getCurrentUserAndProfile();
  if (!user || !profile || profile.account_status !== "active") {
    return { ok: false, error: "Please sign in first." };
  }

  const resolved = resolveOAuthClient(input.clientId, input.redirectUri);
  if (!resolved.ok) {
    return { ok: false, error: resolved.message };
  }

  if (!input.codeChallenge || input.codeChallenge.length < 32 || input.codeChallenge.length > 128) {
    return { ok: false, error: "Invalid PKCE code_challenge." };
  }

  const scopes =
    input.permission === "readonly"
      ? normalizeMcpScopes(["read"])
      : input.permission === "prepare"
        ? normalizeMcpScopes(["read", "write"])
        : normalizeMcpScopes(["read", "write", "send"]);

  const code = issueAuthorizationCode({
    userId: user.id,
    clientId: input.clientId,
    clientName: resolved.clientName,
    redirectUri: input.redirectUri,
    codeChallenge: input.codeChallenge,
    scopes,
  });

  const target = new URL(input.redirectUri);
  target.searchParams.set("code", code);
  if (input.state) target.searchParams.set("state", input.state);

  return { ok: true, redirectUrl: target.toString() };
}
