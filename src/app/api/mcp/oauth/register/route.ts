import { NextResponse } from "next/server";
import { z } from "zod";
import {
  buildOAuthCorsHeaders,
  isAllowedOAuthRedirectUri,
  issueDynamicClientId,
} from "@/lib/mcp/oauth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const registerSchema = z.object({
  client_name: z.string().trim().max(100).optional(),
  redirect_uris: z.array(z.string().trim().min(1).max(512)).min(1).max(10),
  grant_types: z.array(z.string()).optional(),
  response_types: z.array(z.string()).optional(),
  token_endpoint_auth_method: z.string().optional(),
});

export async function OPTIONS(request: Request) {
  return new NextResponse(null, { status: 204, headers: buildOAuthCorsHeaders(request) });
}

/**
 * RFC 7591 Dynamic Client Registration for Claude.ai, ChatGPT, MCP Inspector, etc.
 */
export async function POST(request: Request) {
  const headers = buildOAuthCorsHeaders(request);

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json(
      { error: "invalid_client_metadata", error_description: "Invalid JSON body." },
      { status: 400, headers },
    );
  }

  const parsed = registerSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid_client_metadata", error_description: "redirect_uris array is required." },
      { status: 400, headers },
    );
  }

  const validUris = parsed.data.redirect_uris.filter(isAllowedOAuthRedirectUri);
  if (validUris.length === 0) {
    return NextResponse.json(
      {
        error: "invalid_redirect_uri",
        error_description: "All redirect_uris must be valid HTTPS (or localhost) URLs without fragments.",
      },
      { status: 400, headers },
    );
  }

  const issued = issueDynamicClientId({
    clientName: parsed.data.client_name ?? "AI Assistant",
    redirectUris: validUris,
  });

  return NextResponse.json(
    {
      client_id: issued.clientId,
      client_name: issued.clientName,
      redirect_uris: issued.redirectUris,
      grant_types: ["authorization_code"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      client_id_issued_at: Math.floor(Date.now() / 1000),
    },
    { status: 201, headers },
  );
}
