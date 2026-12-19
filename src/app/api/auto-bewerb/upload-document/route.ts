import { NextResponse } from "next/server";
import { z } from "zod";
import {
  checkRateLimit,
  rateLimitHeaders,
  tooManyRequests,
} from "@/lib/rate-limit";
import {
  deleteAutoBewerbAttachment,
  renameAutoBewerbAttachment,
  uploadAutoBewerbAttachment,
} from "@/lib/auto-bewerb/engine";
import { isSessionProfileActive } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_DOCUMENT_UPLOAD_BYTES = 15 * 1024 * 1024;
const renameAttachmentSchema = z
  .object({
    attachmentId: z.string().uuid(),
    name: z.string().trim().min(1).max(160),
  })
  .strict();
const deleteAttachmentSchema = z
  .object({
    attachmentId: z.string().uuid(),
  })
  .strict();

/**
 * AUTO BEWERB — Step 3: supporting-document library (user-level, reusable).
 *
 *  - POST multipart {file, category} — magic-byte validated, plan-size-capped,
 *    stored PRIVATE in `application-attachments` (the same secure bucket as
 *    every other user document). Identical bytes (sha256) reuse the stored
 *    row — no duplicate objects, no duplicate library entries.
 *  - PATCH {attachmentId, name} — rename (display name only).
 *  - DELETE {attachmentId} — removes the storage object + row (owner only).
 *
 * Files are never publicly addressable: no signed URLs, no public bucket,
 * and the only consumer is the ownership-checked email dispatch path.
 * The step is OPTIONAL — the workflow continues without documents.
 */

async function authedUser() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !(await isSessionProfileActive(supabase, user.id))) return null;
  return user;
}

const STATUS_BY_CODE: Record<string, number> = {
  schema_pending: 503,
  not_found: 404,
  invalid_file_type: 415,
  file_too_large: 413,
  storage_error: 502,
};

function opResponse(op: { ok: boolean; code?: string; message?: string; value?: unknown }, headers?: Record<string, string>) {
  if (op.ok) return NextResponse.json(op.value ?? {}, headers ? { headers } : undefined);
  return NextResponse.json(
    { error: op.message ?? "Operation failed.", code: op.code },
    { status: STATUS_BY_CODE[op.code ?? ""] ?? 400 },
  );
}

export async function POST(request: Request) {
  const user = await authedUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  // Shares the ai_upload burst budget (same cost profile: buffered + sniffed).
  const limited = await checkRateLimit("ai_upload", user.id);
  if (!limited.allowed) return tooManyRequests(limited);

  const formData = await request.formData();
  const file = formData.get("file");
  const rawCategory = formData.get("category");
  const category = typeof rawCategory === "string" ? rawCategory : "other";
  if (!(file instanceof File) || file.size < 1) {
    return NextResponse.json({ error: "Bitte eine Datei hochladen." }, { status: 400 });
  }
  if (file.size > MAX_DOCUMENT_UPLOAD_BYTES) {
    return NextResponse.json(
      { error: "Datei ist zu groß.", code: "file_too_large" },
      { status: 413 },
    );
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const op = await uploadAutoBewerbAttachment(user.id, {
    name: file.name,
    buffer,
    category,
  });
  return opResponse(op, op.ok ? rateLimitHeaders(limited) : undefined);
}

export async function PATCH(request: Request) {
  const user = await authedUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await request.json().catch(() => null);
  const parsed = renameAttachmentSchema.safeParse(body);
  if (!parsed.success)
    return NextResponse.json({ error: "attachmentId and name are required." }, { status: 400 });
  return opResponse(
    await renameAutoBewerbAttachment(
      user.id,
      parsed.data.attachmentId,
      parsed.data.name,
    ),
  );
}

export async function DELETE(request: Request) {
  const user = await authedUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await request.json().catch(() => null);
  const parsed = deleteAttachmentSchema.safeParse(body);
  if (!parsed.success)
    return NextResponse.json({ error: "attachmentId is required." }, { status: 400 });
  return opResponse(
    await deleteAutoBewerbAttachment(user.id, parsed.data.attachmentId),
  );
}
