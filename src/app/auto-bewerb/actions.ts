"use server";

import { getCurrentUserAndProfile } from "@/lib/auth";
import type { CandidateProfile } from "@/lib/bewerbung-schema";
import {
  addAutoBewerbCompaniesFromOpportunities,
  addAutoBewerbCompanyFromOpportunity,
  cancelAutoBewerbBatch,
  cancelAutoBewerbSend,
  createAutoBewerbBatch,
  createAutoBewerbBatchPrepCache,
  createAutoBewerbCompany,
  deleteAutoBewerbCompaniesBatch,
  deleteAutoBewerbCompany,
  deleteAutoBewerbProfile,
  getAutoBewerbWorkspace,
  prepareAutoBewerbSend,
  processDueAutoBewerbAttemptsForUser,
  saveAutoBewerbDocument,
  saveAutoBewerbDocumentsBatch,
  saveAutoBewerbEmailSettings,
  saveAutoBewerbEmailTemplate,
  saveAutoBewerbProfile,
  updateAutoBewerbCompany,
  upsertManualAutoBewerbProfile,
  type AutoBewerbBatchDeleteResult,
  type AutoBewerbBatchImportResult,
  type AutoBewerbBatchItemError,
  type AutoBewerbBatchResult,
  type AutoBewerbBatchSaveDocsResult,
  type AutoBewerbCompanyPatch,
  type AutoBewerbDocType,
  type AutoBewerbScheduleInput,
  type AutoBewerbSendResult,
} from "@/lib/auto-bewerb/engine";
import {
  AUTO_BEWERB_COMPANY_LIMIT,
  autoBewerbEmailSettingsSchema,
  resolveAutoBewerbRecipient,
  type AdAnalysis,
  type AdExtract,
  type AutoBewerbCompanyRow,
  type AutoBewerbEmailSettings,
} from "@/lib/auto-bewerb/schema";
import {
  computeBatchPacingOffsetsMs,
  enforceSafeUserPacingMode,
  type BatchPacingMode,
  type RecipientDeliverabilityResult,
} from "@/lib/auto-bewerb/deliverability";
import { scheduleAutoBewerbBackgroundDrain } from "@/lib/auto-bewerb/background-drain";
import { verifyRecipientsDeliverability } from "@/lib/auto-bewerb/mx-check";
import { zonedTimeToUtc } from "@/lib/studio/timezone";
import { createAdminClient } from "@/lib/supabase/admin";
import { sanitizeEmailHtml } from "@/lib/application-drafts";
import {
  BaFetchFailure,
  OpportunityProviderError,
  resolveOpportunitiesCachedBatch,
  resolveOpportunityCached,
} from "@/lib/opportunities/search";
import { hasRealContactEmail } from "@/lib/opportunities/providers/arbeitsagentur";
import { checkRateLimit } from "@/lib/rate-limit";
import {
  checkFeature,
  completeFeatureOp,
  releaseFeatureOp,
  reserveFeatureOp,
} from "@/lib/billing/entitlement-service";

/**
 * AUTO BEWERB — server actions.
 *
 * Every action re-resolves the authenticated ACTIVE user from the session
 * (never from arguments) and works through the ownership-checked engine. Paid
 * AI operations live in the /api/auto-bewerb/* routes (client fetch + quota /
 * rate-limit responses); these actions cover the durable state transitions:
 * profile, companies, documents, template,
 * send, cancel — plus the page-load catch-up for due scheduled sends.
 * (There is no approve action: companies are auto-approved — the send gate
 * is the explicit per-batch confirmation below.)
 */

type ActionResult<T> =
  | { ok: true; value: T }
  | { ok: false; code: string; message: string };

function unauthorized(): ActionResult<never> {
  return { ok: false, code: "unauthorized", message: "unauthorized" };
}

async function requireActiveUserSession() {
  const { user, profile } = await getCurrentUserAndProfile();
  if (!user || !profile || profile.account_status !== "active") {
    return null;
  }
  return user;
}

async function checkAutomationSendGate(
  userId: string,
  requestedCount: number,
): Promise<
  | { ok: true; metered: boolean }
  | { ok: false; code: string; message: string }
> {
  const limited = await checkRateLimit("auto_bewerb_send", userId);
  if (!limited.allowed) {
    return { ok: false, code: "rate_limited", message: "rate_limited" };
  }
  const ent = await checkFeature(userId, "automation");
  if (!ent.allowed) {
    if (ent.reason === "quota_exhausted") {
      return { ok: false, code: "quota_exhausted", message: "quota_exhausted" };
    }
    if (ent.reason === "lookup_error") {
      return { ok: false, code: "quota_unavailable", message: ent.reason };
    }
    return { ok: false, code: "feature_disabled", message: ent.reason };
  }
  if (ent.remaining !== null && requestedCount > ent.remaining) {
    return { ok: false, code: "quota_exhausted", message: "quota_exhausted" };
  }
  return { ok: true, metered: ent.limit !== null };
}

function toResult(
  op: { ok: boolean; value?: unknown; code?: string; message?: string },
): ActionResult<unknown> {
  if (ok(op)) return { ok: true, value: (op.value ?? null) as never };
  return { ok: false, code: op.code ?? "error", message: op.message ?? "Operation fehlgeschlagen." };
}

function ok(op: { ok: boolean }): op is { ok: true; value?: unknown } {
  return op.ok === true;
}

/** Re-read the whole workspace (single bounded server assembly). Used after
 *  any durable change so the client never drifts from the database. Runs the
 *  best-effort catch-up for DUE scheduled sends first (idempotent; never
 *  sends before a schedule).
 *
 *  PERFORMANCE: `catchUp: false` skips the due-send catch-up — used for the
 *  re-read right after a user action (delete/add/save), so the button feels
 *  instant. Page load and the 15s background sync keep `catchUp: true`, so
 *  scheduled sends still advance exactly as before. */
export async function refreshWorkspaceAction(options?: { catchUp?: boolean }): Promise<
  | { ok: true; value: Awaited<ReturnType<typeof getAutoBewerbWorkspace>> }
  | { ok: false; code: string; message: string }
> {
  const user = await requireActiveUserSession();
  if (!user) return unauthorized();
  // Server-side catch-up: start the user's due batches (3:30 gate included)
  // and advance their due attempts — the browser only triggers; the schedule
  // is owned by Postgres (the cron tick does the same for everyone else).
  if (options?.catchUp !== false) await processDueAutoBewerbAttemptsForUser(user.id, 5);
  const workspace = await getAutoBewerbWorkspace(user.id);
  return { ok: true, value: workspace };
}

// ---------------------------------------------------------------------------
// Step 1 — profile (extracted data review / correction)
// ---------------------------------------------------------------------------

/** Persist the user's manually entered (or edited) candidate profile. */
export async function saveProfileExtractAction(
  extracted: CandidateProfile,
): Promise<ActionResult<{ ok: true }>> {
  const user = await requireActiveUserSession();
  if (!user) return unauthorized();
  const res = await upsertManualAutoBewerbProfile(user.id, extracted);
  return toResult(res) as ActionResult<{ ok: true }>;
}

/** Remove the CV profile entirely (the user starts step 1 over). */
export async function deleteProfileAction(): Promise<ActionResult<{ ok: true }>> {
  const user = await requireActiveUserSession();
  if (!user) return unauthorized();
  return toResult(await deleteAutoBewerbProfile(user.id)) as ActionResult<{ ok: true }>;
}

/** Persist a fresh analyzed profile + the uploaded CV file (the cv-analyze
 *  route calls the engine directly; this action exists for completeness and
 *  tests — the upload path is the normal one). */
export async function replaceProfileAction(input: {
  cvFileName: string;
  cvMime: string;
  cvSizeBytes: number;
  cvStoragePath: string;
  cvHash: string;
  extracted: CandidateProfile;
}): Promise<ActionResult<{ ok: true }>> {
  const user = await requireActiveUserSession();
  if (!user) return unauthorized();
  return toResult(
    await saveAutoBewerbProfile(user.id, {
      cvFileName: input.cvFileName,
      cvMime: input.cvMime,
      cvSizeBytes: input.cvSizeBytes,
      cvStoragePath: input.cvStoragePath,
      cvHash: input.cvHash,
      extracted: input.extracted,
    }),
  ) as ActionResult<{ ok: true }>;
}

// ---------------------------------------------------------------------------
// Step 2 — companies
// ---------------------------------------------------------------------------

export async function addCompanyAction(input: {
  adRaw: string;
  company?: string | null;
  extract?: AdExtract | null;
  analysis?: AdAnalysis | null;
  profileHash?: string | null;
}): Promise<ActionResult<AutoBewerbCompanyRow>> {
  const user = await requireActiveUserSession();
  if (!user) return unauthorized();
  if (!input.adRaw || input.adRaw.trim().length < 40) {
    return { ok: false, code: "invalid_ad_text", message: "invalid_ad_text" };
  }
  const res = await createAutoBewerbCompany(user.id, {
    adRaw: input.adRaw,
    company: input.company ?? null,
    extract: input.extract ?? null,
    analysis: input.analysis ?? null,
    profileSnapshot: input.profileHash ? { cvHash: input.profileHash } : null,
  });
  return toResult(res) as ActionResult<AutoBewerbCompanyRow>;
}

/**
 * Add a REAL opportunity from the job search to the application center —
 * the server side of the search card's "Add to application" button.
 *
 * The browser supplies ONLY the opportunity key. Everything else is
 * server-derived:
 *   1. the record is re-resolved from the authoritative source (short-lived
 *      details cache — never from URL/browser data);
 *   2. the EMAIL-ONLY rule is enforced: an offer without a documented
 *      application email cannot be applied to automatically (the button never
 *      appears for those; this gate is the server-side backstop);
 *   3. every company field is filled from the source record by the engine
 *      bridge (ad text, extract, contact email, dates, requirements).
 *
 * Stable codes only — the client maps them to localized messages:
 * unauthorized / rate_limited / invalid_opportunity /
 * opportunity_unavailable / no_contact_email / engine codes
 * (schema_pending, company_duplicate, workflow_full, slot_conflict,
 * storage_error, invalid_recipient).
 */
export async function addOpportunityToApplicationCenterAction(
  opportunityId: string,
): Promise<ActionResult<AutoBewerbCompanyRow>> {
  const user = await requireActiveUserSession();
  if (!user) return unauthorized();
  // Each call re-resolves the offer from the source (cached) — the same
  // budget as saving an opportunity protects the shared BA client id.
  const limited = await checkRateLimit("opportunity_save", user.id);
  if (!limited.allowed) {
    return { ok: false, code: "rate_limited", message: "rate_limited" };
  }
  if (
    typeof opportunityId !== "string" ||
    opportunityId.length < 3 ||
    opportunityId.length > 200
  ) {
    return {
      ok: false,
      code: "invalid_opportunity",
      message: "invalid_opportunity",
    };
  }
  let opportunity: Awaited<
    ReturnType<typeof resolveOpportunityCached>
  > | null = null;
  try {
    opportunity = await resolveOpportunityCached(opportunityId);
  } catch (error) {
    // One fast retry on transient upstream provider/network blips.
    const transient =
      error instanceof BaFetchFailure ||
      error instanceof OpportunityProviderError;
    if (transient) {
      try {
        opportunity = await resolveOpportunityCached(opportunityId);
      } catch (retryError) {
        console.error(
          "[auto-bewerb] opportunity resolve failed after retry:",
          retryError instanceof Error ? retryError.message : "unknown error",
        );
        return {
          ok: false,
          code: "opportunity_unavailable",
          message: "opportunity_unavailable",
        };
      }
    } else {
      // Not-found / provider failures stay server-side; the client gets the
      // stable code (no source message, no URL).
      console.error(
        "[auto-bewerb] opportunity resolve failed:",
        error instanceof Error ? error.message : "unknown error",
      );
      return {
        ok: false,
        code: "opportunity_unavailable",
        message: "opportunity_unavailable",
      };
    }
  }
  // Fail closed on an unresolved record (a provider bug must never reach the
  // email gate with an undefined record).
  if (!opportunity) {
    return {
      ok: false,
      code: "opportunity_unavailable",
      message: "opportunity_unavailable",
    };
  }
  if (!hasRealContactEmail(opportunity)) {
    return { ok: false, code: "no_contact_email", message: "no_contact_email" };
  }
  const res = await addAutoBewerbCompanyFromOpportunity(user.id, opportunity);
  return toResult(res) as ActionResult<AutoBewerbCompanyRow>;
}

const MAX_OPPORTUNITY_BATCH_IMPORT = 100;

/**
 * Bulk-add official opportunities from `/opportunities` to `/auto-bewerb` in
 * ONE server round-trip:
 *  - 1 auth check + 1 rate-limit check for the whole batch (no cliff at #11),
 *  - 1 batch cache read (+ bounded parallel fetch with single retry for misses),
 *  - sequential in-memory slot allocation + 1 bulk DB insert (ZERO slot_conflict),
 *  - returns per-item outcomes plus authoritative `reservedCount` / `remainingSlots`.
 */
export async function addOpportunitiesToApplicationCenterBatchAction(
  opportunityIds: readonly string[],
): Promise<ActionResult<AutoBewerbBatchImportResult>> {
  const user = await requireActiveUserSession();
  if (!user) return unauthorized();
  const limited = await checkRateLimit("opportunity_save", user.id);
  if (!limited.allowed) {
    return { ok: false, code: "rate_limited", message: "rate_limited" };
  }
  if (!Array.isArray(opportunityIds) || opportunityIds.length === 0) {
    return {
      ok: false,
      code: "invalid_opportunity",
      message: "invalid_opportunity",
    };
  }
  const seen = new Set<string>();
  const validIds: string[] = [];
  for (const rawId of opportunityIds) {
    if (
      typeof rawId !== "string" ||
      rawId.length < 3 ||
      rawId.length > 200 ||
      seen.has(rawId)
    ) {
      continue;
    }
    seen.add(rawId);
    validIds.push(rawId);
    if (validIds.length >= MAX_OPPORTUNITY_BATCH_IMPORT) break;
  }
  if (validIds.length === 0) {
    return {
      ok: false,
      code: "invalid_opportunity",
      message: "invalid_opportunity",
    };
  }
  const resolvedMap = await resolveOpportunitiesCachedBatch(validIds);
  const entries = validIds.map((opportunityId) => ({
    opportunityId,
    opportunity: resolvedMap.get(opportunityId) ?? null,
  }));
  const res = await addAutoBewerbCompaniesFromOpportunities(user.id, entries);
  return toResult(res) as ActionResult<AutoBewerbBatchImportResult>;
}

export async function updateCompanyAction(
  companyId: string,
  patch: {
    company?: string;
    adRaw?: string;
    extract?: AdExtract | null;
    analysis?: AdAnalysis | null;
  },
): Promise<ActionResult<AutoBewerbCompanyRow>> {
  const user = await requireActiveUserSession();
  if (!user) return unauthorized();
  const dbPatch: AutoBewerbCompanyPatch = {};
  if (patch.company !== undefined) dbPatch.company = patch.company;
  if (patch.adRaw !== undefined) dbPatch.ad_raw = patch.adRaw;
  if (patch.extract !== undefined) dbPatch.ad_extracted = patch.extract;
  if (patch.analysis !== undefined) dbPatch.ad_analysis = patch.analysis;
  return toResult(await updateAutoBewerbCompany(user.id, companyId, dbPatch)) as ActionResult<AutoBewerbCompanyRow>;
}

export async function deleteCompanyAction(companyId: string): Promise<ActionResult<{ ok: true }>> {
  const user = await requireActiveUserSession();
  if (!user) return unauthorized();
  return toResult(await deleteAutoBewerbCompany(user.id, companyId)) as ActionResult<{ ok: true }>;
}

/** Delete multiple companies in a single server round-trip (respecting
 *  ownership and scheduled/sending protection). */
export async function deleteCompaniesBatchAction(
  companyIds: readonly string[],
): Promise<ActionResult<AutoBewerbBatchDeleteResult>> {
  const user = await requireActiveUserSession();
  if (!user) return unauthorized();
  if (!Array.isArray(companyIds) || companyIds.length === 0) {
    return { ok: true, value: { deletedIds: [], protectedIds: [], sendingIds: [] } };
  }
  const cleanIds = Array.from(
    new Set(
      companyIds
        .filter((id): id is string => typeof id === "string" && id.trim().length > 0 && id.length <= 128)
        .map((id) => id.trim()),
    ),
  ).slice(0, AUTO_BEWERB_COMPANY_LIMIT);
  if (cleanIds.length === 0) {
    return { ok: true, value: { deletedIds: [], protectedIds: [], sendingIds: [] } };
  }
  return toResult(await deleteAutoBewerbCompaniesBatch(user.id, cleanIds)) as ActionResult<AutoBewerbBatchDeleteResult>;
}

// ---------------------------------------------------------------------------
// Steps 4–5 — generated documents (per company, versioned)
// ---------------------------------------------------------------------------

export async function saveCompanyDocumentAction(
  companyId: string,
  docType: AutoBewerbDocType,
  content: unknown,
): Promise<ActionResult<{ version: number }>> {
  const user = await requireActiveUserSession();
  if (!user) return unauthorized();
  const res = await saveAutoBewerbDocument(user.id, companyId, docType, content);
  if (!ok(res) || !res.value) return toResult(res) as ActionResult<{ version: number }>;
  return { ok: true, value: { version: (res.value as { version: number }).version } };
}

const MAX_DOC_BATCH_SAVE = 25;

/** Persist a batch of freshly generated CVs or cover letters in ONE server round-trip. */
export async function saveCompanyDocumentsBatchAction(
  docType: AutoBewerbDocType,
  entries: ReadonlyArray<{ companyId: string; content: unknown }>,
): Promise<ActionResult<AutoBewerbBatchSaveDocsResult>> {
  const user = await requireActiveUserSession();
  if (!user) return unauthorized();
  if (!Array.isArray(entries) || entries.length === 0) {
    return { ok: true, value: { saved: {}, failed: {} } };
  }
  const bounded = entries
    .filter(
      (e): e is { companyId: string; content: unknown } =>
        Boolean(e) && typeof e.companyId === "string" && e.companyId.length > 0,
    )
    .slice(0, MAX_DOC_BATCH_SAVE);
  const res = await saveAutoBewerbDocumentsBatch(user.id, docType, bounded);
  return toResult(res) as ActionResult<AutoBewerbBatchSaveDocsResult>;
}

/** Mark a generated document as reviewed by the user (clears on re-gen). */
export async function markDocumentReviewedAction(
  companyId: string,
  docType: AutoBewerbDocType,
): Promise<ActionResult<{ ok: true }>> {
  const user = await requireActiveUserSession();
  if (!user) return unauthorized();
  const res = await updateAutoBewerbCompany(user.id, companyId, {
    cv_reviewed_at: docType === "cv" ? new Date().toISOString() : undefined,
    letter_reviewed_at: docType === "cover_letter" ? new Date().toISOString() : undefined,
  } as AutoBewerbCompanyPatch);
  return toResult(res) as ActionResult<{ ok: true }>;
}

// ---------------------------------------------------------------------------
// Step 6 — shared email template
// ---------------------------------------------------------------------------

export async function saveEmailTemplateAction(body: string): Promise<ActionResult<{ ok: true }>> {
  const user = await requireActiveUserSession();
  if (!user) return unauthorized();
  // Sanitize the rich-text HTML before persisting (the engine re-sanitizes at
  // send time as defense in depth).
  return toResult(await saveAutoBewerbEmailTemplate(user.id, sanitizeEmailHtml(body))) as ActionResult<{ ok: true }>;
}

/** Persist the ONE global e-mail configuration (Step 6): body + recipient +
 *  subject + account + attachment flags in a single upsert. The input is
 *  zod-validated; the engine re-checks schema support + ownership. */
export async function saveEmailSettingsAction(
  input: unknown,
): Promise<ActionResult<{ ok: true }>> {
  const user = await requireActiveUserSession();
  if (!user) return unauthorized();
  const parsed = autoBewerbEmailSettingsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: "invalid_document", message: parsed.error.issues[0]?.message ?? "invalid" };
  const settings = parsed.data as AutoBewerbEmailSettings;
  // Sanitize the rich-text body HTML before persisting (defense in depth: the
  // engine sanitizes again at send time).
  return toResult(
    await saveAutoBewerbEmailSettings(user.id, { ...settings, body: sanitizeEmailHtml(settings.body) }),
  ) as ActionResult<{ ok: true }>;
}

// ---------------------------------------------------------------------------
// Step 7 — sending (explicit confirmation required)
// ---------------------------------------------------------------------------

/**
 * The client passes ONLY the company id + explicit confirmation. Every
 * e-mail setting (recipient, subject, account, attachments, body) is read
 * server-side from the ONE global configuration (or the legacy per-company
 * values on databases without the settings migration) — a client-supplied
 * override is impossible by construction.
 */
export interface SendCompanyInput {
  companyId: string;
  schedule?: AutoBewerbScheduleInput | null;
  /** Explicit user confirmation (the UI shows the exact config + destinations). */
  confirmed: boolean;
}

export interface SendCompanyResult {
  companyId: string;
  ok: boolean;
  code?: string;
  message?: string;
  dispatchStatus?: AutoBewerbSendResult["dispatchStatus"];
  failureCode?: string | null;
  scheduledAt?: string | null;
}

/** Send MULTIPLE companies with PER-COMPANY failure isolation: one company's
 *  rejection/failure never aborts or mislabels the others. Every send is
 *  individually confirmed (the caller verifies confirmed=true for each). */
export async function sendCompaniesAction(
  inputs: SendCompanyInput[],
  bundleMode?: "separate" | "merged",
): Promise<ActionResult<SendCompanyResult[]>> {
  const user = await requireActiveUserSession();
  if (!user) return unauthorized();
  if (!Array.isArray(inputs) || inputs.length === 0) {
    return { ok: false, code: "empty_selection", message: "empty_selection" };
  }
  if (inputs.length > AUTO_BEWERB_COMPANY_LIMIT) {
    return { ok: false, code: "batch_too_large", message: "batch_too_large" };
  }
  const gate = await checkAutomationSendGate(user.id, inputs.length);
  if (!gate.ok) return gate;

  const effectiveBundleMode = bundleMode === "merged" ? "merged" : "separate";
  const batchPrepCache = createAutoBewerbBatchPrepCache();
  const results: SendCompanyResult[] = [];
  const multi = inputs.length >= 2;
  for (const input of inputs) {
    if (!input.confirmed) {
      results.push({ companyId: input.companyId, ok: false, code: "not_confirmed", message: "not_confirmed" });
      continue;
    }
    let reservedRunId: string | null = null;
    if (gate.metered) {
      const runId = crypto.randomUUID();
      const reserved = await reserveFeatureOp(user.id, "automation", runId);
      if (reserved.outcome === "quota_exhausted" || reserved.outcome === "feature_disabled") {
        results.push({ companyId: input.companyId, ok: false, code: reserved.outcome, message: reserved.outcome });
        continue;
      }
      if (reserved.outcome === "error") {
        results.push({ companyId: input.companyId, ok: false, code: "quota_unavailable", message: "quota_unavailable" });
        continue;
      }
      if (reserved.outcome === "reserved") reservedRunId = runId;
    }
    const res = await prepareAutoBewerbSend(user.id, {
      companyId: input.companyId,
      schedule: input.schedule ?? null,
      enableAntiFingerprint: multi,
      bundleMode: effectiveBundleMode,
      batchPrepCache,
    });
    if (reservedRunId) {
      if (res.ok) {
        await completeFeatureOp(user.id, "automation", reservedRunId);
      } else {
        await releaseFeatureOp(user.id, "automation", reservedRunId).catch(() => undefined);
      }
    }
    results.push({
      companyId: input.companyId,
      ok: res.ok,
      code: res.code,
      message: res.message,
      dispatchStatus: res.dispatchStatus,
      failureCode: res.failureCode ?? null,
      scheduledAt: res.scheduledAt ?? null,
    });
  }
  return { ok: true, value: results };
}

export async function cancelSendAction(attemptId: string): Promise<ActionResult<{ ok: true }>> {
  const user = await requireActiveUserSession();
  if (!user) return unauthorized();
  return toResult(await cancelAutoBewerbSend(user.id, attemptId)) as ActionResult<{ ok: true }>;
}

/** Step 7 — create a BATCH (immediate or scheduled). One explicit
 *  `confirmed` covers the whole batch (immediate); the engine re-validates
 *  every company + the schedule server-side (partial exclusion: ineligible
 *  companies are dropped with their exact reason and never block the
 *  eligible subset). On a full failure, `errors` carries the per-company
 *  gaps (actionable UI). */
export type AutoBewerbBatchActionError = {
  ok: false;
  code: string;
  message: string;
  errors?: AutoBewerbBatchItemError[];
};

export async function createBatchAction(
  companyIds: string[],
  schedule: AutoBewerbScheduleInput | null,
  confirmed: boolean,
  pacingMode?: BatchPacingMode,
  bundleMode?: "separate" | "merged",
): Promise<ActionResult<AutoBewerbBatchResult> | AutoBewerbBatchActionError> {
  const user = await requireActiveUserSession();
  if (!user) return unauthorized();
  if (!Array.isArray(companyIds) || companyIds.length === 0) {
    return { ok: false, code: "empty_selection", message: "empty_selection" };
  }
  if (!schedule && !confirmed) {
    return { ok: false, code: "not_confirmed", message: "not_confirmed" };
  }
  if (companyIds.length > AUTO_BEWERB_COMPANY_LIMIT) {
    return { ok: false, code: "batch_too_large", message: "batch_too_large" };
  }
  const gate = await checkAutomationSendGate(user.id, companyIds.length);
  if (!gate.ok) return gate;

  // Atomically reserve daily automation quota up front in parallel chunks of 10
  // (10x faster than 100 sequential RPCs) and refund any companies excluded or
  // failed during batch creation.
  const reservedRunIds: string[] = [];
  if (gate.metered) {
    const RESERVE_CHUNK = 10;
    for (let offset = 0; offset < companyIds.length; offset += RESERVE_CHUNK) {
      const chunkLen = Math.min(RESERVE_CHUNK, companyIds.length - offset);
      const chunkAttempts = Array.from({ length: chunkLen }, () => crypto.randomUUID());
      const chunkResults = await Promise.all(
        chunkAttempts.map(async (runId) => ({
          runId,
          reserved: await reserveFeatureOp(user.id, "automation", runId),
        })),
      );
      let failedOutcome: string | null = null;
      for (const { runId, reserved } of chunkResults) {
        if (reserved.outcome === "reserved") {
          reservedRunIds.push(runId);
        } else if (reserved.outcome === "unmetered" || reserved.outcome === "already_reserved") {
          // No additional reservation needed.
        } else if (!failedOutcome) {
          failedOutcome = reserved.outcome === "error" ? "quota_unavailable" : reserved.outcome;
        }
      }
      if (failedOutcome) {
        await Promise.all(
          reservedRunIds.map((id) =>
            releaseFeatureOp(user.id, "automation", id).catch(() => undefined),
          ),
        );
        return { ok: false, code: failedOutcome, message: failedOutcome };
      }
    }
  }

  // Enforced platform-wide: users always get 12–25 s randomized human pacing
  // (or 35–75 s max shield) — the robotic 6 s option is never allowed for users.
  const effectiveMode = enforceSafeUserPacingMode(pacingMode);
  const effectiveBundleMode = bundleMode === "merged" ? "merged" : "separate";
  const res = await createAutoBewerbBatch(user.id, {
    companyIds,
    schedule,
    pacingMode: effectiveMode,
    bundleMode: effectiveBundleMode,
  });
  if (res.ok) {
    const acceptedCount = (res.items ?? []).filter((item) => item.ok).length;
    if (reservedRunIds.length > 0) {
      const toComplete = reservedRunIds.slice(0, acceptedCount);
      const toRelease = reservedRunIds.slice(acceptedCount);
      await Promise.all([
        ...toComplete.map((id) => completeFeatureOp(user.id, "automation", id)),
        ...toRelease.map((id) => releaseFeatureOp(user.id, "automation", id).catch(() => undefined)),
      ]);
    }
    const hasRemainingQueued =
      res.status === "sending" &&
      (res.items ?? []).some((item) => item.ok && item.dispatchStatus !== "sent");
    if (hasRemainingQueued) {
      scheduleAutoBewerbBackgroundDrain({ hop: 0 });
    }
    return { ok: true, value: res };
  }
  if (reservedRunIds.length > 0) {
    await Promise.all(
      reservedRunIds.map((id) => releaseFeatureOp(user.id, "automation", id).catch(() => undefined)),
    );
  }
  return {
    ok: false,
    code: res.code ?? "error",
    message: res.message ?? "Batch-Vorbereitung fehlgeschlagen.",
    errors: res.errors,
  };
}

/** Step 7 — pre-send recipient hygiene + DNS MX verification (ownership-scoped).
 *  Prevents hard bounces (broken domains, typos, noreply@ traps) that damage
 *  the user's Gmail/Outlook sender reputation. */
export async function checkStep7RecipientsMxAction(
  companyIds: string[],
): Promise<ActionResult<RecipientDeliverabilityResult[]>> {
  const user = await requireActiveUserSession();
  if (!user) return unauthorized();
  const ids = Array.from(new Set((companyIds ?? []).filter(Boolean))).slice(
    0,
    AUTO_BEWERB_COMPANY_LIMIT,
  );
  if (ids.length === 0) return { ok: true, value: [] };
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("auto_bewerb_companies")
    .select("id, recipient_email, ad_extracted")
    .eq("user_id", user.id)
    .in("id", ids);
  if (error) return { ok: false, code: "storage_error", message: "Prüfung fehlgeschlagen." };
  const rows = (data ?? []) as Array<{
    id: string;
    recipient_email: string | null;
    ad_extracted: AdExtract | null;
  }>;
  const targets = rows.map((row) => ({
    companyId: row.id,
    email: resolveAutoBewerbRecipient("", row.recipient_email, row.ad_extracted),
  }));
  const results = await verifyRecipientsDeliverability(targets);
  return { ok: true, value: results };
}

/** Step 7 — cancel a batch that has NOT started (releases only the queue
 *  reservations; applications, documents and the batch record are kept). */
export async function cancelBatchAction(batchId: string): Promise<ActionResult<{ ok: true }>> {
  const user = await requireActiveUserSession();
  if (!user) return unauthorized();
  return toResult(await cancelAutoBewerbBatch(user.id, batchId)) as ActionResult<{ ok: true }>;
}

/** Schedule the selected companies at the given wall-clock time (the
 *  ScheduleForm's hidden inputs). Reads the stored rows AUTHORITATIVELY —
 *  the client passes only company ids — with per-company isolation, same
 *  semantics as the immediate send path. */
export async function scheduleCompaniesAction(
  companyIds: string[],
  formData: FormData,
  bundleMode?: "separate" | "merged",
): Promise<ActionResult<SendCompanyResult[]>> {
  const user = await requireActiveUserSession();
  if (!user) return unauthorized();
  if (!Array.isArray(companyIds) || companyIds.length === 0) {
    return { ok: false, code: "empty_selection", message: "empty_selection" };
  }
  if (companyIds.length > AUTO_BEWERB_COMPANY_LIMIT) {
    return { ok: false, code: "batch_too_large", message: "batch_too_large" };
  }
  const gate = await checkAutomationSendGate(user.id, companyIds.length);
  if (!gate.ok) return gate;

  const effectiveBundleMode = bundleMode === "merged" ? "merged" : "separate";
  const sharedDocBytesCache = effectiveBundleMode === "merged" ? new Map<string, Uint8Array>() : undefined;
  const num = (k: string) => Number(formData.get(k) ?? 0);
  const schedule: AutoBewerbScheduleInput = {
    timeZone: String(formData.get("scheduleTimezone") ?? "Europe/Berlin"),
    year: num("scheduleYear"),
    month: num("scheduleMonth"),
    day: num("scheduleDay"),
    hour: num("scheduleHour"),
    minute: num("scheduleMinute"),
  };
  const workspace = await getAutoBewerbWorkspace(user.id);
  const results: SendCompanyResult[] = [];
  const offsetsMs = computeBatchPacingOffsetsMs(
    companyIds.length,
    "safe_drip",
    `${user.id}:${schedule.year}-${schedule.month}-${schedule.day}:${schedule.hour}:${schedule.minute}`,
  );
  const multi = companyIds.length >= 2;
  const scheduledBaseMs = zonedTimeToUtc(
    schedule.year,
    schedule.month,
    schedule.day,
    schedule.hour,
    schedule.minute,
    schedule.timeZone,
  );
  for (let i = 0; i < companyIds.length; i += 1) {
    const companyId = companyIds[i];
    const view = workspace.companies.find((c) => c.company.id === companyId);
    if (!view) {
      results.push({ companyId, ok: false, code: "not_found", message: "not_found" });
      continue;
    }
    let reservedRunId: string | null = null;
    if (gate.metered) {
      const runId = crypto.randomUUID();
      const reserved = await reserveFeatureOp(user.id, "automation", runId);
      if (reserved.outcome === "quota_exhausted" || reserved.outcome === "feature_disabled") {
        results.push({ companyId, ok: false, code: reserved.outcome, message: reserved.outcome });
        continue;
      }
      if (reserved.outcome === "error") {
        results.push({ companyId, ok: false, code: "quota_unavailable", message: "quota_unavailable" });
        continue;
      }
      if (reserved.outcome === "reserved") reservedRunId = runId;
    }
    const r = view.company;
    const offsetMs = offsetsMs[i] ?? 0;
    // Same global-configuration resolution as the immediate send path —
    // scheduled sends and retries can never carry different e-mail settings.
    const res = await prepareAutoBewerbSend(user.id, {
      companyId: r.id,
      schedule,
      enableAntiFingerprint: multi,
      bundleMode: effectiveBundleMode,
      sharedDocBytesCache,
      ...(offsetMs > 0 && scheduledBaseMs !== null
        ? {
            nextAttemptAt: new Date(scheduledBaseMs + offsetMs).toISOString(),
          }
        : {}),
    });
    if (reservedRunId) {
      if (res.ok) {
        await completeFeatureOp(user.id, "automation", reservedRunId);
      } else {
        await releaseFeatureOp(user.id, "automation", reservedRunId).catch(() => undefined);
      }
    }
    results.push({
      companyId: r.id,
      ok: res.ok,
      code: res.code,
      message: res.message,
      dispatchStatus: res.dispatchStatus,
      failureCode: res.failureCode ?? null,
      scheduledAt: res.scheduledAt ?? null,
    });
  }
  return { ok: true, value: results };
}

/**
 * Generation allowance for the two metered bulk operations of the wizard
 * (Lebenslauf = `resume_ai`, per cycle; Anschreiben = `cover_letter`, per day).
 *
 * The bulk buttons use it to gate themselves BEFORE a run and to explain a
 * stop honestly: with N companies and M units left, generating all N is
 * impossible — the wizard must say so up front instead of painting a wall of
 * identical "limit reached" rows one by one (the reported symptom).
 *
 * Read-only, first-party (`checkFeature` reads the plan + the meter).
 */
export async function getGenerationAllowanceAction(): Promise<{
  cv: GenerationAllowance;
  letter: GenerationAllowance;
}> {
  const user = await requireActiveUserSession();
  if (!user) {
    const empty: GenerationAllowance = {
      limit: 0,
      used: 0,
      remaining: 0,
      resetsAt: null,
    };
    return { cv: empty, letter: empty };
  }
  const [cv, letter] = await Promise.all([
    checkFeature(user.id, "resume_ai"),
    checkFeature(user.id, "cover_letter"),
  ]);
  const shape = (e: {
    limit: number | null;
    used: number;
    remaining: number | null;
    resetsAt: number | null;
  }): GenerationAllowance => ({
    limit: e.limit,
    used: e.used,
    // `null` means UNMETERED (no plan quota) — never report that as zero.
    remaining: e.remaining,
    resetsAt: e.resetsAt,
  });
  return { cv: shape(cv), letter: shape(letter) };
}

export interface GenerationAllowance {
  /** null = unmetered plan (no cap). */
  limit: number | null;
  used: number;
  /** null = unmetered; 0 = exhausted. */
  remaining: number | null;
  /** Epoch ms (UTC) when the counter resets; null when it never resets. */
  resetsAt: number | null;
}
