import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUserAndProfile } from "@/lib/auth";
import { deleteScan, updateCandidateProfile } from "@/lib/bewerbung-scanner";
import { candidateProfileSchema } from "@/lib/bewerbung-schema";
import { sanitizePublicError } from "@/lib/ai-security";
import { checkRateLimit, tooManyRequests } from "@/lib/rate-limit";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const patchProfileBodySchema = z
  .object({
    profile: candidateProfileSchema,
  })
  .strict();

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { user, profile } = await getCurrentUserAndProfile();
  if (!user || !profile || profile.account_status !== "active")
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const limited = await checkRateLimit("scanner_manage", user.id);
  if (!limited.allowed) return tooManyRequests(limited);

  const id = (await params).id;
  if (!UUID_RE.test(id))
    return NextResponse.json({ error: "Scan not found." }, { status: 404 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid candidate profile." },
      { status: 400 },
    );
  }
  const parsed = patchProfileBodySchema.safeParse(body);
  if (!parsed.success)
    return NextResponse.json(
      { error: "Invalid candidate profile." },
      { status: 400 },
    );
  try {
    const updated = await updateCandidateProfile(id, parsed.data.profile);
    return NextResponse.json(updated);
  } catch (error) {
    return NextResponse.json(
      {
        error: sanitizePublicError(error, "Unable to save profile."),
      },
      { status: 400 },
    );
  }
}

/** Phase 16 — item-level erasure: delete the scan, its candidate
 *  profile (cascade), its scan-file rows (cascade), and any uploaded
 *  files that no other scan references (row + storage object). */
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { user, profile } = await getCurrentUserAndProfile();
  if (!user || !profile || profile.account_status !== "active")
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const limited = await checkRateLimit("scanner_manage", user.id);
  if (!limited.allowed) return tooManyRequests(limited);

  const id = (await params).id;
  if (!UUID_RE.test(id))
    return NextResponse.json({ error: "Scan not found." }, { status: 404 });
  try {
    const result = await deleteScan(id);
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    if (error instanceof Error && error.message === "Scan not found.")
      return NextResponse.json({ error: error.message }, { status: 404 });
    return NextResponse.json(
      { error: "Unable to delete scan." },
      { status: 500 },
    );
  }
}
