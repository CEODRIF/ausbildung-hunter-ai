import "server-only";

import { createHash, randomUUID } from "node:crypto";
import { after } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isUserAdmin } from "@/lib/billing/admin";
import { effectiveUploadLimitBytes } from "@/lib/billing/entitlement-service";
import { detectFileType } from "@/lib/ai-service";
import {
  MAX_CHAIN_WAIT_WINDOW_MS,
  triggerAutoBewerbBackgroundDrainCoalesced,
} from "./background-drain";
import {
  createEmailProvider,
  type ProviderFailure,
} from "@/lib/email-providers";
import {
  BEW_LETTER_PDF_MIME,
  buildLetterFolio,
  generateLetterPdf,
  letterPdfFilename,
} from "@/lib/bew-letter-pdf";
import {
  cvHasContent,
  sanitizeCvDocument,
  type CvDocument,
} from "@/lib/templates/cv";
import { candidateProfileSchema, type CandidateProfile } from "@/lib/bewerbung-schema";
import {
  autoBewerbLetterSchema,
  AUTO_BEWERB_COMPANY_LIMIT,
  AUTO_BEWERB_DOC_CATEGORIES,
  AUTO_BEWERB_RELEASED_STATUSES,
  AUTO_BEWERB_RESERVED_STATUSES,
  isAutoBewerbReservedStatus,
  AUTO_BEWERB_TABLES,
  classifyProbeError,
  isValidEmail,
  normalizeCompanyKey,
  resolveAutoBewerbRecipient,
  buildAutoBewerbGreeting,
  substituteEmailTokens,
  type AutoBewerbCapacity,
  type AutoBewerbEmailSettings,
  type AutoBewerbSendHistoryItem,
  adExtractSchema,
  adAnalysisSchema,
  type AdAnalysis,
  type AdExtract,
  type AutoBewerbAttachmentRow,
  type AutoBewerbBatchRow,
  type AutoBewerbBatchSnapshot,
  type AutoBewerbBatchStatus,
  type AutoBewerbBatchView,
  type AutoBewerbCompanyRow,
  type AutoBewerbDocumentRow,
  type AutoBewerbProfileRow,
  type AutoBewerbSendAttemptRow,
  type AutoBewerbSendPayload,
  type AutoBewerbSendStats,
} from "./schema";
import { reserveSenderSlot, SENDER_SLOT_WAIT_BUDGET_MS } from "../email-rate-limit";
import {
  buildMergedApplicationPdf,
  filterAttachmentsForBundleMode,
  mergedBundlePdfFilename,
  normalizeAttachmentBundleMode,
  orderAttachmentsForMergedBundle,
  type AttachmentBundleMode,
  type MergeableDocument,
} from "./pdf-bundle";
import {
  applyAntiFingerprintVariation,
  applySubjectAntiFingerprintVariation,
  cleanupEmptyPositionArtifacts,
  computeBatchPacingOffsetsMs,
  detectEmailApplicationMode,
  interleaveByRecipientDomain,
  isBuiltInAutoEmailTemplate,
  selectAutoVariedTemplateForCompany,
  type BatchPacingMode,
} from "./deliverability";
import { CvPdfOverflowError, cvPdfFilename, generateCvPdf } from "./cv-pdf";
import {
  buildCoverLetterSubject,
  cleanRoleTitle,
  detectLetterApplicationMode,
  polishGermanCoverLetter,
  resolveCompanyHeaderInfo,
} from "./letter-fallback";
import { selectBestCoverLetterTemplate } from "./letter-template-match";
import { parseAdDeadline } from "../studio/quality";
import { zonedTimeToUtc } from "../studio/timezone";
import {
  emailBodyToHtml,
  escapeHtml,
  listUserEmailAccounts,
} from "../studio";
import { sanitizeEmailHtml, htmlToText } from "../email-sanitize";
import {
  PROFILE_PHOTO_EXT,
  PROFILE_PHOTO_MAX_BYTES,
  PROFILE_PHOTO_MIME,
  buildPhotoRef,
  profilePhotoStoragePath,
  validateProfilePhoto,
} from "./profile-photo";
import { processProfilePhoto, resolvePhotoDataUrl } from "./profile-photo-process";
import type { AutoBewerbProfilePhotoRow } from "./schema";
import { SIGNATURE_MIME, signatureStoragePaths, validateSignature } from "./signature";
import type { Opportunity } from "@/lib/opportunities/types";
import { hasRealContactEmail } from "@/lib/opportunities/providers/arbeitsagentur";

/**
 * AUTO BEWERB — server-side data + dispatch engine (the /auto-bewerb workflow).
 *
 * Ownership contract (identical to the studio and bew tables): every read
 * re-scopes by `user_id`;
 * `user_id`; every write runs with the service role AFTER the ownership
 * check, because RLS is SELECT-only for owners. The identity always comes
 * from the session (or the cron worker's RPC) — never from client input.
 *
 * Send safety:
 *  - a send requires the user's explicit CONFIRMATION (the UI shows the exact
 *    shared e-mail + every verified recipient + the attachments), complete
 *    company data (verified recipient + the documents the attachment flags
 *    demand) and an active, owned email account — every condition is
 *    re-checked server-side at prepare AND dispatch time. Companies are
 *    AUTO-approved since migration 20261223000000: there is no manual
 *    "Genehmigen" step; the `approved` column is a historical audit field
 *    the engine never gates on (no legacy approved=false row can block a
 *    send).
 *  - each logical send is one auto_bewerb_send_attempts row with a unique
 *    idempotency_key; the claim is an atomic `update … where status='queued'`,
 *    so concurrent dispatchers can never double-send;
 *  - "uncertain" provider failures are terminal (no auto-resend);
 *  - temporary failures retry with backoff up to 3 attempts.
 *  - The shared email-body template is rendered (token substitution) at
 *    PREPARE time only — the stored row keeps the raw template/override so
 *    editing the template updates every future send (never a past one).
 */

export type AutoBewerbErrorCode =
  | "schema_pending"
  | "not_found"
  | "send_in_progress"
  | "already_sent"
  | "no_email_account"
  | "invalid_recipient"
  | "invalid_file_type"
  | "file_too_large"
  | "invalid_schedule"
  /** The selected campaign time is outside 07:30–10:30 Europe/Berlin. */
  | "schedule_outside_window"
  /** Fail-closed: an out-of-window send could not be held for the next window. */
  | "sending_unavailable"
  | "schedule_after_deadline"
  | "not_cancellable"
  | "workflow_full"
  /** A slot-unique conflict that survived the bounded retry budget — the
   *  reserved row count does NOT confirm the 100 limit, so this is a
   *  transient/stale-state conflict the user can safely retry, never a
   *  fabricated "limit reached". */
  | "slot_conflict"
  | "company_duplicate"
  | "not_deletable"
  | "scheduled_protected"
  | "no_template"
  | "no_subject"
  | "missing_cv"
  | "missing_letter"
  | "cv_overflow"
  | "cv_render_failed"
  | "cv_upload_failed"
  | "letter_render_failed"
  | "letter_upload_failed"
  | "invalid_document"
  | "storage_error"
  | "dispatch_error";

export type AutoBewerbOpResult<T = undefined> =
  | { ok: true; value?: T }
  | { ok: false; code: AutoBewerbErrorCode; message: string };

const fail = (code: AutoBewerbErrorCode, message: string): AutoBewerbOpResult<never> => ({
  ok: false,
  code,
  message,
});

/** File types the private `application-attachments` bucket accepts
 *  (same allow-list as the studio attachments). */
const ATTACHMENT_MIME: Record<string, string> = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  png: "image/png",
  jpeg: "image/jpeg",
};
const ATTACHMENT_BUCKET = "application-attachments";
const ATTACHMENT_HARD_CAP_BYTES = 10 * 1024 * 1024;
const MAX_SEND_ATTEMPTS = 3;
/** Bounded retry budget for the slot allocator when the insert loses a
 *  slot-unique race: reload the occupied RESERVED slots, pick another free
 *  slot, re-insert. Never infinite — after the budget the rows are re-read
 *  and the user gets the truth (confirmed ≥ 100 reserved ⇒ workflow_full,
 *  otherwise a distinct slot_conflict). */
const SLOT_ALLOC_MAX_ATTEMPTS = 3;
const DOC_CATEGORIES_SET = new Set<string>(AUTO_BEWERB_DOC_CATEGORIES);

/** Storage paths for the server-rendered per-company PDFs (private bucket). */
export const autoBewerbCvPdfStoragePath = (userId: string, companyId: string): string =>
  `auto-bewerb/cv/${userId}/${companyId}.pdf`;
export const autoBewerbLetterPdfStoragePath = (userId: string, companyId: string): string =>
  `auto-bewerb/letter/${userId}/${companyId}.pdf`;
export const autoBewerbMergedPdfStoragePath = (userId: string, companyId: string): string =>
  `auto-bewerb/merged/${userId}/${companyId}.pdf`;

function sanitizeFileName(name: string): string {
  // Character filter, then collapse dot-runs and strip leading dots so the
  // display name can never contain '..' (traversal-ish names stay inert).
  const filtered = name.replace(/[^a-zA-Z0-9.äöüßÄÖÜ-]/g, "_");
  return (
    filtered
      .replace(/\.{2,}/g, ".")
      .replace(/^\.+/, "")
      .slice(0, 255) || "datei"
  );
}

// ---------------------------------------------------------------------------
// Schema probe (graceful degradation before the manual migration is applied)
// ---------------------------------------------------------------------------

/** A NEGATIVE probe is only trusted this long: a transient Supabase error
 *  (or a migration applied moments later — including the PostgREST
 *  schema-cache refresh that follows a migration) must not pin the "setup
 *  pending" state for the whole serverless instance. Positive results are
 *  cached. */
const PROBE_NEGATIVE_TTL_MS = 60_000;

let probeCache: { at: number; missing: string[]; blocked: string[] } | null = null;

export interface AutoBewerbProbeResult {
  /** Relations that do not exist yet (or that PostgREST has not seen yet —
   *  schema-cache lag reports the same error shape; transient). */
  missing: string[];
  /** Relations whose probe was refused/failed for a reason OTHER than
   *  "not found" (permissions, connectivity, …). These are never reported
   *  as missing tables. */
  blocked: string[];
}

/**
 * Probe all seven AUTO BEWERB tables through the SAME admin client the
 * engine uses for its real queries, so probe failure tracks the actual
 * access problem.
 *
 * The probe query is deliberately `select("*")` — NOT `select("id")`: not
 * every table has an `id` column (`auto_bewerb_company_attachments` has a
 * composite primary key, `auto_bewerb_email_templates` is keyed by
 * `user_id`). A column-specific probe reports a fully migrated database as
 * "tables missing" forever — no retry can fix that.
 *
 * Error classes stay distinct: only the "relation not found" shape counts
 * as missing; everything else is logged with its PostgREST error text
 * (server-side diagnostics) and surfaced as a separate honest UI state.
 */
export async function getAutoBewerbProbe(): Promise<AutoBewerbProbeResult> {
  if (probeCache) {
    const positive = probeCache.missing.length === 0 && probeCache.blocked.length === 0;
    if (positive || Date.now() - probeCache.at < PROBE_NEGATIVE_TTL_MS) {
      return { missing: probeCache.missing, blocked: probeCache.blocked };
    }
  }
  const results = await Promise.all(
    AUTO_BEWERB_TABLES.map(async (table): Promise<{ table: string; error: string | null }> => {
      try {
        const { error } = await createAdminClient().from(table).select("*").limit(1);
        return { table, error: error?.message ?? null };
      } catch (e) {
        return { table, error: e instanceof Error ? e.message : String(e) };
      }
    }),
  );
  const missing: string[] = [];
  const blocked: string[] = [];
  for (const { table, error } of results) {
    if (!error) continue;
    if (classifyProbeError({ message: error }) === "missing") {
      missing.push(table);
    } else {
      blocked.push(table);
      console.error(`[auto-bewerb] schema probe blocked on "${table}": ${error}`);
    }
  }
  probeCache = { at: Date.now(), missing, blocked };
  return { missing, blocked };
}

/** Boolean probe (true = all AUTO BEWERB tables reachable). */
export function hasAutoBewerbSchema(): Promise<boolean> {
  return getAutoBewerbProbe().then((p) => p.missing.length === 0 && p.blocked.length === 0);
}

/** Map a PostgREST insert error to a safe, actionable UI outcome (only
 *  allow-listed shapes are forwarded — raw driver details stay server-side). */
function classifyInsertError(error: { message?: string } | null | undefined): AutoBewerbOpResult<never> {
  const raw = error?.message ?? "";
  const msg = raw.replace(/^\d{5}: /, "");
  if (/could not find the table|pgrst205|relation "public\.auto_bewerb_companies" does not exist/i.test(msg)) {
    return fail("schema_pending", "Die Datenbank der Bewerbungszentrale wird vorbereitet.");
  }
  const col = msg.match(/^column "([a-z0-9_]+)" does not exist/i);
  if (col) {
    return fail(
      "storage_error",
      `Das Datenbank-Schema ist veraltet (Feld "${col[1]}" fehlt) — bitte die Bewerbungszentrale-Migration neu anwenden.`,
    );
  }
  if (/value too long for type/i.test(msg)) {
    return fail(
      "storage_error",
      "Das Datenbank-Schema ist veraltet (Spaltentyp zu kurz) — bitte die Bewerbungszentrale-Migration neu anwenden.",
    );
  }
  // Two concurrent creates that both computed the same smallest free slot:
  // the unique index refused the second one — a safe "workflow full", never an
  // over-capacity company.
  if (/auto_bewerb_companies_user_slot_unique/i.test(msg)) {
    return fail(
      "workflow_full",
      `Ihr globales Limit von ${AUTO_BEWERB_COMPANY_LIMIT} Unternehmen ist gerade erreicht — bitte kurz erneut versuchen.`,
    );
  }
  // Same company added twice: the partial unique index is the arbiter.
  if (/auto_bewerb_companies_user_company_unique/i.test(msg)) {
    return fail("company_duplicate", "Dieses Unternehmen wurde bereits hinzugefügt.");
  }
  if (/duplicate key/i.test(msg)) {
    return fail("storage_error", "Dieser Eintrag wurde gerade eben gespeichert — bitte die Seite aktualisieren.");
  }
  console.error(`[auto-bewerb] unclassified auto_bewerb_companies write error: ${raw}`);
  return fail("storage_error", "Speichern fehlgeschlagen. Bitte erneut versuchen.");
}

// ---------------------------------------------------------------------------
// Step 1 — the analyzed CV profile (one row per user)
// ---------------------------------------------------------------------------

export async function getAutoBewerbProfile(userId: string): Promise<AutoBewerbProfileRow | null> {
  const admin = createAdminClient();
  const [autoRes, scannerRes] = await Promise.all([
    admin
      .from("auto_bewerb_profiles")
      .select("*")
      .eq("user_id", userId)
      .maybeSingle(),
    admin
      .from("candidate_profiles")
      .select("id, profile_json, created_at, updated_at")
      .eq("user_id", userId)
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle<{
        id: string;
        profile_json: unknown;
        created_at?: string | null;
        updated_at?: string | null;
      }>(),
  ]);

  let autoRow: AutoBewerbProfileRow | null = null;
  if (!autoRes.error && autoRes.data) {
    const candidate = autoRes.data as unknown as AutoBewerbProfileRow;
    const parsedAuto = candidate.extracted
      ? candidateProfileSchema.safeParse(candidate.extracted)
      : null;
    candidate.extracted = parsedAuto?.success ? parsedAuto.data : null;
    if (candidate.extracted) autoRow = candidate;
  }

  let scannerRow: AutoBewerbProfileRow | null = null;
  if (!scannerRes.error && scannerRes.data?.profile_json) {
    const parsedScanner = candidateProfileSchema.safeParse(scannerRes.data.profile_json);
    if (parsedScanner.success) {
      const ts =
        scannerRes.data.updated_at ??
        scannerRes.data.created_at ??
        new Date().toISOString();
      const hash = createHash("sha256")
        .update(JSON.stringify(parsedScanner.data))
        .digest("hex");
      scannerRow = {
        id: `scanner:${scannerRes.data.id}`,
        user_id: userId,
        cv_file_name: "bewerbung-scanner",
        cv_mime_type: "application/x-scanner-profile",
        cv_size_bytes: 0,
        cv_storage_path: "",
        cv_hash: hash,
        extracted: parsedScanner.data,
        analyzed_at: ts,
        created_at: scannerRes.data.created_at ?? ts,
        updated_at: ts,
      };
    }
  }

  if (autoRow && scannerRow) {
    const autoTs = Date.parse(autoRow.analyzed_at || autoRow.updated_at || "") || 0;
    const scannerTs = Date.parse(scannerRow.updated_at || scannerRow.analyzed_at || "") || 0;
    return scannerTs >= autoTs ? scannerRow : autoRow;
  }
  return scannerRow ?? autoRow;
}

export interface SaveAutoBewerbProfileInput {
  cvFileName: string;
  cvMime: string;
  cvSizeBytes: number;
  cvStoragePath: string;
  /** sha256 hex of the uploaded bytes (reuse fingerprint). */
  cvHash: string;
  extracted: CandidateProfile;
}

/** Upsert the user's CV profile. When the stored file differs, the OLD
 *  storage object is removed (best effort) — the replacement is the source
 *  of truth, and the extracted data belongs to the new file. */
export async function saveAutoBewerbProfile(
  userId: string,
  input: SaveAutoBewerbProfileInput,
): Promise<AutoBewerbOpResult<AutoBewerbProfileRow>> {
  if (!(await hasAutoBewerbSchema())) return fail("schema_pending", "Die Datenbank der Bewerbungszentrale wird vorbereitet.");
  const parsed = candidateProfileSchema.safeParse(input.extracted);
  if (!parsed.success) return fail("invalid_document", "Das extrahierte Profil ist ungültig.");
  const extracted = { ...parsed.data, goal: "ausbildung" as const };
  const admin = createAdminClient();

  const { data: existingData } = await admin
    .from("auto_bewerb_profiles")
    .select("id, cv_storage_path")
    .eq("user_id", userId)
    .maybeSingle();
  const existing = (existingData ?? null) as { id: string; cv_storage_path: string } | null;

  if (existing && existing.cv_storage_path !== input.cvStoragePath) {
    // Replace: drop the previous file so no orphan object remains.
    await admin
      .storage.from(ATTACHMENT_BUCKET)
      .remove([existing.cv_storage_path])
      .catch(() => undefined);
  }

  const now = new Date().toISOString();
  if (existing) {
    const { data, error } = await admin
      .from("auto_bewerb_profiles")
      .update({
        cv_file_name: input.cvFileName.slice(0, 255),
        cv_mime_type: input.cvMime,
        cv_size_bytes: Math.max(0, input.cvSizeBytes),
        cv_storage_path: input.cvStoragePath,
        cv_hash: input.cvHash,
        extracted,
        analyzed_at: now,
      })
      .eq("id", existing.id)
      .eq("user_id", userId)
      .select("*")
      .maybeSingle();
    if (error || !data) return fail("storage_error", "Profil konnte nicht gespeichert werden.");
    void logAutoBewerbActivity(userId, "auto_bewerb_profile_replaced", "Bewerbungszentrale: Lebenslauf ersetzt");
    return { ok: true, value: data as unknown as AutoBewerbProfileRow };
  }

  const { data, error } = await admin
    .from("auto_bewerb_profiles")
    .insert({
      user_id: userId,
      cv_file_name: input.cvFileName.slice(0, 255),
      cv_mime_type: input.cvMime,
      cv_size_bytes: Math.max(0, input.cvSizeBytes),
      cv_storage_path: input.cvStoragePath,
      cv_hash: input.cvHash,
      extracted,
      analyzed_at: now,
    })
    .select("*")
    .single();
  if (error || !data) {
    console.error(`[auto-bewerb] profile insert failed: ${error?.message ?? "unknown"}`);
    return fail("storage_error", "Profil konnte nicht gespeichert werden.");
  }
  void logAutoBewerbActivity(userId, "auto_bewerb_profile_created", "Bewerbungszentrale: Lebenslauf analysiert");
  return { ok: true, value: data as unknown as AutoBewerbProfileRow };
}

/** Persist the user's CORRECTIONS of the extracted profile (Step 1 review).
 *  The file itself is untouched; the corrected profile becomes the source of
 *  truth for every generated document (guarded against it, never the other
 *  way round). */
export async function updateAutoBewerbProfileExtract(
  userId: string,
  extracted: CandidateProfile,
): Promise<AutoBewerbOpResult<AutoBewerbProfileRow>> {
  const parsed = candidateProfileSchema.safeParse(extracted);
  if (!parsed.success) return fail("invalid_document", "Das Profil ist ungültig.");
  const { data, error } = await createAdminClient()
    .from("auto_bewerb_profiles")
    .update({ extracted: { ...parsed.data, goal: "ausbildung" as const } })
    .eq("user_id", userId)
    .select("*")
    .maybeSingle();
  if (error || !data) return fail("not_found", "Profil nicht gefunden.");
  return { ok: true, value: data as unknown as AutoBewerbProfileRow };
}

/** Create or update a manually filled candidate profile (Step 1 manual entry).
 *  Does not require an uploaded CV file — persists directly into
 *  auto_bewerb_profiles so every downstream step (Step 4 CV generation,
 *  Step 5 cover letter, Step 6 email) reads the exact user-verified facts. */
export async function upsertManualAutoBewerbProfile(
  userId: string,
  extractedInput: CandidateProfile,
): Promise<AutoBewerbOpResult<AutoBewerbProfileRow>> {
  const parsed = candidateProfileSchema.safeParse(extractedInput);
  if (!parsed.success) return fail("invalid_document", "Das Profil ist ungültig.");
  const extracted: CandidateProfile = { ...parsed.data, goal: "ausbildung" };
  const admin = createAdminClient();
  const { data: existing } = await admin
    .from("auto_bewerb_profiles")
    .select("id")
    .eq("user_id", userId)
    .maybeSingle();

  const now = new Date().toISOString();
  const hash = createHash("sha256").update(JSON.stringify(extracted)).digest("hex");

  if (existing) {
    const { data, error } = await admin
      .from("auto_bewerb_profiles")
      .update({
        extracted,
        cv_hash: hash,
        analyzed_at: now,
      })
      .eq("id", existing.id)
      .eq("user_id", userId)
      .select("*")
      .maybeSingle();
    if (error || !data) return fail("storage_error", "Profil konnte nicht gespeichert werden.");
    return { ok: true, value: data as unknown as AutoBewerbProfileRow };
  }

  const { data, error } = await admin
    .from("auto_bewerb_profiles")
    .insert({
      user_id: userId,
      cv_file_name: "manual-profile",
      cv_mime_type: "application/x-manual-profile",
      cv_size_bytes: 0,
      cv_storage_path: "",
      cv_hash: hash,
      extracted,
      analyzed_at: now,
    })
    .select("*")
    .single();
  if (error || !data) {
    console.error(`[auto-bewerb] manual profile insert failed: ${error?.message ?? "unknown"}`);
    return fail("storage_error", "Profil konnte nicht gespeichert werden.");
  }
  void logAutoBewerbActivity(userId, "auto_bewerb_profile_created", "Bewerbungszentrale: Profil manuell ausgefüllt");
  return { ok: true, value: data as unknown as AutoBewerbProfileRow };
}

/** Delete the whole CV profile (user request): removes the stored file (if any)
 *  and the row. Already-generated company documents keep their reviewed content
 *  (they are versioned copies, not live links). */
export async function deleteAutoBewerbProfile(userId: string): Promise<AutoBewerbOpResult> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("auto_bewerb_profiles")
    .select("cv_storage_path")
    .eq("user_id", userId)
    .maybeSingle();
  if (!data) return fail("not_found", "Profil nicht gefunden.");
  const storagePath = (data as { cv_storage_path: string }).cv_storage_path;
  if (storagePath) {
    await admin
      .storage.from(ATTACHMENT_BUCKET)
      .remove([storagePath])
      .catch(() => undefined);
  }
  const { error } = await admin.from("auto_bewerb_profiles").delete().eq("user_id", userId);
  if (error) return fail("storage_error", "Löschen fehlgeschlagen.");
  void logAutoBewerbActivity(userId, "auto_bewerb_profile_deleted", "Bewerbungszentrale: Lebenslauf gelöscht");
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Step 1 — professional profile photo (independent of the CV file)
// ---------------------------------------------------------------------------

/**
 * The photo feature has its OWN schema probe (migration
 * 20261216000000_auto_bewerb_profile_photo.sql): a deployment of this code
 * BEFORE the migration is applied must degrade ONLY the photo card, never
 * the whole 7-table workflow (AUTO_BEWERB_TABLES stays untouched).
 *
 * Negative results are cached 60 s (same TTL as the table probe): a
 * schema-cache refresh after a just-applied migration must not pin the
 * "photo unavailable" state for the whole serverless instance.
 */
const PHOTO_PROBE_NEGATIVE_TTL_MS = 60_000;
let photoProbeCache: { at: number; available: boolean } | null = null;

export async function getAutoBewerbPhotoProbe(): Promise<{ available: boolean }> {
  if (photoProbeCache) {
    if (photoProbeCache.available || Date.now() - photoProbeCache.at < PHOTO_PROBE_NEGATIVE_TTL_MS) {
      return { available: photoProbeCache.available };
    }
  }
  let available = true;
  try {
    const { error } = await createAdminClient()
      .from("auto_bewerb_profile_photos")
      .select("*")
      .limit(1);
    if (error) {
      available = classifyProbeError({ message: error.message ?? String(error) }) !== "missing";
      if (!available) {
        // Missing table = migration not applied yet: an expected, silent state.
      } else {
        console.error(`[auto-bewerb] photo schema probe blocked: ${error}`);
      }
    }
  } catch (e) {
    available = false;
    console.error(`[auto-bewerb] photo schema probe error: ${e instanceof Error ? e.message : e}`);
  }
  photoProbeCache = { at: Date.now(), available };
  return { available };
}

/** Boolean probe (true = the profile-photo table is reachable). */
export function hasAutoBewerbPhotoSchema(): Promise<boolean> {
  return getAutoBewerbPhotoProbe().then((p) => p.available);
}

export async function getAutoBewerbProfilePhoto(userId: string): Promise<AutoBewerbProfilePhotoRow | null> {
  const { data, error } = await createAdminClient()
    .from("auto_bewerb_profile_photos")
    .select("*")
    .eq("user_id", userId)
    .maybeSingle();
  if (error || !data) return null;
  return data as unknown as AutoBewerbProfilePhotoRow;
}

const PHOTO_EXT_BY_MIME: Record<string, "jpg" | "png" | "webp"> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

/** The current photo's frozen CV reference (null = no photo / unsupported /
 *  unknown mime — the workflow simply continues without a photograph). */
export async function getAutoBewerbProfilePhotoRef(userId: string): Promise<string | null> {
  const row = await getAutoBewerbProfilePhoto(userId).catch(() => null);
  const ext = row ? PHOTO_EXT_BY_MIME[row.photo_mime_type] : undefined;
  return row && ext ? buildPhotoRef(row.photo_hash, ext) : null;
}

/**
 * Upload / REPLACE the candidate's professional photo.
 *
 * Pipeline: magic-byte validation (the bytes are the source of truth) →
 * size + dimension caps → best-effort optimization (aspect preserved; a
 * failed optimization keeps the original validated bytes) → sha256 of the
 * STORED bytes → private bucket under `${userId}/auto-bewerb/photo/`
 * (owner-scoped, unguessable, content-deduplicated) → upsert of the single
 * owner row (the ONLY "current photo" source of truth).
 *
 * Replaced objects are deliberately KEPT in storage: previously generated
 * CVs freeze the photo by hash reference and must never silently change.
 */
export async function uploadAutoBewerbProfilePhoto(
  userId: string,
  buffer: Buffer,
): Promise<AutoBewerbOpResult<{ ref: string; hash: string; mime: string; sizeBytes: number }>> {
  if (!(await hasAutoBewerbPhotoSchema())) {
    return fail("schema_pending", "Die Foto-Funktion wird vorbereitet. Bitte die Migration anwenden und erneut laden.");
  }
  const validation = validateProfilePhoto(buffer);
  if (!validation.ok) {
    const message =
      validation.code === "too_large"
        ? `Das Foto ist zu groß (max. ${Math.floor(PROFILE_PHOTO_MAX_BYTES / 1024 / 1024)} MB).`
        : validation.code === "too_small"
          ? "Das Foto ist zu klein (mind. 300 px pro Seite)."
          : validation.code === "too_high_resolution"
            ? "Das Foto hat eine unzulässig hohe Auflösung (max. 8000 px pro Seite)."
            : "Nur JPG, JPEG, PNG oder WEBP werden akzeptiert.";
    return fail(validation.code === "too_large" ? "file_too_large" : "invalid_file_type", message);
  }

  const processed =
    (await processProfilePhoto(buffer, validation.type)) ?? {
      buffer,
      ext: PROFILE_PHOTO_EXT[validation.type],
      mime: PROFILE_PHOTO_MIME[validation.type],
      width: 0,
      height: 0,
      optimized: false,
    };
  if (processed.buffer.length > PROFILE_PHOTO_MAX_BYTES) {
    return fail("file_too_large", `Das Foto ist zu groß (max. ${Math.floor(PROFILE_PHOTO_MAX_BYTES / 1024 / 1024)} MB).`);
  }

  const admin = createAdminClient();
  const fileHash = createHash("sha256").update(processed.buffer).digest("hex");
  const path = profilePhotoStoragePath(userId, fileHash, processed.ext);
  const { error: uploadError } = await admin
    .storage.from(ATTACHMENT_BUCKET)
    .upload(path, processed.buffer, { contentType: processed.mime, upsert: true });
  if (uploadError) return fail("storage_error", "Foto-Upload fehlgeschlagen. Bitte erneut versuchen.");

  const now = new Date().toISOString();
  const { error } = await admin
    .from("auto_bewerb_profile_photos")
    .upsert(
      {
        user_id: userId,
        photo_mime_type: processed.mime,
        photo_size_bytes: processed.buffer.length,
        photo_hash: fileHash,
        photo_storage_path: path,
        uploaded_at: now,
      },
      { onConflict: "user_id" },
    );
  if (error) {
    // Roll the object back so no orphan private file remains.
    await admin.storage.from(ATTACHMENT_BUCKET).remove([path]).catch(() => undefined);
    console.error(`[auto-bewerb] photo upsert failed: ${error.message}`);
    return fail("storage_error", "Foto konnte nicht gespeichert werden. Bitte erneut versuchen.");
  }
  void logAutoBewerbActivity(userId, "auto_bewerb_profile_photo_uploaded", "Bewerbungszentrale: Bewerbungsfoto hochgeladen");
  return {
    ok: true,
    value: { ref: buildPhotoRef(fileHash, processed.ext), hash: fileHash, mime: processed.mime, sizeBytes: processed.buffer.length },
  };
}

/** Remove the current photo (user request). The storage object is KEPT —
 *  previously saved CVs hold the frozen hash reference (see upload). */
export async function deleteAutoBewerbProfilePhoto(userId: string): Promise<AutoBewerbOpResult> {
  if (!(await hasAutoBewerbPhotoSchema())) return fail("schema_pending", "Die Foto-Funktion wird vorbereitet.");
  const { error } = await createAdminClient()
    .from("auto_bewerb_profile_photos")
    .delete()
    .eq("user_id", userId);
  if (error) return fail("storage_error", "Das Foto konnte nicht entfernt werden. Bitte erneut versuchen.");
  void logAutoBewerbActivity(userId, "auto_bewerb_profile_photo_removed", "Bewerbungszentrale: Bewerbungsfoto entfernt");
  return { ok: true };
}

/**
 * Resolve a CV photo reference to renderable bytes for the VERIFIED owner.
 * The storage path is constructed from the session-verified userId — the
 * reference itself carries only the content hash (no path, no URL).
 * A missing object (photo removed) resolves to null: the renderer then
 * simply omits the photo, it never fails the document.
 */
export async function resolveAutoBewerbPhotoDataUrl(
  userId: string,
  ref: string | null,
): Promise<string | null> {
  if (!ref) return null;
  if (ref.startsWith("data:image/")) {
    // Legacy inline data URL (CV Builder documents) — no storage access.
    return ref.length <= 8 * 1024 * 1024 ? ref : null;
  }
  try {
    return await resolvePhotoDataUrl(userId, ref, async (uid, hash, ext) => {
      const path = profilePhotoStoragePath(uid, hash, ext);
      const storage = createAdminClient().storage.from(ATTACHMENT_BUCKET) as {
        download: (p: string) => Promise<{ data: Blob | null; error: { message?: string } | null }>;
      };
      const { data, error } = await storage.download(path);
      if (error || !data) return null;
      return Buffer.from(await data.arrayBuffer());
    });
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Step 5 — the candidate's GENUINE handwritten signature
// ---------------------------------------------------------------------------
//
// One signature per user, at a FIXED owner-scoped path in the private
// `application-attachments` bucket — deliberately NOT a row in the
// `auto_bewerb_attachments` e-mail library (no migration, and it can never
// become a standalone e-mail attachment). The image is embedded INTO the
// cover-letter PDF (a separate attachment), between the closing and the name.
// It is the user's uploaded image — never generated or invented.

/** Upload / REPLACE the candidate's signature. Only the raw uploaded bytes
 *  (magic-byte validated, ≤ 5 MB, PNG or JPEG) are stored — the browser's
 *  MIME hint and file name are ignored. The opposite-format object is removed
 *  so exactly ONE signature always exists for the owner. */
export async function uploadAutoBewerbSignature(
  userId: string,
  buffer: Buffer,
): Promise<AutoBewerbOpResult<{ mime: string; sizeBytes: number }>> {
  const validation = validateSignature(buffer);
  if (!validation.ok) {
    const message =
      validation.code === "too_large"
        ? "Die Signatur ist zu groß (max. 5 MB)."
        : "Nur PNG oder JPEG werden akzeptiert.";
    return fail(validation.code === "too_large" ? "file_too_large" : "invalid_file_type", message);
  }
  const admin = createAdminClient();
  const { png, jpg } = signatureStoragePaths(userId);
  const target = validation.type === "png" ? png : jpg;
  const other = validation.type === "png" ? jpg : png;
  const { error: uploadError } = await admin
    .storage.from(ATTACHMENT_BUCKET)
    .upload(target, buffer, { contentType: SIGNATURE_MIME[validation.type], upsert: true });
  if (uploadError) return fail("storage_error", "Signatur-Upload fehlgeschlagen. Bitte erneut versuchen.");
  // Drop the opposite-format object: only ONE signature may exist per owner.
  await admin.storage.from(ATTACHMENT_BUCKET).remove([other]).catch(() => undefined);
  void logAutoBewerbActivity(userId, "auto_bewerb_signature_uploaded", "Bewerbungszentrale: Signatur hochgeladen");
  return { ok: true, value: { mime: SIGNATURE_MIME[validation.type], sizeBytes: buffer.length } };
}

/** Remove the candidate's signature (user request). Both fixed paths are
 *  cleared (one of them is always the live object). */
export async function deleteAutoBewerbSignature(userId: string): Promise<AutoBewerbOpResult> {
  const admin = createAdminClient();
  const { png, jpg } = signatureStoragePaths(userId);
  const { error } = await admin.storage.from(ATTACHMENT_BUCKET).remove([png, jpg]);
  if (error) return fail("storage_error", "Die Signatur konnte nicht entfernt werden. Bitte erneut versuchen.");
  void logAutoBewerbActivity(userId, "auto_bewerb_signature_removed", "Bewerbungszentrale: Signatur entfernt");
  return { ok: true };
}

/**
 * The current signature image for the VERIFIED owner (null = none). The
 * storage path is built from the session-verified userId — never client
 * input. PNG is tried first, then JPEG (the two fixed paths). A missing or
 * unreadable object resolves to null: the letter then renders with the
 * verified name line only (never a fabricated signature, never a failure).
 */
export async function getAutoBewerbSignatureImage(
  userId: string,
): Promise<{ bytes: Uint8Array; mime: string } | null> {
  const admin = createAdminClient();
  const { png, jpg } = signatureStoragePaths(userId);
  const candidates: Array<[string, string]> = [
    [png, "image/png"],
    [jpg, "image/jpeg"],
  ];
  for (const [path, mime] of candidates) {
    try {
      const { data, error } = await admin.storage.from(ATTACHMENT_BUCKET).download(path);
      if (!error && data) {
        const bytes = new Uint8Array(await data.arrayBuffer());
        if (bytes.length > 0) return { bytes, mime };
      }
    } catch {
      // Not found / transient → try the other format.
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Step 2 — companies (one per job advertisement, max 10)
// ---------------------------------------------------------------------------

export interface CreateAutoBewerbCompanyInput {
  adRaw: string;
  /** Display name — from the user's edit or the extraction's company field. */
  company?: string | null;
  extract?: AdExtract | null;
  analysis?: AdAnalysis | null;
  /** Candidate-facts fingerprint ({ cvHash }) at analysis time (reuse proof). */
  profileSnapshot?: unknown;
}

export async function createAutoBewerbCompany(
  userId: string,
  input: CreateAutoBewerbCompanyInput,
): Promise<AutoBewerbOpResult<AutoBewerbCompanyRow>> {
  if (!(await hasAutoBewerbSchema())) return fail("schema_pending", "Die Datenbank der Bewerbungszentrale wird vorbereitet.");
  const adRaw = input.adRaw.trim().slice(0, 30_000);
  if (adRaw.length < 1) return fail("invalid_recipient", "Bitte einen Anzeigentext eingeben.");
  // DEDUPE KEY — derived ONLY from the actually-known company name.
  // Portal ads frequently name no employer, and the job title is a common
  // position name shared by hundreds of employers — keying on it made every
  // SECOND ad with the same position collide as "company_duplicate" (the
  // "only one company gets added" bug). The database design exempts unknown
  // companies from name-dedupe (empty keys are not deduped — migration
  // 20261215000000): the job title stays a DISPLAY fallback only, and the
  // identical-ad check below still prevents the same ad being added twice
  // (same employer would receive a second, identical application).
  const knownCompany = (input.company ?? input.extract?.company ?? "").trim().slice(0, 200);
  const company = knownCompany || (input.extract?.jobTitle ?? "").trim().slice(0, 200) || "Unternehmen";
  const companyKey = normalizeCompanyKey(knownCompany);

  const admin = createAdminClient();
  // Duplicate check (upfront, for a friendly message + existing card):
  // Scoped to ACTIVE (reserved) companies only — a previously sent or
  // cancelled company has already left the active application center and
  // must NOT block re-adding with a false "already in application center"
  // error. Historical sent/cancelled rows keep their display name, recipient,
  // and send attempts intact; releasing their dedupe key (`company_key = ""`)
  // frees the partial unique index (`WHERE company_key <> ''`) without
  // touching any history.
  if (companyKey) {
    const { data: dups } = await admin
      .from("auto_bewerb_companies")
      .select("id, company, status")
      .eq("user_id", userId)
      .eq("company_key", companyKey);
    const matching = (dups ?? []) as Array<{ id: string; company: string; status?: string | null }>;
    const activeDup = matching.find((r) => isAutoBewerbReservedStatus(r.status ?? "draft"));
    if (activeDup) {
      return fail(
        "company_duplicate",
        `„${activeDup.company}“ ist bereits in Ihrem Workflow. Bitte eine bestehende Karte bearbeiten.`,
      );
    }
    if (matching.length > 0) {
      await admin
        .from("auto_bewerb_companies")
        .update({ company_key: "" })
        .eq("user_id", userId)
        .eq("company_key", companyKey)
        .in("status", [...AUTO_BEWERB_RELEASED_STATUSES]);
    }
  } else {
    // Unknown company (the ad names no employer): different ads are different
    // campaigns and must stay addable — only an IDENTICAL active ad text is a
    // duplicate (released sent/cancelled rows do not block re-adding).
    const { data: dupAd } = await admin
      .from("auto_bewerb_companies")
      .select("id, company")
      .eq("user_id", userId)
      .eq("ad_raw", adRaw)
      .in("status", [...AUTO_BEWERB_RESERVED_STATUSES])
      .limit(1);
    const dupRow = (dupAd ?? [])[0] as { company?: string } | undefined;
    if (dupRow) {
      return fail(
        "company_duplicate",
        `„${dupRow.company ?? "Diese Anzeige"}“ ist bereits in Ihrem Workflow. Bitte eine bestehende Karte bearbeiten.`,
      );
    }
  }
  // GLOBAL 100-company cap (server-enforced). Only RESERVED companies count —
  // sent + cancelled campaigns have released their capacity, so a user with 90
  // already-sent companies still has 100 places for new ones.
  //
  // The slot unique index is the database race arbiter. Since migration
  // 20261222000000 its predicate EXACTLY matches the reserved set above, so a
  // released row (sent/cancelled — even a stale one still holding a positive
  // slot_no) can never block a slot. The only remaining collision source is a
  // genuine concurrent grab (two requests computing the same smallest free
  // slot), handled by a BOUNDED retry: reload the occupied reserved slots,
  // pick another free slot, re-insert (SLOT_ALLOC_MAX_ATTEMPTS, never
  // infinite). If the budget is exhausted the rows are re-read and the user
  // gets the TRUTH: only a confirmed count of ≥ 100 reserved rows yields
  // "workflow full" — anything else is a distinct slot_conflict, never a
  // fabricated limit message (the 2026-11-01 incident).
  for (let attempt = 1; attempt <= SLOT_ALLOC_MAX_ATTEMPTS; attempt++) {
    const { data: slotRows, error: slotErr } = await admin
      .from("auto_bewerb_companies")
      .select("slot_no, status")
      .eq("user_id", userId)
      .in("status", [...AUTO_BEWERB_RESERVED_STATUSES]);
    if (slotErr) return classifyInsertError(slotErr);
    const active = (slotRows ?? []) as Array<{ slot_no?: number | null; status?: string }>;
    if (active.length >= AUTO_BEWERB_COMPANY_LIMIT) {
      // Safe diagnostic: the PERSISTED ROW PROOF (per-status distribution,
      // counts only) — distinguishes "the user really has 100 reserved rows"
      // from any counting bug, without logging a single name or ad fragment.
      const byStatus: Record<string, number> = {};
      for (const r of active) {
        const s = r.status ?? "unknown";
        byStatus[s] = (byStatus[s] ?? 0) + 1;
      }
      logCapacityDiagnostic(userId, "workflow_full", { reserved: active.length, limit: AUTO_BEWERB_COMPANY_LIMIT, ...byStatus });
      return fail(
        "workflow_full",
        `Ihr globales Limit von ${AUTO_BEWERB_COMPANY_LIMIT} Unternehmen ist erreicht. Bitte erst Unternehmen entfernen oder abwarten, bis versendete Bewerbungen abgeschlossen sind, um Platz zu schaffen.`,
      );
    }
    const usedSlots = new Set(
      active.map((r) => r.slot_no).filter((s): s is number => typeof s === "number" && s >= 1 && s <= AUTO_BEWERB_COMPANY_LIMIT),
    );
    let slotNo = 1;
    while (usedSlots.has(slotNo)) slotNo += 1;
    if (slotNo > AUTO_BEWERB_COMPANY_LIMIT) {
      // Defensive: with < 100 reserved rows at most 99 distinct slots are
      // occupied, so a free slot in 1..100 always exists — a hit here means
      // rows and slots disagree (status/slot inconsistency). Surface a clean
      // capacity error, never an out-of-range slot.
      logCapacityDiagnostic(userId, "workflow_full", {
        reserved: active.length,
        distinctSlots: usedSlots.size,
        limit: AUTO_BEWERB_COMPANY_LIMIT,
        note: "slot_range_exhausted",
      });
      return fail(
        "workflow_full",
        `Ihr globales Limit von ${AUTO_BEWERB_COMPANY_LIMIT} Unternehmen ist erreicht.`,
      );
    }

    const { data, error } = await admin
      .from("auto_bewerb_companies")
      .insert({
        user_id: userId,
        company,
        company_key: companyKey,
        slot_no: slotNo,
        ad_raw: adRaw,
        ad_extracted: input.extract ?? null,
        ad_analysis: input.analysis ?? null,
        profile_snapshot: input.profileSnapshot ?? null,
        status: "draft",
        // AUTO-CONFIRMATION: the ad text was pasted + analyzed by the user and
        // is persisted by this very write — the server stamps the confirmation
        // inside the successful insert. A failed insert creates no row, so a
        // company can never be "confirmed" without existing.
        ad_confirmed_at: new Date().toISOString(),
        // AUTO-APPROVAL: new companies are send-eligible by default (no manual
        // "Genehmigen" step). The insert-level stamp keeps the historical
        // audit column true even on databases where migration
        // 20261223000000 (default flip) has not run yet.
        approved: true,
        approved_at: new Date().toISOString(),
      })
      .select("*")
      .single();
    if (error || !data) {
      const slotConflict = /auto_bewerb_companies_user_slot_unique/i.test(error?.message ?? "");
      if (slotConflict) {
        if (attempt < SLOT_ALLOC_MAX_ATTEMPTS) {
          // A concurrent request claimed our slot between the read and the
          // insert — reload the occupied reserved slots and pick another
          // free one. Bounded: the next iteration re-runs the full count
          // check, so a retry can never create a 101st company.
          logCapacityDiagnostic(userId, "slot_conflict", { concurrent: true, attempt });
          continue;
        }
        // Budget exhausted: re-read the rows and tell the TRUTH — only a
        // confirmed ≥ 100 reserved count is "workflow full".
        const fresh = await admin
          .from("auto_bewerb_companies")
          .select("slot_no, status")
          .eq("user_id", userId)
          .in("status", [...AUTO_BEWERB_RESERVED_STATUSES]);
        const activeNow = (fresh.data ?? []) as Array<{ status?: string }>;
        const byStatus: Record<string, number> = {};
        for (const r of activeNow) {
          const s = r.status ?? "unknown";
          byStatus[s] = (byStatus[s] ?? 0) + 1;
        }
        if (!fresh.error && activeNow.length >= AUTO_BEWERB_COMPANY_LIMIT) {
          logCapacityDiagnostic(userId, "workflow_full", {
            reserved: activeNow.length,
            limit: AUTO_BEWERB_COMPANY_LIMIT,
            note: "after_slot_conflict",
            ...byStatus,
          });
          return fail(
            "workflow_full",
            `Ihr globales Limit von ${AUTO_BEWERB_COMPANY_LIMIT} Unternehmen ist erreicht. Bitte erst Unternehmen entfernen oder abwarten, bis versendete Bewerbungen abgeschlossen sind, um Platz zu schaffen.`,
          );
        }
        logCapacityDiagnostic(userId, "slot_conflict", { exhausted: true, reserved: fresh.error ? -1 : activeNow.length, limit: AUTO_BEWERB_COMPANY_LIMIT });
        return fail(
          "slot_conflict",
          "Ein vorübergehender Datenbankkonflikt ist beim Speichern aufgetreten — nichts wurde gespeichert. Bitte erneut versuchen.",
        );
      }
      return classifyInsertError(error);
    }
    void logAutoBewerbActivity(userId, "auto_bewerb_company_created", "Bewerbungszentrale: Unternehmen hinzugefügt", undefined, { company });
    return { ok: true, value: data as unknown as AutoBewerbCompanyRow };
  }
   // Unreachable — every loop iteration returns (success or a classified
   // error). Kept for exhaustiveness.
   return fail("storage_error", "Speichern fehlgeschlagen. Bitte erneut versuchen.");
}

// ---------------------------------------------------------------------------
// Opportunity bridge — "Add to application center" from the job search
// ---------------------------------------------------------------------------

/**
 * Build the ad text for an opportunity row from DOCUMENTED source facts only.
 *
 * The published description is the ad text itself. When the source documents
 * no description (or a fragment too short to carry a campaign), a minimal
 * skeleton is composed from the record's own fields — title, employer,
 * location, occupation, contact block, application URL, source URL. Nothing
 * is ever invented: every line traces back to the source record.
 */
export function buildOpportunityAdText(opportunity: Opportunity): string {
  const description = (opportunity.description ?? "").trim();
  const lines = [
    opportunity.title,
    opportunity.company_name ? `Arbeitgeber: ${opportunity.company_name}` : null,
    opportunity.location ? `Ort: ${opportunity.location}` : null,
    opportunity.profession ? `Beruf: ${opportunity.profession}` : null,
    opportunity.contact?.person
      ? `Ansprechpartner: ${opportunity.contact.person}`
      : null,
    opportunity.contact?.email ? `E-Mail: ${opportunity.contact.email}` : null,
    opportunity.contact?.phone ? `Telefon: ${opportunity.contact.phone}` : null,
    opportunity.application_url
      ? `Bewerbung: ${opportunity.application_url}`
      : null,
    `Quelle: ${opportunity.source_url}`,
  ].filter((line): line is string => Boolean(line));
  const text = [description, ...lines].filter(Boolean).join("\n\n");
  return text.slice(0, 30_000);
}

/**
 * Map the source-documented opportunity fields onto the studio's AdExtract
 * contract (strictly Zod-validated — a malformed value fails closed instead
 * of persisting garbage). Missing source data stays empty, never guessed.
 */
export function buildOpportunityAdExtract(
  opportunity: Opportunity,
): AdExtract {
  const built = adExtractSchema.parse({
    jobTitle: opportunity.title.slice(0, 200),
    occupation: (opportunity.profession ?? "").slice(0, 200),
    company: (opportunity.company_name ?? "").slice(0, 200),
    companyAddress: "",
    location: (opportunity.location ?? "").slice(0, 200),
    startDate: (opportunity.valid_from ?? "").slice(0, 100),
    applicationDeadline: (opportunity.application_deadline ?? "").slice(0, 100),
    requiredQualifications: opportunity.requirements
      .slice(0, 30)
      .map((line) => line.slice(0, 300)),
    preferredQualifications: [],
    technicalSkills: opportunity.required_skills
      .slice(0, 40)
      .map((skill) => skill.slice(0, 120)),
    softSkills: [],
    languageRequirements: opportunity.required_languages
      .slice(0, 20)
      .map((language) => language.slice(0, 200)),
    educationRequirement: (opportunity.education_requirement?.raw ?? "").slice(
      0,
      300,
    ),
    responsibilities: opportunity.tasks
      .slice(0, 30)
      .map((line) => line.slice(0, 400)),
    requestedDocuments: [],
    applicationMethod: opportunity.contact?.email
      ? "per E-Mail"
      : opportunity.application_url
        ? "über das Portal"
        : "",
    contactPerson: (opportunity.contact?.person ?? "").slice(0, 200),
    applicationEmail: (opportunity.contact?.email ?? "").slice(0, 320),
    companyNotes: [],
    missingOrAmbiguous: [],
  });
  return built;
}

/**
 * Add a REAL opportunity (official source) to the user's application center —
 * the server side of the search card's "Add to application" button.
 *
 *   - the opportunity is SERVER-RESOLVED from the authoritative source by the
 *     caller (resolveOpportunityCached); the browser supplies only the key;
 *   - the EMAIL-ONLY rule is enforced here as well as at the action: without
 *     a documented contact email the offer cannot be applied to automatically
 *     and the add is refused (fail-closed — the caller maps this to its
 *     localized "no application email" message);
 *   - createAutoBewerbCompany performs the unchanged dedupe, the 100-company
 *     slot allocation, auto-confirm and auto-approve — this bridge only
 *     assembles the documented input.
 */
export async function addAutoBewerbCompanyFromOpportunity(
  userId: string,
  opportunity: Opportunity,
): Promise<AutoBewerbOpResult<AutoBewerbCompanyRow>> {
  if (!(await hasAutoBewerbSchema()))
    return fail(
      "schema_pending",
      "Die Datenbank der Bewerbungszentrale wird vorbereitet.",
    );
  if (!hasRealContactEmail(opportunity))
    return fail(
      "invalid_recipient",
      "Die Anzeige enthält keine Bewerbungs-E-Mail-Adresse.",
    );
  const adRaw = buildOpportunityAdText(opportunity);
  if (adRaw.length < 1)
    return fail("invalid_recipient", "Bitte einen Anzeigentext eingeben.");
  const extract = buildOpportunityAdExtract(opportunity);
  const company = (opportunity.company_name ?? "").trim() || null;
  return createAutoBewerbCompany(userId, {
    adRaw,
    company,
    extract,
    analysis: null,
  });
}

export interface AutoBewerbBatchImportItem {
  opportunityId: string;
  status: "added" | "duplicate" | "failed";
  code?: string;
  companyId?: string;
}

export interface AutoBewerbBatchImportResult {
  items: AutoBewerbBatchImportItem[];
  addedCount: number;
  duplicateCount: number;
  failedCount: number;
  reservedCount: number;
  remainingSlots: number;
  limit: number;
  reachedLimit: boolean;
}

/**
 * Fast, conflict-free batch import of official opportunities into the user's
 * Application Center:
 *  - Performs ONE schema check and ONE read of existing rows;
 *  - Enforces the exact same EMAIL-ONLY gate, dedupe rules (active rows +
 *    within-batch duplicates), released-key cleanup, and 100-company global cap
 *    as `addAutoBewerbCompanyFromOpportunity`;
 *  - Assigns `slot_no` sequentially in memory (ZERO intra-batch `slot_conflict`)
 *    and performs ONE bulk insert (falling back per-row to
 *    `createAutoBewerbCompany` only if a rare cross-tab race collides);
 *  - Always returns the authoritative `reservedCount` and `remainingSlots`
 *    so the UI capacity indicator stays 100% synced.
 */
export async function addAutoBewerbCompaniesFromOpportunities(
  userId: string,
  entries: ReadonlyArray<{
    opportunityId: string;
    opportunity: Opportunity | null;
  }>,
): Promise<AutoBewerbOpResult<AutoBewerbBatchImportResult>> {
  if (!(await hasAutoBewerbSchema())) {
    return fail(
      "schema_pending",
      "Die Datenbank der Bewerbungszentrale wird vorbereitet.",
    );
  }

  const admin = createAdminClient();
  const { data: existingData, error: existingErr } = await admin
    .from("auto_bewerb_companies")
    .select("id, company_key, ad_raw, slot_no, status")
    .eq("user_id", userId);
  if (existingErr) return classifyInsertError(existingErr);

  const existingRows = (existingData ?? []) as Array<{
    id: string;
    company_key?: string | null;
    ad_raw?: string | null;
    slot_no?: number | null;
    status?: string | null;
  }>;

  const usedSlots = new Set<number>();
  const activeCompanyKeys = new Set<string>();
  const activeAdRaws = new Set<string>();
  const releasedCompanyKeys = new Set<string>();
  let reservedCount = 0;

  for (const row of existingRows) {
    const status = row.status ?? "draft";
    const key = (row.company_key ?? "").trim();
    if (isAutoBewerbReservedStatus(status)) {
      reservedCount += 1;
      if (
        typeof row.slot_no === "number" &&
        row.slot_no >= 1 &&
        row.slot_no <= AUTO_BEWERB_COMPANY_LIMIT
      ) {
        usedSlots.add(row.slot_no);
      }
      if (key) {
        activeCompanyKeys.add(key);
      } else if (typeof row.ad_raw === "string" && row.ad_raw.trim()) {
        activeAdRaws.add(row.ad_raw.trim());
      }
    } else if (key) {
      releasedCompanyKeys.add(key);
    }
  }

  interface PreparedRow {
    opportunityId: string;
    payload: {
      user_id: string;
      company: string;
      company_key: string;
      slot_no: number;
      ad_raw: string;
      ad_extracted: AdExtract;
      ad_analysis: null;
      profile_snapshot: null;
      status: "draft";
      ad_confirmed_at: string;
      approved: true;
      approved_at: string;
    };
    fallbackInput: CreateAutoBewerbCompanyInput;
  }

  const items: AutoBewerbBatchImportItem[] = [];
  const prepared: PreparedRow[] = [];
  const releasedKeysToClear = new Set<string>();
  const nowIso = new Date().toISOString();
  let reachedLimit = reservedCount >= AUTO_BEWERB_COMPANY_LIMIT;
  let nextSlotCandidate = 1;

  for (const entry of entries) {
    const { opportunityId, opportunity } = entry;
    if (!opportunity) {
      items.push({
        opportunityId,
        status: "failed",
        code: "opportunity_unavailable",
      });
      continue;
    }
    if (!hasRealContactEmail(opportunity)) {
      items.push({
        opportunityId,
        status: "failed",
        code: "no_contact_email",
      });
      continue;
    }
    const adRaw = buildOpportunityAdText(opportunity).trim().slice(0, 30_000);
    if (adRaw.length < 1) {
      items.push({
        opportunityId,
        status: "failed",
        code: "invalid_recipient",
      });
      continue;
    }
    const extract = buildOpportunityAdExtract(opportunity);
    const knownCompany = (opportunity.company_name ?? extract.company ?? "")
      .trim()
      .slice(0, 200);
    const company =
      knownCompany || (extract.jobTitle ?? "").trim().slice(0, 200) || "Unternehmen";
    const companyKey = normalizeCompanyKey(knownCompany);

    if (companyKey) {
      if (activeCompanyKeys.has(companyKey)) {
        items.push({
          opportunityId,
          status: "duplicate",
          code: "company_duplicate",
        });
        continue;
      }
    } else if (activeAdRaws.has(adRaw)) {
      items.push({
        opportunityId,
        status: "duplicate",
        code: "company_duplicate",
      });
      continue;
    }

    if (reservedCount >= AUTO_BEWERB_COMPANY_LIMIT) {
      reachedLimit = true;
      items.push({
        opportunityId,
        status: "failed",
        code: "workflow_full",
      });
      continue;
    }

    while (
      nextSlotCandidate <= AUTO_BEWERB_COMPANY_LIMIT &&
      usedSlots.has(nextSlotCandidate)
    ) {
      nextSlotCandidate += 1;
    }
    if (nextSlotCandidate > AUTO_BEWERB_COMPANY_LIMIT) {
      reachedLimit = true;
      items.push({
        opportunityId,
        status: "failed",
        code: "workflow_full",
      });
      continue;
    }

    const slotNo = nextSlotCandidate;
    usedSlots.add(slotNo);
    nextSlotCandidate += 1;
    reservedCount += 1;
    if (reservedCount >= AUTO_BEWERB_COMPANY_LIMIT) {
      reachedLimit = true;
    }
    if (companyKey) {
      activeCompanyKeys.add(companyKey);
      if (releasedCompanyKeys.has(companyKey)) {
        releasedKeysToClear.add(companyKey);
      }
    } else {
      activeAdRaws.add(adRaw);
    }

    prepared.push({
      opportunityId,
      payload: {
        user_id: userId,
        company,
        company_key: companyKey,
        slot_no: slotNo,
        ad_raw: adRaw,
        ad_extracted: extract,
        ad_analysis: null,
        profile_snapshot: null,
        status: "draft",
        ad_confirmed_at: nowIso,
        approved: true,
        approved_at: nowIso,
      },
      fallbackInput: {
        adRaw,
        company: knownCompany || null,
        extract,
        analysis: null,
      },
    });
  }

  if (releasedKeysToClear.size > 0) {
    await admin
      .from("auto_bewerb_companies")
      .update({ company_key: "" })
      .eq("user_id", userId)
      .in("company_key", [...releasedKeysToClear])
      .in("status", [...AUTO_BEWERB_RELEASED_STATUSES]);
  }

  if (prepared.length > 0) {
    const { data: insertedData, error: insertErr } = await admin
      .from("auto_bewerb_companies")
      .insert(prepared.map((p) => p.payload))
      .select("id, slot_no");

    if (!insertErr && Array.isArray(insertedData) && insertedData.length === prepared.length) {
      const idBySlot = new Map<number, string>();
      for (const row of insertedData as Array<{ id?: unknown; slot_no?: unknown }>) {
        if (typeof row.slot_no === "number" && typeof row.id === "string") {
          idBySlot.set(row.slot_no, row.id);
        }
      }
      for (let i = 0; i < prepared.length; i++) {
        const p = prepared[i];
        const fallbackId = (insertedData[i] as { id?: unknown } | undefined)?.id;
        const companyId =
          idBySlot.get(p.payload.slot_no) ??
          (typeof fallbackId === "string" ? fallbackId : undefined);
        items.push({
          opportunityId: p.opportunityId,
          status: "added",
          companyId,
        });
      }
    } else {
      // Rare concurrent race (e.g. two open browser tabs): fall back
      // sequentially per row via createAutoBewerbCompany so every valid
      // company is still inserted with accurate per-item outcomes.
      for (const p of prepared) {
        const single = await createAutoBewerbCompany(userId, p.fallbackInput);
        if (single.ok && single.value) {
          items.push({
            opportunityId: p.opportunityId,
            status: "added",
            companyId: single.value.id,
          });
        } else if (!single.ok && single.code === "company_duplicate") {
          items.push({
            opportunityId: p.opportunityId,
            status: "duplicate",
            code: "company_duplicate",
          });
        } else {
          const code = !single.ok ? single.code : "storage_error";
          if (code === "workflow_full") reachedLimit = true;
          items.push({
            opportunityId: p.opportunityId,
            status: "failed",
            code,
          });
        }
      }
      // Refresh authoritative reserved count after fallback.
      const { data: freshRows } = await admin
        .from("auto_bewerb_companies")
        .select("id")
        .eq("user_id", userId)
        .in("status", [...AUTO_BEWERB_RESERVED_STATUSES]);
      if (Array.isArray(freshRows)) {
        reservedCount = freshRows.length;
        reachedLimit = reservedCount >= AUTO_BEWERB_COMPANY_LIMIT;
      }
    }
  }

  let addedCount = 0;
  let duplicateCount = 0;
  let failedCount = 0;
  for (const item of items) {
    if (item.status === "added") addedCount += 1;
    else if (item.status === "duplicate") duplicateCount += 1;
    else failedCount += 1;
  }

  const clampedReserved = Math.min(
    AUTO_BEWERB_COMPANY_LIMIT,
    Math.max(0, reservedCount),
  );
  const remainingSlots = Math.max(0, AUTO_BEWERB_COMPANY_LIMIT - clampedReserved);

  return {
    ok: true,
    value: {
      items,
      addedCount,
      duplicateCount,
      failedCount,
      reservedCount: clampedReserved,
      remainingSlots,
      limit: AUTO_BEWERB_COMPANY_LIMIT,
      reachedLimit: reachedLimit || remainingSlots === 0,
    },
  };
}

/** The user's ACTIVE working list — only RESERVED companies (draft / ready /
 *  scheduled / sending / failed). A company leaves this list AUTOMATICALLY the
 *  moment it is sent (or safely cancelled): its row is never deleted (history
 *  is preserved), but it no longer reserves capacity and is filtered out here.
 *  See getAutoBewerbSendHistory() for the retained sent/cancelled records. */
/** HONEST list result: a failed query is reported as such — NEVER
 *  disguised as an empty list. (A failed list masquerading as "0
 *  companies" next to a stale RPC counter was the last hole that could
 *  still display "0 / 100" while the add was refused on the real rows.) */
export type AutoBewerbCompanyListResult =
  | { ok: true; companies: AutoBewerbCompanyRow[] }
  | { ok: false; code: "companies_unavailable" };

export async function listAutoBewerbCompanies(userId: string): Promise<AutoBewerbCompanyListResult> {
  const { data, error } = await createAdminClient()
    .from("auto_bewerb_companies")
    .select("*")
    .eq("user_id", userId)
    .in("status", [...AUTO_BEWERB_RESERVED_STATUSES])
    .order("slot_no", { ascending: true })
    .limit(AUTO_BEWERB_COMPANY_LIMIT);
  if (error) return { ok: false, code: "companies_unavailable" };
  return { ok: true, companies: revalidateCompanies(data ?? []) };
}

function revalidateCompanies(rows: unknown[]): AutoBewerbCompanyRow[] {
  return (rows as unknown as AutoBewerbCompanyRow[]).map((row) => {
    const app: AutoBewerbCompanyRow = { ...row };
    // Re-validate persisted JSON (old/partial rows must never break the UI).
    app.ad_extracted = app.ad_extracted
      ? adExtractSchema.safeParse(app.ad_extracted).success
        ? adExtractSchema.parse(app.ad_extracted)
        : null
      : null;
    app.ad_analysis = app.ad_analysis
      ? adAnalysisSchema.safeParse(app.ad_analysis).success
        ? adAnalysisSchema.parse(app.ad_analysis)
        : null
      : null;
    return app;
  });
}

export interface AutoBewerbCompanyBundle {
  company: AutoBewerbCompanyRow;
  documents: AutoBewerbDocumentRow[];
  attempts: AutoBewerbSendAttemptRow[];
}

export async function getAutoBewerbCompany(
  userId: string,
  id: string,
): Promise<AutoBewerbCompanyBundle | null> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("auto_bewerb_companies")
    .select("*")
    .eq("id", id)
    .eq("user_id", userId)
    .maybeSingle();
  if (error || !data) return null;
  const company = revalidateCompanies([data as unknown])[0];
  const [docsRes, attsRes] = await Promise.all([
    admin.from("auto_bewerb_documents").select("*").eq("company_id", id).order("version", { ascending: false }),
    admin.from("auto_bewerb_send_attempts").select("*").eq("company_id", id).order("created_at", { ascending: false }),
  ]);
  return {
    company,
    documents: (docsRes.data ?? []) as unknown as AutoBewerbDocumentRow[],
    attempts: (attsRes.data ?? []) as unknown as AutoBewerbSendAttemptRow[],
  };
}

export type AutoBewerbCompanyPatch = Partial<
  Pick<
    AutoBewerbCompanyRow,
    | "company"
    | "ad_raw"
    | "ad_extracted"
    | "ad_analysis"
    | "profile_snapshot"
    | "status"
    | "idempotency_key"
    | "scheduled_at"
    | "schedule_timezone"
    | "sent_at"
    | "provider_message_id"
    | "last_failure_code"
    | "ad_confirmed_at"
    | "cv_reviewed_at"
    | "letter_reviewed_at"
  >
> & {
  /** Internal: derived from `company` by the engine (dedupe key). */
  company_key?: string;
};

async function patchCompany(
  userId: string,
  id: string,
  patch: AutoBewerbCompanyPatch,
): Promise<AutoBewerbCompanyRow | null> {
  // Auto-confirmation: every successful save of the ad content IS the
  // confirmation (the manual "Anzeige bestätigen" step was removed). Editing
  // the extraction or the raw ad text re-stamps the confirmation server-side;
  // unrelated patches (email fields, review marks) leave the timestamp alone.
  // Renaming the company re-derives the dedupe key (a rename into an existing
  // name is a unique violation → company_duplicate at the caller).
  const extended: AutoBewerbCompanyPatch = { ...patch };
  if ("ad_extracted" in patch || "ad_raw" in patch) {
    extended.ad_confirmed_at = new Date().toISOString();
  }
  if ("company" in patch && typeof patch.company === "string") {
    extended.company_key = normalizeCompanyKey(patch.company);
  }
  const admin = createAdminClient();
  if (extended.company_key) {
    await admin
      .from("auto_bewerb_companies")
      .update({ company_key: "" })
      .eq("user_id", userId)
      .eq("company_key", extended.company_key)
      .in("status", [...AUTO_BEWERB_RELEASED_STATUSES]);
  }
  const { data, error } = await admin
    .from("auto_bewerb_companies")
    .update(extended)
    .eq("id", id)
    .eq("user_id", userId)
    .select("*")
    .maybeSingle();
  if (error || !data) return null;
  return revalidateCompanies([data as unknown])[0];
}

export async function updateAutoBewerbCompany(
  userId: string,
  id: string,
  patch: AutoBewerbCompanyPatch,
): Promise<AutoBewerbOpResult<AutoBewerbCompanyRow>> {
  if ("company" in patch) {
    const name = (patch.company ?? "").trim().slice(0, 200);
    if (name.length < 1) return fail("company_duplicate", "Der Unternehmensname darf nicht leer sein.");
  }
  if ("ad_raw" in patch) {
    const ad = (patch.ad_raw ?? "").trim();
    if (ad.length < 1 || ad.length > 30_000) return fail("invalid_document", "Der Anzeigentext ist ungültig.");
  }
  const app = await patchCompany(userId, id, patch);
  if (!app) {
    // Distinguish the unique-violation case (rename into an existing company)
    // from a plain miss: re-run the probe-free check by error shape.
    const probe = await createAdminClient()
      .from("auto_bewerb_companies")
      .select("id")
      .eq("id", id)
      .eq("user_id", userId)
      .maybeSingle();
    if (!probe.data) return fail("not_found", "Unternehmen nicht gefunden.");
    return fail("company_duplicate", "Dieses Unternehmen wurde bereits hinzugefügt.");
  }
  return { ok: true, value: app };
}

/** Delete one company: cancels queued attempts FIRST (never send after
 *  cancellation), removes the company's rendered PDFs and child rows, then
 *  the row (freeing its slot). The USER-LEVEL document library is untouched
 *  (its objects are shared across companies). */
export async function deleteAutoBewerbCompany(
  userId: string,
  companyId: string,
): Promise<AutoBewerbOpResult> {
  const admin = createAdminClient();
  const { data: appData, error: appError } = await admin
    .from("auto_bewerb_companies")
    .select("*")
    .eq("id", companyId)
    .eq("user_id", userId)
    .maybeSingle();
  if (appError || !appData) return fail("not_found", "Unternehmen nicht gefunden.");
  const app = appData as unknown as AutoBewerbCompanyRow;
  if (app.status === "sending") {
    return fail("not_deletable", "Der Versand läuft gerade — bitte warten, bis er abgeschlossen ist.");
  }
  // Scheduled-company protection: while the scheduled application is PENDING,
  // the company cannot be removed from the active list (its snapshot +
  // attachments must stay intact so it can run even if the browser closes).
  // The user must CANCEL the scheduled send first (→ "ready"), which releases
  // the queue reservation safely, and only then delete.
  if (app.status === "scheduled") {
    return fail(
      "scheduled_protected",
      "Diese Bewerbung ist geplant. Bitte zuerst den geplanten Versand stornieren, um sie entfernen zu können.",
    );
  }

  // 1) Cancel queued attempts so the scheduler can never fire.
  const { data: attempts } = await admin
    .from("auto_bewerb_send_attempts")
    .select("id")
    .eq("company_id", companyId)
    .eq("user_id", userId);
  for (const a of (attempts ?? []) as unknown as Array<{ id: string }>) {
    await admin
      .from("auto_bewerb_send_attempts")
      .update({ status: "cancelled", failure_code: "company_deleted" })
      .eq("id", a.id)
      .eq("status", "queued");
  }

  // 2) Remove the company's rendered PDFs (library objects stay).
  await admin
    .storage.from(ATTACHMENT_BUCKET)
    .remove([autoBewerbCvPdfStoragePath(userId, companyId), autoBewerbLetterPdfStoragePath(userId, companyId)])
    .catch(() => undefined);

  // 3) Delete child rows explicitly (scoped to this company AND the owner).
  for (const table of ["auto_bewerb_documents", "auto_bewerb_send_attempts", "auto_bewerb_company_attachments"] as const) {
    const { error: childError } = await admin
      .from(table)
      .delete()
      .eq("company_id", companyId)
      .eq("user_id", userId);
    if (childError) return fail("storage_error", "Löschen fehlgeschlagen.");
  }

  // 4) Delete the company row itself (frees its slot_no).
  const { error: delError } = await admin
    .from("auto_bewerb_companies")
    .delete()
    .eq("id", companyId)
    .eq("user_id", userId);
  if (delError) return fail("storage_error", "Löschen fehlgeschlagen.");
  void logAutoBewerbActivity(userId, "auto_bewerb_company_deleted", "Bewerbungszentrale: Unternehmen entfernt", undefined, {
    company: app.company,
  });
  return { ok: true };
}

export interface AutoBewerbBatchDeleteResult {
  deletedIds: string[];
  protectedIds: string[];
  sendingIds: string[];
}

/** Delete multiple companies in ONE server round-trip: enforces owner check,
 *  protects scheduled and in-flight sending rows (identical rules to
 *  deleteAutoBewerbCompany), cancels queued attempts first, removes per-company
 *  PDFs, deletes child rows, then deletes the company rows to free their slots. */
export async function deleteAutoBewerbCompaniesBatch(
  userId: string,
  companyIds: readonly string[],
): Promise<AutoBewerbOpResult<AutoBewerbBatchDeleteResult>> {
  const uniqueIds = Array.from(
    new Set(
      companyIds
        .filter((id): id is string => typeof id === "string" && id.trim().length > 0 && id.length <= 128)
        .map((id) => id.trim()),
    ),
  ).slice(0, AUTO_BEWERB_COMPANY_LIMIT);

  if (uniqueIds.length === 0) {
    return { ok: true, value: { deletedIds: [], protectedIds: [], sendingIds: [] } };
  }

  const admin = createAdminClient();
  const { data: rowsData, error: fetchError } = await admin
    .from("auto_bewerb_companies")
    .select("id, company, status")
    .eq("user_id", userId)
    .in("id", uniqueIds);
  if (fetchError) return fail("storage_error", "Löschen fehlgeschlagen.");

  const rows = (rowsData ?? []) as unknown as Array<{ id: string; company: string; status: string }>;
  const deletableIds: string[] = [];
  const protectedIds: string[] = [];
  const sendingIds: string[] = [];

  for (const row of rows) {
    if (row.status === "scheduled") {
      protectedIds.push(row.id);
    } else if (row.status === "sending") {
      sendingIds.push(row.id);
    } else {
      deletableIds.push(row.id);
    }
  }

  if (deletableIds.length === 0) {
    return { ok: true, value: { deletedIds: [], protectedIds, sendingIds } };
  }

  // 1) Cancel queued attempts FIRST so the scheduler can never fire.
  await admin
    .from("auto_bewerb_send_attempts")
    .update({ status: "cancelled", failure_code: "company_deleted" })
    .in("company_id", deletableIds)
    .eq("user_id", userId)
    .eq("status", "queued");

  // 2) Remove rendered PDFs in one storage batch (shared library stays untouched).
  const pdfPaths = deletableIds.flatMap((id) => [
    autoBewerbCvPdfStoragePath(userId, id),
    autoBewerbLetterPdfStoragePath(userId, id),
  ]);
  if (pdfPaths.length > 0) {
    await admin.storage.from(ATTACHMENT_BUCKET).remove(pdfPaths).catch(() => undefined);
  }

  // 3) Delete child rows explicitly (scoped to these companies AND the owner).
  for (const table of ["auto_bewerb_documents", "auto_bewerb_send_attempts", "auto_bewerb_company_attachments"] as const) {
    const { error: childError } = await admin
      .from(table)
      .delete()
      .in("company_id", deletableIds)
      .eq("user_id", userId);
    if (childError) return fail("storage_error", "Löschen fehlgeschlagen.");
  }

  // 4) Delete the company rows themselves (frees all slots at once).
  const { error: delError } = await admin
    .from("auto_bewerb_companies")
    .delete()
    .in("id", deletableIds)
    .eq("user_id", userId);
  if (delError) return fail("storage_error", "Löschen fehlgeschlagen.");

  void logAutoBewerbActivity(
    userId,
    "auto_bewerb_company_deleted",
    "Bewerbungszentrale: Unternehmen gesammelt entfernt",
    undefined,
    { count: deletableIds.length },
  );

  return { ok: true, value: { deletedIds: deletableIds, protectedIds, sendingIds } };
}

// ---------------------------------------------------------------------------
// Steps 4–5 — versioned generated documents (per company)
// ---------------------------------------------------------------------------

export type AutoBewerbDocType = "cv" | "cover_letter";

/** Save a NEW version of the company's tailored CV (CvDocument) or
 *  Anschreiben ({ text, tone }). Regenerating one company never touches
 *  another company's documents (separate rows per company_id). A new version
 *  re-opens the matching review confirmation. */
export async function saveAutoBewerbDocument(
  userId: string,
  companyId: string,
  docType: AutoBewerbDocType,
  content: unknown,
): Promise<AutoBewerbOpResult<AutoBewerbDocumentRow>> {
  if (!(await hasAutoBewerbSchema())) return fail("schema_pending", "Die Datenbank der Bewerbungszentrale wird vorbereitet.");
  const admin = createAdminClient();
  const { data: app } = await admin
    .from("auto_bewerb_companies")
    .select("id")
    .eq("id", companyId)
    .eq("user_id", userId)
    .maybeSingle();
  if (!app) return fail("not_found", "Unternehmen nicht gefunden.");

  // Server-side content validation (never trust the client's JSON shape).
  let normalized: unknown = content;
  if (docType === "cv") {
    const cv = sanitizeCvDocument(content);
    if (!cv || !cvHasContent(cv)) {
      return fail("invalid_document", "Der Lebenslauf ist leer oder ungültig.");
    }
    normalized = cv;
  } else {
    const letter = autoBewerbLetterSchema.safeParse(content);
    if (!letter.success) {
      return fail("invalid_document", "Das Anschreiben ist ungültig.");
    }
    normalized = letter.data;
  }

  const { data: latest } = await admin
    .from("auto_bewerb_documents")
    .select("version")
    .eq("company_id", companyId)
    .eq("doc_type", docType)
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();
  const version = ((latest?.version as number | undefined) ?? 0) + 1;

  const { data, error } = await admin
    .from("auto_bewerb_documents")
    .insert({
      company_id: companyId,
      user_id: userId,
      doc_type: docType,
      version,
      content: normalized,
    })
    .select("*")
    .single();
  if (error || !data) return fail("storage_error", "Dokument konnte nicht gespeichert werden.");
  // A NEW version is not "reviewed" until the user confirms it again.
  await patchCompany(userId, companyId, docType === "cv" ? { cv_reviewed_at: null } : { letter_reviewed_at: null });
  return { ok: true, value: data as unknown as AutoBewerbDocumentRow };
}

export interface AutoBewerbBatchSaveDocsResult {
  saved: Record<string, { version: number }>;
  failed: Record<string, string>;
}

/**
 * Batch-save newly generated CVs or cover letters for up to 25 companies in
 * ONE server round-trip:
 *  - 1 schema check + 1 ownership check (.in("id", ...))
 *  - identical server-side Zod / CV validation per document
 *  - 1 version lookup + 1 bulk INSERT + 1 batch review-timestamp reset
 * Falls back per-row to `saveAutoBewerbDocument` only on a rare bulk DB error.
 */
export async function saveAutoBewerbDocumentsBatch(
  userId: string,
  docType: AutoBewerbDocType,
  entries: ReadonlyArray<{ companyId: string; content: unknown }>,
): Promise<AutoBewerbOpResult<AutoBewerbBatchSaveDocsResult>> {
  if (!(await hasAutoBewerbSchema())) {
    return fail(
      "schema_pending",
      "Die Datenbank der Bewerbungszentrale wird vorbereitet.",
    );
  }
  const saved: Record<string, { version: number }> = {};
  const failed: Record<string, string> = {};
  if (entries.length === 0) return { ok: true, value: { saved, failed } };

  const admin = createAdminClient();
  const uniqueIds = [...new Set(entries.map((e) => e.companyId).filter(Boolean))];
  const { data: ownedRows, error: ownedErr } = await admin
    .from("auto_bewerb_companies")
    .select("id")
    .eq("user_id", userId)
    .in("id", uniqueIds);
  if (ownedErr) return fail("storage_error", "Dokumente konnten nicht gespeichert werden.");

  const ownedSet = new Set(
    ((ownedRows ?? []) as Array<{ id?: unknown }>)
      .map((r) => (typeof r.id === "string" ? r.id : null))
      .filter((id): id is string => Boolean(id)),
  );

  const validated: Array<{ companyId: string; content: unknown }> = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    const { companyId, content } = entry;
    if (!companyId || seen.has(companyId)) continue;
    seen.add(companyId);
    if (!ownedSet.has(companyId)) {
      failed[companyId] = "not_found";
      continue;
    }
    if (docType === "cv") {
      const cv = sanitizeCvDocument(content);
      if (!cv || !cvHasContent(cv)) {
        failed[companyId] = "invalid_document";
        continue;
      }
      validated.push({ companyId, content: cv });
    } else {
      const letter = autoBewerbLetterSchema.safeParse(content);
      if (!letter.success) {
        failed[companyId] = "invalid_document";
        continue;
      }
      validated.push({ companyId, content: letter.data });
    }
  }

  if (validated.length === 0) {
    return { ok: true, value: { saved, failed } };
  }

  const validIds = validated.map((v) => v.companyId);
  const { data: existingDocs } = await admin
    .from("auto_bewerb_documents")
    .select("company_id, version")
    .eq("user_id", userId)
    .eq("doc_type", docType)
    .in("company_id", validIds);

  const maxVersionByCompany = new Map<string, number>();
  for (const row of (existingDocs ?? []) as Array<{
    company_id?: unknown;
    version?: unknown;
  }>) {
    if (typeof row.company_id !== "string" || typeof row.version !== "number") continue;
    const prev = maxVersionByCompany.get(row.company_id) ?? 0;
    if (row.version > prev) maxVersionByCompany.set(row.company_id, row.version);
  }

  const insertRows = validated.map((item) => {
    const nextVersion = (maxVersionByCompany.get(item.companyId) ?? 0) + 1;
    maxVersionByCompany.set(item.companyId, nextVersion);
    return {
      company_id: item.companyId,
      user_id: userId,
      doc_type: docType,
      version: nextVersion,
      content: item.content,
    };
  });

  const { data: inserted, error: insertErr } = await admin
    .from("auto_bewerb_documents")
    .insert(insertRows)
    .select("company_id, version");

  if (!insertErr && Array.isArray(inserted) && inserted.length === insertRows.length) {
    for (const row of insertRows) {
      saved[row.company_id] = { version: row.version };
    }
    const reviewPatch =
      docType === "cv"
        ? { cv_reviewed_at: null, updated_at: new Date().toISOString() }
        : { letter_reviewed_at: null, updated_at: new Date().toISOString() };
    await admin
      .from("auto_bewerb_companies")
      .update(reviewPatch)
      .eq("user_id", userId)
      .in("id", validIds);
  } else {
    // Resilient fallback: persist individually so one conflicted row never
    // loses the rest of the batch.
    for (const item of validated) {
      const single = await saveAutoBewerbDocument(
        userId,
        item.companyId,
        docType,
        item.content,
      );
      if (single.ok && single.value) {
        saved[item.companyId] = { version: single.value.version };
      } else {
        failed[item.companyId] = !single.ok ? single.code : "storage_error";
      }
    }
  }

  return { ok: true, value: { saved, failed } };
}

/** Parse the latest stored document of a type into its typed content
 *  (null = not generated yet or unparsable). */
export async function getLatestAutoBewerbDocument(
  userId: string,
  companyId: string,
  docType: AutoBewerbDocType,
): Promise<AutoBewerbDocumentRow | null> {
  const { data, error } = await createAdminClient()
    .from("auto_bewerb_documents")
    .select("*")
    .eq("company_id", companyId)
    .eq("user_id", userId)
    .eq("doc_type", docType)
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error || !data) return null;
  return data as unknown as AutoBewerbDocumentRow;
}

/** Typed accessor: latest CV as CvDocument (re-sanitized) or null. */
export async function getLatestAutoBewerbCv(
  userId: string,
  companyId: string,
): Promise<CvDocument | null> {
  const doc = await getLatestAutoBewerbDocument(userId, companyId, "cv");
  return doc ? sanitizeCvDocument(doc.content) : null;
}

// ---------------------------------------------------------------------------
// Step 3 — supporting-document library (user-level, reusable, hash-deduped)
// ---------------------------------------------------------------------------

export interface UploadAutoBewerbAttachmentResult {
  row: AutoBewerbAttachmentRow;
  /** true = identical bytes were already stored (no second upload). */
  reused: boolean;
}

/** Upload a supporting document into the user's LIBRARY (not bound to any
 *  company). Identical bytes for the same user reuse the existing row
 *  (no duplicate storage object). Content is the source of truth: the file
 *  type comes from magic bytes, never the browser hint. */
export async function uploadAutoBewerbAttachment(
  userId: string,
  input: { name: string; buffer: Buffer; category: string },
): Promise<AutoBewerbOpResult<UploadAutoBewerbAttachmentResult>> {
  if (!(await hasAutoBewerbSchema())) return fail("schema_pending", "Die Datenbank der Bewerbungszentrale wird vorbereitet.");
  const admin = createAdminClient();

  const detected = detectFileType(input.buffer);
  if (!detected || !ATTACHMENT_MIME[detected]) {
    return fail("invalid_file_type", "Nicht unterstützter Dateityp. Erlaubt: PDF, DOC, DOCX, PNG, JPEG.");
  }
  const cap = Math.min(await effectiveUploadLimitBytes(userId), ATTACHMENT_HARD_CAP_BYTES);
  if (input.buffer.length > cap) {
    return fail("file_too_large", `Datei ist zu groß (max. ${Math.floor(cap / 1024 / 1024)} MB).`);
  }

  const fileHash = createHash("sha256").update(input.buffer).digest("hex");
  // Hash dedupe: same user + same bytes → the stored row wins (no second
  // storage object, no duplicate library entry — retries are idempotent).
  const { data: existingData } = await admin
    .from("auto_bewerb_attachments")
    .select("*")
    .eq("user_id", userId)
    .eq("file_hash", fileHash)
    .maybeSingle();
  if (existingData) {
    return { ok: true, value: { row: existingData as unknown as AutoBewerbAttachmentRow, reused: true } };
  }

  const displayName = sanitizeFileName(input.name);
  const path = `${userId}/auto-bewerb/docs/${randomUUID()}-${displayName}`;
  const mime = ATTACHMENT_MIME[detected];
  const { error: uploadError } = await admin
    .storage.from(ATTACHMENT_BUCKET)
    .upload(path, input.buffer, { contentType: mime, upsert: false });
  if (uploadError) return fail("storage_error", "Upload fehlgeschlagen. Bitte erneut versuchen.");

  const { data, error } = await admin
    .from("auto_bewerb_attachments")
    .insert({
      user_id: userId,
      display_name: displayName,
      doc_category: DOC_CATEGORIES_SET.has(input.category) ? input.category : "other",
      mime_type: mime,
      size_bytes: input.buffer.length,
      storage_path: path,
      file_hash: fileHash,
    })
    .select("*")
    .single();
  if (error || !data) {
    // Roll the object back so no orphan private file remains.
    await admin.storage.from(ATTACHMENT_BUCKET).remove([path]).catch(() => undefined);
    if (/auto_bewerb_attachments_user_hash_unique/i.test(error?.message ?? "")) {
      // Concurrent identical upload won the race — treat as a safe reuse.
      const { data: winner } = await admin
        .from("auto_bewerb_attachments")
        .select("*")
        .eq("user_id", userId)
        .eq("file_hash", fileHash)
        .maybeSingle();
      if (winner) return { ok: true, value: { row: winner as unknown as AutoBewerbAttachmentRow, reused: true } };
    }
    return fail("storage_error", "Upload konnte nicht abgeschlossen werden.");
  }
  void logAutoBewerbActivity(userId, "auto_bewerb_document_uploaded", "Bewerbungszentrale: Dokument hochgeladen", undefined, {
    name: displayName,
  });
  return { ok: true, value: { row: data as unknown as AutoBewerbAttachmentRow, reused: false } };
}

export async function listAutoBewerbAttachments(userId: string): Promise<AutoBewerbAttachmentRow[]> {
  const { data, error } = await createAdminClient()
    .from("auto_bewerb_attachments")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: true });
  if (error) return [];
  return (data ?? []) as unknown as AutoBewerbAttachmentRow[];
}

async function fetchOwnedAttachment(userId: string, attachmentId: string): Promise<AutoBewerbAttachmentRow | null> {
  const { data, error } = await createAdminClient()
    .from("auto_bewerb_attachments")
    .select("*")
    .eq("id", attachmentId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error || !data) return null;
  return data as unknown as AutoBewerbAttachmentRow;
}

export async function renameAutoBewerbAttachment(
  userId: string,
  attachmentId: string,
  newName: string,
): Promise<AutoBewerbOpResult> {
  const name = sanitizeFileName(newName);
  if (name.length < 2) return fail("invalid_file_type", "Ungültiger Dateiname.");
  const existing = await fetchOwnedAttachment(userId, attachmentId);
  if (!existing) return fail("not_found", "Dokument nicht gefunden.");
  const { error } = await createAdminClient()
    .from("auto_bewerb_attachments")
    .update({ display_name: name })
    .eq("id", attachmentId)
    .eq("user_id", userId);
  if (error) return fail("storage_error", "Umbenennung fehlgeschlagen.");
  return { ok: true };
}

/** Delete a library document. Company selections to it cascade away (FK);
 *  already-prepared send payloads keep their own storage references until
 *  they are sent or cancelled (a send never reads this table at dispatch). */
export async function deleteAutoBewerbAttachment(
  userId: string,
  attachmentId: string,
): Promise<AutoBewerbOpResult> {
  const existing = await fetchOwnedAttachment(userId, attachmentId);
  if (!existing) return fail("not_found", "Dokument nicht gefunden.");
  const admin = createAdminClient();
  await admin.storage.from(ATTACHMENT_BUCKET).remove([existing.storage_path]).catch(() => undefined);
  const { error } = await admin
    .from("auto_bewerb_attachments")
    .delete()
    .eq("id", attachmentId)
    .eq("user_id", userId);
  if (error) return fail("storage_error", "Löschen fehlgeschlagen.");
  void logAutoBewerbActivity(userId, "auto_bewerb_document_deleted", "Bewerbungszentrale: Dokument gelöscht");
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Step 6 — the SHARED email-body template (one row per user)
// ---------------------------------------------------------------------------

export async function getAutoBewerbEmailTemplate(userId: string): Promise<string> {
  const { data, error } = await createAdminClient()
    .from("auto_bewerb_email_templates")
    .select("body")
    .eq("user_id", userId)
    .maybeSingle();
  if (error || !data) return "";
  return String((data as { body: string }).body ?? "");
}

export async function saveAutoBewerbEmailTemplate(
  userId: string,
  body: string,
): Promise<AutoBewerbOpResult<string>> {
  if (!(await hasAutoBewerbSchema())) return fail("schema_pending", "Die Datenbank der Bewerbungszentrale wird vorbereitet.");
  const normalized = body.trim().slice(0, 6_000);
  const { error } = await createAdminClient()
    .from("auto_bewerb_email_templates")
    .upsert({ user_id: userId, body: normalized }, { onConflict: "user_id" });
  if (error) return fail("storage_error", "Vorlage konnte nicht gespeichert werden.");
  return { ok: true, value: normalized };
}

// ---------------------------------------------------------------------------
// Step 6 — the ONE GLOBAL e-mail configuration (one row per user, extended
// template row: recipient / subject / account / attachment flags)
// ---------------------------------------------------------------------------

/** Column probe for the email-settings migration (same idiom as the photo
 *  probe). Negative results are cached 60 s so a just-applied migration is
 *  not pinned as "unsupported" by the schema cache. */
const EMAIL_SETTINGS_PROBE_NEGATIVE_TTL_MS = 60_000;
let emailSettingsProbeCache: { at: number; available: boolean } | null = null;

export async function getAutoBewerbEmailSettingsProbe(): Promise<{ available: boolean }> {
  if (emailSettingsProbeCache) {
    if (emailSettingsProbeCache.available || Date.now() - emailSettingsProbeCache.at < EMAIL_SETTINGS_PROBE_NEGATIVE_TTL_MS) {
      return { available: emailSettingsProbeCache.available };
    }
  }
  let available = true;
  try {
    const { error } = await createAdminClient()
      .from("auto_bewerb_email_templates")
      .select("recipient")
      .limit(1);
    if (error) {
      const msg = error.message ?? String(error);
      // Missing column (42703) or missing table = migration not applied yet:
      // an expected, silent state (legacy per-company fallback).
      const expected =
        classifyProbeError({ message: msg }) === "missing" ||
        /42703|column .* does not exist|could not find a column/i.test(msg);
      if (!expected) console.error(`[auto-bewerb] email-settings schema probe blocked: ${error}`);
      available = false;
    }
  } catch (e) {
    available = false;
    console.error(`[auto-bewerb] email-settings schema probe error: ${e instanceof Error ? e.message : e}`);
  }
  emailSettingsProbeCache = { at: Date.now(), available };
  return { available };
}

/** Resolve the effective sending account: keep the saved one if it is still
 *  active and healthy; otherwise automatically pick the user's active
 *  connected account (preferring Gmail) so a newly connected mailbox works
 *  immediately without showing "sending account missing". */
export function resolveDefaultEmailAccountId(
  accounts: ReadonlyArray<{ id: string; provider: string; is_active: boolean; requires_reconnect: boolean }>,
  savedAccountId: string,
): string {
  const healthy = accounts.filter((a) => a.is_active && !a.requires_reconnect);
  if (savedAccountId && healthy.some((a) => a.id === savedAccountId)) {
    return savedAccountId;
  }
  const preferred = healthy.find((a) => a.provider === "gmail") ?? healthy[0];
  return preferred ? preferred.id : savedAccountId;
}

/** The user's global e-mail configuration (null = migration not applied). */
export async function getAutoBewerbEmailSettings(userId: string): Promise<AutoBewerbEmailSettings | null> {
  const probe = await getAutoBewerbEmailSettingsProbe();
  if (!probe.available) return null;
  const { data, error } = await createAdminClient()
    .from("auto_bewerb_email_templates")
    .select("*")
    .eq("user_id", userId)
    .maybeSingle();
  if (error || !data) return null;
  const r = data as Record<string, unknown>;
  return {
    body: String(r.body ?? ""),
    recipient: String(r.recipient ?? ""),
    subject: String(r.subject ?? ""),
    accountId: String(r.account_id ?? ""),
    attachCv: Boolean(r.attach_cv),
    attachLetter: Boolean(r.attach_letter),
  };
}

/** Persist the ONE global configuration (single upsert — one row per user). */
export async function saveAutoBewerbEmailSettings(
  userId: string,
  s: AutoBewerbEmailSettings,
): Promise<AutoBewerbOpResult> {
  if (!(await hasAutoBewerbSchema())) return fail("schema_pending", "Die Datenbank der Bewerbungszentrale wird vorbereitet.");
  const probe = await getAutoBewerbEmailSettingsProbe();
  if (!probe.available)
    return fail("storage_error", "E-Mail-Einstellungen: Datenbank-Migration ausstehend (20261217000000_auto_bewerb_email_settings.sql).");
  const { error } = await createAdminClient()
    .from("auto_bewerb_email_templates")
    .upsert(
      {
        user_id: userId,
        body: s.body.slice(0, 6_000),
        recipient: s.recipient.slice(0, 320),
        subject: s.subject.slice(0, 200),
        account_id: s.accountId || null,
        attach_cv: s.attachCv,
        attach_letter: s.attachLetter,
      },
      { onConflict: "user_id" },
    );
  if (error) return fail("storage_error", "E-Mail-Einstellungen konnten nicht gespeichert werden.");
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Step 7 — send preparation (immediate or scheduled)
// ---------------------------------------------------------------------------

export interface AutoBewerbScheduleInput {
  timeZone: string;
  year: number;
  month: number; // 1-12
  day: number;
  hour: number; // 0-23
  minute: number; // 0-59
}

/**
 * Per-batch in-memory cache shared across all companies prepared in one batch.
 * Eliminates N-1 redundant Supabase DB queries (settings, profile letterhead,
 * shared document library, active email account) and N-1 redundant Supabase
 * Storage downloads (profile photo, handwritten signature, shared PDFs) while
 * keeping every per-company document strictly isolated.
 */
export interface AutoBewerbBatchPrepCache {
  settingsPromise?: Promise<AutoBewerbEmailSettings | null>;
  fallbackTemplatePromise?: Promise<string>;
  letterheadPromise?: Promise<Record<string, string | null | undefined>>;
  applicantProfileMetaPromise?: Promise<{
    gender: "male" | "female" | null;
    targetMode: "ausbildung" | "arbeit" | null;
  }>;
  libraryRowsPromise?: Promise<AutoBewerbAttachmentRow[]>;
  signatureImagePromise?: Promise<Awaited<ReturnType<typeof getAutoBewerbSignatureImage>>>;
  photoDataUrlPromises: Map<string, Promise<string | null>>;
  sharedDocBytes: Map<string, Uint8Array>;
  verifiedAccountIds: Set<string>;
  fallbackAccountPromise?: Promise<string | null>;
}

export function createAutoBewerbBatchPrepCache(
  seed?: {
    settings?: AutoBewerbEmailSettings | null;
    libraryRows?: AutoBewerbAttachmentRow[];
    verifiedAccountId?: string;
  },
): AutoBewerbBatchPrepCache {
  const verifiedAccountIds = new Set<string>();
  if (seed?.verifiedAccountId) verifiedAccountIds.add(seed.verifiedAccountId);
  return {
    ...(seed && "settings" in seed ? { settingsPromise: Promise.resolve(seed.settings ?? null) } : {}),
    ...(seed?.libraryRows ? { libraryRowsPromise: Promise.resolve(seed.libraryRows) } : {}),
    photoDataUrlPromises: new Map<string, Promise<string | null>>(),
    sharedDocBytes: new Map<string, Uint8Array>(),
    verifiedAccountIds,
  };
}

/** Return ONLY ephemeral per-company rendered PDF paths (`auto-bewerb/{cv,letter,merged}/...`)
 *  that can be safely deleted from Supabase Storage immediately after delivery.
 *  NEVER matches user-uploaded shared library docs (`{userId}/...`), photos, or signatures. */
export function extractEphemeralRenderedPaths(
  attachments: ReadonlyArray<{ storagePath?: string | null }> | null | undefined,
): string[] {
  if (!attachments || attachments.length === 0) return [];
  const out: string[] = [];
  for (const att of attachments) {
    const p = att?.storagePath;
    if (
      typeof p === "string" &&
      (p.startsWith("auto-bewerb/cv/") ||
        p.startsWith("auto-bewerb/letter/") ||
        p.startsWith("auto-bewerb/merged/"))
    ) {
      out.push(p);
    }
  }
  return out;
}

export interface AutoBewerbSendInput {
  companyId: string;
  schedule?: AutoBewerbScheduleInput | null;
  /** The batch this attempt belongs to (Step 7 multi-batch queue). The
   *  attempt is only claimable while its batch has been STARTED — the
   *  inter-batch gate (3:30 per account) owns the timing. */
  batchId?: string | null;
  /** Optional anti-spam human-pacing timestamp (ISO) for staggered batch drip. */
  nextAttemptAt?: string | null;
  /** When true (multi-company batches), applies subtle formal German phrasing
   *  variation so mail gateways never see byte-identical mass mailings. */
  enableAntiFingerprint?: boolean;
  /** Step-1 delivery choice: "separate" (default individual PDFs, excludes
   *  deckblatt) vs "merged" (single ordered PDF: Deckblatt → Lebenslauf →
   *  Anschreiben → Zeugnisse → Sprachzertifikat). */
  bundleMode?: AttachmentBundleMode;
  /** Optional per-batch in-memory cache of downloaded shared attachment bytes
   *  keyed by storage_path so Supabase Storage is queried at most ONCE per
   *  shared document across an entire multi-company batch. */
  sharedDocBytesCache?: Map<string, Uint8Array>;
  /** Optional per-batch in-memory cache sharing user-level lookups (settings,
   *  letterhead, library rows, photo, signature, shared doc bytes) across all
   *  companies prepared in the same batch. */
  batchPrepCache?: AutoBewerbBatchPrepCache;
  /** Optional already-verified rows pre-fetched in bulk by createAutoBewerbBatch
   *  (eliminates 300 redundant per-company DB queries on 100-company batches). */
  preloadedApp?: AutoBewerbCompanyRow;
  preloadedCvDoc?: AutoBewerbDocumentRow | null;
  preloadedLetterDoc?: AutoBewerbDocumentRow | null;
  /** When true (bulk batch prep), skip per-company activity_logs insert because
   *  createAutoBewerbBatch writes one summary activity entry for the whole batch. */
  skipActivityLog?: boolean;
  /**
   * Everything else (recipient, subject, account, attachments, body) comes
   * from the ONE global e-mail configuration (Step 6) or, on databases
   * without the settings migration, from the legacy per-company values —
   * never from the client. The per-company DELIVERY destination is resolved
   * server-side from the verified data (legacy manual recipient → the ad's
   * extracted applicationEmail).
   */
}

export interface AutoBewerbSendResult {
  ok: boolean;
  code?: AutoBewerbErrorCode;
  message?: string;
  attemptId?: string;
  scheduledAt?: string | null;
  /** Set when an immediate send was dispatched inline. */
  dispatchStatus?: "sent" | "failed" | "queued" | "duplicate";
  failureCode?: string | null;
}

/** Fetch the user's profile letterhead facts (for the rendered PDFs). */
async function fetchProfileLetterhead(userId: string): Promise<Record<string, string | null | undefined>> {
  // NOTE: profiles is keyed by `id` (references auth.users) — NOT user_id
  // (the studio's `.eq("user_id", …)` query silently returns no row).
  const { data } = await createAdminClient()
    .from("profiles")
    .select("full_name, email, phone, street, postal_code, city, country")
    .eq("id", userId)
    .maybeSingle();
  return (data ?? {}) as Record<string, string | null | undefined>;
}

/** Fetch the applicant's gender from Step 1 (auto_bewerb_profiles.extracted.candidate.gender)
 *  so German job titles (e.g. "Pflegefachfrau / Pflegefachmann") inflect accurately
 *  to match the candidate in e-mail subjects, bodies, and DIN-5008 cover letters. */
async function fetchApplicantProfileMeta(userId: string): Promise<{
  gender: "male" | "female" | null;
  targetMode: "ausbildung" | "arbeit" | null;
}> {
  const { data } = await createAdminClient()
    .from("auto_bewerb_profiles")
    .select("extracted")
    .eq("user_id", userId)
    .maybeSingle();
  const extracted = (
    data as {
      extracted?: {
        candidate?: { gender?: unknown };
        preferences?: { target?: unknown };
        goal?: unknown;
      };
    } | null
  )?.extracted;
  const g = extracted?.candidate?.gender;
  const t = extracted?.preferences?.target ?? extracted?.goal;
  return {
    gender: g === "male" || g === "female" ? g : null,
    targetMode: t === "ausbildung" || t === "arbeit" ? t : null,
  };
}

export async function prepareAutoBewerbSend(
  userId: string,
  input: AutoBewerbSendInput,
): Promise<AutoBewerbSendResult> {
  if (!(await hasAutoBewerbSchema()))
    return { ok: false, code: "schema_pending", message: "Die Datenbank der Bewerbungszentrale wird vorbereitet." };
  const admin = createAdminClient();
  const prepCache = input.batchPrepCache;

  let app: AutoBewerbCompanyRow;
  if (input.preloadedApp && input.preloadedApp.id === input.companyId && input.preloadedApp.user_id === userId) {
    app = input.preloadedApp;
  } else {
    const { data: appData, error: appError } = await admin
      .from("auto_bewerb_companies")
      .select("*")
      .eq("id", input.companyId)
      .eq("user_id", userId)
      .maybeSingle();
    if (appError || !appData) return { ok: false, code: "not_found", message: "Unternehmen nicht gefunden." };
    app = revalidateCompanies([appData as unknown])[0];
  }
  if (app.status === "sent")
    return { ok: false, code: "already_sent", message: "Diese Bewerbung wurde bereits versendet." };
   // ONE global e-mail configuration for the whole batch (Step 6): subject,
   // body, sending account and attachment flags come EXCLUSIVELY from the
   // global settings — no company (and no client input) can override them.
   // The SAME shared template is used for every company; its supported
  // {{tokens}} are personalized per recipient from verified data (missing →
  // empty, never invented). Per-company: the DELIVERY destination is the
  // company's OWN verified recipient (legacy manual value → the ad's
  // extracted applicationEmail) and the CV/Anschreiben PDFs. Databases
  // without the settings migration keep the legacy per-company values
  // (fallback). A stale stored shared-recipient value is NEVER honored:
  // every company receives its application at its own verified address.
  const settings = prepCache
    ? await (prepCache.settingsPromise ??= getAutoBewerbEmailSettings(userId))
    : await getAutoBewerbEmailSettings(userId);
  let subject: string;
  let accountId: string;
  let attachCv: boolean;
  let attachLetter: boolean;
  let bodyText: string;
  const recipient = resolveAutoBewerbRecipient("", app.recipient_email, app.ad_extracted);
  if (settings) {
    bodyText = settings.body.trim();
    subject = settings.subject.trim().slice(0, 200);
    accountId = settings.accountId;
    attachCv = settings.attachCv;
    attachLetter = settings.attachLetter;
  } else {
    const template = prepCache
      ? await (prepCache.fallbackTemplatePromise ??= getAutoBewerbEmailTemplate(userId))
      : await getAutoBewerbEmailTemplate(userId);
    bodyText = template.trim();
    subject = (app.email_subject ?? "").trim().slice(0, 200);
    accountId = app.email_account_id ?? "";
    attachCv = app.email_attach_cv;
    attachLetter = app.email_attach_letter;
  }
  if (!bodyText)
    return { ok: false, code: "no_template", message: "Es fehlt die gemeinsame E-Mail-Vorlage. Bitte zuerst eine Vorlage speichern." };
  if (!subject)
    return { ok: false, code: "no_subject", message: "Es fehlt der gemeinsame E-Mail-Betreff." };
  if (!isValidEmail(recipient))
    return { ok: false, code: "invalid_recipient", message: "Keine verifizierte Empfänger-Adresse für dieses Unternehmen gefunden." };

  // Email account: owned + active (createEmailProvider re-checks at send time).
  // If no explicit account was saved yet (or the saved one was removed), fall
  // back to the user's active connected account (preferring Gmail) so a newly
  // connected mailbox works immediately.
  let account: { id: string } | null = null;
  if (accountId) {
    if (prepCache?.verifiedAccountIds.has(accountId)) {
      account = { id: accountId };
    } else {
      const { data: exact } = await admin
        .from("email_accounts")
        .select("id")
        .eq("id", accountId)
        .eq("user_id", userId)
        .eq("is_active", true)
        .maybeSingle();
      if (exact) {
        account = exact as { id: string };
        prepCache?.verifiedAccountIds.add(account.id);
      }
    }
  }
  if (!account) {
    const fallbackId = prepCache
      ? await (prepCache.fallbackAccountPromise ??= listUserEmailAccounts(userId).then((ownAccounts) =>
          resolveDefaultEmailAccountId(ownAccounts, "") || null,
        ))
      : resolveDefaultEmailAccountId(await listUserEmailAccounts(userId), "") || null;
    if (fallbackId) {
      account = { id: fallbackId };
      accountId = fallbackId;
      prepCache?.verifiedAccountIds.add(fallbackId);
    }
  }
  if (!account)
    return { ok: false, code: "no_email_account", message: "Kein aktives E-Mail-Konto verbunden." };

  // Per-recipient personalization (Step 6): the SAME shared template is used
  // for every company, personalized at send time from VERIFIED data only.
  // Missing values render EMPTY — never a leftover placeholder, never invented.
  const [pr, profileMeta] = await Promise.all([
    prepCache
      ? (prepCache.letterheadPromise ??= fetchProfileLetterhead(userId))
      : fetchProfileLetterhead(userId),
    prepCache
      ? (prepCache.applicantProfileMetaPromise ??= fetchApplicantProfileMeta(userId))
      : fetchApplicantProfileMeta(userId),
  ]);
  const applicantGender = profileMeta.gender;
  const candidateName = String(pr.full_name ?? "").trim();
  const headerInfo = resolveCompanyHeaderInfo({
    extract: app.ad_extracted,
    companyFallback: app.company,
    adRaw: app.ad_raw,
  });
  const contactPerson = headerInfo.contactPerson;
  const companyName = headerInfo.companyName
    .replace(/[\p{Extended_Pictographic}\u2600-\u27BF\uFE0F\u200D]/gu, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
  const snapshotDesiredOccupation = String(
    (app.profile_snapshot as { preferences?: { preferred_job_titles?: string[] } } | null)?.preferences
      ?.preferred_job_titles?.[0] ?? "",
  ).trim();
  const rawPosition = String(
    app.ad_extracted?.jobTitle || app.ad_extracted?.occupation || snapshotDesiredOccupation || "",
  ).trim();
  const position = rawPosition ? cleanRoleTitle(rawPosition, applicantGender) : "";
  const greeting = buildAutoBewerbGreeting(contactPerson);
  const tokenValues: Record<string, string> = {
    candidate_name: candidateName,
    contact_person: contactPerson,
    company_name: companyName,
    greeting,
    position,
  };
  const variationSeed = `${app.id}:${recipient}`;
  const companyIndex = Math.max(0, (app.slot_no ?? 1) - 1);
  const isBuiltIn = isBuiltInAutoEmailTemplate(bodyText);
  const detectedMode = detectEmailApplicationMode({
    explicitMode: isBuiltIn ? (profileMeta.targetMode ?? undefined) : undefined,
    subject,
    body: bodyText,
    adText: app.ad_raw,
  });
  const useAutoPool = isBuiltIn || Boolean(input.enableAntiFingerprint);
  const variedTemplate = selectAutoVariedTemplateForCompany({
    baseSubjectTemplate: subject,
    baseBodyTemplate: bodyText,
    seed: variationSeed,
    mode: detectedMode,
    enableVariation: useAutoPool,
    companyIndex,
  });
  // Subject is plain text → substitute tokens, then diversify across German
  // HR subject patterns (guaranteed company name + gendered field/position).
  const rawResolvedSubject = substituteEmailTokens(variedTemplate.subjectTemplate, tokenValues).slice(0, 200);
  subject = cleanupEmptyPositionArtifacts(
    useAutoPool
      ? applySubjectAntiFingerprintVariation(rawResolvedSubject, {
          seed: variationSeed,
          position,
          companyName,
          candidateName,
          mode: detectedMode,
          companyIndex,
        })
      : rawResolvedSubject,
  ).slice(0, 200);
  // Body is HTML → substitute HTML-ESCAPED values, apply natural German
  // anti-fingerprint variation for multi-company batches, then sanitize.
  const substitutedHtml = substituteEmailTokens(variedTemplate.bodyTemplate, {
    candidate_name: escapeHtml(candidateName),
    contact_person: escapeHtml(contactPerson),
    company_name: escapeHtml(companyName),
    greeting: escapeHtml(greeting),
    position: escapeHtml(position),
  });
  const cleanedHtml = position ? substitutedHtml : cleanupEmptyPositionArtifacts(substitutedHtml);
  const variedHtml = input.enableAntiFingerprint
    ? applyAntiFingerprintVariation(cleanedHtml, variationSeed)
    : cleanedHtml;
  const payloadHtml = sanitizeEmailHtml(variedHtml);
  const payloadText = htmlToText(payloadHtml);

  // Attachments: the GLOBAL document library. Every owned document in the
  // user's library is attached to every application — the library is the
  // single source of truth, so no per-company selection exists (and no
  // client-supplied document ids are ever trusted). Ownership is re-scoped
  // server-side by user_id at send preparation time; the library's sha256
  // dedupe guarantees each document appears exactly once.
  const bundleMode: AttachmentBundleMode = normalizeAttachmentBundleMode(input.bundleMode);
  const payloadAttachments: AutoBewerbSendPayload["attachments"] = [];
  // Never attach the same file twice (dedupe by the real storage path).
  const pushAttachment = (att: AutoBewerbSendPayload["attachments"][number]) => {
    if (!payloadAttachments.some((x) => x.storagePath === att.storagePath)) payloadAttachments.push(att);
  };
  const fetchLibraryRows = async (): Promise<AutoBewerbAttachmentRow[]> => {
    const { data: libraryAtts } = await admin
      .from("auto_bewerb_attachments")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: true });
    return (libraryAtts ?? []) as unknown as AutoBewerbAttachmentRow[];
  };
  const allLibraryRows = prepCache
    ? await (prepCache.libraryRowsPromise ??= fetchLibraryRows())
    : await fetchLibraryRows();
  // CRITICAL: in separate mode, `doc_category === "deckblatt"` is excluded completely.
  const activeLibraryRows = filterAttachmentsForBundleMode(allLibraryRows, bundleMode);

  if (bundleMode === "separate") {
    for (const a of activeLibraryRows) {
      pushAttachment({ filename: a.display_name, mimeType: a.mime_type, storagePath: a.storage_path });
    }
  }

  // Render the tailored CV PDF in memory (resolved strictly from THIS company's
  // stored CV — never substituted from another company).
  let renderedCvBytes: Uint8Array | null = null;
  let renderedCvFullName: string | null = null;
  let pendingCvUpload: Promise<{ ok: boolean; path: string; filename: string }> | null = null;
  if (attachCv) {
    const cv =
      input.preloadedCvDoc !== undefined
        ? input.preloadedCvDoc
          ? sanitizeCvDocument(input.preloadedCvDoc.content)
          : null
        : await getLatestAutoBewerbCv(userId, app.id);
    if (!cv)
      return {
        ok: false,
        code: "missing_cv",
        message: "Für dieses Unternehmen fehlt das maßgeschneiderte CV — bitte zuerst im Schritt 4 erstellen.",
      };
    renderedCvFullName = cv.personal.fullName;
    try {
      const photoKey = cv.personal.photo ?? "__none__";
      let photoPromise = prepCache?.photoDataUrlPromises.get(photoKey);
      if (!photoPromise) {
        photoPromise = resolveAutoBewerbPhotoDataUrl(userId, cv.personal.photo);
        prepCache?.photoDataUrlPromises.set(photoKey, photoPromise);
      }
      const photoDataUrl = await photoPromise;
      try {
        renderedCvBytes = await generateCvPdf(cv, { photoDataUrl });
      } catch (cvError) {
        if (cvError instanceof CvPdfOverflowError) {
          renderedCvBytes = await generateCvPdf(cv, { photoDataUrl, allowMultiPage: true });
          console.warn(
            `[auto-bewerb] CV for company ${app.id} exceeds one A4 page — sending the complete multi-page CV (nothing trimmed).`,
          );
        } else {
          throw cvError;
        }
      }
    } catch (error) {
      console.error("[auto-bewerb] CV PDF rendering failed:", error instanceof Error ? error.message : error);
      return { ok: false, code: "cv_render_failed", message: "Das CV-PDF für dieses Unternehmen konnte nicht erstellt werden." };
    }
    if (bundleMode === "separate") {
      const cvPath = autoBewerbCvPdfStoragePath(userId, app.id);
      const cvFilename = cvPdfFilename(cv.personal.fullName);
      const cvBuf = Buffer.from(renderedCvBytes);
      // Kick off CV Storage upload immediately so it overlaps with Letter rendering/upload!
      pendingCvUpload = admin.storage
        .from(ATTACHMENT_BUCKET)
        .upload(cvPath, cvBuf, { contentType: BEW_LETTER_PDF_MIME, upsert: true })
        .then(({ error: cvUploadError }) => {
          if (cvUploadError) {
            console.error(`[auto-bewerb] CV PDF upload failed for company ${app.id}: ${cvUploadError.message}`);
            return { ok: false, path: cvPath, filename: cvFilename };
          }
          return { ok: true, path: cvPath, filename: cvFilename };
        });
    }
  }

  // Render the Anschreiben PDF in memory (resolved strictly from THIS company's
  // stored cover letter).
  let renderedLetterBytes: Uint8Array | null = null;
  let pendingLetterUpload: Promise<{ ok: boolean; path: string; filename: string }> | null = null;
  if (attachLetter) {
    const letterDoc =
      input.preloadedLetterDoc !== undefined
        ? input.preloadedLetterDoc
        : await getLatestAutoBewerbDocument(userId, app.id, "cover_letter");
    const letterParse = letterDoc ? autoBewerbLetterSchema.safeParse(letterDoc.content) : null;
    if (!letterParse?.success || !letterParse.data.text.trim())
      return {
        ok: false,
        code: "missing_letter",
        message: "Für dieses Unternehmen fehlt das individualisierte Anschreiben — bitte zuerst im Schritt 5 erstellen.",
      };
    try {
      const signatureImage = prepCache
        ? await (prepCache.signatureImagePromise ??= getAutoBewerbSignatureImage(userId))
        : await getAutoBewerbSignatureImage(userId);
      const letterMode = detectLetterApplicationMode(letterParse.data);
      const letterSubject = buildCoverLetterSubject({
        extract: app.ad_extracted,
        applicationMode: letterMode,
        gender: applicantGender,
      });
      const polishedLetterText = polishGermanCoverLetter(letterParse.data.text, {
        applicationMode: letterMode,
        candidateName,
        contactPerson: headerInfo.contactPerson,
      });
      const folio = buildLetterFolio({
        applicantName: pr.full_name ?? null,
        applicantEmail: pr.email ?? null,
        applicantStreet: pr.street ?? null,
        applicantPostalCode: pr.postal_code ?? null,
        applicantCity: pr.city ?? null,
        applicantCountry: pr.country ?? null,
        applicantPhone: pr.phone ?? null,
        companyName: headerInfo.companyName,
        companyContactName: headerInfo.contactPerson || null,
        companyAddress: headerInfo.companyAddress || null,
        subject: letterSubject,
        bodyHtml: emailBodyToHtml(polishedLetterText),
        signatureImage,
      });
      renderedLetterBytes = await generateLetterPdf(folio, { singlePage: true });
    } catch (error) {
      console.error("[auto-bewerb] letter PDF rendering failed:", error instanceof Error ? error.message : error);
      return { ok: false, code: "letter_render_failed", message: "Das Anschreiben-PDF für dieses Unternehmen konnte nicht erstellt werden." };
    }
    if (bundleMode === "separate") {
      const letterPath = autoBewerbLetterPdfStoragePath(userId, app.id);
      const letterFilename = letterPdfFilename(app.ad_extracted?.company || app.company);
      const letterBuf = Buffer.from(renderedLetterBytes);
      pendingLetterUpload = admin.storage
        .from(ATTACHMENT_BUCKET)
        .upload(letterPath, letterBuf, { contentType: BEW_LETTER_PDF_MIME, upsert: true })
        .then(({ error: letterUploadError }) => {
          if (letterUploadError) {
            console.error(`[auto-bewerb] letter PDF upload failed for company ${app.id}: ${letterUploadError.message}`);
            return { ok: false, path: letterPath, filename: letterFilename };
          }
          return { ok: true, path: letterPath, filename: letterFilename };
        });
    }
  }

  if (pendingCvUpload || pendingLetterUpload) {
    const [cvUp, letterUp] = await Promise.all([pendingCvUpload, pendingLetterUpload]);
    if (cvUp) {
      if (!cvUp.ok) {
        return { ok: false, code: "cv_upload_failed", message: "Das CV-PDF für dieses Unternehmen konnte nicht gespeichert werden." };
      }
      pushAttachment({ filename: cvUp.filename, mimeType: BEW_LETTER_PDF_MIME, storagePath: cvUp.path });
    }
    if (letterUp) {
      if (!letterUp.ok) {
        return { ok: false, code: "letter_upload_failed", message: "Das Anschreiben-PDF für dieses Unternehmen konnte nicht gespeichert werden." };
      }
      pushAttachment({ filename: letterUp.filename, mimeType: BEW_LETTER_PDF_MIME, storagePath: letterUp.path });
    }
  }

  // Unified single-PDF mode: merge in the EXACT German order
  //   1. Deckblatt → 2. Lebenslauf → 3. Anschreiben → 4. Zeugnisse → 5. Sprachzertifikat
  // and upload ONLY ONE file to Supabase Storage (saves 50% Storage writes and
  // reuses shared-doc bytes in memory across the batch).
  if (bundleMode === "merged") {
    const docCache = prepCache?.sharedDocBytes ?? input.sharedDocBytesCache;
    const downloadOwnedDoc = async (row: AutoBewerbAttachmentRow): Promise<MergeableDocument | null> => {
      const cached = docCache?.get(row.storage_path);
      if (cached) {
        return {
          filename: row.display_name,
          mimeType: row.mime_type,
          storagePath: row.storage_path,
          bytes: cached,
        };
      }
      const { data: blob, error: dlErr } = await admin.storage
        .from(ATTACHMENT_BUCKET)
        .download(row.storage_path);
      if (dlErr || !blob) {
        console.warn(`[auto-bewerb] unable to download shared doc ${row.id} for merged PDF`);
        return null;
      }
      const bytes = new Uint8Array(await blob.arrayBuffer());
      docCache?.set(row.storage_path, bytes);
      return {
        filename: row.display_name,
        mimeType: row.mime_type,
        storagePath: row.storage_path,
        bytes,
      };
    };

    const buckets = orderAttachmentsForMergedBundle(activeLibraryRows);
    const loadBucket = async (rows: AutoBewerbAttachmentRow[]) => {
      const out: MergeableDocument[] = [];
      for (const row of rows) {
        const doc = await downloadOwnedDoc(row);
        if (doc) out.push(doc);
      }
      return out;
    };

    const [deckblattDocs, zeugnisseDocs, sprachDocs] = await Promise.all([
      loadBucket(buckets.deckblatt),
      loadBucket(buckets.zeugnisse),
      loadBucket(buckets.sprachzertifikat),
    ]);

    let mergedResult;
    try {
      mergedResult = await buildMergedApplicationPdf({
        deckblatt: deckblattDocs,
        cvPdf: renderedCvBytes,
        letterPdf: renderedLetterBytes,
        zeugnisse: zeugnisseDocs,
        sprachzertifikat: sprachDocs,
      });
    } catch (error) {
      console.error("[auto-bewerb] merged PDF assembly failed:", error instanceof Error ? error.message : error);
      return {
        ok: false,
        code: "cv_render_failed",
        message: "Die gebündelte Bewerbungsmappe (PDF) konnte nicht erstellt werden.",
      };
    }

    if (mergedResult.pdfBytes.length > 0) {
      const mergedPath = autoBewerbMergedPdfStoragePath(userId, app.id);
      const { error: mergedUploadError } = await admin
        .storage.from(ATTACHMENT_BUCKET)
        .upload(mergedPath, Buffer.from(mergedResult.pdfBytes), {
          contentType: BEW_LETTER_PDF_MIME,
          upsert: true,
        });
      if (mergedUploadError) {
        console.error(`[auto-bewerb] merged PDF upload failed for company ${app.id}: ${mergedUploadError.message}`);
        return {
          ok: false,
          code: "cv_upload_failed",
          message: "Die gebündelte Bewerbungsmappe (PDF) konnte nicht gespeichert werden.",
        };
      }
      pushAttachment({
        filename: mergedBundlePdfFilename(candidateName || renderedCvFullName),
        mimeType: BEW_LETTER_PDF_MIME,
        storagePath: mergedPath,
      });
    }

    // Preserve any non-PDF supporting files (e.g. .doc/.docx) as extra attachments
    // so zero uploaded documents are ever dropped.
    for (const extra of mergedResult.unmerged) {
      if (extra.storagePath) {
        pushAttachment({
          filename: extra.filename,
          mimeType: extra.mimeType,
          storagePath: extra.storagePath,
        });
      }
    }
  }

  // Schedule validation (explicit timezone; future; before the ad deadline).
  let scheduledAt: string | null = null;
  let scheduleTz: string | null = null;
  if (input.schedule) {
    const utcMs = zonedTimeToUtc(
      input.schedule.year, input.schedule.month, input.schedule.day,
      input.schedule.hour, input.schedule.minute, input.schedule.timeZone,
    );
    if (utcMs === null)
      return { ok: false, code: "invalid_schedule", message: "Ungültiges Datum, Uhrzeit oder Zeitzone." };
    if (utcMs <= Date.now() + 60_000)
      return { ok: false, code: "invalid_schedule", message: "Der Versandzeitpunkt muss in der Zukunft liegen." };
    const deadline = parseAdDeadline(app.ad_extracted?.applicationDeadline ?? null);
    if (deadline !== null && utcMs > deadline)
      return { ok: false, code: "schedule_after_deadline", message: "Der geplante Versand liegt nach der Bewerbungsfrist." };
    scheduledAt = new Date(utcMs).toISOString();
    scheduleTz = input.schedule.timeZone;
  }

  const idempotencyKey = randomUUID();
  const payload: AutoBewerbSendPayload = {
    html: payloadHtml,
    text: payloadText,
    attachments: payloadAttachments,
    ...(candidateName ? { fromName: candidateName } : {}),
  };

  // ATOMIC SEND-SLOT CLAIM (duplicate-send prevention, server-side): only ONE
  // concurrent prepare for this company can flip the status out of
  // {draft, ready, failed}; a losing racer (double click, two tabs, replayed
  // request) sees zero rows and must NOT create a second attempt.
  const { data: claimedRows } = await admin
    .from("auto_bewerb_companies")
    .update({
      // The RESOLVED per-company delivery destination (verified data only) —
      // the global subject/account/attachment flags document the ONE shared
      // configuration that produced this attempt.
      recipient_email: recipient,
      email_account_id: accountId,
      idempotency_key: idempotencyKey,
      email_subject: subject,
      // Legacy column: cleared on every send preparation — per-company body
      // overrides no longer exist (single source of truth = global template).
      email_body: null,
      email_attach_cv: attachCv,
      email_attach_letter: attachLetter,
      status: scheduledAt ? "scheduled" : "sending",
      scheduled_at: scheduledAt,
      schedule_timezone: scheduleTz,
      last_failure_code: null,
    })
    .eq("id", app.id)
    .eq("user_id", userId)
    .in("status", ["draft", "ready", "failed"])
    .select("id");
  if (!claimedRows || claimedRows.length === 0) {
    return { ok: false, code: "send_in_progress", message: "Es läuft bereits ein Versand für diese Bewerbung." };
  }

  const { data: attempt, error: attemptError } = await admin
    .from("auto_bewerb_send_attempts")
    .insert({
      company_id: app.id,
      user_id: userId,
      idempotency_key: idempotencyKey,
      batch_id: input.batchId ?? null,
      recipient_email: recipient,
      subject,
      payload,
      status: "queued",
      scheduled_at: scheduledAt,
      ...(input.nextAttemptAt ? { next_attempt_at: input.nextAttemptAt } : {}),
    })
    .select("*")
    .single();
  if (attemptError || !attempt) {
    // Release the claim so the user can retry (no orphan "sending" state).
    await patchCompany(userId, app.id, {
      status: "ready", idempotency_key: null, scheduled_at: null, schedule_timezone: null,
    });
    return { ok: false, code: "storage_error", message: "Versand konnte nicht vorbereitet werden." };
  }

  if (!input.skipActivityLog) {
    void logAutoBewerbActivity(
      userId,
      scheduledAt ? "auto_bewerb_send_scheduled" : "auto_bewerb_send_requested",
      scheduledAt ? "Bewerbungszentrale: Versand geplant" : "Bewerbungszentrale: Versand gestartet",
      undefined,
      { companyId: app.id, recipient, company: app.company },
    );
  }

  // Dispatch ownership:
  //  - LEGACY (no batch): the immediate send dispatches inline (server action
  //    context — same trust boundary as every other send in this codebase).
  //  - BATCH: the attempt stays "queued" and the BATCH is the dispatch driver
  //    (its inline loop for immediate batches; the cron tick / page-load
  //    catch-up for scheduled ones). Dispatching here too would leave the
  //    batch's settle step with no due attempts (stuck "sending") and would
  //    interleave sends with the still-running per-company preparation.
  if (!scheduledAt && input.batchId == null) {
    const result = await dispatchAutoBewerbAttempt((attempt as unknown as AutoBewerbSendAttemptRow).id);
    return {
      ok: true,
      attemptId: (attempt as unknown as AutoBewerbSendAttemptRow).id,
      scheduledAt: null,
      dispatchStatus: result.duplicate ? "duplicate" : result.ok ? "sent" : "failed",
      failureCode: result.failureCode ?? null,
    };
  }
  return { ok: true, attemptId: (attempt as unknown as AutoBewerbSendAttemptRow).id, scheduledAt };
}

// ---------------------------------------------------------------------------
// Cancellation
// ---------------------------------------------------------------------------

export async function cancelAutoBewerbSend(
  userId: string,
  attemptId: string,
): Promise<AutoBewerbOpResult> {
  const admin = createAdminClient();
  const { data: attemptData } = await admin
    .from("auto_bewerb_send_attempts")
    .select("id, company_id, status")
    .eq("id", attemptId)
    .eq("user_id", userId)
    .maybeSingle();
  if (!attemptData) return fail("not_found", "Versand nicht gefunden.");
  const attempt = attemptData as { id: string; company_id: string; status: string };
  if (attempt.status !== "queued")
    return fail("not_cancellable", "Nur geplante (noch nicht laufende) Versände können abgebrochen werden.");
  const { error } = await admin
    .from("auto_bewerb_send_attempts")
    .update({ status: "cancelled" })
    .eq("id", attempt.id)
    .eq("user_id", userId);
  if (error) return fail("storage_error", "Abbrechen fehlgeschlagen.");
  await patchCompany(userId, attempt.company_id, {
    status: "ready",
    scheduled_at: null,
    schedule_timezone: null,
  });
  void logAutoBewerbActivity(userId, "auto_bewerb_send_cancelled", "Bewerbungszentrale: Versand abgebrochen");
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Dispatch (the only place an AUTO BEWERB email can leave the building)
// ---------------------------------------------------------------------------

export interface AutoBewerbDispatchResult {
  ok: boolean;
  duplicate: boolean;
  status: "sent" | "failed" | "queued" | "skipped";
  failureCode?: string | null;
}

const backoffMs = (attempt: number): number => 2 * 60_000 * 2 ** (attempt - 1); // 2m, 4m, 8m

/**
 * Dispatch ONE send attempt. The ONLY code path that can send an AUTO
 * BEWERB email.
 *
 * Claim semantics: exactly one dispatcher may execute a given attempt.
 *  - `claimed: false` (inline / page-load path): an atomic
 *    `update … where status = 'queued'` is the claim; a zero-row result
 *    means another dispatcher won (duplicate).
 *  - `claimed: true` (cron path): the RPC `claim_due_auto_bewerb_attempts`
 *    already flipped the row to 'sending' under FOR UPDATE SKIP LOCKED and
 *    returned it to this worker exclusively — skip the inline claim.
 *
 * attempt_count is incremented EXACTLY ONCE per executed claim (inside the
 * claim update or right after the RPC claim) — never by the RPC itself — so
 * both paths count identically and the retry budget (3) cannot be bypassed
 * or double-consumed.
 */
export async function dispatchAutoBewerbAttempt(
  attemptId: string,
  opts: { claimed?: boolean; /** How long to wait for a busy sender slot
   *  (Smart Sending) before re-queueing. Default = the shared 8s budget. */
  slotBudgetMs?: number } = {},
): Promise<AutoBewerbDispatchResult> {
  const admin = createAdminClient();

  const { data: attemptData } = await admin
    .from("auto_bewerb_send_attempts")
    .select("*")
    .eq("id", attemptId)
    .maybeSingle();
  if (!attemptData) return { ok: false, duplicate: false, status: "skipped" };
  const attempt = attemptData as unknown as AutoBewerbSendAttemptRow;
  if (attempt.status === "sent") return { ok: true, duplicate: true, status: "sent" };
  if (attempt.status === "cancelled" || attempt.status === "failed")
    return { ok: false, duplicate: false, status: "skipped" };

  // Re-check company state at EXECUTION time (a scheduled send may be hours
  // old; the user could have reconnected a different mailbox). Both failures
  // are TERMINAL (no auto-retry): they only resolve by a new, explicitly
  // confirmed send. (No approval re-check: companies are auto-approved —
  // see migration 20261223000000.)
  const { data: appData } = await admin
    .from("auto_bewerb_companies")
    .select("id, email_account_id, status")
    .eq("id", attempt.company_id)
    .maybeSingle();
  if (!appData)
    return terminalAttempt(admin, attempt, "company_missing", "Unternehmen nicht mehr vorhanden.");
  const app = appData as { id: string; email_account_id: string | null; status: string };
  if (!app.email_account_id)
    return terminalAttempt(admin, attempt, "no_email_account", "E-Mail-Konto wurde getrennt.");

  // Smart Sending — sender-level pacing (Postgres slot, 5s DB floor): two
  // messages from the SAME account are never sent closer than the configured
  // interval, no matter which campaign, batch, worker or session dispatches
  // them. The reservation happens BEFORE the claim: a busy slot is NOT a
  // send failure, so no retry budget is consumed — the attempt is simply
  // re-queued with a short backoff and retried (the slot stays the single
  // source of truth for pacing).
  if (app.email_account_id) {
    const slot = await reserveSenderSlot(admin, app.email_account_id, opts.slotBudgetMs ?? SENDER_SLOT_WAIT_BUDGET_MS);
    if (!slot.reserved) {
      if (opts.claimed) {
        // The claim RPC already flipped the row to 'sending' — put it back
        // (attempt_count is untouched: the RPC never increments it).
        await admin
          .from("auto_bewerb_send_attempts")
          .update({ status: "queued", next_attempt_at: new Date(Date.now() + slot.waitMs).toISOString() })
          .eq("id", attempt.id)
          .eq("status", "sending");
      }
      return { ok: false, duplicate: false, status: "queued", failureCode: "sender_slot_busy" };
    }
  }

  // The claim (atomic on the inline path; the increment happens here).
  let executedCount: number;
  if (opts.claimed) {
    executedCount = attempt.attempt_count + 1;
    await admin
      .from("auto_bewerb_send_attempts")
      .update({ attempt_count: executedCount })
      .eq("id", attempt.id);
  } else {
    const { data: claimedRows } = await admin
      .from("auto_bewerb_send_attempts")
      .update({ status: "sending", attempt_count: attempt.attempt_count + 1 })
      .eq("id", attempt.id)
      .eq("status", "queued")
      .select("id, attempt_count");
    if (!claimedRows || claimedRows.length === 0)
      return { ok: true, duplicate: true, status: "skipped" };
    executedCount = Number((claimedRows[0] as { attempt_count?: number }).attempt_count ?? attempt.attempt_count + 1);
  }

  try {
    const provider = await createEmailProvider(attempt.user_id, app.email_account_id, attempt.payload.attachments);
    const result = await provider.sendEmail({
      to: attempt.recipient_email,
      ...(attempt.payload.fromName ? { fromName: attempt.payload.fromName } : {}),
      subject: attempt.subject,
      html: attempt.payload.html,
      text: attempt.payload.text,
      attachments: [], // provider fetches the (ownership-checked) storage paths itself
    });
    const sentAt = new Date().toISOString();
    await admin
      .from("auto_bewerb_send_attempts")
      .update({ status: "sent", provider_message_id: result.providerMessageId, sent_at: sentAt, next_attempt_at: null })
      .eq("id", attempt.id);
    // Automatic removal: mark sent AND release the company's capacity token
    // (slot_no = 0). The ab_companies_release_slot trigger does the same as a
    // deterministic backstop; both are idempotent, so capacity is freed exactly
    // once. The ROW stays (status "sent") — only the active list + capacity
    // change; the historical record (name/recipient/position/result/timestamp/
    // account/batch) is fully preserved (no cascade delete).
    await admin
      .from("auto_bewerb_companies")
      .update({ status: "sent", slot_no: 0, company_key: "", sent_at: sentAt, provider_message_id: result.providerMessageId, last_failure_code: null })
      .eq("id", app.id);
    // Ephemeral rendered PDF cleanup: the email + its PDFs are now delivered
    // and archived in the user's Gmail/Outlook Sent folder. Removing ONLY the
    // temporary per-company rendered paths (`auto-bewerb/{cv,letter,merged}/...`)
    // keeps Supabase Storage near 0 MB growth without ever touching the user's
    // shared library documents (`{userId}/...`), photos, or signatures.
    const ephemeralPaths = extractEphemeralRenderedPaths(attempt.payload.attachments);
    if (ephemeralPaths.length > 0 && typeof admin.storage?.from === "function") {
      void admin.storage
        .from(ATTACHMENT_BUCKET)
        .remove(ephemeralPaths)
        .catch(() => undefined);
    }
    void logAutoBewerbActivity(attempt.user_id, "auto_bewerb_application_sent", "Bewerbungszentrale: Bewerbung versendet", undefined, {
      recipient: attempt.recipient_email,
      providerMessageId: result.providerMessageId,
    });
    return { ok: true, duplicate: false, status: "sent" };
  } catch (error) {
    const pf = (error as Partial<ProviderFailure>) ?? {};
    const code = pf.code ?? "dispatch_error";
    const message = (pf.message ?? "Versand fehlgeschlagen.").slice(0, 300);
    // `executedCount` = attempts actually made, INCLUDING this one.
    if (pf.uncertain || executedCount >= MAX_SEND_ATTEMPTS || !pf.temporary) {
      // uncertain = maybe already delivered → NEVER auto-retry.
      await admin
        .from("auto_bewerb_send_attempts")
        .update({
          status: "failed",
          failure_code: code,
          failure_message: message,
          next_attempt_at: null,
          attempt_count: executedCount,
        })
        .eq("id", attempt.id);
      await admin
        .from("auto_bewerb_companies")
        .update({ status: "failed", last_failure_code: code })
        .eq("id", app.id);
      void logAutoBewerbActivity(attempt.user_id, "auto_bewerb_send_failed", "Bewerbungszentrale: Versand fehlgeschlagen", message, { code });
      return { ok: false, duplicate: false, status: "failed", failureCode: code };
    }
    // Temporary provider hiccup → retry with backoff. The row goes back to
    // 'queued'; the next dispatch re-validates consent + account first, and
    // the idempotent claim guarantees at most one execution at a time.
    const next = new Date(Date.now() + backoffMs(Math.max(1, executedCount))).toISOString();
    await admin
      .from("auto_bewerb_send_attempts")
      .update({ status: "queued", next_attempt_at: next, failure_code: code, failure_message: message, attempt_count: executedCount })
      .eq("id", attempt.id);
    void logAutoBewerbActivity(attempt.user_id, "auto_bewerb_send_retry", "Bewerbungszentrale: Versand wird wiederholt", message, { code, next });
    return { ok: false, duplicate: false, status: "queued", failureCode: code };
  }
}

/** Terminal failure (no retry budget): pre-claim validation errors. */
async function terminalAttempt(
  admin: ReturnType<typeof createAdminClient>,
  attempt: AutoBewerbSendAttemptRow,
  code: string,
  message: string,
): Promise<AutoBewerbDispatchResult> {
  await admin
    .from("auto_bewerb_send_attempts")
    .update({ status: "failed", failure_code: code, failure_message: message, next_attempt_at: null })
    .eq("id", attempt.id);
  await admin
    .from("auto_bewerb_companies")
    .update({ status: "failed", last_failure_code: code })
    .eq("id", attempt.company_id);
  void logAutoBewerbActivity(attempt.user_id, "auto_bewerb_send_failed", "Bewerbungszentrale: Versand nicht möglich", message, { code });
  return { ok: false, duplicate: false, status: "failed", failureCode: code };
}

// ---------------------------------------------------------------------------
// Step 7 — batches: the persistent multi-batch sending queue
// ---------------------------------------------------------------------------
//
// A batch groups up to 10 companies into ONE sending unit (immediate or
// scheduled). Batches own the SCHEDULING + the inter-batch gate; the existing
// per-company attempts stay the SEND unit (same payloads, same atomic claims,
// same retry budget, same per-account slot pacing). Invariants:
//   * the snapshot is IMMUTABLE — resolved recipients, attachment references,
//     subject/account and flags survive until delivery (data retention:
//     scheduled data is never deleted before successful delivery);
//   * the 3:30 inter-batch gate is atomic in Postgres
//     (claim_startable_auto_bewerb_batches) and mirrored in TS for the
//     immediate-start + page-load catch-up paths (same conditional flip);
//   * cancellation is only possible BEFORE a batch starts.

/** A batch may start no earlier than this after the PREVIOUS batch of the
 *  SAME sending account STARTED (separate from the per-email slot). */
export const AUTO_BEWERB_INTER_BATCH_DELAY_MS = 3 * 60_000 + 30_000;
/** Maximum companies per batch — up to 100, always bounded by the GLOBAL
 *  100-company capacity (a batch can only contain already-reserved companies). */
export const AUTO_BEWERB_BATCH_COMPANY_LIMIT = AUTO_BEWERB_COMPANY_LIMIT;
/** Wall budget for the inline dispatch loop of an immediately started batch
 *  (kept concise so the UI unblocks quickly and streams live per-company
 *  progress every 2 s while the cron tick / live sync completes the rest —
 *  all pacing & window rules stay strictly server-enforced). */
const BATCH_INLINE_DISPATCH_BUDGET_MS = 8_000;

let batchesProbeCache: { at: number; available: boolean } | null = null;
const BATCHES_PROBE_NEGATIVE_TTL_MS = 60_000;

/** False = the batch-queue migration is not applied yet (UI hides the queue
 *  panel; the rest of the workflow is unaffected). */
export async function getAutoBewerbBatchesProbe(): Promise<{ available: boolean }> {
  if (batchesProbeCache) {
    if (batchesProbeCache.available || Date.now() - batchesProbeCache.at < BATCHES_PROBE_NEGATIVE_TTL_MS) {
      return { available: batchesProbeCache.available };
    }
  }
  let available = true;
  try {
    const { error } = await createAdminClient().from("auto_bewerb_batches").select("id").limit(1);
    if (error) {
      const msg = error.message ?? String(error);
      const expected = classifyProbeError({ message: msg }) === "missing" || /42P01|relation .* does not exist/i.test(msg);
      if (!expected) console.error(`[auto-bewerb] batches schema probe blocked: ${error}`);
      available = false;
    }
  } catch {
    available = false;
  }
  batchesProbeCache = { at: Date.now(), available };
  return { available };
}

export interface AutoBewerbBatchItemError {
  companyId: string;
  code: string;
  message: string;
}

export interface AutoBewerbBatchItemResult {
  companyId: string;
  ok: boolean;
  code?: string;
  message?: string;
  dispatchStatus?: "sent" | "failed" | "queued" | "duplicate" | "skipped" | null;
  failureCode?: string | null;
  scheduledAt?: string | null;
}

export interface AutoBewerbBatchResult {
  ok: boolean;
  code?: string;
  message?: string;
  batchId?: string;
  batchNo?: number;
  status?: AutoBewerbBatchStatus;
  scheduledAt?: string | null;
  items?: AutoBewerbBatchItemResult[];
  /** Companies EXCLUDED from this batch because they were not send-ready
   *  (with the exact per-company reason). Present even when the batch WAS
   *  created (partial exclusion — one company's gap never blocks the others).
   *  `errors` non-empty AND no `batchId` = nothing was created (NOTHING was
   *  send-ready). */
  errors?: AutoBewerbBatchItemError[];
  /** True = an IMMEDIATE batch was accepted but NOT started because the
   *  sending window (07:30–10:30 Europe/Berlin) is closed — it stays
   *  'waiting' and starts at the next eligible window (honest status). */
  windowDeferred?: boolean;
}

  /** Create a batch (immediate or scheduled) and prepare every ELIGIBLE
  *  company of the selection.
  *
  *  Partial-exclusion semantics: a company that is not send-ready
  *  (missing recipient/documents, already sent, send in progress, …) is
  *  EXCLUDED from the batch with its exact reason in `errors` — it never
  *  blocks the other selected companies. Only a selection where NOTHING is
  *  send-ready creates no batch (ok:false, all reasons in `errors`). After
  *  creation, one company's preparation failing (e.g. a PDF render error)
  *  also does NOT roll back the others — the batch keeps the sendable subset
  *  (honest per-company results; the failed company stays selectable for a
  *  new batch). No manual per-company approval exists (auto-approved since
  *  migration 20261223000000).
  */
export async function createAutoBewerbBatch(
  userId: string,
  input: {
    companyIds: string[];
    schedule: AutoBewerbScheduleInput | null;
    pacingMode?: BatchPacingMode;
    bundleMode?: AttachmentBundleMode;
  },
): Promise<AutoBewerbBatchResult> {
  if (!(await hasAutoBewerbSchema())) return { ok: false, code: "schema_pending", message: "Die Datenbank der Bewerbungszentrale wird vorbereitet." };
  if (!(await getAutoBewerbBatchesProbe()).available) return { ok: false, code: "schema_pending", message: "Die Batch-Warteschlange wird vorbereitet (Migration ausstehend)." };
  const ids = Array.from(new Set((input.companyIds ?? []).filter(Boolean)));
  if (ids.length < 1) return { ok: false, code: "empty_selection", message: "Bitte mindestens ein Unternehmen auswählen." };
  if (ids.length > AUTO_BEWERB_BATCH_COMPANY_LIMIT) return { ok: false, code: "batch_too_large", message: `Maximal ${AUTO_BEWERB_BATCH_COMPANY_LIMIT} Unternehmen pro Batch.` };
  const admin = createAdminClient();

  // 1) The ONE global e-mail configuration (Step 6) — a batch is only valid
  //    when it is complete (body + subject + an active owned account).
  const settings = await getAutoBewerbEmailSettings(userId);
  if (!settings) return { ok: false, code: "no_settings", message: "Bitte zuerst die gemeinsame E-Mail-Konfiguration (Schritt 6) speichern." };
  if (!settings.body.trim() || !settings.subject.trim()) return { ok: false, code: "incomplete_settings", message: "E-Mail-Betreff und -Text müssen vollständig sein (Schritt 6)." };
  let resolvedAccount: { id: string; email: string; is_active: boolean } | null = null;
  if (settings.accountId) {
    const { data: accountRow } = await admin
      .from("email_accounts")
      .select("id, email, is_active")
      .eq("id", settings.accountId)
      .eq("user_id", userId)
      .maybeSingle();
    if (accountRow && (accountRow as { is_active: boolean }).is_active) {
      resolvedAccount = accountRow as { id: string; email: string; is_active: boolean };
    }
  }
  if (!resolvedAccount) {
    const ownAccounts = await listUserEmailAccounts(userId);
    const fallbackId = resolveDefaultEmailAccountId(ownAccounts, "");
    const fallback = ownAccounts.find((a) => a.id === fallbackId && a.is_active && !a.requires_reconnect);
    if (fallback) {
      resolvedAccount = { id: fallback.id, email: fallback.email, is_active: true };
    }
  }
  if (!resolvedAccount) return { ok: false, code: "no_email_account", message: "Kein aktives E-Mail-Konto verbunden." };
  const resolvedAccountId = resolvedAccount.id;
  const accountEmail = String(resolvedAccount.email ?? "");

  // 2) Companies + documents (bulk, ownership-scoped):
  const { data: appRows } = await admin.from("auto_bewerb_companies").select("*").eq("user_id", userId).in("id", ids);
  const apps = revalidateCompanies((appRows ?? []) as unknown[]);
  const { data: docRows } = await admin
    .from("auto_bewerb_documents")
    .select("*")
    .eq("user_id", userId)
    .in("company_id", ids)
    .order("version", { ascending: false });
  const latestCv = new Map<string, AutoBewerbDocumentRow>();
  const latestLetter = new Map<string, AutoBewerbDocumentRow>();
  for (const d of (docRows ?? []) as unknown as AutoBewerbDocumentRow[]) {
    if (d.doc_type === "cv" && !latestCv.has(d.company_id)) latestCv.set(d.company_id, d);
    if (d.doc_type === "cover_letter" && !latestLetter.has(d.company_id)) latestLetter.set(d.company_id, d);
  }

  // 3) Schedule (validated once for the whole batch — explicit timezone, in the
  //    future, before each ad's deadline; unrestricted 24/7 for all users).
  let scheduledAt: string | null = null;
  if (input.schedule) {
    const utcMs = zonedTimeToUtc(
      input.schedule.year, input.schedule.month, input.schedule.day,
      input.schedule.hour, input.schedule.minute, input.schedule.timeZone,
    );
    if (utcMs === null) return { ok: false, code: "invalid_schedule", message: "Ungültiges Datum, Uhrzeit oder Zeitzone." };
    if (utcMs <= Date.now() + 60_000) return { ok: false, code: "invalid_schedule", message: "Der Versandzeitpunkt muss in der Zukunft liegen." };
    scheduledAt = new Date(utcMs).toISOString();
  }

  // 4) Per-company pre-validation (verified data only). Ineligible companies
  //    are EXCLUDED with their exact reason — one company's gap never blocks
  //    the others (partial-exclusion semantics).
  const errors: AutoBewerbBatchItemError[] = [];
  const ready: Array<{
    app: AutoBewerbCompanyRow;
    dest: string;
    cvName: string | null;
    letterName: string | null;
    cvDoc: AutoBewerbDocumentRow | null;
    letterDoc: AutoBewerbDocumentRow | null;
  }> = [];
  for (const id of ids) {
    const fail = (code: string, message: string) => {
      errors.push({ companyId: id, code, message });
    };
    const app = apps.find((a) => a.id === id);
    if (!app) { fail("not_found", "Unternehmen nicht gefunden."); continue; }
    if (app.status === "sent") { fail("already_sent", "Diese Bewerbung wurde bereits versendet."); continue; }
    if (app.status === "sending" || app.status === "scheduled") { fail("send_in_progress", "Es läuft bereits ein Versand für diese Bewerbung."); continue; }
    const dest = resolveAutoBewerbRecipient("", app.recipient_email, app.ad_extracted);
    if (!isValidEmail(dest)) { fail("invalid_recipient", "Keine verifizierte Empfänger-Adresse für dieses Unternehmen gefunden."); continue; }
    const cvDoc = latestCv.get(id) ?? null;
    const letterDoc = latestLetter.get(id) ?? null;
    let cvName: string | null = null;
    let letterName: string | null = null;
    if (settings.attachCv) {
      const cv = cvDoc ? sanitizeCvDocument(cvDoc.content) : null;
      cvName = cv ? cvPdfFilename(cv.personal.fullName) : null;
      if (!cvName) { fail("missing_cv", "Für dieses Unternehmen fehlt das maßgeschneiderte CV (Schritt 4)."); continue; }
    }
    if (settings.attachLetter) {
      const lp = letterDoc ? autoBewerbLetterSchema.safeParse(letterDoc.content) : null;
      if (!lp?.success || !lp.data.text.trim()) { fail("missing_letter", "Für dieses Unternehmen fehlt das individualisierte Anschreiben (Schritt 5)."); continue; }
      letterName = letterPdfFilename(app.ad_extracted?.company || app.company);
    }
    if (scheduledAt) {
      const deadline = parseAdDeadline(app.ad_extracted?.applicationDeadline ?? null);
      if (deadline !== null && Date.parse(scheduledAt) > deadline) { fail("schedule_after_deadline", "Der geplante Versand liegt nach der Bewerbungsfrist."); continue; }
    }
    ready.push({ app, dest, cvName, letterName, cvDoc, letterDoc });
  }
  // NOTHING send-ready → no batch (every selected company reported with its
  // exact gap). Anything send-ready proceeds as its own subset.
  if (ready.length === 0) return { ok: false, code: "batch_not_ready", message: "Kein Unternehmen der Auswahl war versandbereit.", errors };

  // Anti-spam Domain Interleaving: separate recipients sharing the same email
  // domain (e.g. multiple branches @rewe.de / @edeka.de) so the queue never
  // bursts back-to-back into the same corporate mail gateway.
  const orderedReady = interleaveByRecipientDomain(ready, (r) => r.dest);

  // 5) The shared document library (attachment references for the snapshot +
  //    reused across every company in the batch via batchPrepCache):
  const effectiveBundleMode: AttachmentBundleMode = normalizeAttachmentBundleMode(input.bundleMode);
  const { data: libraryAtts } = await admin
    .from("auto_bewerb_attachments")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: true });
  const allLibraryRows = (libraryAtts ?? []) as unknown as AutoBewerbAttachmentRow[];
  const activeLibraryAtts = filterAttachmentsForBundleMode(
    allLibraryRows,
    effectiveBundleMode,
  );
  const sharedDocs = activeLibraryAtts.map((a) => String(a.display_name));

  // 6) The immutable snapshot + the batch row (batch_no = per-user sequence):
  const { data: noRows } = await admin.from("auto_bewerb_batches").select("batch_no").eq("user_id", userId).order("batch_no", { ascending: false }).limit(1);
  const batchNo = (((noRows ?? []) as Array<{ batch_no: number }>)[0]?.batch_no ?? 0) + 1;
  let snapshot: AutoBewerbBatchSnapshot = {
    items: orderedReady.map(({ app, dest, cvName, letterName }) => ({
      companyId: app.id,
      company: app.company,
      position: String(app.ad_extracted?.jobTitle || app.ad_extracted?.occupation || "").trim(),
      recipientEmail: dest,
      cvPdfName: cvName,
      letterPdfName: letterName,
      sharedDocs,
    })),
    subject: settings.subject.trim(),
    accountId: resolvedAccountId,
    accountEmail,
    attachCv: settings.attachCv,
    attachLetter: settings.attachLetter,
    sharedDocs,
    bundleMode: effectiveBundleMode,
  };
  const { data: batchRow, error: batchError } = await admin
    .from("auto_bewerb_batches")
    .insert({
      user_id: userId,
      batch_no: batchNo,
      snapshot,
      account_id: resolvedAccountId,
      status: scheduledAt ? "scheduled" : "waiting",
      scheduled_at: scheduledAt,
    })
    .select("*")
    .single();
  if (batchError || !batchRow) return { ok: false, code: "storage_error", message: "Der Batch konnte nicht gespeichert werden." };
  let batch = batchRow as unknown as AutoBewerbBatchRow;

  // Anti-spam Human Random Pacing (Safe Drip):
  // Index 0 always sends immediately (offset = 0); subsequent attempts are
  // staggered with human-like randomized delays via `next_attempt_at`.
  const effectivePacingMode: BatchPacingMode = input.pacingMode ?? "standard";
  const pacingOffsetsMs = computeBatchPacingOffsetsMs(
    orderedReady.length,
    effectivePacingMode,
    batch.id,
  );
  const pacingBaseMs = scheduledAt ? Date.parse(scheduledAt) : Date.now();
  const enableAntiFingerprint = orderedReady.length >= 2;

  // 7) Per-company preparation (renders the PDFs, claims the companies,
  //    creates the attempts with the batch reference). Bounded parallelism
  //    (8 workers) + preloaded company/CV/letter rows eliminates 300 redundant
  //    DB reads and speeds up 100-company batch preparation 4–5x while keeping
  //    result order deterministic and every sending rule untouched.
  const PREPARE_CONCURRENCY = 8;
  const batchPrepCache = createAutoBewerbBatchPrepCache({
    settings,
    libraryRows: allLibraryRows,
    verifiedAccountId: resolvedAccountId,
  });
  const prepared: Array<AutoBewerbBatchItemResult> = new Array(orderedReady.length);
  let nextIdx = 0;
  const workerCount = Math.min(PREPARE_CONCURRENCY, orderedReady.length);
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      for (;;) {
        const idx = nextIdx++;
        if (idx >= orderedReady.length) break;
        const r = orderedReady[idx];
        const offsetMs = pacingOffsetsMs[idx] ?? 0;
        const nextAttemptAt =
          offsetMs > 0 ? new Date(pacingBaseMs + offsetMs).toISOString() : null;
        const res = await prepareAutoBewerbSend(userId, {
          companyId: r.app.id,
          schedule: input.schedule,
          batchId: batch.id,
          nextAttemptAt,
          enableAntiFingerprint,
          bundleMode: effectiveBundleMode,
          batchPrepCache,
          preloadedApp: r.app,
          preloadedCvDoc: r.cvDoc,
          preloadedLetterDoc: r.letterDoc,
          skipActivityLog: true,
        });
        prepared[idx] = {
          companyId: r.app.id,
          ok: res.ok,
          code: res.code,
          message: res.message,
          dispatchStatus: res.dispatchStatus ?? null,
          failureCode: res.failureCode ?? null,
          scheduledAt: res.scheduledAt ?? null,
        };
      }
    }),
  );
  const items: AutoBewerbBatchItemResult[] = prepared;
  const failedIds = new Set(items.filter((i) => !i.ok).map((i) => i.companyId));
  const snapshotDirty = failedIds.size > 0;
  if (snapshotDirty) {
    snapshot = { ...snapshot, items: snapshot.items.filter((i) => !failedIds.has(i.companyId)) };
  }
  const okItems = items.filter((i) => i.ok);
  if (okItems.length === 0) {
    // Nothing was sendable → cancel the empty batch (clean state; every
    // failed prepare released its company claim already).
    await admin.from("auto_bewerb_batches").update({ status: "cancelled", completed_at: new Date().toISOString() }).eq("id", batch.id).eq("status", "waiting");
    return {
      ok: false, code: "batch_not_ready", message: "Kein Unternehmen des Batches war versandbereit.",
      batchId: batch.id, batchNo, status: "cancelled",
      errors: items.map((i) => ({ companyId: i.companyId, code: i.code ?? "prepare_failed", message: i.message ?? "" })),
    };
  }
  if (snapshotDirty) await admin.from("auto_bewerb_batches").update({ snapshot }).eq("id", batch.id);

  // 8) Immediate batches: start NOW (24/7, unrestricted) + dispatch within a
  //    bounded budget; the remainder completes via background server drain /
  //    cron tick (durable, browser-independent). Scheduled batches start at
  //    their exact user-selected time.
  if (!scheduledAt) {
    await startAutoBewerbBatchesForUser(userId, 5);
    const { data: afterStart } = await admin.from("auto_bewerb_batches").select("status, started_at").eq("id", batch.id).maybeSingle();
    const st = afterStart as { status?: AutoBewerbBatchStatus; started_at?: string | null } | null;
    batch = { ...batch, status: st?.status ?? batch.status, started_at: st?.started_at ?? null };
    if (batch.status === "sending") {
      const deadline = Date.now() + BATCH_INLINE_DISPATCH_BUDGET_MS;
      for (;;) {
        const due = await dueBatchAttempts(admin, batch.id);
        if (due.length === 0) break;
        for (const a of due) {
          const dispatch = await dispatchAutoBewerbAttempt(a.id, { slotBudgetMs: SENDER_SLOT_WAIT_BUDGET_MS });
          const it = items.find((i) => i.companyId === a.company_id);
          if (it && dispatch.status !== "skipped") it.dispatchStatus = dispatch.status === "sent" ? "sent" : "queued";
          if (Date.now() > deadline) break;
        }
        await settleAutoBewerbBatch(admin, batch.id);
        if (Date.now() > deadline) break;
      }
    }
  }

  // Final state (settle may have flipped a fully-dispatched batch terminal):
  const { data: finalRow } = await admin.from("auto_bewerb_batches").select("status").eq("id", batch.id).maybeSingle();
  batch = { ...batch, status: ((finalRow as { status?: AutoBewerbBatchStatus } | null)?.status ?? batch.status) };

  void logAutoBewerbActivity(
    userId,
    scheduledAt ? "auto_bewerb_batch_scheduled" : "auto_bewerb_batch_started",
    scheduledAt
      ? `Bewerbungszentrale: Batch ${batchNo} geplant`
      : `Bewerbungszentrale: Batch ${batchNo} gestartet`,
    undefined,
    { batchId: batch.id, companies: okItems.length, accountEmail },
  );
  return {
    ok: true,
    batchId: batch.id,
    batchNo,
    status: batch.status,
    scheduledAt,
    items,
    // Partial exclusion: the companies dropped at pre-validation (with their
    // exact reason) travel WITH the success result — the UI shows them
    // alongside the per-company send results.
    errors: errors.length > 0 ? errors : undefined,
  };
}

/** The shared 3:30 inter-batch gate + conditional flip (the TS mirror of
 *  the claim_startable RPC's per-batch loop). Overlapping writers are safe:
 *  the flip is conditional (status must still be scheduled/waiting), so
 *  exactly one wins. */
async function flipDueBatches(
  admin: ReturnType<typeof createAdminClient>,
  candidates: AutoBewerbBatchRow[],
  nowIso: string,
): Promise<AutoBewerbBatchRow[]> {
  const started: AutoBewerbBatchRow[] = [];
  for (const b of candidates) {
    // The 3:30 inter-batch gate for the SAME sending account:
    const { data: sameAccount } = await admin.from("auto_bewerb_batches").select("id, started_at").eq("account_id", b.account_id);
    const lastStart = ((sameAccount ?? []) as Array<{ id: string; started_at: string | null }>)
      .filter((x) => x.id !== b.id && x.started_at)
      .map((x) => Date.parse(x.started_at as string))
      .sort((x, y) => x - y)
      .at(-1);
    if (lastStart !== undefined && lastStart + AUTO_BEWERB_INTER_BATCH_DELAY_MS > Date.now()) {
      if (b.status === "scheduled")
        await admin.from("auto_bewerb_batches").update({ status: "waiting", updated_at: nowIso }).eq("id", b.id).eq("status", "scheduled");
      continue;
    }
    const { data: flipped } = await admin
      .from("auto_bewerb_batches")
      .update({ status: "sending", started_at: nowIso, updated_at: nowIso })
      .eq("id", b.id)
      .in("status", ["scheduled", "waiting"])
      .select("id");
    if (flipped && flipped.length > 0) {
      // Anti-burst re-anchoring: if a scheduled batch wakes up on a cron tick
      // several minutes after `scheduled_at`, its pre-computed `next_attempt_at`
      // timestamps would all be in the past and could burst. Re-anchor them to
      // `now + safe_drip_offsets` so #1 sends right away and #2..N keep smooth
      // 15-28 s anti-spam spacing.
      const nowMs = Date.parse(nowIso);
      const schedMs = b.scheduled_at ? Date.parse(b.scheduled_at) : Number.NaN;
      if (Number.isFinite(schedMs) && nowMs - schedMs > 15_000) {
        const { data: queuedAtts } = await admin
          .from("auto_bewerb_send_attempts")
          .select("id")
          .eq("batch_id", b.id)
          .eq("status", "queued")
          .order("created_at", { ascending: true });
        const queuedList = (queuedAtts ?? []) as Array<{ id: string }>;
        if (queuedList.length >= 2) {
          const offsets = computeBatchPacingOffsetsMs(queuedList.length, "safe_drip", b.id);
          await Promise.all(
            queuedList.map((att, idx) => {
              const offsetMs = offsets[idx] ?? 0;
              return admin
                .from("auto_bewerb_send_attempts")
                .update({
                  next_attempt_at: offsetMs > 0 ? new Date(nowMs + offsetMs).toISOString() : null,
                })
                .eq("id", att.id)
                .eq("status", "queued");
            }),
          );
        }
      }
      started.push({ ...b, status: "sending", started_at: nowIso });
    }
  }
  return started;
}

/** Start due batches for a user at any time of day (24/7, unrestricted).
 *  Respects the 3:30 per-account inter-batch gate + atomic conditional flip. */
export async function startAutoBewerbBatchesForUser(userId: string, limit = 5): Promise<AutoBewerbBatchRow[]> {
  const admin = createAdminClient();
  const nowIso = new Date().toISOString();
  const { data: dueRows } = await admin
    .from("auto_bewerb_batches")
    .select("*")
    .eq("user_id", userId)
    .in("status", ["scheduled", "waiting"])
    .limit(20);
  const due = ((dueRows ?? []) as unknown as AutoBewerbBatchRow[])
    .filter((b) => b.scheduled_at === null || b.scheduled_at <= nowIso)
    .sort((a, b) => String(a.scheduled_at ?? a.created_at).localeCompare(String(b.scheduled_at ?? b.created_at)));
  return flipDueBatches(admin, due.slice(0, limit), nowIso);
}

/** Cron / background starter: starts ALL due batches for ANY user at any time
 *  of day (24/7, unrestricted), honoring the 3:30 per-account inter-batch gate
 *  and atomic conditional flip. */
export async function startAllDueAutoBewerbBatches(limit = 5): Promise<AutoBewerbBatchRow[]> {
  const admin = createAdminClient();
  const nowIso = new Date().toISOString();
  const { data: dueRows } = await admin
    .from("auto_bewerb_batches")
    .select("*")
    .in("status", ["scheduled", "waiting"])
    .limit(50);
  const due = ((dueRows ?? []) as unknown as AutoBewerbBatchRow[])
    .filter((b) => b.scheduled_at === null || b.scheduled_at <= nowIso)
    .sort((a, b) => String(a.scheduled_at ?? a.created_at).localeCompare(String(b.scheduled_at ?? b.created_at)));
  return flipDueBatches(admin, due.slice(0, limit), nowIso);
}

/** Legacy export retained for compatibility — delegates to unrestricted starter. */
export async function startAdminBatchesOutsideWindow(limit = 5): Promise<AutoBewerbBatchRow[]> {
  return startAllDueAutoBewerbBatches(limit);
}

/** The queued + due attempts of one batch (the dispatch loop's work list). */
async function dueBatchAttempts(admin: ReturnType<typeof createAdminClient>, batchId: string) {
  const nowIso = new Date().toISOString();
  const { data: rows } = await admin
    .from("auto_bewerb_send_attempts")
    .select("id, company_id, scheduled_at, next_attempt_at")
    .eq("batch_id", batchId)
    .eq("status", "queued")
    .order("created_at", { ascending: true })
    .limit(20);
  return ((rows ?? []) as Array<{ id: string; company_id: string; scheduled_at: string | null; next_attempt_at: string | null }>).filter(
    (r) => (r.scheduled_at === null || r.scheduled_at <= nowIso) && (r.next_attempt_at === null || r.next_attempt_at <= nowIso),
  );
}

/** Settle a 'sending' batch whose attempts are all terminal:
 *  all sent → completed; some sent → partially_failed; none → failed.
 *  Returns the new status (null = not terminal yet / not 'sending'). */
export async function settleAutoBewerbBatch(
  admin: ReturnType<typeof createAdminClient>,
  batchId: string,
): Promise<AutoBewerbBatchStatus | null> {
  const { data: row } = await admin.from("auto_bewerb_batches").select("status").eq("id", batchId).maybeSingle();
  const status = (row as { status?: AutoBewerbBatchStatus } | null)?.status;
  if (status !== "sending") return null;
  const { data: atts } = await admin.from("auto_bewerb_send_attempts").select("status").eq("batch_id", batchId);
  const statuses = ((atts ?? []) as Array<{ status: string }>).map((a) => a.status);
  if (statuses.length === 0 || statuses.some((s) => s === "queued" || s === "sending")) return null;
  const sent = statuses.filter((s) => s === "sent").length;
  const next: AutoBewerbBatchStatus = sent === statuses.length ? "completed" : sent > 0 ? "partially_failed" : "failed";
  await admin
    .from("auto_bewerb_batches")
    .update({ status: next, completed_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq("id", batchId)
    .eq("status", "sending");
  return next;
}

/** Cancel a batch that has NOT started (scheduled / waiting). Releases only
 *  the queue reservations (the queued attempts) + the companies' send slots;
 *  applications, documents and the batch record itself are preserved. */
export async function cancelAutoBewerbBatch(userId: string, batchId: string): Promise<{ ok: boolean; code?: string; message?: string }> {
  const admin = createAdminClient();
  const { data: row } = await admin.from("auto_bewerb_batches").select("*").eq("id", batchId).eq("user_id", userId).maybeSingle();
  if (!row) return { ok: false, code: "not_found", message: "Batch nicht gefunden." };
  const batch = row as unknown as AutoBewerbBatchRow;
  if (batch.status !== "scheduled" && batch.status !== "waiting")
    return { ok: false, code: "batch_not_cancellable", message: "Dieser Batch kann nicht mehr storniert werden." };
  // Atomic: a batch that started in the meantime is never cancelled.
  const { data: flipped } = await admin
    .from("auto_bewerb_batches")
    .update({ status: "cancelled", completed_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq("id", batchId)
    .in("status", ["scheduled", "waiting"])
    .select("id");
  if (!flipped || flipped.length === 0)
    return { ok: false, code: "batch_not_cancellable", message: "Dieser Batch kann nicht mehr storniert werden." };
  const { data: atts } = await admin.from("auto_bewerb_send_attempts").select("id, company_id").eq("batch_id", batchId).eq("status", "queued");
  for (const a of (atts ?? []) as Array<{ id: string; company_id: string }>) {
    await admin.from("auto_bewerb_send_attempts").update({ status: "cancelled" }).eq("id", a.id).eq("status", "queued");
    // The company's send slot goes back to 'ready' (no dispatch can be in
    // flight: an unstarted batch's attempts are unclaimable by design).
    await admin
      .from("auto_bewerb_companies")
      .update({ status: "ready", scheduled_at: null, schedule_timezone: null, idempotency_key: null })
      .eq("id", a.company_id)
      .eq("user_id", userId)
      .in("status", ["scheduled", "sending"]);
  }
  void logAutoBewerbActivity(userId, "auto_bewerb_batch_cancelled", `Bewerbungszentrale: Batch ${batch.batch_no} storniert`, undefined, { batchId });
  return { ok: true };
}

/** The user's batches, newest first (with live outcome counts). */
export async function getAutoBewerbBatches(userId: string): Promise<AutoBewerbBatchView[]> {
  const admin = createAdminClient();
  const { data: rows, error } = await admin
    .from("auto_bewerb_batches")
    .select("*")
    .eq("user_id", userId)
    .order("batch_no", { ascending: false })
    .limit(10);
  if (error || !rows || rows.length === 0) return [];
  const batches = rows as unknown as AutoBewerbBatchRow[];
  const { data: attRows } = await admin
    .from("auto_bewerb_send_attempts")
    .select("batch_id, status")
    .in("batch_id", batches.map((b) => b.id));
  const byBatch = new Map<string, { sent: number; failed: number; pending: number }>();
  for (const a of (attRows ?? []) as Array<{ batch_id: string | null; status: string }>) {
    if (!a.batch_id) continue;
    const m = byBatch.get(a.batch_id) ?? { sent: 0, failed: 0, pending: 0 };
    if (a.status === "sent") m.sent += 1;
    else if (a.status === "failed" || a.status === "cancelled") m.failed += 1;
    else m.pending += 1;
    byBatch.set(a.batch_id, m);
  }
  return batches.map((b) => ({
    ...b,
    sentCount: byBatch.get(b.id)?.sent ?? 0,
    failedCount: byBatch.get(b.id)?.failed ?? 0,
    pendingCount: byBatch.get(b.id)?.pending ?? 0,
  }));
}

/** Step 7 statistics — always computed from persisted queue data (never
 *  client state, never demo numbers). The pipeline states (scheduled /
 *  processing / failed-retryable) are counted from the RESERVED companies the
 *  user sees in the active list; the delivery counts (sentToday / totalToday)
 *  are counted from the attempts (the durable send record). */
export async function getAutoBewerbSendStats(userId: string): Promise<AutoBewerbSendStats> {
  const zero: AutoBewerbSendStats = { sentToday: 0, scheduled: 0, processing: 0, totalToday: 0, failed: 0 };
  try {
    const admin = createAdminClient();
    const todayStart = new Date();
    todayStart.setUTCHours(0, 0, 0, 0);
    const todayIso = todayStart.toISOString();

    // Count today's attempts directly in SQL (no .limit(500) cap that would
    // silently freeze sentToday at 0 once a user exceeds 500 lifetime sends).
    const [sentRes, totalRes, compsRes] = await Promise.all([
      admin
        .from("auto_bewerb_send_attempts")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId)
        .eq("status", "sent")
        .gte("sent_at", todayIso),
      admin
        .from("auto_bewerb_send_attempts")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId)
        .gte("created_at", todayIso),
      // Reserved companies → honest pipeline counts (sent/cancelled excluded by
      // the status filter, exactly matching the global capacity model).
      admin
        .from("auto_bewerb_companies")
        .select("status")
        .eq("user_id", userId)
        .in("status", [...AUTO_BEWERB_RESERVED_STATUSES]),
    ]);

    const sentToday =
      typeof sentRes.count === "number"
        ? sentRes.count
        : ((sentRes.data as unknown[] | null)?.length ?? 0);
    const totalToday =
      typeof totalRes.count === "number"
        ? totalRes.count
        : ((totalRes.data as unknown[] | null)?.length ?? 0);
    let scheduled = 0;
    let processing = 0;
    let failed = 0;
    for (const c of (compsRes.data ?? []) as Array<{ status: string }>) {
      if (c.status === "scheduled") scheduled += 1;
      else if (c.status === "sending") processing += 1;
      else if (c.status === "failed") failed += 1;
    }
    return { sentToday, scheduled, processing, totalToday, failed };
  } catch {
    return zero;
  }
}

/** The GLOBAL 100-company capacity as PERSISTED server-side counters.
 *
 *  ONE consistent definition of "reserved" — the exact rule the server
 *  enforces in createAutoBewerbCompany(): persisted rows of THIS user in a
 *  RESERVED status (draft/ready/scheduled/sending/failed). The ROW COUNT is
 *  canonical; the `ab_user_capacity` RPC is a cross-check and the fallback
 *  for a transiently failing row query (pre-migration databases have no
 *  RPC at all).
 *
 *  A read that cannot be completed is reported as such (`ok: false`) — a
 *  failed read is NEVER presented as "0 reserved". (The old code swallowed
 *  both the RPC error and the fallback query error and returned
 *  `{reserved: 0}` on a broken read — the UI then showed "0 / 100 · 100
 *  places available" while the next add was refused with the real count.)
 */
export type AutoBewerbCapacityResult =
  | { ok: true; capacity: AutoBewerbCapacity; source: "query" | "rpc" }
  | { ok: false; code: "capacity_unavailable"; failed: ("rpc" | "query")[] };

/** Safe server-side capacity diagnostics: NUMBERS, a per-status
 *  distribution and error classes only — never ad text, company names,
 *  e-mail addresses or document content. */
/** The deployed build/commit identifier (Vercel sets VERCEL_GIT_COMMIT_SHA
 *  on production) — lets the logs answer "which build produced this?". */
const AUTO_BEWERB_DEPLOY_ID: string =
  process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.VERCEL_GIT_COMMIT_MESSAGE ?? "local-dev";

export function logCapacityDiagnostic(
  userId: string,
  kind:
    | "rpc_error"
    | "query_error"
    | "rpc_query_disagreement"
    | "capacity_unavailable"
    | "companies_list_unavailable"
    | "capacity_list_mismatch"
    | "workflow_full"
    | "slot_conflict",
  fields: Record<string, number | string | boolean>,
): void {
  const extra = Object.entries(fields)
    .map(([k, v]) => `${k}=${v}`)
    .join(" ");
  // Redacted user id (first segment only) — enough to correlate the logs,
  // not enough to identify the person; the deployed build is always named.
  console.error(
    `[auto-bewerb][capacity] ${kind} user=${userId.slice(0, 8)}… build=${AUTO_BEWERB_DEPLOY_ID} ${extra}`.trimEnd(),
  );
}

/** PostgREST error detail for logs: error code + first message words,
 *  length-capped (relation names are fine — they are schema identifiers,
 *  not user content). */
function rpcErrorDetail(error: { message?: string } | null | undefined): string {
  return (error?.message ?? "unknown").replace(/\s+/g, " ").slice(0, 160);
}

export async function getAutoBewerbCapacity(userId: string): Promise<AutoBewerbCapacityResult> {
  try {
    const admin = createAdminClient();
    // Both persisted sources, read in parallel; each failure is detected and
    // logged on its OWN so "RPC missing" vs "RPC error" vs "row query error"
    // are distinguishable in the server logs.
    const [rpcRes, queryRes] = await Promise.all([
      (async () => {
        try {
          const { data, error } = await admin.rpc("ab_user_capacity", { p_user: userId });
          const row = (Array.isArray(data) ? data[0] : data) as
            | { reserved?: unknown; capacity?: unknown }
            | null
            | undefined;
          const reserved = typeof row?.reserved === "number" ? (row.reserved as number) : NaN;
          if (!Number.isFinite(reserved)) {
            if (error) logCapacityDiagnostic(userId, "rpc_error", { detail: rpcErrorDetail(error) });
            return { reserved: NaN };
          }
          return { reserved, capacity: typeof row?.capacity === "number" ? (row.capacity as number) : NaN };
        } catch (e) {
          logCapacityDiagnostic(userId, "rpc_error", { detail: rpcErrorDetail(e instanceof Error ? { message: e.message } : null) });
          return { reserved: NaN };
        }
      })(),
      (async () => {
        try {
          const { data, error } = await admin
            .from("auto_bewerb_companies")
            .select("slot_no")
            .eq("user_id", userId)
            .in("status", [...AUTO_BEWERB_RESERVED_STATUSES]);
          if (error) {
            logCapacityDiagnostic(userId, "query_error", { detail: rpcErrorDetail(error) });
            return { reserved: NaN };
          }
          return { reserved: (data ?? []).length };
        } catch (e) {
          logCapacityDiagnostic(userId, "query_error", { detail: rpcErrorDetail(e instanceof Error ? { message: e.message } : null) });
          return { reserved: NaN };
        }
      })(),
    ]);
    // The persisted ROW COUNT is the canonical definition (it is exactly
    // what the create path enforces). The RPC is cross-checked — a
    // disagreement is logged and the rows are served, never the other way
    // around (an old/drifted RPC must not silently misreport capacity).
    if (Number.isFinite(queryRes.reserved)) {
      if (Number.isFinite(rpcRes.reserved) && rpcRes.reserved !== queryRes.reserved) {
        logCapacityDiagnostic(userId, "rpc_query_disagreement", {
          rpc: rpcRes.reserved,
          rpcCapacity: typeof rpcRes.capacity === "number" && Number.isFinite(rpcRes.capacity) ? rpcRes.capacity : -1,
          rows: queryRes.reserved,
          limit: AUTO_BEWERB_COMPANY_LIMIT,
        });
      }
      const reserved = queryRes.reserved;
      return {
        ok: true,
        source: "query",
        capacity: { reserved, capacity: AUTO_BEWERB_COMPANY_LIMIT, available: Math.max(0, AUTO_BEWERB_COMPANY_LIMIT - reserved) },
      };
    }
    // Row query failed — the RPC is the honest fallback (still persisted
    // server data, never client state):
    if (Number.isFinite(rpcRes.reserved)) {
      const reserved = rpcRes.reserved;
      return {
        ok: true,
        source: "rpc",
        capacity: { reserved, capacity: AUTO_BEWERB_COMPANY_LIMIT, available: Math.max(0, AUTO_BEWERB_COMPANY_LIMIT - reserved) },
      };
    }
    logCapacityDiagnostic(userId, "capacity_unavailable", { failed: "rpc+query" });
    return { ok: false, code: "capacity_unavailable", failed: ["rpc", "query"] };
  } catch (e) {
    logCapacityDiagnostic(userId, "capacity_unavailable", {
      failed: "rpc+query",
      detail: rpcErrorDetail(e instanceof Error ? { message: e.message } : null),
    });
    return { ok: false, code: "capacity_unavailable", failed: ["rpc", "query"] };
  }
}

/** Retention window for Step 7 "Send Results" (نتائج الإرسال): sent/cancelled
 *  records stay visible in the send-results table for 3 hours, then auto-clear
 *  to keep live polls, RSC payloads, and Postgres storage ultra-light. Every
 *  delivered email remains permanently in the user's Gmail/Outlook Sent folder. */
export const AUTO_BEWERB_SEND_HISTORY_TTL_MS = 3 * 60 * 60 * 1000;

/** The recent SENDING HISTORY (last 3 hours): sent + cancelled companies, newest
 *  first. Automatic removal hides these from the ACTIVE list; records older than
 *  3 hours automatically leave the send-results panel (zero follow-up queries
 *  and zero wire bytes once expired). */
export async function getAutoBewerbSendHistory(
  userId: string,
  nowMs: number = Date.now(),
): Promise<AutoBewerbSendHistoryItem[]> {
  try {
    const admin = createAdminClient();
    const cutoffMs = nowMs - AUTO_BEWERB_SEND_HISTORY_TTL_MS;
    const cutoffIso = new Date(cutoffMs).toISOString();
    const { data: rows } = await admin
      .from("auto_bewerb_companies")
      .select("id, company, status, recipient_email, ad_extracted, email_account_id, sent_at, updated_at")
      .eq("user_id", userId)
      .in("status", ["sent", "cancelled"])
      .gte("updated_at", cutoffIso)
      .order("updated_at", { ascending: false })
      .limit(50);
    const rawCompanies = (rows ?? []) as unknown as Array<
      Pick<
        AutoBewerbCompanyRow,
        "id" | "company" | "status" | "recipient_email" | "ad_extracted" | "email_account_id" | "sent_at" | "updated_at"
      >
    >;
    const companies = rawCompanies.filter((c) => {
      const ts = c.sent_at || c.updated_at;
      if (!ts) return false;
      const parsed = Date.parse(ts);
      return Number.isFinite(parsed) && parsed >= cutoffMs;
    });
    if (companies.length === 0) return [];
    const ids = companies.map((c) => c.id);
    const accountIds = [...new Set(companies.map((c) => c.email_account_id).filter((x): x is string => Boolean(x)))];
    const [attRes, acctRes] = await Promise.all([
      admin
        .from("auto_bewerb_send_attempts")
        .select("company_id, batch_id")
        .in("company_id", ids)
        .order("created_at", { ascending: false }),
      accountIds.length > 0
        ? admin.from("email_accounts").select("id, email").in("id", accountIds)
        : Promise.resolve({ data: null }),
    ]);
    const batchIdByCompany = new Map<string, string | null>();
    for (const a of (attRes.data ?? []) as Array<{ company_id: string; batch_id: string | null }>) {
      if (a.company_id && !batchIdByCompany.has(a.company_id)) batchIdByCompany.set(a.company_id, a.batch_id ?? null);
    }
    const accountEmail = new Map<string, string>();
    for (const r of (acctRes.data ?? []) as Array<{ id: string; email: string }>) {
      accountEmail.set(r.id, r.email);
    }
    return companies.map((c) => {
      const position = String(c.ad_extracted?.jobTitle || c.ad_extracted?.occupation || "").trim();
      const accountIdValue = c.email_account_id ?? null;
      return {
        companyId: c.id,
        company: c.company,
        position,
        recipient: c.recipient_email ?? null,
        status: c.status === "cancelled" ? "cancelled" : "sent",
        sentAt: c.sent_at ?? null,
        accountId: accountIdValue,
        accountEmail: accountIdValue ? (accountEmail.get(accountIdValue) ?? null) : null,
        batchId: batchIdByCompany.get(c.id) ?? null,
      };
    });
  } catch {
    return [];
  }
}

/**
 * Reclaim heavy Postgres JSONB/text payloads from terminal (`sent`/`cancelled`)
 * records older than 3 hours (`AUTO_BEWERB_SEND_HISTORY_TTL_MS`):
 *  - Scrubs `auto_bewerb_send_attempts.payload` to `{ html: "", text: "", attachments: [] }`.
 *  - Clears `ad_analysis`, `profile_snapshot`, and `email_body` on expired
 *    `auto_bewerb_companies` rows while keeping lightweight identity fields
 *    (`id, company, recipient_email, ad_raw, ad_extracted, sent_at`) so the
 *    `/opportunities` "Already sent" badge and dashboard stats stay 100% intact.
 *  - Compacts `auto_bewerb_documents.content` to `{}` on expired terminal
 *    companies while keeping `(company_id, doc_type)` rows intact.
 *
 * Bounded (max 100 expired companies per run) and strictly fail-safe.
 */
export async function pruneExpiredSendResultsData(
  nowMs: number = Date.now(),
  limit: number = 100,
): Promise<{ prunedCompanies: number; prunedAttempts: number; prunedDocs: number }> {
  try {
    const admin = createAdminClient();
    const cutoffIso = new Date(nowMs - AUTO_BEWERB_SEND_HISTORY_TTL_MS).toISOString();
    const { data: expiredRows } = await admin
      .from("auto_bewerb_companies")
      .select("id")
      .in("status", ["sent", "cancelled"])
      .lt("updated_at", cutoffIso)
      .not("ad_analysis", "is", null)
      .limit(limit);

    const companyIds = ((expiredRows ?? []) as Array<{ id?: string }>)
      .map((r) => r.id)
      .filter((id): id is string => typeof id === "string" && id.length > 0);

    let prunedCompanies = 0;
    let prunedDocs = 0;
    if (companyIds.length > 0) {
      const [compRes, docRes] = await Promise.all([
        admin
          .from("auto_bewerb_companies")
          .update({ ad_analysis: null, profile_snapshot: null, email_body: null })
          .in("id", companyIds)
          .in("status", ["sent", "cancelled"]),
        admin
          .from("auto_bewerb_documents")
          .update({ content: {} })
          .in("company_id", companyIds),
      ]);
      if (!compRes.error) prunedCompanies = companyIds.length;
      if (!docRes.error) prunedDocs = companyIds.length;
    }

    const { data: expiredAttempts } = await admin
      .from("auto_bewerb_send_attempts")
      .select("id")
      .in("status", ["sent", "cancelled"])
      .lt("updated_at", cutoffIso)
      .neq("payload->>html", "")
      .limit(limit);

    const attemptIds = ((expiredAttempts ?? []) as Array<{ id?: string }>)
      .map((r) => r.id)
      .filter((id): id is string => typeof id === "string" && id.length > 0);

    let prunedAttempts = 0;
    if (attemptIds.length > 0) {
      const { error } = await admin
        .from("auto_bewerb_send_attempts")
        .update({ payload: { html: "", text: "", attachments: [] } })
        .in("id", attemptIds)
        .in("status", ["sent", "cancelled"]);
      if (!error) prunedAttempts = attemptIds.length;
    }

    return { prunedCompanies, prunedAttempts, prunedDocs };
  } catch {
    return { prunedCompanies: 0, prunedAttempts: 0, prunedDocs: 0 };
  }
}

// ---------------------------------------------------------------------------
// Scheduler entry points (cron + page-load catch-up)
// ---------------------------------------------------------------------------

export interface AutoBewerbSweepResult {
  recovered: number;
  claimed: number;
  results: AutoBewerbDispatchResult[];
  /** The sending window (07:30–10:30 Europe/Berlin) at sweep time — closed
   *  sweeps never START new batches (they still drain in-flight ones). */
  windowOpen: boolean;
  /** True when at least one active 'sending' batch still has queued attempts. */
  hasPendingInFlight?: boolean;
  /** Milliseconds until the earliest queued attempt of an active 'sending' batch
   *  becomes due (0 = due now, null = none queued). */
  nextDueInMs?: number | null;
}

const bgSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Inspect whether any active 'sending' batch still has queued attempts and
 *  how soon the earliest one becomes due (two tiny indexed reads). */
async function peekNextInFlightQueuedMs(
  admin: ReturnType<typeof createAdminClient>,
): Promise<{ hasPendingInFlight: boolean; nextDueInMs: number | null }> {
  const { data: activeBatches } = await admin
    .from("auto_bewerb_batches")
    .select("id")
    .eq("status", "sending")
    .limit(20);
  const batchIds = ((activeBatches ?? []) as Array<{ id: string }>).map((b) => b.id);
  if (batchIds.length === 0) {
    return { hasPendingInFlight: false, nextDueInMs: null };
  }
  const { data: queuedRows } = await admin
    .from("auto_bewerb_send_attempts")
    .select("id, scheduled_at, next_attempt_at")
    .in("batch_id", batchIds)
    .eq("status", "queued")
    .order("next_attempt_at", { ascending: true, nullsFirst: true })
    .limit(10);
  const list = (queuedRows ?? []) as Array<{
    id: string;
    scheduled_at: string | null;
    next_attempt_at: string | null;
  }>;
  if (list.length === 0) {
    return { hasPendingInFlight: false, nextDueInMs: null };
  }
  const now = Date.now();
  let earliestMs = Number.POSITIVE_INFINITY;
  for (const row of list) {
    const schedMs = row.scheduled_at ? Date.parse(row.scheduled_at) : 0;
    const nextMs = row.next_attempt_at ? Date.parse(row.next_attempt_at) : 0;
    const dueAt = Math.max(
      Number.isFinite(schedMs) ? schedMs : 0,
      Number.isFinite(nextMs) ? nextMs : 0,
    );
    if (dueAt < earliestMs) earliestMs = dueAt;
  }
  const nextDueInMs = Number.isFinite(earliestMs) ? Math.max(0, earliestMs - now) : 0;
  return { hasPendingInFlight: true, nextDueInMs };
}

/** Ultra-cheap indexed pre-check: returns true ONLY when there is actually an
 *  active/due batch or due/in-flight attempt to process right now. When idle
 *  (or only future scheduled batches exist), cron ticks exit in <15 ms with
 *  zero writes and zero RPC calls. */
async function hasAnyDueAutoBewerbWork(
  admin: ReturnType<typeof createAdminClient>,
): Promise<boolean> {
  const nowIso = new Date().toISOString();
  const [batchesRes, attemptsRes] = await Promise.all([
    admin
      .from("auto_bewerb_batches")
      .select("id, status, scheduled_at")
      .in("status", ["sending", "waiting", "scheduled"])
      .limit(20),
    admin
      .from("auto_bewerb_send_attempts")
      .select("id, status, scheduled_at, next_attempt_at")
      .in("status", ["sending", "queued"])
      .order("next_attempt_at", { ascending: true, nullsFirst: true })
      .limit(20),
  ]);
  // Fail open if either probe errored so recovery/RPC paths still run.
  if (batchesRes.error || attemptsRes.error) return true;
  const batches = (batchesRes.data ?? []) as Array<{
    status: string;
    scheduled_at: string | null;
  }>;
  if (
    batches.some(
      (b) =>
        b.status === "sending" ||
        b.status === "waiting" ||
        (b.status === "scheduled" && (!b.scheduled_at || b.scheduled_at <= nowIso)),
    )
  ) {
    return true;
  }
  const attempts = (attemptsRes.data ?? []) as Array<{
    status: string;
    scheduled_at: string | null;
    next_attempt_at: string | null;
  }>;
  return attempts.some(
    (a) =>
      a.status === "sending" ||
      (a.status === "queued" &&
        (!a.scheduled_at || a.scheduled_at <= nowIso) &&
        (!a.next_attempt_at || a.next_attempt_at <= nowIso)),
  );
}

/** Cron worker: recover stale rows, START due batches (3:30 gate), claim
 *  due attempts, dispatch each, settle finished batches.
 *
 *  When `opts.waitForNextDue` is true (background server drain), sleeps quietly
 *  (zero DB polling) between staggered 15–42 s attempts that fall inside this
 *  invocation's soft budget — AND sleeps cleanly before chaining when the next
 *  due attempt is > headroomMs away (e.g. micro-pauses or retry backoff) so
 *  the chain NEVER spin-loops or exhausts hops prematurely on 100-company runs. */
export async function claimAndDispatchDueAutoBewerbAttempts(
  limit = 5,
  budgetMs = 45_000,
  opts?: { waitForNextDue?: boolean },
): Promise<AutoBewerbSweepResult> {
  const deadline = Date.now() + budgetMs;
  const admin = createAdminClient();
  // Fast-path idle exit: skip all write RPCs and loops when nothing is due.
  if (!(await hasAnyDueAutoBewerbWork(admin))) {
    return {
      recovered: 0,
      claimed: 0,
      results: [],
      windowOpen: true,
      hasPendingInFlight: false,
      nextDueInMs: null,
    };
  }
  const { data: recovered } = await admin.rpc("recover_stale_auto_bewerb_attempts");
  const recoveredCount = Number(recovered ?? 0) || 0;
  await admin.rpc("recover_stale_auto_bewerb_batches");
  const windowOpen = true;
  const startedBatches = await startAllDueAutoBewerbBatches(limit);
  const startedIds = ((startedBatches ?? []) as Array<{ id?: string }>).map((b) => b.id).filter(Boolean) as string[];

  const results: AutoBewerbDispatchResult[] = [];
  const touchedBatches = new Set<string>(startedIds);
  let totalClaimed = 0;
  const maxDispatches = Math.max(10, limit);
  const waitForNextDue = opts?.waitForNextDue === true;

  for (;;) {
    const remainingBudget = maxDispatches - results.length;
    if (remainingBudget <= 0 || Date.now() > deadline) break;

    // Attempts: the claim RPC only returns attempts of STARTED batches (or
    // legacy rows without a batch) — a batch's gate owns when they may fire.
    const { data: rows, error } = await admin.rpc("claim_due_auto_bewerb_attempts", {
      p_limit: Math.min(limit, remainingBudget),
    });
    if (error || !Array.isArray(rows)) break;

    totalClaimed += rows.length;
    for (const row of rows as Array<Pick<AutoBewerbSendAttemptRow, "id" | "batch_id">>) {
      // Soft wall-clock budget: stop dispatching early; rows already flipped
      // to 'sending' by the claim RPC are recovered by the next tick's
      // recover_stale_auto_bewerb_attempts (durable Postgres state, no loss).
      if (Date.now() > deadline) break;
      // The RPC already flipped the row to 'sending' (exclusive claim), so
      // dispatch runs WITHOUT re-claiming — the attempt budget is still
      // enforced inside dispatch (attempt_count += 1 exactly once).
      results.push(await dispatchAutoBewerbAttempt(row.id, { claimed: true }));
      if (row.batch_id) touchedBatches.add(row.batch_id);
      if (results.length >= maxDispatches) break;
    }

    if (!waitForNextDue) break;
    if (results.length >= maxDispatches) break;

    // Zero-load adaptive sleep:
    //  - If the next attempt becomes due within our dispatch headroom (5 s left
    //    for Gmail/Outlook send), sleep until it is due and dispatch it NOW.
    //  - If it is further away (e.g. a 60–75 s micro-pause every 12th email or
    //    a transient retry backoff <= MAX_CHAIN_WAIT_WINDOW_MS), sleep out the
    //    remainder of THIS slice BEFORE chaining the next hop so hops NEVER
    //    spin-loop and burn out prematurely at 95/100!
    const peek = await peekNextInFlightQueuedMs(admin);
    if (!peek.hasPendingInFlight || peek.nextDueInMs === null) break;
    const headroomMs = deadline - Date.now() - 5_000;
    if (peek.nextDueInMs <= headroomMs) {
      await bgSleep(Math.max(400, peek.nextDueInMs + 250));
      continue;
    }
    if (peek.nextDueInMs <= MAX_CHAIN_WAIT_WINDOW_MS) {
      const safeWaitMs = Math.min(
        peek.nextDueInMs + 250,
        Math.max(0, deadline - Date.now() - 2_500),
      );
      if (safeWaitMs >= 1_000) {
        await bgSleep(safeWaitMs);
        // If sleeping brought the attempt into due range with time left, send it now.
        if (Date.now() <= deadline - 5_000) continue;
      }
    }
    break;
  }

  // Settle: every 'sending' batch (newly started, finished this tick, or
  // stranded by an earlier crash) that has no queued/sending attempts left
  // gets its honest terminal status.
  for (const id of touchedBatches) {
    if (Date.now() > deadline) break;
    await settleAutoBewerbBatch(admin, id);
  }
  const { data: sendingBatches } = await admin
    .from("auto_bewerb_batches")
    .select("id")
    .eq("status", "sending")
    .limit(10);
  for (const b of (sendingBatches ?? []) as Array<{ id: string }>) {
    if (Date.now() > deadline) break;
    await settleAutoBewerbBatch(admin, b.id);
  }

  let hasPendingInFlight: boolean | undefined;
  let nextDueInMs: number | null | undefined;
  if (waitForNextDue) {
    const finalPeek = await peekNextInFlightQueuedMs(admin);
    hasPendingInFlight = finalPeek.hasPendingInFlight;
    nextDueInMs = finalPeek.nextDueInMs;
  }

  return {
    recovered: recoveredCount,
    claimed: totalClaimed,
    results,
    windowOpen,
    ...(waitForNextDue ? { hasPendingInFlight, nextDueInMs } : {}),
  };
}

/** Best-effort page-load catch-up: start the visiting user's due batches
 *  (the 3:30 gate included) and process at most `limit` of their DUE
 *  attempts (server-side; the browser only triggers the re-check — the
 *  schedule itself is owned by Postgres, never by the client). */
export async function processDueAutoBewerbAttemptsForUser(userId: string, limit = 5): Promise<AutoBewerbSweepResult> {
  const admin = createAdminClient();
  // Recover any stale 'sending' attempts (e.g. after a serverless timeout)
  // so no row out of 100 can ever stay stranded indefinitely.
  try {
    await admin.rpc("recover_stale_auto_bewerb_attempts");
  } catch {
    /* best-effort recovery */
  }
  const started = await startAutoBewerbBatchesForUser(userId, 5);
  const sendingIds = new Set(started.map((b) => b.id));
  // Batches that were ALREADY 'sending' (started by the cron) stay eligible:
  const { data: sendingRows } = await admin
    .from("auto_bewerb_batches")
    .select("id")
    .eq("user_id", userId)
    .eq("status", "sending")
    .limit(20);
  for (const b of (sendingRows ?? []) as Array<{ id: string }>) sendingIds.add(b.id);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const due = (ts: string | null): boolean => ts === null || new Date(ts).getTime() <= nowMs;
  // Order by next_attempt_at ASC NULLS FIRST (never created_at) and filter due
  // rows directly in Postgres so out-of-order parallel inserts never hide due items.
  let attemptsQuery = admin
    .from("auto_bewerb_send_attempts")
    .select("id, batch_id, scheduled_at, next_attempt_at")
    .eq("user_id", userId)
    .eq("status", "queued");
  if (typeof attemptsQuery.or === "function") {
    attemptsQuery = attemptsQuery.or(`next_attempt_at.is.null,next_attempt_at.lte.${nowIso}`);
  }
  const { data: rows } = await attemptsQuery
    .order("next_attempt_at", { ascending: true, nullsFirst: true })
    .limit(50);
  const dueRows = ((rows ?? []) as Array<{ id: string; batch_id: string | null; scheduled_at: string | null; next_attempt_at: string | null }>)
    .filter((r) => due(r.scheduled_at) && due(r.next_attempt_at) && (!r.batch_id || sendingIds.has(r.batch_id)))
    .slice(0, limit);
  const results: AutoBewerbDispatchResult[] = [];
  for (const r of dueRows) {
    results.push(await dispatchAutoBewerbAttempt(r.id, { slotBudgetMs: 2_000 }));
    if (r.batch_id) await settleAutoBewerbBatch(admin, r.batch_id);
  }
  // Settle any sending batch whose attempts already completed on another worker:
  if (dueRows.length === 0 && sendingIds.size > 0) {
    for (const bid of sendingIds) {
      await settleAutoBewerbBatch(admin, bid);
    }
  }
  return { recovered: 0, claimed: results.length, results, windowOpen: true };
}

export interface AutoBewerbLiveCompanyStatus {
  id: string;
  status: AutoBewerbCompanyRow["status"];
  sent_at: string | null;
  scheduled_at: string | null;
  last_failure_code: string | null;
}

export interface AutoBewerbLiveBatchStatus {
  id: string;
  status: AutoBewerbBatchStatus;
  started_at: string | null;
  completed_at: string | null;
}

export interface AutoBewerbLiveSendStatus {
  companies: AutoBewerbLiveCompanyStatus[];
  batches?: AutoBewerbLiveBatchStatus[];
  sendStats: AutoBewerbSendStats;
  sendHistory: AutoBewerbSendHistoryItem[];
  capacity: AutoBewerbCapacity;
  sendingWindow: {
    open: boolean;
    label: string;
    nextStartMs: number | null;
  };
  checkedAt: string;
}

/**
 * Ultra-lightweight, non-blocking live status snapshot for Step 7 (polled every
 * 2 seconds while an active batch is sending).
 *
 * Key speed & reliability guarantees:
 *  - NEVER blocks the HTTP response waiting for Gmail/Outlook SMTP/API calls:
 *    due-attempt catch-up and self-healing background drain handoffs run inside
 *    Next.js `after()` AFTER the compact JSON status returns (< 80 ms).
 *  - Ordered due-row probe (`next_attempt_at ASC NULLS FIRST`) guarantees due
 *    items in 100-company batches are never missed.
 *  - Returns compact `batches` status alongside `companies`, `sendStats`,
 *    `sendHistory`, and `capacity` so Step 7 stops polling automatically the
 *    moment email #100 completes.
 */
export async function getAutoBewerbLiveSendStatus(
  userId: string,
): Promise<AutoBewerbLiveSendStatus> {
  const admin = createAdminClient();

  const nowMs = Date.now();
  const probeNowIso = new Date(nowMs).toISOString();
  const chainHorizonIso = new Date(nowMs + MAX_CHAIN_WAIT_WINDOW_MS).toISOString();

  // Run all compact read queries in ONE parallel round-trip (< 80 ms total):
  const [queuedProbeRes, companiesRes, batchesRes, sendStats, sendHistory, capRes] = await Promise.all([
    admin
      .from("auto_bewerb_send_attempts")
      .select("id, scheduled_at, next_attempt_at")
      .eq("user_id", userId)
      .eq("status", "queued")
      .order("next_attempt_at", { ascending: true, nullsFirst: true })
      .limit(10),
    admin
      .from("auto_bewerb_companies")
      .select("id, status, sent_at, scheduled_at, last_failure_code")
      .eq("user_id", userId)
      .not("status", "in", '("sent","cancelled")')
      .order("slot_no", { ascending: true }),
    admin
      .from("auto_bewerb_batches")
      .select("id, status, started_at, completed_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(15),
    getAutoBewerbSendStats(userId),
    getAutoBewerbSendHistory(userId),
    getAutoBewerbCapacity(userId),
  ]);

  const queuedRows = (queuedProbeRes.data ?? []) as Array<{
    scheduled_at: string | null;
    next_attempt_at: string | null;
  }>;
  const hasDueQueued = queuedRows.some(
    (a) =>
      (!a.scheduled_at || a.scheduled_at <= probeNowIso) &&
      (!a.next_attempt_at || a.next_attempt_at <= probeNowIso),
  );
  const hasQueuedDueSoon = queuedRows.some(
    (a) =>
      (!a.scheduled_at || a.scheduled_at <= chainHorizonIso) &&
      (!a.next_attempt_at || a.next_attempt_at <= chainHorizonIso),
  );

  // Non-blocking background self-heal: advance due attempts and keep the
  // server-side background drain alive AFTER sending this fast JSON response.
  if (hasDueQueued || hasQueuedDueSoon) {
    try {
      after(async () => {
        if (hasDueQueued) {
          await processDueAutoBewerbAttemptsForUser(userId, 2).catch(() => undefined);
        }
        if (hasQueuedDueSoon) {
          await triggerAutoBewerbBackgroundDrainCoalesced({ hop: 0 }).catch(() => undefined);
        }
      });
    } catch {
      // Outside Next.js request scope (e.g. unit tests) — best-effort inline:
      if (hasDueQueued) {
        await processDueAutoBewerbAttemptsForUser(userId, 1).catch(() => undefined);
      }
    }
  }

  const companies = ((companiesRes.data ?? []) as Array<{
    id: string;
    status: AutoBewerbCompanyRow["status"];
    sent_at: string | null;
    scheduled_at: string | null;
    last_failure_code: string | null;
  }>).map((row) => ({
    id: row.id,
    status: row.status,
    sent_at: row.sent_at ?? null,
    scheduled_at: row.scheduled_at ?? null,
    last_failure_code: row.last_failure_code ?? null,
  }));

  const batches: AutoBewerbLiveBatchStatus[] = ((batchesRes.data ?? []) as Array<{
    id: string;
    status: AutoBewerbBatchStatus;
    started_at: string | null;
    completed_at: string | null;
  }>).map((b) => ({
    id: b.id,
    status: b.status,
    started_at: b.started_at ?? null,
    completed_at: b.completed_at ?? null,
  }));

  const capacity: AutoBewerbCapacity = capRes.ok
    ? capRes.capacity
    : {
        reserved: companies.length,
        capacity: AUTO_BEWERB_COMPANY_LIMIT,
        available: Math.max(0, AUTO_BEWERB_COMPANY_LIMIT - companies.length),
      };

  return {
    companies,
    batches,
    sendStats,
    sendHistory,
    capacity,
    sendingWindow: {
      open: true,
      label: "24/7",
      nextStartMs: null,
    },
    checkedAt: new Date(Date.now()).toISOString(),
  };
}

// ---------------------------------------------------------------------------
// Audit trail (shared activity_logs table — best-effort, never breaks flow)
// ---------------------------------------------------------------------------

async function logAutoBewerbActivity(
  userId: string,
  activityType: string,
  title: string,
  description?: string,
  metadata?: Record<string, unknown>,
): Promise<void> {
  try {
    await createAdminClient().from("activity_logs").insert({
      user_id: userId,
      activity_type: activityType.slice(0, 80),
      title: title.slice(0, 160),
      description: description?.slice(0, 1000) ?? null,
      metadata: metadata ?? {},
    });
  } catch (error) {
    console.error("[auto-bewerb] activity log failed", error instanceof Error ? error.message : error);
  }
}

// ---------------------------------------------------------------------------
// Workspace view (the single server-side assembly for the page)
// ---------------------------------------------------------------------------

export type { AutoBewerbCompanyView, AutoBewerbWorkspace, AutoBewerbEmailAccount } from "./schema";
import type { AutoBewerbCompanyView, AutoBewerbWorkspace } from "./schema";

/**
 * The full AUTO BEWERB workspace in a bounded number of queries:
 * profile + template + accounts + library (4) and, when companies exist,
 * documents + selections + attempts in 3 bulk queries (never per company).
 */
export async function getAutoBewerbWorkspace(userId: string): Promise<AutoBewerbWorkspace> {
  // PERFORMANCE: the schema probe and the admin membership read are
  // independent — run them concurrently (one round-trip instead of two).
  const [probe, isAdmin] = await Promise.all([getAutoBewerbProbe(), isUserAdmin(userId)]);
  const ready = probe.missing.length === 0 && probe.blocked.length === 0;
  // "missing_tables" wins for the message when both classes occur: it is the
  // more actionable one (apply the migration), and a blocked probe on a
  // missing database is the same root cause anyway.
  const setupIssue: AutoBewerbWorkspace["setupIssue"] = !ready
    ? probe.missing.length > 0
      ? "missing_tables"
      : "probe_error"
    : null;
  // Sending is unrestricted 24/7 for all users.
  const sendingWindow: AutoBewerbWorkspace["sendingWindow"] = {
    open: true,
    label: "24/7",
    nextStartMs: null,
  };
  // Admin window-bypass flag: server-computed from the trusted public.admins
  // membership (the same source the engine gates on). DISPLAY ONLY — every
  // enforcement point re-checks the membership server-side; this value never
  // grants anything by itself. (Loaded concurrently with the probe above.)
  const empty: AutoBewerbWorkspace = {
    ready,
    setupIssue,
    profile: null,
    photoSupported: false,
    photo: null,
    companies: [],
    // The list was never read (schema not ready / probe error) — honest
    // "unavailable", never a fake empty workflow.
    companiesStatus: "unavailable",
    attachments: [],
    emailTemplate: "",
    emailSettings: null,
    emailSettingsSupported: false,
    emailAccounts: [],
    candidateName: "",
    batchesSupported: false,
    batches: [],
    sendStats: { sentToday: 0, scheduled: 0, processing: 0, totalToday: 0, failed: 0 },
    // Not readable while the schema is not ready — honest "unavailable",
    // never a fake zero.
    capacity: null,
    sendHistory: [],
    sendingWindow,
    isAdmin,
  };
  if (!ready) return empty;

  const admin = createAdminClient();
  // PERFORMANCE: capacity, send history, and the Step 7 batch queue/stats do
  // NOT depend on the company list — start them NOW so they run concurrently
  // with the main reads instead of as extra sequential round-trips at the end.
  const capHistoryPromise = Promise.all([getAutoBewerbCapacity(userId), getAutoBewerbSendHistory(userId)]);
  const batchesPromise: Promise<{
    batchesSupported: boolean;
    batches: AutoBewerbBatchView[];
    sendStats: AutoBewerbSendStats;
  }> = (async () => {
    const zeroStats: AutoBewerbSendStats = { sentToday: 0, scheduled: 0, processing: 0, totalToday: 0, failed: 0 };
    // Step 7 — batch queue + statistics (graceful: pre-migration DB →
    // unsupported, everything else keeps working).
    if (!(await getAutoBewerbBatchesProbe()).available) {
      return { batchesSupported: false, batches: [], sendStats: zeroStats };
    }
    try {
      const [batches, sendStats] = await Promise.all([getAutoBewerbBatches(userId), getAutoBewerbSendStats(userId)]);
      return { batchesSupported: true, batches, sendStats };
    } catch {
      return { batchesSupported: true, batches: [], sendStats: zeroStats };
    }
  })();
  // If the main reads below throw, these early-started promises must not
  // surface as unhandled rejections (awaiting them later still rethrows).
  capHistoryPromise.catch(() => undefined);
  batchesPromise.catch(() => undefined);
  const [profileRow, templateRes, listResult, attachments, emailAccounts, photoProbe, photoRow, settingsProbe, letterhead] =
    await Promise.all([
      getAutoBewerbProfile(userId),
      admin.from("auto_bewerb_email_templates").select("*").eq("user_id", userId).maybeSingle(),
      listAutoBewerbCompanies(userId),
      listAutoBewerbAttachments(userId),
      listUserEmailAccounts(userId),
      getAutoBewerbPhotoProbe(),
      getAutoBewerbProfilePhoto(userId),
      getAutoBewerbEmailSettingsProbe(),
      fetchProfileLetterhead(userId),
    ]);
  const photoSupported = photoProbe.available;
  const emailSettingsSupported = settingsProbe.available;
  const templateRow = (templateRes.data ?? null) as Record<string, unknown> | null;
  const emailTemplate = String(templateRow?.body ?? "");
  /** The ONE global e-mail configuration (supported → always an object;
   *  missing row = an empty configuration to fill in). */
  const emailSettings: AutoBewerbEmailSettings | null = emailSettingsSupported
    ? {
        body: emailTemplate,
        recipient: String(templateRow?.recipient ?? ""),
        subject: String(templateRow?.subject ?? ""),
        accountId: resolveDefaultEmailAccountId(emailAccounts, String(templateRow?.account_id ?? "")),
        attachCv: templateRow?.attach_cv === null || templateRow?.attach_cv === undefined ? true : Boolean(templateRow.attach_cv),
        attachLetter: templateRow?.attach_letter === null || templateRow?.attach_letter === undefined ? true : Boolean(templateRow.attach_letter),
      }
    : null;
  // HONEST list state (a failed read is NOT an empty workflow):
  const companiesListOk = listResult.ok;
  const companies = companiesListOk ? listResult.companies : [];
  const photoExtByMime: Record<string, "jpg" | "png" | "webp"> = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
  };
  const photo =
    photoSupported && photoRow && photoExtByMime[photoRow.photo_mime_type]
      ? {
          ref: buildPhotoRef(photoRow.photo_hash, photoExtByMime[photoRow.photo_mime_type]),
          mime: photoRow.photo_mime_type,
          sizeBytes: photoRow.photo_size_bytes,
          uploadedAt: photoRow.uploaded_at,
        }
      : null;
  const ids = companies.map((c) => c.id);
  const ATTEMPT_WORKSPACE_COLUMNS =
    "id, company_id, user_id, idempotency_key, recipient_email, subject, status, scheduled_at, attempt_count, next_attempt_at, provider_message_id, failure_code, failure_message, sent_at, created_at, updated_at, batch_id";
  const EMPTY_PAYLOAD: AutoBewerbSendPayload = { html: "", text: "", attachments: [] };
  const [docsRes, attemptsRes] = ids.length
    ? await Promise.all([
        admin.from("auto_bewerb_documents").select("*").in("company_id", ids),
        admin
          .from("auto_bewerb_send_attempts")
          .select(ATTEMPT_WORKSPACE_COLUMNS)
          .in("company_id", ids),
      ])
    : ([
        { data: null, error: null },
        { data: null, error: null },
      ] as const);

  const group = <T extends { company_id: string }>(rows: T[]): Map<string, T[]> => {
    const m = new Map<string, T[]>();
    for (const r of rows) {
      const list = m.get(r.company_id) ?? [];
      list.push(r);
      m.set(r.company_id, list);
    }
    return m;
  };
  const docsByCompany = group((docsRes.data ?? []) as unknown as AutoBewerbDocumentRow[]);
  const attemptRows = ((attemptsRes.data ?? []) as unknown as Array<
    Omit<AutoBewerbSendAttemptRow, "payload"> & { payload?: AutoBewerbSendPayload }
  >).map((r) => ({ ...r, payload: r.payload ?? EMPTY_PAYLOAD }));
  const attemptsByCompany = group(attemptRows);

  // Verified internship experience (drives the template matcher: templates
  // containing a [Praktikum] paragraph only fit when the profile has one).
  const hasInternship = (profileRow?.extracted?.experience ?? []).some((e) => e.type === "internship");

  const views: AutoBewerbCompanyView[] = companies.map((company) => {
    const docs = (docsByCompany.get(company.id) ?? []).sort((a, b) => b.version - a.version);
    const cvDoc = docs.find((d) => d.doc_type === "cv") ?? null;
    const letterDoc = docs.find((d) => d.doc_type === "cover_letter") ?? null;
    const cv = cvDoc ? sanitizeCvDocument(cvDoc.content) : null;
    const parsedLetter = letterDoc ? autoBewerbLetterSchema.safeParse(letterDoc.content) : null;
    const attempts = (attemptsByCompany.get(company.id) ?? []).sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
    // Live deterministic auto-selection for THIS ad (top of the 50-template
    // ranking) — the same function the generate-letter route uses, so the UI
    // preview and the actual generation can never disagree.
    const suggested = company.ad_extracted
      ? selectBestCoverLetterTemplate({
          jobTitle: company.ad_extracted.jobTitle,
          occupation: company.ad_extracted.occupation,
          adRaw: company.ad_raw,
          contactPerson: company.ad_extracted.contactPerson,
          hasInternshipExperience: hasInternship,
        }).template
      : null;
    return {
      company,
      cv,
      cvVersion: cvDoc ? cvDoc.version : null,
      // Exact per-company PDF filenames (the review UI shows these verbatim).
      // The FILENAME is the same applicant across companies; the CONTENT and
      // the company-scoped storage path differ per company.
      cvPdfName: cv ? cvPdfFilename(cv.personal.fullName) : null,
      letter: parsedLetter?.success
        ? { text: parsedLetter.data.text, tone: parsedLetter.data.tone }
        : null,
      letterVersion: letterDoc ? letterDoc.version : null,
      letterPdfName: parsedLetter?.success ? letterPdfFilename(company.ad_extracted?.company || company.company) : null,
      latestAttempt: attempts[0] ?? null,
      // Trace: the ORIGINAL template this letter was generated from.
      letterTemplate:
        parsedLetter?.success && parsedLetter.data.templateId
          ? {
              id: parsedLetter.data.templateId,
              page: parsedLetter.data.templatePage ?? 0,
              title: parsedLetter.data.templateTitle ?? "",
            }
          : null,
      suggestedTemplate: suggested
        ? { id: suggested.id, page: suggested.page, title: suggested.title }
        : null,
    };
  });

  // GLOBAL capacity + preserved sending history (persisted server counters;
  // never client state). Computed independently of the batch-queue probe so a
  // pre-batch database still shows honest capacity + history.
  // `capacity` is NULL when it could not be read — the UI shows an honest
  // "unavailable" state instead of a fake "0 / 100 · 100 places available"
  // (a failed read used to masquerade as zero reserved companies).
  const [capRes, sendHistory] = await capHistoryPromise;
  let capacity: AutoBewerbCapacity | null = capRes.ok ? capRes.capacity : null;
  // A FAILED LIST QUERY must not masquerade as an empty workflow (diagnostic
  // below), and a stale RPC zero must not be proof that capacity is empty:
  // when the list is unavailable, the RPC-fallback counter (its canonical row
  // query FAILED — the RPC may be stale) is unreliable and is dropped to
  // NULL → the UI shows the honest "—" state, never a fake "0 / 100".
  // (A "query"-source counter stays: it IS the enforcement definition.)
  if (capacity && capRes.ok && capRes.source === "rpc" && !companiesListOk) capacity = null;
  if (!companiesListOk) {
    logCapacityDiagnostic(userId, "companies_list_unavailable", {
      source: capRes.ok ? capRes.source : "none",
      reserved: capacity ? capacity.reserved : -1,
      limit: AUTO_BEWERB_COMPANY_LIMIT,
    });
  }
  // CROSS-CHECK (server-side): the capacity counter and the active list count
  // the SAME persisted reserved set, so the counter can never legitimately be
  // BELOW the list length. A divergence means the response carries a
  // degraded/stale counter next to a healthy list — the exact state behind the
  // "0 / 100 while the add is refused" report. The UI applies the same
  // invariant (it shows the list length); this log names the source + build.
  if (companiesListOk && capacity && capacity.reserved < companies.length) {
    logCapacityDiagnostic(userId, "capacity_list_mismatch", {
      source: capRes.ok ? capRes.source : "none",
      reserved: capacity.reserved,
      activeList: companies.length,
      limit: AUTO_BEWERB_COMPANY_LIMIT,
    });
  }
  // Step 7 — batch queue + statistics (started concurrently above).
  const { batches, sendStats, batchesSupported } = await batchesPromise;

  return {
    ready: true,
    setupIssue: null,
    profile: profileRow
      ? {
          fileName: profileRow.cv_file_name,
          mimeType: profileRow.cv_mime_type,
          sizeBytes: profileRow.cv_size_bytes,
          cvHash: profileRow.cv_hash,
          analyzedAt: profileRow.analyzed_at,
          extracted: profileRow.extracted,
        }
      : null,
    photoSupported,
    photo,
    companies: views,
    // HONEST list state: "ok" = the query succeeded (the list may be
    // genuinely empty); "unavailable" = the query FAILED (a failed read is
    // never presented as an empty workflow — see listAutoBewerbCompanies).
    companiesStatus: companiesListOk ? "ok" : "unavailable",
    attachments,
    emailTemplate,
    emailSettings,
    emailSettingsSupported,
    emailAccounts,
    candidateName: String(letterhead.full_name ?? "").trim(),
    batchesSupported,
    batches,
    sendStats,
    capacity,
    sendHistory,
    sendingWindow,
    isAdmin,
  };
}
