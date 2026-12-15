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
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  buildAutoBewerbLetterPrompt,
  fenceAdText,
  AUTO_BEWERB_LETTER_SYSTEM_PROMPT,
} from "@/lib/auto-bewerb/prompts";
import { autoBewerbLetterSchema } from "@/lib/auto-bewerb/schema";
import { getAutoBewerbCompany, getAutoBewerbProfile } from "@/lib/auto-bewerb/engine";
import { AIProviderError } from "@/lib/ai-provider";
import { getCoverLetterTemplate } from "@/lib/auto-bewerb/letter-templates";
import { selectBestCoverLetterTemplate } from "@/lib/auto-bewerb/letter-template-match";
import { buildDeterministicTemplateLetter } from "@/lib/auto-bewerb/letter-fallback";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Compact raw ad excerpt for the letter prompt: the full structured
 *  extraction + match analysis already carry every requirement, so huge
 *  raw ads do not need to burn thousands of input tokens. */
const LETTER_RAW_AD_MAX_CHARS = 2_200;
const LETTER_MAX_TOKENS = 700;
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

/**
 * AUTO BEWERB — Step 5: the individualized Anschreiben for ONE company.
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
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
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

  // TEMPLATE FOUNDATION (mandatory): the letter is generated FROM one of the
  // 50 original templates — a manual choice (validated against the library)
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
    }).template;
  }

  const prompt = buildAutoBewerbLetterPrompt({
    profileText: formatProfileForPrompt(profile.extracted),
    adFenced: fenceAdText(compactAdRaw(bundle.company.ad_raw)),
    extract,
    analysis: bundle.company.ad_analysis,
    candidateName,
    currentText: current,
    template,
  });

  // Single-flight is keyed per template as well: a manual template switch is
  // a different generation and must not receive a cached result of another one.
  const sfKey = `${user.id}\u0000${companyId}\u0000${template.id}`;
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

  try {
    const raw = await work;
    const text = normalizeLetterText(raw);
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
        extract,
        analysis: bundle.company.ad_analysis,
        profile: profile.extracted,
        candidateName,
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
      { error: error instanceof Error ? error.message : "AI request failed." },
      { status: 400 },
    );
  }
}
