import { describe, expect, it, vi } from "vitest";
import {
  MCP_TOKEN_PREFIX,
  extractMcpTokenFromHeaders,
  generateMcpToken,
  hashMcpToken,
  hasMcpScope,
  normalizeMcpScopes,
  type AuthenticatedMcpUser,
} from "@/lib/mcp/tokens";
import { handleMcpRpcMessage } from "@/lib/mcp/protocol";
import { MCP_TOOLS } from "@/lib/mcp/tools";
import { isCsrfExemptApiPath, validateApiCsrfRequest } from "@/lib/security/csrf";

vi.mock("server-only", () => ({}));

function fakeUser(scopes: AuthenticatedMcpUser["scopes"]): AuthenticatedMcpUser {
  return {
    userId: "user-123",
    tokenId: "tok-123",
    tokenName: "Claude Desktop",
    scopes,
    email: "candidate@example.de",
    fullName: "Mustapha Drif",
  };
}

describe("MCP personal access tokens & security", () => {
  it("generates high-entropy aw_mcp_ tokens with deterministic SHA-256 hashes", () => {
    const a = generateMcpToken();
    const b = generateMcpToken();
    expect(a.rawToken.startsWith(MCP_TOKEN_PREFIX)).toBe(true);
    expect(a.rawToken.length).toBeGreaterThanOrEqual(48);
    expect(a.tokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(a.tokenHash).toBe(hashMcpToken(a.rawToken));
    expect(a.tokenPrefix).toBe(a.rawToken.slice(0, 15));
    expect(a.rawToken).not.toBe(b.rawToken);
    expect(a.tokenHash).not.toBe(b.tokenHash);
  });

  it("extracts valid Bearer and X-API-Key tokens and rejects malformed headers", () => {
    const { rawToken } = generateMcpToken();
    expect(
      extractMcpTokenFromHeaders(new Headers({ authorization: `Bearer ${rawToken}` })),
    ).toBe(rawToken);
    expect(
      extractMcpTokenFromHeaders(new Headers({ "x-api-key": rawToken })),
    ).toBe(rawToken);
    expect(
      extractMcpTokenFromHeaders(new Headers({ authorization: "Bearer invalid_prefix" })),
    ).toBeNull();
    expect(extractMcpTokenFromHeaders(new Headers())).toBeNull();
  });

  it("normalizes scopes cleanly (read always included, send implies write)", () => {
    expect(normalizeMcpScopes(["read"])).toEqual(["read"]);
    expect(normalizeMcpScopes(["write"])).toEqual(["read", "write"]);
    expect(normalizeMcpScopes(["send"])).toEqual(["read", "write", "send"]);
    expect(hasMcpScope(["read"], "write")).toBe(false);
    expect(hasMcpScope(["read", "write"], "send")).toBe(false);
    expect(hasMcpScope(["read", "write", "send"], "send")).toBe(true);
  });

  it("exempts /api/mcp from cookie CSRF checks while keeping /api/settings/mcp-tokens protected", () => {
    expect(isCsrfExemptApiPath("/api/mcp")).toBe(true);
    expect(isCsrfExemptApiPath("/api/settings/mcp-tokens")).toBe(false);

    const mcpCrossOrigin = validateApiCsrfRequest({
      method: "POST",
      pathname: "/api/mcp",
      requestOrigin: "https://ausbildungsweg.net",
      headers: new Headers({
        origin: "https://claude.ai",
        "sec-fetch-site": "cross-site",
      }),
    });
    expect(mcpCrossOrigin.ok).toBe(true);

    const tokenManageCrossOrigin = validateApiCsrfRequest({
      method: "POST",
      pathname: "/api/settings/mcp-tokens",
      requestOrigin: "https://ausbildungsweg.net",
      headers: new Headers({
        origin: "https://evil.example",
        "sec-fetch-site": "cross-site",
      }),
    });
    expect(tokenManageCrossOrigin.ok).toBe(false);
  });
});

describe("MCP Streamable HTTP JSON-RPC 2.0 protocol", () => {
  it("handles initialize, ping, notifications, prompts, and resources cleanly", async () => {
    const auth = fakeUser(["read", "write", "send"]);

    const init = await handleMcpRpcMessage(
      { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26" } },
      auth,
    );
    expect(init?.error).toBeUndefined();
    const initRes = init?.result as { protocolVersion: string; serverInfo: { name: string } };
    expect(initRes.protocolVersion).toBe("2025-03-26");
    expect(initRes.serverInfo.name).toBe("ausbildungsweg");

    // Notification returns null (202 Accepted upstream)
    const notif = await handleMcpRpcMessage(
      { jsonrpc: "2.0", method: "notifications/initialized" },
      auth,
    );
    expect(notif).toBeNull();

    const ping = await handleMcpRpcMessage({ jsonrpc: "2.0", id: 2, method: "ping" }, auth);
    expect(ping?.result).toEqual({});

    const prompts = await handleMcpRpcMessage(
      { jsonrpc: "2.0", id: 3, method: "prompts/list" },
      auth,
    );
    expect(((prompts?.result as { prompts: unknown[] }).prompts).length).toBeGreaterThanOrEqual(3);

    const resources = await handleMcpRpcMessage(
      { jsonrpc: "2.0", id: 4, method: "resources/list" },
      auth,
    );
    expect(((resources?.result as { resources: unknown[] }).resources).length).toBe(4);
  });

  it("filters tools/list strictly by the token's permission scopes", async () => {
    const readOnly = await handleMcpRpcMessage(
      { jsonrpc: "2.0", id: 1, method: "tools/list" },
      fakeUser(["read"]),
    );
    const readTools = (readOnly?.result as { tools: Array<{ name: string }> }).tools;
    expect(readTools.every((t) => MCP_TOOLS.find((m) => m.name === t.name)?.scope === "read")).toBe(true);
    expect(readTools.some((t) => t.name === "send_or_schedule_applications")).toBe(false);
    expect(readTools.some((t) => t.name === "add_company_manual")).toBe(false);

    const prepareOnly = await handleMcpRpcMessage(
      { jsonrpc: "2.0", id: 2, method: "tools/list" },
      fakeUser(["read", "write"]),
    );
    const prepTools = (prepareOnly?.result as { tools: Array<{ name: string }> }).tools;
    expect(prepTools.some((t) => t.name === "add_company_manual")).toBe(true);
    expect(prepTools.some((t) => t.name === "send_or_schedule_applications")).toBe(false);

    const full = await handleMcpRpcMessage(
      { jsonrpc: "2.0", id: 3, method: "tools/list" },
      fakeUser(["read", "write", "send"]),
    );
    const fullTools = (full?.result as { tools: Array<{ name: string }> }).tools;
    expect(fullTools.length).toBe(MCP_TOOLS.length);
  });

  it("enforces scope checks and explicit confirm:true safeguard on tools/call", async () => {
    // Read-only key cannot write
    const deniedWrite = await handleMcpRpcMessage(
      {
        jsonrpc: "2.0",
        id: 10,
        method: "tools/call",
        params: { name: "delete_companies", arguments: { companyIds: ["c1"] } },
      },
      fakeUser(["read"]),
    );
    const writeRes = deniedWrite?.result as { isError?: boolean; structuredContent?: { code?: string } };
    expect(writeRes.isError).toBe(true);
    expect(writeRes.structuredContent?.code).toBe("insufficient_scope");

    // Prepare-only key cannot send
    const deniedSend = await handleMcpRpcMessage(
      {
        jsonrpc: "2.0",
        id: 11,
        method: "tools/call",
        params: {
          name: "send_or_schedule_applications",
          arguments: { companyIds: ["c1"], confirm: true },
        },
      },
      fakeUser(["read", "write"]),
    );
    const sendRes = deniedSend?.result as { isError?: boolean; structuredContent?: { code?: string } };
    expect(sendRes.isError).toBe(true);
    expect(sendRes.structuredContent?.code).toBe("insufficient_scope");

    // Full key still requires explicit confirm:true before sending emails
    const unconfirmed = await handleMcpRpcMessage(
      {
        jsonrpc: "2.0",
        id: 12,
        method: "tools/call",
        params: {
          name: "send_or_schedule_applications",
          arguments: { companyIds: ["company-0001"], confirm: false },
        },
      },
      fakeUser(["read", "write", "send"]),
    );
    const unconfRes = unconfirmed?.result as { isError?: boolean; structuredContent?: { code?: string } };
    expect(unconfRes.isError).toBe(true);
    expect(unconfRes.structuredContent?.code).toBe("confirmation_required");
  });

  it("returns standard JSON-RPC errors for unknown methods and invalid envelopes", async () => {
    const auth = fakeUser(["read"]);
    const unknown = await handleMcpRpcMessage(
      { jsonrpc: "2.0", id: 99, method: "does/not/exist" },
      auth,
    );
    expect(unknown?.error?.code).toBe(-32601);

    const invalid = await handleMcpRpcMessage("not-an-object", auth);
    expect(invalid?.error?.code).toBe(-32600);
  });
});

describe("MCP OAuth 2.1 + PKCE + RFC 9728/8414/7591 discovery", () => {
  it("validates OAuth redirect URIs (HTTPS + localhost only, no fragments)", async () => {
    const { isAllowedOAuthRedirectUri } = await import("@/lib/mcp/oauth");
    expect(isAllowedOAuthRedirectUri("https://claude.ai/api/mcp/auth_callback")).toBe(true);
    expect(isAllowedOAuthRedirectUri("https://chatgpt.com/connector_platform_oauth_redirect")).toBe(true);
    expect(isAllowedOAuthRedirectUri("http://localhost:6274/oauth/callback")).toBe(true);
    expect(isAllowedOAuthRedirectUri("http://127.0.0.1:8787/cb")).toBe(true);
    expect(isAllowedOAuthRedirectUri("http://evil.example/cb")).toBe(false);
    expect(isAllowedOAuthRedirectUri("https://claude.ai/cb#frag")).toBe(false);
    expect(isAllowedOAuthRedirectUri("javascript:alert(1)")).toBe(false);
  });

  it("issues and verifies signed RFC 7591 dynamic client IDs and rejects tampered/unregistered redirects", async () => {
    const { issueDynamicClientId, resolveOAuthClient } = await import("@/lib/mcp/oauth");
    const issued = issueDynamicClientId({
      clientName: "Claude",
      redirectUris: ["https://claude.ai/api/mcp/auth_callback"],
    });
    expect(issued.clientId.startsWith("aw_client_")).toBe(true);

    const ok = resolveOAuthClient(issued.clientId, "https://claude.ai/api/mcp/auth_callback");
    expect(ok).toEqual({ ok: true, clientName: "Claude" });

    const wrongRedirect = resolveOAuthClient(issued.clientId, "https://evil.example/steal");
    expect(wrongRedirect.ok).toBe(false);

    const tampered = resolveOAuthClient(`${issued.clientId}x`, "https://claude.ai/api/mcp/auth_callback");
    expect(tampered.ok).toBe(false);
  });

  it("binds authorization codes to PKCE S256, client_id, and redirect_uri", async () => {
    const { createHash } = await import("node:crypto");
    const { issueAuthorizationCode, verifyAuthorizationCode } = await import("@/lib/mcp/oauth");

    const codeVerifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk-ausbildungsweg-pkce";
    const codeChallenge = createHash("sha256").update(codeVerifier, "ascii").digest("base64url");
    const code = issueAuthorizationCode({
      userId: "user-42",
      clientId: "aw_client_test",
      clientName: "Claude",
      redirectUri: "https://claude.ai/api/mcp/auth_callback",
      codeChallenge,
      scopes: ["read", "write", "send"],
    });

    const valid = verifyAuthorizationCode({
      code,
      clientId: "aw_client_test",
      redirectUri: "https://claude.ai/api/mcp/auth_callback",
      codeVerifier,
    });
    expect(valid).toEqual({
      ok: true,
      userId: "user-42",
      clientName: "Claude",
      scopes: ["read", "write", "send"],
    });

    // Wrong PKCE verifier fails
    expect(
      verifyAuthorizationCode({
        code,
        clientId: "aw_client_test",
        redirectUri: "https://claude.ai/api/mcp/auth_callback",
        codeVerifier: "wrong-verifier-value-that-is-at-least-43-characters-long-12345",
      }).ok,
    ).toBe(false);

    // Mismatched redirect_uri fails
    expect(
      verifyAuthorizationCode({
        code,
        clientId: "aw_client_test",
        redirectUri: "https://evil.example/cb",
        codeVerifier,
      }).ok,
    ).toBe(false);

    // Mismatched client_id fails
    expect(
      verifyAuthorizationCode({
        code,
        clientId: "different-client",
        redirectUri: "https://claude.ai/api/mcp/auth_callback",
        codeVerifier,
      }).ok,
    ).toBe(false);
  });

  it("builds RFC 9728 & RFC 8414 metadata and exempts /api/mcp/oauth/* from cookie CSRF", async () => {
    const {
      buildProtectedResourceMetadata,
      buildAuthorizationServerMetadata,
    } = await import("@/lib/mcp/oauth");
    const prm = buildProtectedResourceMetadata("https://ausbildungsweg.net");
    expect(prm.resource).toBe("https://ausbildungsweg.net/api/mcp");
    expect(prm.authorization_servers).toEqual(["https://ausbildungsweg.net"]);

    const asm = buildAuthorizationServerMetadata("https://ausbildungsweg.net");
    expect(asm.authorization_endpoint).toBe("https://ausbildungsweg.net/mcp/authorize");
    expect(asm.token_endpoint).toBe("https://ausbildungsweg.net/api/mcp/oauth/token");
    expect(asm.registration_endpoint).toBe("https://ausbildungsweg.net/api/mcp/oauth/register");
    expect(asm.code_challenge_methods_supported).toEqual(["S256"]);

    expect(isCsrfExemptApiPath("/api/mcp/oauth/register")).toBe(true);
    expect(isCsrfExemptApiPath("/api/mcp/oauth/token")).toBe(true);
  });
});

