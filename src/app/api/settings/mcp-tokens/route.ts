import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUserAndProfile } from "@/lib/auth";
import {
  createMcpToken,
  listMcpTokens,
  revokeMcpToken,
} from "@/lib/mcp/tokens";
import { checkRateLimit, tooManyRequests } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const createSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    scopes: z.array(z.enum(["read", "write", "send"])).min(1).max(3).optional(),
    expiresInDays: z.number().int().min(1).max(365).nullable().optional(),
  })
  .strict();

const deleteSchema = z
  .object({
    tokenId: z.string().uuid(),
  })
  .strict();

async function requireActiveUser() {
  const { user, profile } = await getCurrentUserAndProfile();
  if (!user || !profile || profile.account_status !== "active") return null;
  return user;
}

export async function GET() {
  const user = await requireActiveUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const res = await listMcpTokens(user.id);
  if (!res.ok) {
    return NextResponse.json({ error: res.message, code: res.code }, { status: 500 });
  }
  return NextResponse.json(res.value, {
    headers: { "cache-control": "no-store" },
  });
}

export async function POST(request: Request) {
  const user = await requireActiveUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const limited = await checkRateLimit("mcp_token_manage", user.id);
  if (!limited.allowed) return tooManyRequests(limited);

  let body: z.infer<typeof createSchema>;
  try {
    body = createSchema.parse(await request.json());
  } catch {
    return NextResponse.json(
      { error: "Invalid request payload.", code: "invalid_payload" },
      { status: 400 },
    );
  }

  const res = await createMcpToken(user.id, body);
  if (!res.ok) {
    const status =
      res.code === "token_limit_reached"
        ? 409
        : res.code === "schema_pending"
          ? 503
          : res.code === "invalid_name"
            ? 400
            : 500;
    return NextResponse.json({ error: res.message, code: res.code }, { status });
  }

  return NextResponse.json(res.value, {
    status: 201,
    headers: { "cache-control": "no-store" },
  });
}

export async function DELETE(request: Request) {
  const user = await requireActiveUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const limited = await checkRateLimit("mcp_token_manage", user.id);
  if (!limited.allowed) return tooManyRequests(limited);

  let body: z.infer<typeof deleteSchema>;
  try {
    body = deleteSchema.parse(await request.json());
  } catch {
    return NextResponse.json(
      { error: "Invalid tokenId.", code: "invalid_payload" },
      { status: 400 },
    );
  }

  const res = await revokeMcpToken(user.id, body.tokenId);
  if (!res.ok) {
    const status = res.code === "not_found" ? 404 : res.code === "schema_pending" ? 503 : 500;
    return NextResponse.json({ error: res.message, code: res.code }, { status });
  }

  return NextResponse.json(res.value, {
    headers: { "cache-control": "no-store" },
  });
}
