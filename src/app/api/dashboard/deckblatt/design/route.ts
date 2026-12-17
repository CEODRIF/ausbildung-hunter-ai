import "server-only";

import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUserAndProfile } from "@/lib/auth";
import { checkRateLimit, tooManyRequests } from "@/lib/rate-limit";
import { generateDeckblattStudioDesign } from "@/lib/deckblatt-studio/ai-engine";

export const runtime = "nodejs";
export const maxDuration = 30;

const requestSchema = z.object({
  fieldId: z.string().trim().min(1).max(64),
  customProfession: z.string().trim().max(120).optional().default(""),
  applicationMode: z.enum(["ausbildung", "arbeit"]).default("ausbildung"),
  templateId: z.string().trim().min(1).max(32).default("auto"),
  targetCompany: z.string().trim().max(120).optional().default(""),
  skills: z.array(z.string().trim().max(80)).max(12).optional().default([]),
  useAiBackdrop: z.boolean().optional().default(true),
});

/**
 * POST /api/dashboard/deckblatt/design
 *
 * Auth-guarded, rate-limited hybrid AI design endpoint for /dashboard/deckblatt.
 * Combines 20 built-in German Deckblatt templates with economical cached AI
 * backdrop textures (canonical Pollinations image provider) and concise German
 * cover highlights (secondary Gemini keys). Never accepts or forwards PII/photos.
 */
export async function POST(request: Request) {
  const { user, profile } = await getCurrentUserAndProfile();
  if (!user || !profile || profile.account_status !== "active") {
    return NextResponse.json({ code: "unauthorized" }, { status: 401 });
  }

  const limited = await checkRateLimit("deckblatt_generate", user.id);
  if (!limited.allowed) {
    return tooManyRequests(limited);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ code: "invalid_request" }, { status: 400 });
  }

  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ code: "validation" }, { status: 400 });
  }

  try {
    const result = await generateDeckblattStudioDesign(parsed.data);
    return NextResponse.json(result, { status: 200 });
  } catch {
    return NextResponse.json({ code: "design_failed" }, { status: 500 });
  }
}
