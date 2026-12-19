import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Per-user MCP Personal Access Token service.
 *
 * Security guarantees:
 *  - Every raw token (`aw_mcp_<43 base64url chars>`) has 256 bits of CSPRNG entropy.
 *  - Only the SHA-256 hex digest is persisted in `public.user_mcp_tokens` —
 *    the raw token is returned ONCE on creation and cannot be recovered later.
 *  - Authentication checks revocation, expiry, and `profiles.account_status === "active"`,
 *    binding every MCP tool call strictly to the token owner's `user_id`.
 *  - Graceful schema-pending degradation if the migration has not yet been applied.
 */

export const MCP_TOKEN_PREFIX = "aw_mcp_";
export const MCP_MAX_ACTIVE_TOKENS = 5;

export const MCP_SCOPES = ["read", "write", "send"] as const;
export type McpScope = (typeof MCP_SCOPES)[number];

export interface McpTokenRecord {
  id: string;
  user_id: string;
  name: string;
  token_prefix: string;
  scopes: McpScope[];
  last_used_at: string | null;
  expires_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

export interface AuthenticatedMcpUser {
  userId: string;
  tokenId: string;
  tokenName: string;
  scopes: McpScope[];
  email: string;
  fullName: string | null;
}

export type McpTokenOpResult<T> =
  | { ok: true; value: T }
  | { ok: false; code: string; message: string };

/** Deterministic SHA-256 hex hash of a raw MCP Bearer token. */
export function hashMcpToken(rawToken: string): string {
  return createHash("sha256").update(rawToken, "utf8").digest("hex");
}

/** Generate a fresh 256-bit MCP personal access token + non-secret display prefix. */
export function generateMcpToken(): {
  rawToken: string;
  tokenHash: string;
  tokenPrefix: string;
} {
  const secret = randomBytes(32).toString("base64url");
  const rawToken = `${MCP_TOKEN_PREFIX}${secret}`;
  return {
    rawToken,
    tokenHash: hashMcpToken(rawToken),
    tokenPrefix: rawToken.slice(0, 15),
  };
}

/** Validate and normalize requested scopes (always includes `read`). */
export function normalizeMcpScopes(input: readonly string[] | undefined): McpScope[] {
  const valid = new Set<McpScope>();
  for (const s of input ?? ["read", "write", "send"]) {
    if (s === "read" || s === "write" || s === "send") valid.add(s);
  }
  valid.add("read");
  if (valid.has("send")) valid.add("write");
  return MCP_SCOPES.filter((s) => valid.has(s));
}

export function hasMcpScope(
  scopes: readonly McpScope[],
  required: McpScope,
): boolean {
  return scopes.includes(required);
}

/** Extract a Bearer or X-API-Key token from request headers (never from URL query). */
export function extractMcpTokenFromHeaders(headers: Headers): string | null {
  const auth = headers.get("authorization")?.trim();
  if (auth) {
    const match = /^Bearer\s+(.+)$/i.exec(auth);
    if (match?.[1]) {
      const candidate = match[1].trim();
      if (candidate.startsWith(MCP_TOKEN_PREFIX) && candidate.length >= 24 && candidate.length <= 128) {
        return candidate;
      }
      return null;
    }
  }
  const apiKey = headers.get("x-api-key")?.trim();
  if (apiKey && apiKey.startsWith(MCP_TOKEN_PREFIX) && apiKey.length >= 24 && apiKey.length <= 128) {
    return apiKey;
  }
  return null;
}

function isMissingTableError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const code = err.code ?? "";
  const msg = (err.message ?? "").toLowerCase();
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    msg.includes("user_mcp_tokens") && (msg.includes("does not exist") || msg.includes("schema cache"))
  );
}

/** List the user's non-revoked MCP tokens (never returns hashes or raw secrets). */
export async function listMcpTokens(
  userId: string,
): Promise<McpTokenOpResult<{ tokens: McpTokenRecord[]; schemaPending?: boolean }>> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("user_mcp_tokens")
    .select("id, user_id, name, token_prefix, scopes, last_used_at, expires_at, revoked_at, created_at")
    .eq("user_id", userId)
    .is("revoked_at", null)
    .order("created_at", { ascending: false });

  if (error) {
    if (isMissingTableError(error)) {
      return { ok: true, value: { tokens: [], schemaPending: true } };
    }
    return { ok: false, code: "storage_error", message: "Could not load MCP tokens." };
  }

  const nowMs = Date.now();
  const tokens = ((data ?? []) as McpTokenRecord[]).filter(
    (row) => !row.expires_at || Date.parse(row.expires_at) > nowMs,
  );
  return { ok: true, value: { tokens } };
}

/** Create a new personal MCP token for the signed-in user (max 5 active tokens). */
export async function createMcpToken(
  userId: string,
  input: {
    name: string;
    scopes?: readonly string[];
    expiresInDays?: number | null;
  },
): Promise<McpTokenOpResult<{ token: McpTokenRecord; rawToken: string }>> {
  const name = input.name.trim().slice(0, 80);
  if (!name) {
    return { ok: false, code: "invalid_name", message: "Please provide a name for this connection." };
  }

  const admin = createAdminClient();
  const existing = await listMcpTokens(userId);
  if (!existing.ok) return existing;
  if (existing.value.schemaPending) {
    return {
      ok: false,
      code: "schema_pending",
      message: "MCP tokens database migration (20261228000000_mcp_api_tokens.sql) has not been applied yet.",
    };
  }
  if (existing.value.tokens.length >= MCP_MAX_ACTIVE_TOKENS) {
    return {
      ok: false,
      code: "token_limit_reached",
      message: `Maximum of ${MCP_MAX_ACTIVE_TOKENS} active MCP keys reached. Revoke an unused key first.`,
    };
  }

  const scopes = normalizeMcpScopes(input.scopes);
  const { rawToken, tokenHash, tokenPrefix } = generateMcpToken();
  const expiresInDays =
    typeof input.expiresInDays === "number" &&
    Number.isFinite(input.expiresInDays) &&
    input.expiresInDays > 0
      ? Math.min(365, Math.floor(input.expiresInDays))
      : null;
  const expiresAt = expiresInDays
    ? new Date(Date.now() + expiresInDays * 86_400_000).toISOString()
    : null;

  const { data, error } = await admin
    .from("user_mcp_tokens")
    .insert({
      user_id: userId,
      name,
      token_prefix: tokenPrefix,
      token_hash: tokenHash,
      scopes,
      expires_at: expiresAt,
    })
    .select("id, user_id, name, token_prefix, scopes, last_used_at, expires_at, revoked_at, created_at")
    .single();

  if (error || !data) {
    if (isMissingTableError(error)) {
      return {
        ok: false,
        code: "schema_pending",
        message: "MCP tokens database migration has not been applied yet.",
      };
    }
    return { ok: false, code: "storage_error", message: "Failed to create MCP key." };
  }

  return {
    ok: true,
    value: {
      token: data as McpTokenRecord,
      rawToken,
    },
  };
}

/** Revoke an active MCP token (strictly ownership-scoped to `userId`). */
export async function revokeMcpToken(
  userId: string,
  tokenId: string,
): Promise<McpTokenOpResult<{ revoked: boolean }>> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("user_mcp_tokens")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", tokenId)
    .eq("user_id", userId)
    .is("revoked_at", null)
    .select("id")
    .maybeSingle();

  if (error) {
    if (isMissingTableError(error)) {
      return { ok: false, code: "schema_pending", message: "MCP tokens table not initialized." };
    }
    return { ok: false, code: "storage_error", message: "Failed to revoke MCP key." };
  }
  if (!data) {
    return { ok: false, code: "not_found", message: "MCP key not found." };
  }
  return { ok: true, value: { revoked: true } };
}

/**
 * Authenticate an incoming `/api/mcp` request from its Bearer token.
 * Verifies hash match, non-revoked, non-expired, AND active user profile.
 * Throttles `last_used_at` updates to at most once every 5 minutes per token
 * to stay ultra-lightweight on Supabase Free.
 */
export async function authenticateMcpRequest(
  headers: Headers,
): Promise<
  | { ok: true; user: AuthenticatedMcpUser }
  | { ok: false; status: 401 | 403 | 503; code: string; message: string }
> {
  const rawToken = extractMcpTokenFromHeaders(headers);
  if (!rawToken) {
    return {
      ok: false,
      status: 401,
      code: "missing_token",
      message:
        "Missing or malformed Bearer token. Create your personal MCP key at https://ausbildungsweg.net/settings/profile#mcp and send it as `Authorization: Bearer aw_mcp_...`.",
    };
  }

  const tokenHash = hashMcpToken(rawToken);
  const admin = createAdminClient();
  const { data: tokenRow, error: tokenErr } = await admin
    .from("user_mcp_tokens")
    .select("id, user_id, name, scopes, last_used_at, expires_at, revoked_at")
    .eq("token_hash", tokenHash)
    .is("revoked_at", null)
    .maybeSingle();

  if (tokenErr) {
    if (isMissingTableError(tokenErr)) {
      return {
        ok: false,
        status: 503,
        code: "schema_pending",
        message: "MCP server is waiting for its database migration to be applied.",
      };
    }
    return {
      ok: false,
      status: 503,
      code: "auth_unavailable",
      message: "Authentication service temporarily unavailable.",
    };
  }

  if (!tokenRow) {
    return {
      ok: false,
      status: 401,
      code: "invalid_token",
      message: "Invalid or revoked MCP token.",
    };
  }

  if (tokenRow.expires_at && Date.parse(String(tokenRow.expires_at)) <= Date.now()) {
    return {
      ok: false,
      status: 401,
      code: "token_expired",
      message: "This MCP token has expired. Create a new key at /settings/profile#mcp.",
    };
  }

  const { data: profile, error: profErr } = await admin
    .from("profiles")
    .select("id, email, full_name, account_status")
    .eq("id", tokenRow.user_id)
    .maybeSingle();

  if (profErr || !profile || profile.account_status !== "active") {
    return {
      ok: false,
      status: 403,
      code: "account_inactive",
      message: "Account is not active.",
    };
  }

  // Throttle `last_used_at` writes (at most once per 5 min) to avoid write load on Supabase Free.
  const lastUsedMs = tokenRow.last_used_at ? Date.parse(String(tokenRow.last_used_at)) : 0;
  if (!lastUsedMs || Date.now() - lastUsedMs > 5 * 60_000) {
    void admin
      .from("user_mcp_tokens")
      .update({ last_used_at: new Date().toISOString() })
      .eq("id", tokenRow.id);
  }

  return {
    ok: true,
    user: {
      userId: String(tokenRow.user_id),
      tokenId: String(tokenRow.id),
      tokenName: String(tokenRow.name),
      scopes: normalizeMcpScopes(tokenRow.scopes as string[] | undefined),
      email: String(profile.email ?? ""),
      fullName: (profile.full_name as string | null) ?? null,
    },
  };
}
