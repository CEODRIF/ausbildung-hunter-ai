import { NextResponse } from "next/server";
import { isSessionProfileActive } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { checkRateLimit, tooManyRequests } from "@/lib/rate-limit";
import {
  manualScanRequestBodySchema,
  scanRequestBodySchema,
} from "@/lib/bewerbung-schema";
import { createScan } from "@/lib/bewerbung-scanner";
import {
  runManualScan,
  runScan,
  SCANNER_FEATURE_DISABLED,
  SCANNER_QUOTA_EXHAUSTED,
  SCANNER_QUOTA_UNAVAILABLE,
} from "@/lib/bewerbung-scan";
import {
  normalizeManualProfile,
  validateManualProfile,
} from "@/lib/auto-bewerb/manual-profile";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !(await isSessionProfileActive(supabase, user.id)))
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  // One scan = up to 10 documents or one full manual profile analyzed in a
  // single synchronous run. The scanner quota is the primary gate; this caps bursts.
  const limited = await checkRateLimit("scanner_scan", user.id);
  if (!limited.allowed) return tooManyRequests(limited);

  const rawBody: unknown = await request.json().catch(() => ({}));
  const isManualPayload =
    rawBody !== null &&
    typeof rawBody === "object" &&
    !Array.isArray(rawBody) &&
    "profile" in rawBody;

  if (isManualPayload) {
    const parsedManual = manualScanRequestBodySchema.safeParse(rawBody);
    if (!parsedManual.success) {
      return NextResponse.json(
        { error: "Please complete all required profile sections before scanning." },
        { status: 400 },
      );
    }
    const normalized = normalizeManualProfile({
      ...parsedManual.data.profile,
      goal: parsedManual.data.goal,
    });
    const check = validateManualProfile(normalized);
    if (!check.valid) {
      return NextResponse.json(
        {
          error: "Please complete all required profile sections before scanning.",
          missing: check.missing,
        },
        { status: 400 },
      );
    }
    try {
      const { scanId } = await runManualScan(parsedManual.data.goal, normalized);
      return NextResponse.json({ scanId });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Scan failed.";
      if (message === SCANNER_QUOTA_EXHAUSTED)
        return NextResponse.json(
          { error: message, code: "quota_exhausted" },
          { status: 429 },
        );
      if (message === SCANNER_FEATURE_DISABLED)
        return NextResponse.json(
          { error: message, code: "feature_disabled" },
          { status: 403 },
        );
      if (message === SCANNER_QUOTA_UNAVAILABLE)
        return NextResponse.json(
          { error: message, code: "quota_unavailable" },
          { status: 503 },
        );
      return NextResponse.json({ error: message }, { status: 400 });
    }
  }

  const parsed = scanRequestBodySchema.safeParse(rawBody);
  if (!parsed.success)
    return NextResponse.json(
      { error: "Upload between 1 and 10 supported files." },
      { status: 400 },
    );
  try {
    const scanId = await createScan(parsed.data.goal, parsed.data.files);
    await runScan(scanId);
    return NextResponse.json({ scanId });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Scan failed.";
    // Canonical deny statuses (consistent with /api/ai/cover-letter):
    // quota exhaustion 429, plan denial 403, unverifiable state 503.
    if (message === SCANNER_QUOTA_EXHAUSTED)
      return NextResponse.json(
        { error: message, code: "quota_exhausted" },
        { status: 429 },
      );
    if (message === SCANNER_FEATURE_DISABLED)
      return NextResponse.json(
        { error: message, code: "feature_disabled" },
        { status: 403 },
      );
    if (message === SCANNER_QUOTA_UNAVAILABLE)
      return NextResponse.json(
        { error: message, code: "quota_unavailable" },
        { status: 503 },
      );
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
