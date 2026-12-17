import { createServerClient } from "@supabase/ssr";
import { NextRequest, NextResponse } from "next/server";
import { getSupabaseEnv } from "@/lib/supabase/config";

export const runtime = "nodejs";

function scrub(message: string): string {
  return message
    .replace(/Bearer\s+[A-Za-z0-9._~+/-]+/gi, "Bearer [redacted]")
    .replace(
      /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}/g,
      "[redacted-jwt]",
    );
}

/**
 * GET /api/auth/recovery
 *
 * Dedicated Route Handler for Supabase password-recovery email links.
 * Unlike a Server Component page, a Route Handler reliably attaches all
 * HTTP-only Supabase session cookies directly onto the redirect response.
 *
 * Supports BOTH Supabase email-link formats:
 *  1. PKCE authorization code (`?code=...&sb_flow_id=...`)
 *  2. Cross-device OTP token hash (`?token_hash=...&type=recovery`)
 *
 * Always redirects to `/reset-password?ready=1` on success, or
 * `/reset-password?expired=1` when the link is missing, invalid, or expired
 * (never an open redirect).
 */
export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code")?.trim() || null;
  const flowId = url.searchParams.get("sb_flow_id")?.trim() || null;
  const tokenHash = url.searchParams.get("token_hash")?.trim() || null;
  const otpType = url.searchParams.get("type")?.trim() || null;

  const successDestination = new URL("/reset-password?ready=1", request.url);
  const expiredDestination = new URL("/reset-password?expired=1", request.url);

  if (!code && !(tokenHash && otpType === "recovery")) {
    return NextResponse.redirect(expiredDestination);
  }

  const { supabaseUrl, supabaseAnonKey } = getSupabaseEnv();
  const pendingCookies: Array<{
    name: string;
    value: string;
    options?: Record<string, unknown>;
  }> = [];

  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    auth: {
      persistSession: true,
      flowType: "pkce",
    },
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const item of cookiesToSet) {
          pendingCookies.push({
            name: item.name,
            value: item.value,
            options: item.options as Record<string, unknown> | undefined,
          });
        }
      },
    },
  });

  try {
    if (tokenHash && otpType === "recovery") {
      const { error } = await supabase.auth.verifyOtp({
        token_hash: tokenHash,
        type: "recovery",
      });
      if (error) {
        console.error(
          `[auth/recovery] verifyOtp failed: "${scrub(error.message)}"`,
        );
        return NextResponse.redirect(expiredDestination);
      }
    } else if (code) {
      const { error } = await supabase.auth.exchangeCodeForSession(
        code,
        flowId ? { flowId } : undefined,
      );
      if (error) {
        console.error(
          `[auth/recovery] exchangeCodeForSession failed: "${scrub(error.message)}"`,
        );
        return NextResponse.redirect(expiredDestination);
      }
    }

    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.redirect(expiredDestination);
    }

    const response = NextResponse.redirect(successDestination);
    for (const cookie of pendingCookies) {
      response.cookies.set(
        cookie.name,
        cookie.value,
        cookie.options as Parameters<typeof response.cookies.set>[2],
      );
    }
    return response;
  } catch (err) {
    const message = err instanceof Error ? err.message : "unknown_error";
    console.error(`[auth/recovery] unexpected failure: "${scrub(message)}"`);
    return NextResponse.redirect(expiredDestination);
  }
}
