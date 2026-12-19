import { NextResponse } from "next/server";
import { provider } from "@/lib/ai-service";
import {
  completeFeatureOp,
  releaseFeatureOp,
  reserveFeatureOp,
} from "@/lib/billing/entitlement-service";
import { checkRateLimit, rateLimitHeaders, tooManyRequests } from "@/lib/rate-limit";
import { parseJsonObject } from "@/lib/studio/prompts";
import { formatProfileForPrompt } from "@/lib/templates/cover-letter";
import { isSessionProfileActive } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { importCandidateProfileToCv, resolveCvTemplateId } from "@/lib/templates/cv";
import { AIProviderError } from "@/lib/ai-provider";
import { sanitizePublicError } from "@/lib/ai-security";
import { collectAddableSkillTerms, verifyCvAgainstAd } from "@/lib/auto-bewerb/cv-verification";
import { buildDeterministicTailoredCv, mergeTailoredCvDocument } from "@/lib/auto-bewerb/tailored-cv";
import {
  AUTO_BEWERB_CV_SYSTEM_PROMPT,
  buildAutoBewerbCvBatchPrompt,
  buildAutoBewerbCvPrompt,
} from "@/lib/auto-bewerb/prompts";
import {
  getAutoBewerbCompany,
  getAutoBewerbProfile,
  getAutoBewerbProfilePhotoRef,
} from "@/lib/auto-bewerb/engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const CV_MAX_TOKENS = 1_200;
const CV_BATCH_MAX = 5;
const CV_RETRY_DELAY_MS = 600;

function isRetryableProviderError(error: unknown): boolean {
  return error instanceof AIProviderError && error.retryable;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * AUTO BEWERB — Step 4: the tailored German CV (Lebenslauf) for ONE company
 * (or a compact batch of up to 5 companies in ONE AI call).
 *
 * Company-specific generation (the quality fix): the prompt is built from
 * the company's STORED, zod-validated ad context — full extraction +
 * profile match analysis + the complete (fenced) advertisement text — so
 * every employer gets a distinct, genuinely tailored document grounded in
 * the verified candidate profile (never a generic CV with the name swapped).
 *
 * Defense in depth:
 *  1. prompt contract (only verified facts; dates verbatim; photo always
 *     null — the PLATFORM freezes the uploaded profile-photo reference
 *     into the document after generation, the model never sees an image);
 *  2. `mergeTailoredCvDocument` — the CONTROLLED TRANSFORMATION: the
 *     candidate's original CV (deterministic import of the parsed upload)
 *     is the base, and ONLY the tailored sections (PROFIL → summary,
 *     KENNTNISSE + EDV-KENNTNISSE → skills) are taken from the model
 *     output — grounded to the candidate's own facts, de-duplicated,
 *     complete. Every other field is copied 1:1 from the original, so the
 *     non-tailored sections are protected in CODE, not only by the prompt
 *     (see tailored-cv.ts).
 * Provider/quota/network failures still surface their real error.
 *
 * SINGLE-FLIGHT per (user, company): identical concurrent requests
 * (double click, two tabs) share ONE paid provider call (same pattern as
 * analyze-ad) — duplicate concurrent generation is prevented.
 *
 * Metered on the existing `resume_ai` quota (per cycle). The route only
 * RETURNS the document — persistence (per-company versioned row) happens in
 * the saveDocument server action, so regenerating company A never touches
 * company B.
 */

// In-flight single-flight table: one provider call per (user, company).
// Keyed per user+company — results embed user-specific profile context and
// company-specific ad context (never shared across either axis).
const inFlight = new Map<string, Promise<string>>();

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !(await isSessionProfileActive(supabase, user.id))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  // PAGE-LEVEL daily ceiling — enforced for EVERY plan, including the
  // unlimited ones: the plan grants no cap, the page still guards its own
  // 100 generations per day (owner decision 2026-12-01).
  const pageDaily = await checkRateLimit("auto_bewerb_cv_daily", user.id);
  if (!pageDaily.allowed) {
    return NextResponse.json(
      {
        error:
          "Tageslimit dieser Seite erreicht (100 pro Tag). Bitte später erneut versuchen.",
        code: "page_daily_limit",
        limit: pageDaily.limit,
        retry_after: pageDaily.retryAfterSeconds,
      },
      { status: 429, headers: rateLimitHeaders(pageDaily) },
    );
  }
  const limited = await checkRateLimit("auto_bewerb_ai", user.id);
  if (!limited.allowed) return tooManyRequests(limited);

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const templateId = resolveCvTemplateId(body.templateId);

  // COMPACT MULTI-COMPANY BATCH PATH (up to 5 companies in ONE AI call):
  // Sends the verified candidate profile once and asks the model ONLY for
  // per-company `summary` (PROFIL) + `skills` (KENNTNISSE & EDV-KENNTNISSE);
  // every other CV field stays 1:1 from Step 1.
  if (Array.isArray(body.companyIds) && body.companyIds.length > 0) {
    const ids = Array.from(
      new Set(
        body.companyIds
          .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
          .map((x) => x.trim()),
      ),
    ).slice(0, CV_BATCH_MAX);

    if (ids.length === 0) {
      return NextResponse.json(
        { error: "Bitte zuerst ein Unternehmen mit analysierter Anzeige hinzufügen.", code: "no_company" },
        { status: 400 },
      );
    }

    const profile = await getAutoBewerbProfile(user.id);
    if (!profile?.extracted) {
      return NextResponse.json(
        { error: "Bitte zuerst Ihren Lebenslauf hochladen und prüfen (Schritt 1).", code: "profile_required" },
        { status: 400 },
      );
    }

    const [photoRef, bundles] = await Promise.all([
      getAutoBewerbProfilePhotoRef(user.id),
      Promise.all(ids.map((id) => getAutoBewerbCompany(user.id, id))),
    ]);

    const valid = bundles.filter(
      (b): b is NonNullable<typeof b> & { company: { ad_extracted: NonNullable<NonNullable<typeof b>["company"]["ad_extracted"]> } } =>
        Boolean(b && b.company.ad_extracted),
    );
    if (valid.length === 0) {
      return NextResponse.json(
        { error: "Keine Analyse der Anzeige vorhanden — erst die Anzeige analysieren.", code: "no_extract" },
        { status: 400 },
      );
    }

    const runId = crypto.randomUUID();
    const reserved = await reserveFeatureOp(user.id, "resume_ai", runId);
    if (reserved.outcome === "quota_exhausted") {
      return NextResponse.json(
        { error: "Ihr Lebenslauf-AI-Limit ist erreicht.", code: "quota_exhausted" },
        { status: 429 },
      );
    }
    if (reserved.outcome === "feature_disabled") {
      return NextResponse.json(
        { error: "Lebenslauf-Generierung ist mit Ihrem aktuellen Tarif nicht verfügbar.", code: "feature_disabled" },
        { status: 403 },
      );
    }
    if (reserved.outcome === "error") {
      return NextResponse.json(
        { error: reserved.message ?? "Quota service temporarily unavailable.", code: "quota_unavailable" },
        { status: 503 },
      );
    }

    const applicationMode: "ausbildung" | "arbeit" =
      body.applicationMode === "arbeit" || body.applicationMode === "job"
        ? "arbeit"
        : body.applicationMode === "ausbildung"
          ? "ausbildung"
          : profile.extracted.preferences?.target === "arbeit"
            ? "arbeit"
            : "ausbildung";

    const profileText = formatProfileForPrompt(profile.extracted);
    const batchPrompt = buildAutoBewerbCvBatchPrompt({
      profileText,
      gender: profile.extracted.candidate?.gender ?? null,
      applicationMode,
      companies: valid.map((b) => ({
        companyId: b.company.id,
        extract: b.company.ad_extracted,
        analysis: b.company.ad_analysis,
        adRaw: b.company.ad_raw,
      })),
    });

    const buildFallbackFor = (b: (typeof valid)[number]) => {
      const original = importCandidateProfileToCv(profile.extracted!);
      const extract = b.company.ad_extracted;
      const adTailoring = {
        skillTerms: collectAddableSkillTerms(extract),
        summaryContext: {
          jobTitle: extract.jobTitle,
          occupation: extract.occupation,
          company: extract.company,
          location: extract.location,
          startDate: extract.startDate,
          applicationMode,
        },
      };
      const fallbackDoc = buildDeterministicTailoredCv({
        original,
        profileText,
        ad: adTailoring,
        matchedRequirements: (b.company.ad_analysis?.matched ?? []).map((m) => m.requirement),
      });
      if (!fallbackDoc) return null;
      fallbackDoc.templateId = templateId;
      fallbackDoc.personal.photo = photoRef;
      return {
        companyId: b.company.id,
        cv: fallbackDoc,
        photo: photoRef,
        verification: verifyCvAgainstAd({ cv: fallbackDoc, extract }),
        source: "template" as const,
      };
    };

    try {
      const genOpts = {
        temperature: 0,
        maxTokens: Math.min(1_800, 320 * valid.length),
        systemPrompt: AUTO_BEWERB_CV_SYSTEM_PROMPT,
      };
      let raw: string;
      try {
        raw = await provider().generateText(
          [{ role: "user", content: batchPrompt }],
          45_000,
          genOpts,
        );
      } catch (firstError) {
        if (!isRetryableProviderError(firstError)) throw firstError;
        await wait(CV_RETRY_DELAY_MS);
        raw = await provider().generateText(
          [{ role: "user", content: batchPrompt }],
          30_000,
          genOpts,
        );
      }

      const parsed = parseJsonObject(raw) as { items?: unknown } | null;
      const rawItems = Array.isArray(parsed?.items) ? parsed.items : [];
      const byId = new Map<string, { summary?: unknown; skills?: unknown }>();
      for (const entry of rawItems) {
        if (!entry || typeof entry !== "object") continue;
        const rec = entry as Record<string, unknown>;
        if (typeof rec.companyId === "string" && rec.companyId.trim()) {
          byId.set(rec.companyId.trim(), { summary: rec.summary, skills: rec.skills });
        }
      }

      const items = valid
        .map((b) => {
          const extract = b.company.ad_extracted;
          const original = importCandidateProfileToCv(profile.extracted!);
          const adTailoring = {
            skillTerms: collectAddableSkillTerms(extract),
            summaryContext: {
              jobTitle: extract.jobTitle,
              occupation: extract.occupation,
              company: extract.company,
              location: extract.location,
              startDate: extract.startDate,
              applicationMode,
            },
          };
          const aiEntry = byId.get(b.company.id);
          if (aiEntry && (typeof aiEntry.summary === "string" || Array.isArray(aiEntry.skills))) {
            // Strictly tailor ONLY summary (PROFIL) and skills (KENNTNISSE + EDV-KENNTNISSE);
            // interests and every other CV field stay 1:1 from the verified Step-1 profile.
            const candidateGenerated = {
              ...original,
              summary: typeof aiEntry.summary === "string" ? aiEntry.summary : original.summary,
              skills: Array.isArray(aiEntry.skills) ? aiEntry.skills : original.skills,
              interests: original.interests,
            };
            const merged = mergeTailoredCvDocument({
              original,
              generated: candidateGenerated,
              profileText,
              ad: adTailoring,
            });
            if (merged) {
              merged.templateId = templateId;
              merged.personal.photo = photoRef;
              return {
                companyId: b.company.id,
                cv: merged,
                photo: photoRef,
                verification: verifyCvAgainstAd({ cv: merged, extract }),
                source: "ai" as const,
              };
            }
          }
          return buildFallbackFor(b);
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      if (items.length === 0) {
        await releaseFeatureOp(user.id, "resume_ai", runId);
        return NextResponse.json(
          { error: "Lebenslauf konnte nicht ausgewertet werden. Bitte erneut versuchen.", code: "invalid_ai_output" },
          { status: 502 },
        );
      }

      await completeFeatureOp(user.id, "resume_ai", runId);
      return NextResponse.json({ items }, { headers: rateLimitHeaders(limited) });
    } catch (error) {
      await releaseFeatureOp(user.id, "resume_ai", runId);
      if (isRetryableProviderError(error)) {
        const items = valid.map(buildFallbackFor).filter((x): x is NonNullable<typeof x> => x !== null);
        if (items.length > 0) {
          console.warn("[auto-bewerb-cv] transient AI outage in batch — served deterministic tailored CV fallbacks", {
            code: (error as AIProviderError).code,
            count: items.length,
          });
          return NextResponse.json({ items, source: "template" }, { headers: rateLimitHeaders(limited) });
        }
      }
      return NextResponse.json(
        { error: sanitizePublicError(error, "AI request failed.") },
        { status: 400 },
      );
    }
  }

  const companyId = typeof body.companyId === "string" ? body.companyId : "";

  const bundle = companyId ? await getAutoBewerbCompany(user.id, companyId) : null;
  if (!bundle) {
    return NextResponse.json(
      { error: "Bitte zuerst ein Unternehmen mit analysierter Anzeige hinzufügen.", code: "no_company" },
      { status: 400 },
    );
  }
  const extract = bundle.company.ad_extracted;
  if (!extract) {
    return NextResponse.json(
      { error: "Keine Analyse der Anzeige vorhanden — erst die Anzeige analysieren.", code: "no_extract" },
      { status: 400 },
    );
  }

  // The analyzed CV profile is the workflow's single candidate source.
  const profile = await getAutoBewerbProfile(user.id);
  if (!profile?.extracted) {
    return NextResponse.json(
      { error: "Bitte zuerst Ihren Lebenslauf hochladen und prüfen (Schritt 1).", code: "profile_required" },
      { status: 400 },
    );
  }

  // The uploaded profile photo (frozen into the document BELOW, never seen
  // by the model). Missing/unsupported → null: generation always works.
  const photoRef = await getAutoBewerbProfilePhotoRef(user.id);

  const runId = crypto.randomUUID();
  const reserved = await reserveFeatureOp(user.id, "resume_ai", runId);
  if (reserved.outcome === "quota_exhausted") {
    return NextResponse.json(
      { error: "Ihr Lebenslauf-AI-Limit ist erreicht.", code: "quota_exhausted" },
      { status: 429 },
    );
  }
  if (reserved.outcome === "feature_disabled") {
    return NextResponse.json(
      { error: "Lebenslauf-Generierung ist mit Ihrem aktuellen Tarif nicht verfügbar.", code: "feature_disabled" },
      { status: 403 },
    );
  }
  if (reserved.outcome === "error") {
    return NextResponse.json(
      { error: reserved.message ?? "Quota service temporarily unavailable.", code: "quota_unavailable" },
      { status: 503 },
    );
  }

  // The verified candidate facts, formatted exactly as the model sees
  // them — also the ONLY allowed source the platform accepts for new
  // skills/hobbies in the controlled transformation below.
  const applicationMode: "ausbildung" | "arbeit" =
    body.applicationMode === "arbeit" || body.applicationMode === "job"
      ? "arbeit"
      : body.applicationMode === "ausbildung"
        ? "ausbildung"
        : profile.extracted.preferences?.target === "arbeit"
          ? "arbeit"
          : "ausbildung";

  const profileText = formatProfileForPrompt(profile.extracted);
  const prompt = buildAutoBewerbCvPrompt({
    extract,
    analysis: bundle.company.ad_analysis,
    adRaw: bundle.company.ad_raw,
    profileText,
    templateId,
    gender: profile.extracted.candidate?.gender ?? null,
    applicationMode,
  });

  const sfKey = `${user.id}\u0000${companyId}\u0000${applicationMode}`;
  let work = inFlight.get(sfKey);
  if (!work) {
    work = (async () => {
      try {
        const genOpts = {
          temperature: 0,
          maxTokens: CV_MAX_TOKENS,
          systemPrompt: AUTO_BEWERB_CV_SYSTEM_PROMPT,
        };
        try {
          return await provider().generateText(
            [{ role: "user", content: prompt }],
            30_000,
            genOpts,
          );
        } catch (firstError) {
          if (!isRetryableProviderError(firstError)) throw firstError;
          await wait(CV_RETRY_DELAY_MS);
          return await provider().generateText(
            [{ role: "user", content: prompt }],
            20_000,
            genOpts,
          );
        }
      } finally {
        // Drop the entry once the work has settled (identity check: a later
        // identical request may have registered a NEW promise).
        if (inFlight.get(sfKey) === work) inFlight.delete(sfKey);
      }
    })();
    inFlight.set(sfKey, work);
  }

  const adTailoring = {
    skillTerms: collectAddableSkillTerms(extract),
    summaryContext: {
      jobTitle: extract.jobTitle,
      occupation: extract.occupation,
      company: extract.company,
      location: extract.location,
      startDate: extract.startDate,
      applicationMode,
    },
  };

  try {
    const raw = await work;
    // CONTROLLED TRANSFORMATION (defense in depth — the prompt alone never
    // protected the non-tailored fields): the candidate's ORIGINAL CV
    // (deterministic import of the parsed upload) is the base; the
    // platform copies ONLY the four tailored sections (PROFIL / KENNTNISSE
    // / EDV-KENNTNISSE / HOBBYS) from the model output — grounded to the
    // candidate's own facts, de-duplicated, complete — and keeps every
    // other field 1:1 (see tailored-cv.ts).
    const original = importCandidateProfileToCv(profile.extracted);
    const doc = mergeTailoredCvDocument({
      original,
      generated: parseJsonObject(raw),
      profileText,
      ad: adTailoring,
    });
    if (!doc) {
      await releaseFeatureOp(user.id, "resume_ai", runId);
      return NextResponse.json(
        { error: "Lebenslauf konnte nicht ausgewertet werden. Bitte erneut versuchen.", code: "invalid_ai_output" },
        { status: 502 },
      );
    }
    // Keep the user's chosen template; the model may not re-style it.
    doc.templateId = templateId;
    // The uploaded profile photo is frozen into the document by the
    // PLATFORM (server-owned reference, ownership-resolved at render time) —
    // the model's answer for personal.photo is never trusted.
    doc.personal.photo = photoRef;
    // FINAL VERIFICATION (deterministic, no LLM): the per-requirement
    // coverage report of THIS final document — the Step-4 preview shows it
    // before any export (the export path renders the same stored document).
    const verification = verifyCvAgainstAd({ cv: doc, extract });
    await completeFeatureOp(user.id, "resume_ai", runId);
    return NextResponse.json(
      { cv: doc, photo: photoRef, verification },
      { headers: rateLimitHeaders(limited) },
    );
  } catch (error) {
    await releaseFeatureOp(user.id, "resume_ai", runId);
    if (isRetryableProviderError(error)) {
      const original = importCandidateProfileToCv(profile.extracted);
      const fallbackDoc = buildDeterministicTailoredCv({
        original,
        profileText,
        ad: adTailoring,
        matchedRequirements: (bundle.company.ad_analysis?.matched ?? []).map(
          (m) => m.requirement,
        ),
      });
      if (fallbackDoc) {
        fallbackDoc.templateId = templateId;
        fallbackDoc.personal.photo = photoRef;
        const verification = verifyCvAgainstAd({ cv: fallbackDoc, extract });
        console.warn("[auto-bewerb-cv] transient AI outage — served deterministic tailored CV fallback", {
          code: (error as AIProviderError).code,
        });
        return NextResponse.json(
          { cv: fallbackDoc, photo: photoRef, verification, source: "template" },
          { headers: rateLimitHeaders(limited) },
        );
      }
    }
    return NextResponse.json(
      { error: sanitizePublicError(error, "AI request failed.") },
      { status: 400 },
    );
  }
}
