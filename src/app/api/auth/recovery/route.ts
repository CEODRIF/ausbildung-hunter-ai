import { createServerClient } from "@supabase/ssr";
import { NextRequest, NextResponse } from "next/server";
import { checkRateLimit, clientIpKey, tooManyRequests } from "@/lib/rate-limit";
import { getSupabaseEnv } from "@/lib/supabase/config";

export const runtime = "nodejs";

type PendingCookie = {
  name: string;
  value: string;
  options?: Record<string, unknown>;
};

function scrub(message: string): string {
  return message
    .replace(/Bearer\s+[A-Za-z0-9._~+/-]+/gi, "Bearer [redacted]")
    .replace(
      /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}/g,
      "[redacted-jwt]",
    );
}

function createCookieCollectingClient(request: NextRequest) {
  const { supabaseUrl, supabaseAnonKey } = getSupabaseEnv();
  const pendingCookies: PendingCookie[] = [];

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

  return { supabase, pendingCookies };
}

function applyCookies(response: NextResponse, cookies: PendingCookie[]) {
  for (const cookie of cookies) {
    response.cookies.set(
      cookie.name,
      cookie.value,
      cookie.options as Parameters<typeof response.cookies.set>[2],
    );
  }
  return response;
}

/**
 * GET /api/auth/recovery
 *
 * Dedicated Route Handler for query-based Supabase password-recovery links:
 *  1. PKCE authorization code (`?code=...&sb_flow_id=...`)
 *  2. Cross-device OTP token hash (`?token_hash=...&type=recovery`)
 *
 * Always redirects to `/reset-password?ready=1` on success, or
 * `/reset-password?expired=1` when the link is missing, invalid, or expired
 * (never an open redirect).
 */
export async function GET(request: NextRequest) {
  const ipKey = await clientIpKey("auth_recovery");
  if (ipKey) {
    const limited = await checkRateLimit("auth_recovery", ipKey);
    if (!limited.allowed) {
      return NextResponse.redirect(new URL("/reset-password?expired=1", request.url));
    }
  }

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

  const { supabase, pendingCookies } = createCookieCollectingClient(request);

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

    return applyCookies(
      NextResponse.redirect(successDestination),
      pendingCookies,
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "unknown_error";
    console.error(`[auth/recovery] unexpected failure: "${scrub(message)}"`);
    return NextResponse.redirect(expiredDestination);
  }
}

/**
 * POST /api/auth/recovery
 *
 * Exchanges cross-device implicit recovery tokens delivered in the URL hash
 * fragment (`#access_token=...&refresh_token=...&type=recovery`) into
 * server-verified HTTP-only Supabase session cookies. This works on EVERY
 * browser and mobile in-app WebView (Gmail, Outlook, Safari, Chrome) even
 * when the reset was requested from a different device.
 */
export async function POST(request: NextRequest) {
  const ipKey = await clientIpKey("auth_recovery");
  if (ipKey) {
    const limited = await checkRateLimit("auth_recovery", ipKey);
    if (!limited.allowed) return tooManyRequests(limited);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  const record =
    body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const accessToken =
    typeof record.accessToken === "string" ? record.accessToken.trim() : "";
  const refreshToken =
    typeof record.refreshToken === "string" ? record.refreshToken.trim() : "";

  if (
    !accessToken ||
    !refreshToken ||
    accessToken.length > 8192 ||
    refreshToken.length > 4096
  ) {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  const { supabase, pendingCookies } = createCookieCollectingClient(request);

  try {
    const { error } = await supabase.auth.setSession({
      access_token: accessToken,
      refresh_token: refreshToken,
    });
    if (error) {
      console.error(
        `[auth/recovery] setSession failed: "${scrub(error.message)}"`,
      );
      return NextResponse.json({ ok: false }, { status: 401 });
    }

    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ ok: false }, { status: 401 });
    }

    return applyCookies(
      NextResponse.json({ ok: true, email: user.email ?? "" }),
      pendingCookies,
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "unknown_error";
    console.error(`[auth/recovery] POST unexpected: "${scrub(message)}"`);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
