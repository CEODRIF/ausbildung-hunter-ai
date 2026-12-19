import { NextResponse } from "next/server";
import { authenticateMcpRequest } from "@/lib/mcp/tokens";
import { getMcpPublicOrigin } from "@/lib/mcp/oauth";
import {
  MCP_DEFAULT_PROTOCOL_VERSION,
  MCP_SERVER_INFO,
  MCP_SUPPORTED_VERSIONS,
  handleMcpRpcMessage,
  type JsonRpcResponse,
} from "@/lib/mcp/protocol";
import { checkRateLimit, rateLimitHeaders } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_BATCH_SIZE = 20;

function corsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get("origin");
  return {
    "access-control-allow-origin": origin || "*",
    "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
    "access-control-allow-headers":
      "Content-Type, Authorization, X-API-Key, Accept, Mcp-Session-Id, MCP-Protocol-Version",
    "access-control-expose-headers": "Mcp-Session-Id, MCP-Protocol-Version, WWW-Authenticate",
    "cache-control": "no-store",
    vary: "Origin, Accept",
  };
}

function wwwAuthenticateHeader(request: Request): string {
  const origin = getMcpPublicOrigin(request);
  return `Bearer realm="ausbildungsweg-mcp", resource_metadata="${origin}/.well-known/oauth-protected-resource", scope="read write send"`;
}

/**
 * OPTIONS /api/mcp — CORS preflight for web-based AI apps & MCP inspectors.
 */
export async function OPTIONS(request: Request) {
  return new NextResponse(null, {
    status: 204,
    headers: corsHeaders(request),
  });
}

/**
 * GET /api/mcp — Server discovery info.
 * If an MCP client probes via `Accept: text/event-stream`:
 *  - without valid auth → 401 + RFC 9728 `WWW-Authenticate` so Claude/ChatGPT
 *    immediately discover OAuth 2.1;
 *  - with valid auth → 405 per Streamable HTTP spec for stateless servers.
 */
export async function GET(request: Request) {
  const accept = request.headers.get("accept") ?? "";
  if (accept.includes("text/event-stream")) {
    if (!request.headers.has("authorization") && !request.headers.has("x-api-key")) {
      return NextResponse.json(
        {
          jsonrpc: "2.0",
          id: null,
          error: { code: -32001, message: "Authentication required." },
        },
        {
          status: 401,
          headers: {
            ...corsHeaders(request),
            "www-authenticate": wwwAuthenticateHeader(request),
          },
        },
      );
    }
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: null,
        error: {
          code: -32000,
          message: "Stateless MCP server: send JSON-RPC requests via POST /api/mcp.",
        },
      },
      { status: 405, headers: { ...corsHeaders(request), allow: "POST, OPTIONS, DELETE" } },
    );
  }

  return NextResponse.json(
    {
      server: MCP_SERVER_INFO,
      protocolVersions: MCP_SUPPORTED_VERSIONS,
      transport: "streamable-http",
      endpoint: "/api/mcp",
      authentication: {
        type: "oauth2+bearer",
        oauthMetadata: "/.well-known/oauth-protected-resource",
        header: "Authorization: Bearer aw_mcp_...",
        manageKeysUrl: "/settings/profile#mcp",
      },
    },
    { status: 200, headers: corsHeaders(request) },
  );
}

/**
 * DELETE /api/mcp — Stateless session teardown acknowledgment (Streamable HTTP spec).
 */
export async function DELETE(request: Request) {
  return new NextResponse(null, {
    status: 204,
    headers: corsHeaders(request),
  });
}

/**
 * POST /api/mcp — Authenticated, per-user MCP Streamable HTTP JSON-RPC 2.0 endpoint.
 * Supports single messages and bounded JSON-RPC batches (max 20).
 */
export async function POST(request: Request) {
  const headers = corsHeaders(request);

  const auth = await authenticateMcpRequest(request.headers);
  if (!auth.ok) {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: null,
        error: {
          code: -32001,
          message: auth.message,
          data: { code: auth.code },
        },
      },
      {
        status: auth.status,
        headers: {
          ...headers,
          "www-authenticate": wwwAuthenticateHeader(request),
        },
      },
    );
  }

  const limited = await checkRateLimit("mcp_request", auth.user.userId);
  if (!limited.allowed) {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: null,
        error: {
          code: -32029,
          message: "Rate limit exceeded for MCP requests. Please wait a few seconds.",
        },
      },
      {
        status: 429,
        headers: {
          ...headers,
          "retry-after": String(Math.max(1, limited.retryAfterSeconds)),
          ...rateLimitHeaders(limited),
        },
      },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "Parse error: invalid JSON body." },
      },
      { status: 400, headers },
    );
  }

  const rlHeaders = rateLimitHeaders(limited);
  const responseHeaders: Record<string, string> = {
    ...headers,
    ...rlHeaders,
    "mcp-protocol-version": MCP_DEFAULT_PROTOCOL_VERSION,
  };

  if (Array.isArray(body)) {
    if (body.length === 0 || body.length > MAX_BATCH_SIZE) {
      return NextResponse.json(
        {
          jsonrpc: "2.0",
          id: null,
          error: {
            code: -32600,
            message: `Invalid Request: batch size must be between 1 and ${MAX_BATCH_SIZE}.`,
          },
        },
        { status: 400, headers: responseHeaders },
      );
    }

    const results: JsonRpcResponse[] = [];
    for (const item of body) {
      const res = await handleMcpRpcMessage(item, auth.user);
      if (res) results.push(res);
    }
    if (results.length === 0) {
      return new NextResponse(null, { status: 202, headers: responseHeaders });
    }
    return NextResponse.json(results, { status: 200, headers: responseHeaders });
  }

  const single = await handleMcpRpcMessage(body, auth.user);
  if (!single) {
    return new NextResponse(null, { status: 202, headers: responseHeaders });
  }

  return NextResponse.json(single, { status: 200, headers: responseHeaders });
}
