import { NextResponse } from "next/server";
import {
  buildOAuthCorsHeaders,
  verifyAuthorizationCode,
} from "@/lib/mcp/oauth";
import {
  MCP_MAX_ACTIVE_TOKENS,
  createMcpToken,
  listMcpTokens,
  revokeMcpToken,
} from "@/lib/mcp/tokens";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function OPTIONS(request: Request) {
  return new NextResponse(null, { status: 204, headers: buildOAuthCorsHeaders(request) });
}

async function parseTokenBody(request: Request): Promise<Record<string, string>> {
  const ct = (request.headers.get("content-type") ?? "").toLowerCase();
  if (ct.includes("application/json")) {
    const json = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(json)) {
      if (typeof v === "string") out[k] = v;
    }
    return out;
  }
  const text = await request.text();
  const sp = new URLSearchParams(text);
  const out: Record<string, string> = {};
  sp.forEach((v, k) => {
    out[k] = v;
  });
  return out;
}

/**
 * OAuth 2.1 Token Endpoint (/api/mcp/oauth/token) — exchanges a signed,
 * PKCE-verified authorization code for a real personal `aw_mcp_...` Bearer token
 * stored in `public.user_mcp_tokens` (visible & revocable in /settings/mcp).
 */
export async function POST(request: Request) {
  const headers = buildOAuthCorsHeaders(request);

  const params = await parseTokenBody(request);
  const grantType = params.grant_type ?? "";
  if (grantType !== "authorization_code") {
    return NextResponse.json(
      {
        error: "unsupported_grant_type",
        error_description: "Only grant_type=authorization_code is supported.",
      },
      { status: 400, headers },
    );
  }

  const code = params.code ?? "";
  const codeVerifier = params.code_verifier ?? "";
  if (!code || !codeVerifier) {
    return NextResponse.json(
      {
        error: "invalid_request",
        error_description: "code and code_verifier (PKCE) are required.",
      },
      { status: 400, headers },
    );
  }

  let clientId = params.client_id || undefined;
  if (!clientId) {
    const authHeader = request.headers.get("authorization") ?? "";
    if (authHeader.toLowerCase().startsWith("basic ")) {
      try {
        const decoded = Buffer.from(authHeader.slice(6).trim(), "base64").toString("utf8");
        const colon = decoded.indexOf(":");
        if (colon > 0) clientId = decodeURIComponent(decoded.slice(0, colon));
      } catch {
        /* ignore malformed basic header */
      }
    }
  }

  const verified = verifyAuthorizationCode({
    code,
    clientId,
    redirectUri: params.redirect_uri || undefined,
    codeVerifier,
  });
  if (!verified.ok) {
    return NextResponse.json(
      { error: verified.error, error_description: verified.description },
      { status: 400, headers },
    );
  }

  // If the user is at the 5-key ceiling, gracefully rotate out the oldest key
  // (preferring an older key with the same client name) so reconnecting Claude
  // or ChatGPT always succeeds seamlessly.
  const existing = await listMcpTokens(verified.userId);
  if (existing.ok && !existing.value.schemaPending && existing.value.tokens.length >= MCP_MAX_ACTIVE_TOKENS) {
    const sameClient = [...existing.value.tokens]
      .reverse()
      .find((t) => t.name.toLowerCase() === verified.clientName.toLowerCase());
    const oldest = sameClient ?? existing.value.tokens[existing.value.tokens.length - 1];
    if (oldest) {
      await revokeMcpToken(verified.userId, oldest.id);
    }
  }

  const created = await createMcpToken(verified.userId, {
    name: verified.clientName,
    scopes: verified.scopes,
    expiresInDays: 90,
  });
  if (!created.ok) {
    const status = created.code === "schema_pending" ? 503 : 500;
    return NextResponse.json(
      { error: "server_error", error_description: created.message },
      { status, headers },
    );
  }

  return NextResponse.json(
    {
      access_token: created.value.rawToken,
      token_type: "Bearer",
      expires_in: 90 * 86_400,
      scope: verified.scopes.join(" "),
    },
    { status: 200, headers },
  );
}
