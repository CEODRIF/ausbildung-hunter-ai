import { NextResponse } from "next/server";
import { z } from "zod";
import { provider } from "@/lib/ai-service";
import {
  completeFeatureOp,
  releaseFeatureOp,
  reserveFeatureOp,
} from "@/lib/billing/entitlement-service";
import { checkRateLimit, rateLimitHeaders, tooManyRequests } from "@/lib/rate-limit";
import { formatProfileForPrompt } from "@/lib/templates/cover-letter";
import { isSessionProfileActive } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  AUTO_BEWERB_LETTER_BATCH_SYSTEM_PROMPT,
  AUTO_BEWERB_LETTER_SYSTEM_PROMPT,
  buildAutoBewerbLetterBatchPrompt,
  buildAutoBewerbLetterPrompt,
  fenceAdText,
} from "@/lib/auto-bewerb/prompts";
import { parseJsonObject } from "@/lib/studio/prompts";
import { autoBewerbLetterSchema } from "@/lib/auto-bewerb/schema";
import { getAutoBewerbCompany, getAutoBewerbProfile } from "@/lib/auto-bewerb/engine";
import { AIProviderError } from "@/lib/ai-provider";
import { sanitizePublicError } from "@/lib/ai-security";
import { getCoverLetterTemplate } from "@/lib/auto-bewerb/letter-templates";
import { selectBestCoverLetterTemplate } from "@/lib/auto-bewerb/letter-template-match";
import {
  buildDeterministicTemplateLetter,
  polishGermanCoverLetter,
  resolveCompanyHeaderInfo,
} from "@/lib/auto-bewerb/letter-fallback";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Compact raw ad excerpt for the letter prompt: the full structured
 *  extraction + match analysis already carry every requirement, so huge
 *  raw ads do not need to burn thousands of input tokens. */
const LETTER_RAW_AD_MAX_CHARS = 2_200;
const LETTER_MAX_TOKENS = 700;
const LETTER_BATCH_MAX = 3;
const LETTER_RETRY_DELAY_MS = 600;

function compactAdRaw(raw: string): string {
  const clean = (raw ?? "").replace(/\n{3,}/g, "\n\n").trim();
  return clean.length <= LETTER_RAW_AD_MAX_CHARS
    ? clean
    : `${clean.slice(0, LETTER_RAW_AD_MAX_CHARS)}…`;
}

function isRetryableProviderError(error: unknown): boolean {
  return error instanceof AIProviderError && error.retryable;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Guard against cross-company contamination in multi-company batches:
 *  if another distinct company's full name (len >= 5 and not part of this
 *  company's own name) appears in the letter, reject and fall back cleanly. */
function hasCrossCompanyLeak(
  text: string,
  ownCompany: string,
  otherCompanies: readonly string[],
): boolean {
  const hay = text.toLowerCase();
  const own = ownCompany.trim().toLowerCase();
  for (const rawOther of otherCompanies) {
    const other = rawOther.trim().toLowerCase();
    if (other.length < 5) continue;
    if (own && (own.includes(other) || other.includes(own))) continue;
    if (hay.includes(other)) return true;
  }
  return false;
}

/**
 * AUTO BEWERB — Step 5: the individualized Anschreiben for ONE company
 * (or a compact batch of up to 3 companies in ONE AI call).
 *
 * Inputs: the analyzed + corrected profile (Step 1), the company's stored
 * ad extraction + the RAW ad text (Step 2, fenced as untrusted data), and
 * the contact person's name when the ad reliably names one. The model may
 * only use provided facts — unknown details are omitted or flagged with
 * [bitte ergänzen: …], never invented (prompt contract + zod validation).
 *
 * The output is the COMPLETE German letter (greeting … body … closing …
 * signature line) — the shape the deterministic PDF folio renderer and the
 * DIN-5008 preview both expect.
 *
 * Individualization: the prompt carries the full structured extraction
 * (every requirement dimension), the stored profile-vs-ad MATCH ANALYSIS
 * (matched / transferable / missing — the same tailoring engine the Step 4
 * CV prompt uses), and the complete fenced advertisement, so every employer
 * gets a genuinely distinct letter grounded in the verified profile — never
 * a generic template with the name swapped.
 *
 * SINGLE-FLIGHT per (user, company): identical concurrent requests
 * (double click, two tabs) share ONE paid provider call (same pattern as
 * generate-cv) — duplicate concurrent generation is prevented.
 *
 * Metered on the existing `cover_letter` quota. The route only RETURNS the
 * letter — persistence (per-company versioned row) happens in the
 * saveDocument server action, so regenerating one company never overwrites
 * another company's letter.
 */

// In-flight single-flight table: one provider call per (user, company).
// Keyed per user+company — results embed user-specific profile context and
// company-specific ad context (never shared across either axis).
const inFlight = new Map<string, Promise<string>>();

/** Plain-text letter output → normalized text (strip fences/quotes the
 *  model sometimes wraps its answer in). */
function normalizeLetterText(raw: string): string {
  let text = raw.trim();
  const fenced = text.match(/^```(?:[a-z]+)?\s*([\s\S]*?)```$/i);
  if (fenced) text = fenced[1].trim();
  if (
    (text.startsWith('"') && text.endsWith('"') && text.length > 2) ||
    (text.startsWith("„") && text.endsWith("“"))
  ) {
    text = text.slice(1, -1).trim();
  }
  return text;
}

const currentTextSchema = z.string().trim().max(16_000);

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
  const pageDaily = await checkRateLimit("auto_bewerb_letter_daily", user.id);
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

  // COMPACT MULTI-COMPANY BATCH PATH (up to 3 cover letters in ONE AI call):
  // Every letter stays strictly company-specific (names the company + cites
  // concrete reasons/offerings from its ad), verified against cross-company
  // leakage, with deterministic per-company template fallback.
  if (Array.isArray(body.companyIds) && body.companyIds.length > 0) {
    const ids = Array.from(
      new Set(
        body.companyIds
          .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
          .map((x) => x.trim()),
      ),
    ).slice(0, LETTER_BATCH_MAX);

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

    const bundles = await Promise.all(ids.map((id) => getAutoBewerbCompany(user.id, id)));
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
    const reserved = await reserveFeatureOp(user.id, "cover_letter", runId);
    if (reserved.outcome === "quota_exhausted") {
      return NextResponse.json(
        { error: "Ihr Anschreiben-AI-Limit ist erreicht.", code: "quota_exhausted" },
        { status: 429 },
      );
    }
    if (reserved.outcome === "feature_disabled") {
      return NextResponse.json(
        { error: "Anschreiben-Generierung ist mit Ihrem aktuellen Tarif nicht verfügbar.", code: "feature_disabled" },
        { status: 403 },
      );
    }
    if (reserved.outcome === "error") {
      return NextResponse.json(
        { error: reserved.message ?? "Quota service temporarily unavailable.", code: "quota_unavailable" },
        { status: 503 },
      );
    }

    const profileName = profile.extracted.candidate?.full_name?.trim() ?? "";
    let accountName = "";
    if (!profileName) {
      const { data: prof } = await createAdminClient()
        .from("profiles")
        .select("full_name")
        .eq("id", user.id)
        .maybeSingle();
      accountName = String((prof as { full_name?: string } | null)?.full_name ?? "").trim();
    }
    const candidateName = profileName || accountName;
    const hasInternship = (profile.extracted.experience ?? []).some((e) => e.type === "internship");
    const explicitMode =
      body.applicationMode === "arbeit" || body.applicationMode === "job"
        ? "arbeit"
        : body.applicationMode === "ausbildung"
          ? "ausbildung"
          : null;
    const applicationMode: "ausbildung" | "arbeit" =
      explicitMode ?? (profile.extracted.preferences?.target === "arbeit" ? "arbeit" : "ausbildung");
    const forcedContext: "ausbildung" | "erfahrung" | undefined =
      explicitMode === "arbeit"
        ? "erfahrung"
        : explicitMode === "ausbildung"
          ? "ausbildung"
          : profile.extracted.preferences?.target === "arbeit"
            ? "erfahrung"
            : undefined;

    const applyingFromAbroad = body.applyingFromAbroad === true;

    const prepared = valid.map((b) => {
      const extract = b.company.ad_extracted;
      const template = selectBestCoverLetterTemplate({
        jobTitle: extract.jobTitle,
        occupation: extract.occupation,
        adRaw: b.company.ad_raw,
        contactPerson: extract.contactPerson,
        hasInternshipExperience: hasInternship,
        forcedContext,
        diversityKey: b.company.id,
      }).template;
      return { bundle: b, extract, template };
    });

    const batchPrompt = buildAutoBewerbLetterBatchPrompt({
      profileText: formatProfileForPrompt(profile.extracted),
      candidateName,
      applicationMode,
      applyingFromAbroad,
      companies: prepared.map((p) => ({
        companyId: p.bundle.company.id,
        extract: p.extract,
        analysis: p.bundle.company.ad_analysis,
        adRaw: compactAdRaw(p.bundle.company.ad_raw),
        template: p.template,
      })),
    });

    const buildFallbackFor = (p: (typeof prepared)[number]) => {
      const resolvedHeader = resolveCompanyHeaderInfo({
        extract: p.extract,
        companyFallback: p.bundle.company.company,
        adRaw: p.bundle.company.ad_raw,
      });
      const fallbackText = buildDeterministicTemplateLetter({
        template: p.template,
        extract: resolvedHeader.contactPerson
          ? { ...p.extract, contactPerson: resolvedHeader.contactPerson }
          : p.extract,
        analysis: p.bundle.company.ad_analysis,
        profile: profile.extracted!,
        candidateName,
        applyingFromAbroad,
      });
      const checked = autoBewerbLetterSchema.safeParse({ text: fallbackText, tone: "professional" });
      if (!checked.success) return null;
      return {
        companyId: p.bundle.company.id,
        letter: {
          ...checked.data,
          templateId: p.template.id,
          templatePage: p.template.page,
          templateTitle: p.template.title,
        },
        source: "template" as const,
      };
    };

    try {
      const genOpts = {
        temperature: 0.3,
        maxTokens: Math.min(2_200, 720 * prepared.length),
        systemPrompt: AUTO_BEWERB_LETTER_BATCH_SYSTEM_PROMPT,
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
        await wait(LETTER_RETRY_DELAY_MS);
        raw = await provider().generateText(
          [{ role: "user", content: batchPrompt }],
          30_000,
          genOpts,
        );
      }

      const parsed = parseJsonObject(raw) as { items?: unknown } | null;
      const rawItems = Array.isArray(parsed?.items) ? parsed.items : [];
      const byId = new Map<string, string>();
      for (const entry of rawItems) {
        if (!entry || typeof entry !== "object") continue;
        const rec = entry as Record<string, unknown>;
        if (typeof rec.companyId === "string" && typeof rec.text === "string") {
          byId.set(rec.companyId.trim(), rec.text);
        }
      }

      const items = prepared
        .map((p) => {
          const ownCompany = String(p.extract.company || p.bundle.company.company || "").trim();
          const resolvedHeader = resolveCompanyHeaderInfo({
            extract: p.extract,
            companyFallback: p.bundle.company.company,
            adRaw: p.bundle.company.ad_raw,
          });
          const otherCompanies = prepared
            .filter((o) => o.bundle.company.id !== p.bundle.company.id)
            .map((o) => String(o.extract.company || o.bundle.company.company || "").trim());

          const aiText = byId.get(p.bundle.company.id);
          if (aiText) {
            const normalized = polishGermanCoverLetter(normalizeLetterText(aiText), {
              applicationMode,
              candidateName,
              contactPerson: resolvedHeader.contactPerson,
            });
            const checked = autoBewerbLetterSchema.safeParse({
              text: normalized,
              tone: "professional",
            });
            if (checked.success && !hasCrossCompanyLeak(checked.data.text, ownCompany, otherCompanies)) {
              return {
                companyId: p.bundle.company.id,
                letter: {
                  ...checked.data,
                  templateId: p.template.id,
                  templatePage: p.template.page,
                  templateTitle: p.template.title,
                },
                source: "ai" as const,
              };
            }
          }
          return buildFallbackFor(p);
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      if (items.length === 0) {
        await releaseFeatureOp(user.id, "cover_letter", runId);
        return NextResponse.json(
          { error: "Das Anschreiben konnte nicht ausgewertet werden. Bitte erneut versuchen.", code: "invalid_ai_output" },
          { status: 502 },
        );
      }

      await completeFeatureOp(user.id, "cover_letter", runId);
      return NextResponse.json({ items }, { headers: rateLimitHeaders(limited) });
    } catch (error) {
      await releaseFeatureOp(user.id, "cover_letter", runId);
      if (isRetryableProviderError(error)) {
        const items = prepared.map(buildFallbackFor).filter((x): x is NonNullable<typeof x> => x !== null);
        if (items.length > 0) {
          console.warn("[auto-bewerb-letter] transient AI outage in batch — served deterministic template fallbacks", {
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
  const currentText = currentTextSchema.safeParse(typeof body.currentText === "string" ? body.currentText : "");
  const current = currentText.success && currentText.data ? currentText.data : undefined;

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

  const profile = await getAutoBewerbProfile(user.id);
  if (!profile?.extracted) {
    return NextResponse.json(
      { error: "Bitte zuerst Ihren Lebenslauf hochladen und prüfen (Schritt 1).", code: "profile_required" },
      { status: 400 },
    );
  }

  const runId = crypto.randomUUID();
  const reserved = await reserveFeatureOp(user.id, "cover_letter", runId);
  if (reserved.outcome === "quota_exhausted") {
    return NextResponse.json(
      { error: "Ihr Anschreiben-AI-Limit ist erreicht.", code: "quota_exhausted" },
      { status: 429 },
    );
  }
  if (reserved.outcome === "feature_disabled") {
    return NextResponse.json(
      { error: "Anschreiben-Generierung ist mit Ihrem aktuellen Tarif nicht verfügbar.", code: "feature_disabled" },
      { status: 403 },
    );
  }
  if (reserved.outcome === "error") {
    return NextResponse.json(
      { error: reserved.message ?? "Quota service temporarily unavailable.", code: "quota_unavailable" },
      { status: 503 },
    );
  }

  // Signature line: the corrected profile's name, falling back to the
  // account's verified name — never invented.
  const profileName = profile.extracted.candidate?.full_name?.trim() ?? "";
  let accountName = "";
  const { data: prof } = await createAdminClient()
    .from("profiles")
    .select("full_name")
    .eq("id", user.id)
    .maybeSingle();
  accountName = String((prof as { full_name?: string } | null)?.full_name ?? "").trim();
  const candidateName = profileName || accountName;

  const explicitMode =
    body.applicationMode === "arbeit" || body.applicationMode === "job"
      ? "arbeit"
      : body.applicationMode === "ausbildung"
        ? "ausbildung"
        : null;
  const applicationMode: "ausbildung" | "arbeit" =
    explicitMode ?? (profile.extracted.preferences?.target === "arbeit" ? "arbeit" : "ausbildung");
  const forcedContext: "ausbildung" | "erfahrung" | undefined =
    explicitMode === "arbeit"
      ? "erfahrung"
      : explicitMode === "ausbildung"
        ? "ausbildung"
        : profile.extracted.preferences?.target === "arbeit"
          ? "erfahrung"
          : undefined;

  const applyingFromAbroad = body.applyingFromAbroad === true;

  // TEMPLATE FOUNDATION (mandatory): the letter is generated FROM one of the
  // 20 professional templates — a manual choice (validated against the library)
  // or the deterministic auto-match. There is no template-free code path.
  const templateId = typeof body.templateId === "string" ? body.templateId.trim() : "";
  let template = templateId ? getCoverLetterTemplate(templateId) : null;
  if (templateId && !template) {
    return NextResponse.json(
      { error: "Unbekannte Vorlage.", code: "unknown_template" },
      { status: 400 },
    );
  }
  if (!template) {
    template = selectBestCoverLetterTemplate({
      jobTitle: extract.jobTitle,
      occupation: extract.occupation,
      adRaw: bundle.company.ad_raw,
      contactPerson: extract.contactPerson,
      hasInternshipExperience: (profile.extracted.experience ?? []).some((e) => e.type === "internship"),
      forcedContext,
      diversityKey: companyId,
    }).template;
  }

  const prompt = buildAutoBewerbLetterPrompt({
    profileText: formatProfileForPrompt(profile.extracted),
    adFenced: fenceAdText(compactAdRaw(bundle.company.ad_raw)),
    extract,
    analysis: bundle.company.ad_analysis,
    candidateName,
    currentText: current,
    applicationMode,
    applyingFromAbroad,
    template,
  });

  // Single-flight is keyed per template + mode as well: switching mode or template
  // is a different generation and must not receive a cached result of another one.
  const sfKey = `${user.id}\u0000${companyId}\u0000${template.id}\u0000${applicationMode}\u0000${applyingFromAbroad ? "abroad" : "local"}`;
  let work = inFlight.get(sfKey);
  if (!work) {
    work = (async () => {
      try {
        const genOpts = {
          temperature: 0.3,
          maxTokens: LETTER_MAX_TOKENS,
          systemPrompt: AUTO_BEWERB_LETTER_SYSTEM_PROMPT,
        };
        try {
          return await provider().generateText(
            [{ role: "user", content: prompt }],
            30_000,
            genOpts,
          );
        } catch (firstError) {
          if (!isRetryableProviderError(firstError)) throw firstError;
          await wait(LETTER_RETRY_DELAY_MS);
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

  const resolvedHeader = resolveCompanyHeaderInfo({
    extract,
    companyFallback: bundle.company.company,
    adRaw: bundle.company.ad_raw,
  });
  const effectiveExtract = resolvedHeader.contactPerson
    ? { ...extract, contactPerson: resolvedHeader.contactPerson }
    : extract;

  try {
    const raw = await work;
    const text = polishGermanCoverLetter(normalizeLetterText(raw), {
      applicationMode,
      candidateName,
      contactPerson: resolvedHeader.contactPerson,
    });
    const checked = autoBewerbLetterSchema.safeParse({ text, tone: "professional" });
    if (!checked.success) {
      await releaseFeatureOp(user.id, "cover_letter", runId);
      return NextResponse.json(
        { error: "Das Anschreiben konnte nicht ausgewertet werden. Bitte erneut versuchen.", code: "invalid_ai_output" },
        { status: 502 },
      );
    }
    await completeFeatureOp(user.id, "cover_letter", runId);
    // Trace: the letter carries the original template it was generated from
    // (id + ORIGINAL PDF page) — persisted with the document, shown in the UI.
    return NextResponse.json(
      {
        letter: {
          ...checked.data,
          templateId: template!.id,
          templatePage: template!.page,
          templateTitle: template!.title,
        },
      },
      { headers: rateLimitHeaders(limited) },
    );
  } catch (error) {
    await releaseFeatureOp(user.id, "cover_letter", runId);
    if (isRetryableProviderError(error)) {
      const fallbackText = buildDeterministicTemplateLetter({
        template: template!,
        extract: effectiveExtract,
        analysis: bundle.company.ad_analysis,
        profile: profile.extracted,
        candidateName,
        applyingFromAbroad,
      });
      const checkedFallback = autoBewerbLetterSchema.safeParse({
        text: fallbackText,
        tone: "professional",
      });
      if (checkedFallback.success) {
        console.warn("[auto-bewerb-letter] transient AI outage — served deterministic template fallback", {
          code: (error as AIProviderError).code,
          templateId: template!.id,
        });
        return NextResponse.json(
          {
            letter: {
              ...checkedFallback.data,
              templateId: template!.id,
              templatePage: template!.page,
              templateTitle: template!.title,
            },
            source: "template",
          },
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
