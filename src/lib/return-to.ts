/**
 * Post-login "returnTo" validation (pure module — safe on client AND server).
 *
 * The landing hero search sends signed-out visitors to `/login?returnTo=...` so
 * that a successful sign-in drops them back onto the search they started. The
 * value travels through a URL and a hidden form field, so it is UNTRUSTED input
 * at every hop — the login server action re-validates it with THIS function
 * before redirecting.
 *
 * Only same-origin job-search paths are accepted (`/opportunities`, optionally
 * with a query string): that is the only destination this flow generates, and
 * an allowlist prefix is the strongest guard against open redirects
 * (`https://evil.com`, `//evil.com`, `/admin`, `javascript:...` all fail).
 */

/** The only destination the returnTo flow may land on. */
export const RETURN_TO_PREFIX = "/opportunities";
/** A returnTo is a search URL — beyond this there is nothing to carry back. */
export const RETURN_TO_MAX_LENGTH = 500;

/** True for whitespace and C0 control characters (never in a generated URL). */
function hasWhitespaceOrControl(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 32 || code === 127) return true;
  }
  return false;
}

export function safeReturnTo(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (
    trimmed.length < RETURN_TO_PREFIX.length ||
    trimmed.length > RETURN_TO_MAX_LENGTH
  ) {
    return null;
  }
  if (!trimmed.startsWith(RETURN_TO_PREFIX)) return null;
  // `//host/...` would parse as protocol-relative and escape the origin, and
  // `..` segments let a browser normalise inside the allowlist prefix
  // (`/opportunities/../admin` → `/admin`).
  if (trimmed.startsWith("//")) return null;
  if (trimmed.includes("..")) return null;
  if (hasWhitespaceOrControl(trimmed)) return null;
  return trimmed;
}
