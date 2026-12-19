/**
 * Same-origin CSRF & cross-site request guard for mutating API routes.
 *
 * Next.js automatically validates `Origin` vs `Host` for Server Actions,
 * but App Router Route Handlers (`/api/*`) do NOT receive automatic CSRF
 * enforcement. This pure helper runs in `src/proxy.ts` for every mutating
 * request (`POST`, `PUT`, `PATCH`, `DELETE`) targeting `/api/*`.
 *
 * Design guarantees:
 * - Zero false positives for legitimate browser traffic (supports production,
 *   Vercel previews, reverse proxies via `x-forwarded-host/proto`, and local dev).
 * - Exempts webhook/cron/internal routes authenticated by signatures or
 *   Bearer shared secrets rather than browser cookies.
 * - Blocks cross-site browser requests via both `Sec-Fetch-Site: cross-site`
 *   and `Origin` / `Referer` mismatch (including `Origin: null`).
 */

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

const CSRF_EXEMPT_PREFIXES = [
  "/api/billing/webhook",
  "/api/cron/",
  "/api/internal/",
  "/api/mcp",
];

export type CsrfCheckResult =
  | { ok: true }
  | {
      ok: false;
      reason:
        | "cross_site_fetch_metadata"
        | "null_origin"
        | "origin_mismatch"
        | "referer_mismatch";
    };

export interface CsrfRequestLike {
  method: string;
  pathname: string;
  requestOrigin: string;
  headers: {
    get(name: string): string | null;
  };
}

function normalizeOrigin(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed.origin.toLowerCase();
  } catch {
    return null;
  }
}

export function isCsrfExemptApiPath(pathname: string): boolean {
  return CSRF_EXEMPT_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(prefix),
  );
}

export function collectAllowedSameOrigins(
  request: CsrfRequestLike,
  env: Record<string, string | undefined> = process.env,
): Set<string> {
  const allowed = new Set<string>();

  const reqOrigin = normalizeOrigin(request.requestOrigin);
  if (reqOrigin) allowed.add(reqOrigin);

  const reqProto = reqOrigin?.startsWith("http://") ? "http" : "https";
  const forwardedProto = request.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim()
    .toLowerCase();
  const proto =
    forwardedProto === "http" || forwardedProto === "https"
      ? forwardedProto
      : reqProto;

  const forwardedHost = request.headers
    .get("x-forwarded-host")
    ?.split(",")[0]
    ?.trim();
  if (forwardedHost) {
    const derived = normalizeOrigin(`${proto}://${forwardedHost}`);
    if (derived) allowed.add(derived);
  }

  const host = request.headers.get("host")?.split(",")[0]?.trim();
  if (host) {
    const derived = normalizeOrigin(`${proto}://${host}`);
    if (derived) allowed.add(derived);
  }

  for (const candidate of [
    env.NEXT_PUBLIC_SITE_URL,
    env.NEXT_PUBLIC_APP_URL,
    env.APP_URL,
  ]) {
    const normalized = normalizeOrigin(candidate);
    if (normalized) allowed.add(normalized);
  }

  if (env.VERCEL_URL) {
    const vercelOrigin = normalizeOrigin(
      env.VERCEL_URL.startsWith("http")
        ? env.VERCEL_URL
        : `https://${env.VERCEL_URL}`,
    );
    if (vercelOrigin) allowed.add(vercelOrigin);
  }

  return allowed;
}

export function validateApiCsrfRequest(
  request: CsrfRequestLike,
  env: Record<string, string | undefined> = process.env,
): CsrfCheckResult {
  if (!request.pathname.startsWith("/api/")) {
    return { ok: true };
  }
  if (!MUTATING_METHODS.has(request.method.toUpperCase())) {
    return { ok: true };
  }
  if (isCsrfExemptApiPath(request.pathname)) {
    return { ok: true };
  }

  // 1. Fetch Metadata: modern browsers reliably tag cross-site requests.
  const fetchSite = request.headers
    .get("sec-fetch-site")
    ?.trim()
    .toLowerCase();
  if (fetchSite === "cross-site") {
    return { ok: false, reason: "cross_site_fetch_metadata" };
  }

  const allowedOrigins = collectAllowedSameOrigins(request, env);

  // 2. Origin header (sent on all cross-origin and most same-origin mutations).
  const originHeader = request.headers.get("origin");
  if (originHeader !== null && originHeader.trim() !== "") {
    if (originHeader.trim().toLowerCase() === "null") {
      return { ok: false, reason: "null_origin" };
    }
    const normalizedOrigin = normalizeOrigin(originHeader);
    if (!normalizedOrigin || !allowedOrigins.has(normalizedOrigin)) {
      return { ok: false, reason: "origin_mismatch" };
    }
    return { ok: true };
  }

  // 3. Fallback to Referer when Origin is absent (e.g., older browsers).
  const refererHeader = request.headers.get("referer");
  if (refererHeader !== null && refererHeader.trim() !== "") {
    const refererOrigin = normalizeOrigin(refererHeader);
    if (!refererOrigin || !allowedOrigins.has(refererOrigin)) {
      return { ok: false, reason: "referer_mismatch" };
    }
  }

  return { ok: true };
}
