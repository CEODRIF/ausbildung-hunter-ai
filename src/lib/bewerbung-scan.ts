import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import {
  completeFeatureOp,
  releaseFeatureOp,
  reserveFeatureOp,
} from "@/lib/billing/entitlement-service";
import { getEntitlements } from "@/lib/billing/entitlements";
import { createAIProvider } from "@/lib/ai-provider";
import { buildFileContext } from "@/lib/ai-file-context";
import {
  candidateProfileSchema,
  type CandidateProfile,
} from "@/lib/bewerbung-schema";
import {
  emptyPrimarySections,
  isSuspiciouslySparse,
  normalizeAiProfileResponse,
  pickMoreComplete,
} from "@/lib/bewerbung-profile-normalize";
import {
  buildScannerPrompt,
  buildSparseRetryPrompt,
} from "@/lib/bewerbung-scanner-prompt";
import { PDF_PARSE_FAILED } from "@/lib/pdf-error";
import {
  activeUser,
  SCAN_PROFILE_INCOMPLETE,
  SCAN_UNEXPECTED_FAILED,
  type ScanGoal,
} from "@/lib/bewerbung-scanner";

/**
 * Heavy half of the Bewerbung Scanner: the document → AI-profile run.
 *
 * Split out of `bewerbung-scanner.ts` so the module keeps no link to
 * `@/lib/ai-file-context` (and therefore to the PDF parsing stack). Routes
 * that only read/delete/update scans must import from
 * `bewerbung-scanner.ts`; only this module may be imported where files are
 * actually parsed.
 */

/** Raw AI text → normalized object, with server-side diagnostics. Throws
 *  the user-safe schema error when no JSON object can be recovered. */
function extractAndNormalize(raw: string, goal: ScanGoal): unknown {
  try {
    return normalizeAiProfileResponse(raw, goal);
  } catch (jsonError) {
    console.error(
      "[bewerbung-scanner] AI returned no parseable JSON object:",
      jsonError instanceof Error ? jsonError.message : jsonError,
      "raw (truncated):",
      String(raw).slice(0, 2000),
    );
    throw new Error(
      "The AI response did not match the required profile schema.",
    );
  }
}

/** Long structured CV extraction gets a bigger per-request budget than the
 *  60s chat default (the function timeout in Vercel stays the backstop). */
const SCANNER_AI_TIMEOUT_MS = 180_000;
/** User-safe scanner quota messages (stored/surfaced verbatim). Exported so
 *  the route can map them to the canonical deny statuses (429/403/503)
 *  instead of a generic 400. */
export const SCANNER_QUOTA_EXHAUSTED =
  "Scanner limit reached for your current plan.";
export const SCANNER_FEATURE_DISABLED =
  "Scanner is not available on your current plan.";
export const SCANNER_QUOTA_UNAVAILABLE =
  "Scanner quota could not be verified. Please try again later.";

/** Messages that are already user-safe (stored verbatim, no code mapping). */
const SAFE_SCAN_MESSAGES = new Set([
  "Not authorized.",
  "Scan not found.",
  "Upload between 1 and 10 supported files.",
  "Unable to create scan.",
  "Unable to save scan files.",
  "No scan files found.",
  "Scan file ownership could not be verified.",
  "AI daily request limit reached. Please try again tomorrow.",
  "AI usage is unavailable.",
  "The AI response did not match the required profile schema.",
  "Unable to save candidate profile.",
  SCANNER_QUOTA_EXHAUSTED,
  SCANNER_FEATURE_DISABLED,
  SCANNER_QUOTA_UNAVAILABLE,
  PDF_PARSE_FAILED,
  SCAN_PROFILE_INCOMPLETE,
]);

export async function runScan(scanId: string) {
  const user = await activeUser();
  const admin = createAdminClient();
  const { data: scan, error } = await admin
    .from("bewerbung_scans")
    .select("id, goal, status")
    .eq("id", scanId)
    .eq("user_id", user.id)
    .single<{ id: string; goal: ScanGoal; status: string }>();
  if (error || !scan) throw new Error("Scan not found.");
  await admin
    .from("bewerbung_scans")
    .update({ status: "analyzing", error_message: null })
    .eq("id", scanId)
    .eq("user_id", user.id);
  // Per-cycle scanner quota (one operation = one scan run). The scan id is
  // the stable idempotency key — re-running the same scan after a failure is
  // "already_reserved" and never double-charges. Reserved BEFORE any model
  // call so a failed scan can release it (a failed op must not consume quota).
  let scannerReserved = false;
  const scannerRes = await reserveFeatureOp(user.id, "scanner", scanId);
  if (scannerRes.outcome === "quota_exhausted")
    throw new Error(SCANNER_QUOTA_EXHAUSTED);
  if (scannerRes.outcome === "feature_disabled")
    throw new Error(SCANNER_FEATURE_DISABLED);
  if (scannerRes.outcome === "error")
    throw new Error(SCANNER_QUOTA_UNAVAILABLE);
  scannerReserved = true;
  // Plan-aware AI limit, resolved server-side (free users: unchanged).
  const entitlements = await getEntitlements(user.id);
  // NULL = unmetered plan (plus/pro): skip the meter — passing NULL as a
  // number made the RPC compare against 0 and reject every request.
  const { error: usageError } =
    entitlements.aiPerDay === null
      ? { error: null }
      : await admin.rpc("reserve_ai_request", {
          target_user_id: user.id,
          max_requests: entitlements.aiPerDay,
        });
  if (usageError) {
    // The AI reservation failed — release the scanner operation so the
    // failed scan costs nothing.
    await releaseFeatureOp(user.id, "scanner", scanId).catch(() => undefined);
    throw new Error(
      usageError.message.includes("ai_daily_limit_reached")
        ? "AI daily request limit reached. Please try again tomorrow."
        : "AI usage is unavailable.",
    );
  }
  const aiReserved = true;
  try {
    const { data: files } = await admin
      .from("bewerbung_scan_files")
      .select("filename, mime_type, storage_file_id")
      .eq("scan_id", scanId)
      .eq("user_id", user.id);
    if (!files?.length) throw new Error("No scan files found.");
    const { data: uploads } = await admin
      .from("ai_file_uploads")
      .select("id, filename, mime_type, storage_path, size_bytes")
      .in(
        "id",
        files.map((file) => file.storage_file_id),
      )
      .eq("user_id", user.id);
    if (!uploads || uploads.length !== files.length)
      throw new Error("Scan file ownership could not be verified.");
    // The scanner allows up to 10 files — pass ALL of them (buildFileContext
    // defaults to 5 for chat). Every file's text is handed to the model
    // verbatim (per-file cap 50k chars in ai-file-context, far above a CV).
    const context = await buildFileContext(uploads, 10);
    // Size telemetry: a CV that silently stops short of the model would show
    // up here. contextChars ≈ characters of extracted text + file headers.
    console.info(
      "[bewerbung-scanner] scan started: goal=" +
        scan.goal +
        " files=" +
        uploads.length +
        " contextChars=" +
        context.length,
    );
    const provider = createAIProvider();
    // Full analyzer prompt (read the whole document, every section, German
    // terminology, evidence-based derived fields) — see
    // bewerbung-scanner-prompt.ts. The strict schema below remains the
    // final validation boundary; diagnostics go to server logs only.
    const response = await provider.generateText(
      [{ role: "user", content: buildScannerPrompt(scan.goal, context) }],
      SCANNER_AI_TIMEOUT_MS,
    );
    const parsed = candidateProfileSchema.safeParse(
      extractAndNormalize(response, scan.goal),
    );
    if (!parsed.success) {
      console.error(
        "[bewerbung-scanner] AI profile schema issues:",
        parsed.error.issues
          .slice(0, 12)
          .map((issue) => `${issue.path.join(".") || "<root>"}: ${issue.code}`),
      );
      throw new Error(
        "The AI response did not match the required profile schema.",
      );
    }
    let finalProfile: CandidateProfile = { ...parsed.data, goal: scan.goal };
    // Deterministic completeness gate: a substantial document must not
    // silently produce a nearly empty profile. On sparse output, run exactly
    // ONE controlled retry pass and keep the more complete of the two
    // genuine model outputs — never fabricated data.
    if (isSuspiciouslySparse(finalProfile, context.length)) {
      const emptySections = emptyPrimarySections(finalProfile);
      console.warn(
        "[bewerbung-scanner] sparse profile despite substantial document " +
          "(contextChars=" +
          context.length +
          ", empty sections: " +
          emptySections.join(", ") +
          ") — running controlled retry pass",
      );
      try {
        const retryResponse = await provider.generateText(
          [
            {
              role: "user",
              content: buildSparseRetryPrompt(
                scan.goal,
                context,
                emptySections,
              ),
            },
          ],
          SCANNER_AI_TIMEOUT_MS,
        );
        const retryParsed = candidateProfileSchema.safeParse(
          extractAndNormalize(retryResponse, scan.goal),
        );
        if (retryParsed.success) {
          finalProfile = pickMoreComplete(
            finalProfile,
            retryParsed.data,
          ) as CandidateProfile;
          finalProfile = { ...finalProfile, goal: scan.goal };
        } else {
          console.error(
            "[bewerbung-scanner] retry pass schema issues:",
            retryParsed.error.issues
              .slice(0, 12)
              .map(
                (issue) => `${issue.path.join(".") || "<root>"}: ${issue.code}`,
              ),
          );
        }
      } catch (retryError) {
        // Provider/network failure on the retry: keep the first (sparse)
        // result only if we can — otherwise surface the stable code.
        console.error(
          "[bewerbung-scanner] retry pass failed:",
          retryError instanceof Error ? retryError.message : retryError,
        );
      }
      if (isSuspiciouslySparse(finalProfile, context.length)) {
        throw new Error(SCAN_PROFILE_INCOMPLETE);
      }
    }
    const { error: profileError } = await admin
      .from("candidate_profiles")
      .upsert(
        { user_id: user.id, scan_id: scanId, profile_json: finalProfile },
        { onConflict: "scan_id" },
      );
    if (profileError) throw new Error("Unable to save candidate profile.");
    await admin
      .from("bewerbung_scans")
      .update({
        status: "completed",
        completed_at: new Date().toISOString(),
        error_message: null,
      })
      .eq("id", scanId)
      .eq("user_id", user.id);
    await admin.from("activity_logs").insert({
      user_id: user.id,
      activity_type: "bewerbung_scan_completed",
      title: "Bewerbung scan completed",
      description:
        "A structured candidate profile was created from your documents.",
      metadata: { scan_id: scanId },
    });
    // Success: the per-cycle reservation becomes a consumed operation.
    await completeFeatureOp(user.id, "scanner", scanId);
    return finalProfile;
  } catch (error) {
    const raw = error instanceof Error ? error.message : "Scan failed.";
    // Only user-safe messages and stable codes reach the DB (surfaced in the
    // UI) and the client response. Unexpected technical failures (library
    // internals like "DOMMatrix is not defined", provider stack messages)
    // are logged server-side and replaced with SCAN_UNEXPECTED_FAILED.
    const message = SAFE_SCAN_MESSAGES.has(raw) ? raw : SCAN_UNEXPECTED_FAILED;
    if (message !== raw)
      console.error("[bewerbung-scanner] scan failed:", error);
    // A failed op must not consume quota: release the live scanner
    // reservation (per-cycle) and, only if it was taken, the AI reservation
    // (per-day — releasing it unconditionally would refund a legitimate unit).
    if (scannerReserved)
      await releaseFeatureOp(user.id, "scanner", scanId).catch(() => undefined);
    if (aiReserved)
      await Promise.resolve(
        admin.rpc("release_ai_request", { target_user_id: user.id }),
      ).catch(() => undefined);
    await admin
      .from("bewerbung_scans")
      .update({ status: "failed", error_message: message.slice(0, 500) })
      .eq("id", scanId)
      .eq("user_id", user.id);
    throw new Error(message);
  }
}


/**
 * Runs a full Bewerbung Scanner evaluation directly from the candidate's
 * manually entered, verified profile (no CV file upload or fragile OCR/PDF
 * extraction). Preserves every user-entered fact verbatim while generating
 * target roles, strengths, missing info, concerns, and keywords — with a
 * deterministic fallback so scanning remains fast and reliable even if AI
 * is unavailable.
 */
export async function runManualScan(
  goal: ScanGoal,
  manualProfile: CandidateProfile,
): Promise<{ scanId: string; profile: CandidateProfile }> {
  const {
    buildDeterministicManualScanEnrichment,
    normalizeManualProfile,
    validateManualProfile,
  } = await import("@/lib/auto-bewerb/manual-profile");

  const user = await activeUser();
  const normalized = normalizeManualProfile({ ...manualProfile, goal });
  const validation = validateManualProfile(normalized);
  if (!validation.valid) {
    throw new Error(SCAN_PROFILE_INCOMPLETE);
  }

  const admin = createAdminClient();
  const { data: scan, error: createError } = await admin
    .from("bewerbung_scans")
    .insert({ user_id: user.id, goal, status: "analyzing" })
    .select("id")
    .single<{ id: string }>();
  if (createError || !scan) throw new Error("Unable to create scan.");
  const scanId = scan.id;

  let scannerReserved = false;
  const scannerRes = await reserveFeatureOp(user.id, "scanner", scanId);
  if (scannerRes.outcome === "quota_exhausted") {
    await admin.from("bewerbung_scans").delete().eq("id", scanId).eq("user_id", user.id);
    throw new Error(SCANNER_QUOTA_EXHAUSTED);
  }
  if (scannerRes.outcome === "feature_disabled") {
    await admin.from("bewerbung_scans").delete().eq("id", scanId).eq("user_id", user.id);
    throw new Error(SCANNER_FEATURE_DISABLED);
  }
  if (scannerRes.outcome === "error") {
    await admin.from("bewerbung_scans").delete().eq("id", scanId).eq("user_id", user.id);
    throw new Error(SCANNER_QUOTA_UNAVAILABLE);
  }
  scannerReserved = true;

  try {
    // 100% deterministic zero-AI analysis: derives German target roles,
    // strengths, gaps, and keywords directly from the verified manual profile
    // with zero AI API calls, zero AI quota usage, and instant response.
    const enrichment = buildDeterministicManualScanEnrichment(normalized, goal);

    const finalProfile = candidateProfileSchema.parse({
      ...normalized,
      goal,
      target_roles: enrichment.target_roles,
      strengths: enrichment.strengths,
      missing_information: enrichment.missing_information,
      potential_concerns: enrichment.potential_concerns,
      keywords: enrichment.keywords,
      preferences: enrichment.preferences,
    });

    const { error: profileError } = await admin
      .from("candidate_profiles")
      .upsert(
        { user_id: user.id, scan_id: scanId, profile_json: finalProfile },
        { onConflict: "scan_id" },
      );
    if (profileError) throw new Error("Unable to save candidate profile.");

    await admin
      .from("bewerbung_scans")
      .update({
        status: "completed",
        completed_at: new Date().toISOString(),
        error_message: null,
      })
      .eq("id", scanId)
      .eq("user_id", user.id);

    await admin.from("activity_logs").insert({
      user_id: user.id,
      activity_type: "bewerbung_scan_completed",
      title: "Bewerbung scan completed",
      description:
        "A structured candidate profile was analyzed from your manual details.",
      metadata: { scan_id: scanId, mode: "manual" },
    });

    await completeFeatureOp(user.id, "scanner", scanId);
    return { scanId, profile: finalProfile };
  } catch (error) {
    const raw = error instanceof Error ? error.message : "Scan failed.";
    const message = SAFE_SCAN_MESSAGES.has(raw) ? raw : SCAN_UNEXPECTED_FAILED;
    if (message !== raw) {
      console.error("[bewerbung-scanner] manual scan failed:", error);
    }
    if (scannerReserved) {
      await releaseFeatureOp(user.id, "scanner", scanId).catch(() => undefined);
    }
    await admin
      .from("bewerbung_scans")
      .update({ status: "failed", error_message: message.slice(0, 500) })
      .eq("id", scanId)
      .eq("user_id", user.id);
    throw new Error(message);
  }
}
