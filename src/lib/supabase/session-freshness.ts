/**
 * Lightweight, zero-network helper for `src/proxy.ts`.
 *
 * Why this exists:
 * `src/proxy.ts` runs before EVERY page navigation and API request. Calling
 * `supabase.auth.getUser()` unconditionally on every navigation adds a full
 * 150–250 ms Supabase Auth network round-trip BEFORE Next.js even begins
 * rendering the layout/page — even though every authenticated layout, page,
 * and API route ALREADY calls `supabase.auth.getUser()` authoritatively via
 * `src/lib/auth.ts`.
 *
 * Security invariant:
 * - `src/proxy.ts` is NEVER an authorization gate; its sole job is refreshing
 *   expiring Supabase Auth session cookies (`setAll`).
 * - We ONLY skip the proxy refresh when the cookie's JWT `exp` claim is
 *   parseable and strictly more than 5 minutes in the future.
 * - Any expired, near-expiry (< 5 min), malformed, or missing-`exp` cookie
 *   returns `true` so `proxy.ts` runs the normal `supabase.auth.getUser()`
 *   refresh flow unchanged.
 */

export interface CookieEntry {
  name: string;
  value: string;
}

/** Refresh proactively when fewer than 5 minutes remain on the access token. */
export const TOKEN_REFRESH_LEAD_SECONDS = 300;

function decodeBase64UrlToUtf8(input: string): string | null {
  try {
    const padded = input.replace(/-/g, "+").replace(/_/g, "/");
    const padLen = (4 - (padded.length % 4)) % 4;
    const base64 = padded + "=".repeat(padLen);
    if (typeof Buffer !== "undefined") {
      return Buffer.from(base64, "base64").toString("utf8");
    }
    return atob(base64);
  } catch {
    return null;
  }
}

function extractJwtExp(jwt: string): number | null {
  const parts = jwt.split(".");
  if (parts.length !== 3) return null;
  const payloadStr = decodeBase64UrlToUtf8(parts[1]);
  if (!payloadStr) return null;
  try {
    const payload = JSON.parse(payloadStr) as { exp?: unknown };
    return typeof payload.exp === "number" && Number.isFinite(payload.exp)
      ? payload.exp
      : null;
  } catch {
    return null;
  }
}

function parseSessionPayload(rawValue: string): string | null {
  let decoded = rawValue;
  try {
    decoded = decodeURIComponent(rawValue);
  } catch {
    // Use raw value if not percent-encoded.
  }

  // @supabase/ssr >= 0.5 prefixes base64url-encoded JSON cookies with "base64-".
  if (decoded.startsWith("base64-")) {
    const utf8 = decodeBase64UrlToUtf8(decoded.slice("base64-".length));
    if (!utf8) return null;
    decoded = utf8;
  }

  try {
    const parsed = JSON.parse(decoded) as
      | { access_token?: unknown }
      | unknown[];
    if (Array.isArray(parsed) && typeof parsed[0] === "string") {
      return parsed[0];
    }
    if (
      parsed &&
      typeof parsed === "object" &&
      "access_token" in parsed &&
      typeof parsed.access_token === "string"
    ) {
      return parsed.access_token;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Reassembles Supabase's `sb-<ref>-auth-token` (single or `.0`/`.1` chunked)
 * cookie and decides whether `proxy.ts` needs to call `supabase.auth.getUser()`
 * to refresh the session cookie.
 */
export function needsSupabaseTokenRefresh(
  cookies: ReadonlyArray<CookieEntry>,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): boolean {
  const authCookies = cookies.filter(
    (c) =>
      c.name.startsWith("sb-") &&
      (c.name.endsWith("-auth-token") || /-auth-token\.\d+$/.test(c.name)),
  );
  if (authCookies.length === 0) return false;

  // Group by base cookie name (e.g. "sb-xyz-auth-token").
  const groups = new Map<string, Array<{ index: number; value: string }>>();
  for (const c of authCookies) {
    const chunkMatch = c.name.match(/^(sb-.+-auth-token)\.(\d+)$/);
    if (chunkMatch) {
      const base = chunkMatch[1];
      const idx = Number.parseInt(chunkMatch[2], 10);
      const arr = groups.get(base) ?? [];
      arr.push({ index: idx, value: c.value });
      groups.set(base, arr);
    } else {
      groups.set(c.name, [{ index: 0, value: c.value }]);
    }
  }

  // If any active session cookie group is fresh (> 5 min remaining), skip the
  // redundant network round-trip in proxy.ts.
  for (const parts of groups.values()) {
    parts.sort((a, b) => a.index - b.index);
    const combined = parts.map((p) => p.value).join("");
    const accessToken = parseSessionPayload(combined);
    if (!accessToken) continue;
    const exp = extractJwtExp(accessToken);
    if (exp !== null && exp - nowSeconds > TOKEN_REFRESH_LEAD_SECONDS) {
      return false;
    }
  }

  // Expired, expiring within 5 minutes, or unreadable -> run normal refresh.
  return true;
}
