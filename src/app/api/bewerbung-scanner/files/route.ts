import { NextResponse } from "next/server";
import { isSessionProfileActive } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { checkRateLimit, tooManyRequests } from "@/lib/rate-limit";
import { uploadAIFile } from "@/lib/ai-service";
import { sanitizePublicError } from "@/lib/ai-security";

export const runtime = "nodejs";
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !(await isSessionProfileActive(supabase, user.id)))
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  // Shares the ai_upload budget with /api/ai/files (same user, same cost).
  const limited = await checkRateLimit("ai_upload", user.id);
  if (!limited.allowed) return tooManyRequests(limited);
  const formData = await request.formData();
  const file = formData.get("file");
  if (!(file instanceof File))
    return NextResponse.json({ error: "File is required." }, { status: 400 });
  if (file.size <= 0 || file.size > 10 * 1024 * 1024) {
    return NextResponse.json(
      { error: "Files must be 10 MB or smaller." },
      { status: 400 },
    );
  }
  try {
    const result = await uploadAIFile(file);
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      { error: sanitizePublicError(error, "Upload failed.") },
      { status: 400 },
    );
  }
}
