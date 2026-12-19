import "server-only";

import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { resolveAppOrigin } from "@/lib/auto-bewerb/background-drain";
import { normalizeMcpScopes, type McpScope } from "./tokens";

/**
 * Stateless, cryptographically signed OAuth 2.1 + PKCE + RFC 7591 Dynamic
 * Client Registration helper for the AusbildungsWeg Remote MCP Server.
 *
 * Design highlights:
 *  - ZERO extra database tables required: access tokens issued by the token
 *    endpoint are persisted directly into `public.user_mcp_tokens` (so every
 *    Claude.ai / ChatGPT OAuth connection is immediately visible & revocable
 *    in `/settings/mcp`!).
 *  - Authorization codes are HMAC-SHA256 signed, expire in 5 minutes, and are
 *    cryptographically bound to `(userId, clientId, redirectUri, codeChallenge,
 *    scopes)`.
 *  - PKCE S256 is strictly verified on token exchange.
 */

const AUTH_CODE_TTL_MS = 5 * 60_000;
const CLIENT_ID_PREFIX = "aw_client_";
const AUTH_CODE_PREFIX = "aw_code_";

function oauthSigningSecret(): string {
  const configured =
    process.env.EMAIL_TOKEN_ENCRYPTION_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (configured) return configured;
  if (process.env.NODE_ENV === "production") {
    throw new Error("Missing server signing key for MCP OAuth.");
  }
  return "local-dev-mcp-oauth-secret";
}

function hmacSign(domain: string, payloadB64: string): string {
  return createHmac("sha256", oauthSigningSecret())
    .update(`${domain}:${payloadB64}`, "utf8")
    .digest("base64url");
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
}

export function getMcpPublicOrigin(request?: Request): string {
  const fromEnv = resolveAppOrigin();
  if (fromEnv) return fromEnv.replace(/\/+$/, "");
  if (request) {
    try {
      return new URL(request.url).origin.replace(/\/+$/, "");
    } catch {
      /* ignore */
    }
  }
  return "https://ausbildungsweg.net";
}

export function buildOAuthCorsHeaders(request?: Request): Record<string, string> {
  const origin = request?.headers.get("origin");
  return {
    "access-control-allow-origin": origin || "*",
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "Content-Type, Authorization, Accept, MCP-Protocol-Version",
    "cache-control": "no-store",
    vary: "Origin",
  };
}

/**
 * Validates an OAuth 2.1 redirect URI:
 *  - Must be a valid URL without fragments.
 *  - Must use `https:` (or `http:` ONLY for loopback `localhost` / `127.0.0.1`
 *    dev clients / MCP Inspector / desktop OAuth callbacks).
 */
export function isAllowedOAuthRedirectUri(raw: string): boolean {
  if (!raw || raw.length > 512) return false;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return false;
  }
  if (parsed.hash) return false;
  if (parsed.protocol === "https:") return true;
  if (
    parsed.protocol === "http:" &&
    (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
  ) {
    return true;
  }
  return false;
}

export interface DynamicClientPayload {
  n: string; // client_name
  r: string[]; // redirect_uris
  iat: number;
}

/** RFC 7591 Dynamic Client Registration (stateless signed client_id). */
export function issueDynamicClientId(input: {
  clientName: string;
  redirectUris: string[];
}): { clientId: string; clientName: string; redirectUris: string[] } {
  const clientName = (input.clientName || "AI Assistant").trim().slice(0, 64) || "AI Assistant";
  const redirectUris = Array.from(
    new Set(input.redirectUris.map((u) => u.trim()).filter(isAllowedOAuthRedirectUri)),
  ).slice(0, 10);

  const payload: DynamicClientPayload = {
    n: clientName,
    r: redirectUris,
    iat: Date.now(),
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = hmacSign("mcp-client", payloadB64);
  return {
    clientId: `${CLIENT_ID_PREFIX}${payloadB64}.${sig}`,
    clientName,
    redirectUris,
  };
}

/** Resolve client metadata from a registered dynamic client_id or well-known client. */
export function resolveOAuthClient(
  clientId: string,
  redirectUri: string,
): { ok: true; clientName: string } | { ok: false; message: string } {
  if (!isAllowedOAuthRedirectUri(redirectUri)) {
    return { ok: false, message: "Invalid or disallowed redirect_uri." };
  }
  const trimmed = clientId.trim();
  if (!trimmed || trimmed.length > 1500) {
    return { ok: false, message: "Invalid client_id." };
  }

  if (trimmed.startsWith(CLIENT_ID_PREFIX)) {
    const body = trimmed.slice(CLIENT_ID_PREFIX.length);
    const dot = body.lastIndexOf(".");
    if (dot <= 0) return { ok: false, message: "Malformed client_id." };
    const payloadB64 = body.slice(0, dot);
    const sig = body.slice(dot + 1);
    const expected = hmacSign("mcp-client", payloadB64);
    if (!safeEqual(sig, expected)) {
      return { ok: false, message: "Invalid client_id signature." };
    }
    try {
      const parsed = JSON.parse(
        Buffer.from(payloadB64, "base64url").toString("utf8"),
      ) as DynamicClientPayload;
      if (!Array.isArray(parsed.r) || !parsed.r.includes(redirectUri)) {
        return { ok: false, message: "redirect_uri is not registered for this client." };
      }
      return { ok: true, clientName: parsed.n || "AI Assistant" };
    } catch {
      return { ok: false, message: "Corrupted client_id." };
    }
  }

  // Fallback for static/pre-configured clients (e.g. Claude / ChatGPT using a
  // fixed client_id with an HTTPS redirect_uri on claude.ai / chatgpt.com).
  let host = "";
  try {
    host = new URL(redirectUri).hostname.toLowerCase();
  } catch {
    return { ok: false, message: "Invalid redirect_uri." };
  }
  const label = host.includes("claude")
    ? "Claude"
    : host.includes("chatgpt") || host.includes("openai")
      ? "ChatGPT"
      : host.includes("cursor")
        ? "Cursor"
        : host === "localhost" || host === "127.0.0.1"
          ? "Local MCP Client"
          : trimmed.slice(0, 48);
  return { ok: true, clientName: label };
}

interface AuthCodePayload {
  uid: string;
  cid: string;
  cn: string;
  ru: string;
  cc: string;
  sc: McpScope[];
  exp: number;
  jti: string;
}

/** Issue a short-lived (5-minute) HMAC-SHA256 authorization code bound to PKCE. */
export function issueAuthorizationCode(input: {
  userId: string;
  clientId: string;
  clientName: string;
  redirectUri: string;
  codeChallenge: string;
  scopes: McpScope[];
}): string {
  const payload: AuthCodePayload = {
    uid: input.userId,
    cid: input.clientId,
    cn: input.clientName.slice(0, 64),
    ru: input.redirectUri,
    cc: input.codeChallenge,
    sc: normalizeMcpScopes(input.scopes),
    exp: Date.now() + AUTH_CODE_TTL_MS,
    jti: randomBytes(12).toString("base64url"),
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = hmacSign("mcp-code", payloadB64);
  return `${AUTH_CODE_PREFIX}${payloadB64}.${sig}`;
}

/** Verify authorization code signature, expiry, client binding, and PKCE S256. */
export function verifyAuthorizationCode(input: {
  code: string;
  clientId?: string;
  redirectUri?: string;
  codeVerifier: string;
}):
  | {
      ok: true;
      userId: string;
      clientName: string;
      scopes: McpScope[];
    }
  | { ok: false; error: string; description: string } {
  const code = input.code.trim();
  if (!code.startsWith(AUTH_CODE_PREFIX)) {
    return { ok: false, error: "invalid_grant", description: "Malformed authorization code." };
  }
  const body = code.slice(AUTH_CODE_PREFIX.length);
  const dot = body.lastIndexOf(".");
  if (dot <= 0) {
    return { ok: false, error: "invalid_grant", description: "Malformed authorization code." };
  }
  const payloadB64 = body.slice(0, dot);
  const sig = body.slice(dot + 1);
  const expected = hmacSign("mcp-code", payloadB64);
  if (!safeEqual(sig, expected)) {
    return { ok: false, error: "invalid_grant", description: "Invalid authorization code signature." };
  }

  let parsed: AuthCodePayload;
  try {
    parsed = JSON.parse(
      Buffer.from(payloadB64, "base64url").toString("utf8"),
    ) as AuthCodePayload;
  } catch {
    return { ok: false, error: "invalid_grant", description: "Corrupted authorization code." };
  }

  if (!parsed.exp || Date.now() > parsed.exp) {
    return { ok: false, error: "invalid_grant", description: "Authorization code has expired." };
  }
  if (input.clientId && parsed.cid !== input.clientId.trim()) {
    return { ok: false, error: "invalid_grant", description: "client_id mismatch." };
  }
  if (input.redirectUri && parsed.ru !== input.redirectUri.trim()) {
    return { ok: false, error: "invalid_grant", description: "redirect_uri mismatch." };
  }

  // PKCE S256 verification (mandatory in OAuth 2.1)
  const verifier = input.codeVerifier.trim();
  if (verifier.length < 43 || verifier.length > 128) {
    return { ok: false, error: "invalid_grant", description: "Invalid PKCE code_verifier." };
  }
  const computedChallenge = createHash("sha256").update(verifier, "ascii").digest("base64url");
  if (!safeEqual(computedChallenge, parsed.cc)) {
    return { ok: false, error: "invalid_grant", description: "PKCE code_verifier verification failed." };
  }

  return {
    ok: true,
    userId: parsed.uid,
    clientName: parsed.cn || "AI Assistant",
    scopes: normalizeMcpScopes(parsed.sc),
  };
}

export function buildProtectedResourceMetadata(origin: string) {
  return {
    resource: `${origin}/api/mcp`,
    authorization_servers: [origin],
    scopes_supported: ["read", "write", "send"],
    bearer_methods_supported: ["header"],
    resource_name: "AusbildungsWeg MCP Server",
    resource_documentation: `${origin}/settings/profile#mcp`,
  };
}

export function buildAuthorizationServerMetadata(origin: string) {
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/mcp/authorize`,
    token_endpoint: `${origin}/api/mcp/oauth/token`,
    registration_endpoint: `${origin}/api/mcp/oauth/register`,
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code"],
    token_endpoint_auth_methods_supported: ["none", "client_secret_post"],
    code_challenge_methods_supported: ["S256"],
    scopes_supported: ["read", "write", "send"],
    service_documentation: `${origin}/settings/profile#mcp`,
  };
}
