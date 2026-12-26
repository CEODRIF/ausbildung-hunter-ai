import { NextResponse } from "next/server";
import { z } from "zod";
import { provider } from "@/lib/ai-service";
import {
  completeFeatureOp,
  releaseFeatureOp,
  reserveFeatureOp,
} from "@/lib/billing/entitlement-service";
import { checkRateLimit, rateLimitHeaders, tooManyRequests } from "@/lib/rate-limit";
import { parseJsonObject } from "@/lib/studio/prompts";
import { studioEmailDraftSchema } from "@/lib/studio/schema";
import { formatProfileForPrompt } from "@/lib/templates/cover-letter";
import { AIProviderError } from "@/lib/ai-provider";
import { sanitizePublicError } from "@/lib/ai-security";
import {
  AUTO_BEWERB_EMAIL_SYSTEM_PROMPT,
  AUTO_BEWERB_EMAIL_VARIANTS_SYSTEM_PROMPT,
  buildAutoBewerbEmailTemplatePrompt,
  buildAutoBewerbEmailVariantsPrompt,
} from "@/lib/auto-bewerb/prompts";
import { buildDeterministicEmailDraft } from "@/lib/auto-bewerb/email-fallback";
import { getEmailTemplatesForMode } from "@/lib/auto-bewerb/email-templates";
import { generateEmailJsonWithIdleKeys } from "@/lib/auto-bewerb/idle-ai-keys";
import { isSessionProfileActive } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getAutoBewerbProfile } from "@/lib/auto-bewerb/engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const EMAIL_MAX_TOKENS = 350;
const EMAIL_VARIANTS_MAX_TOKENS = 850;
const EMAIL_RETRY_DELAY_MS = 600;

function isRetryableProviderError(error: unknown): boolean {
  return error instanceof AIProviderError && error.retryable;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const attachmentNamesSchema = z.array(z.string().trim().max(255)).max(10);
const emailVariantsSchema = z.object({
  variants: z.array(studioEmailDraftSchema).min(1).max(6),
});

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !(await isSessionProfileActive(supabase, user.id))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const limited = await checkRateLimit("auto_bewerb_ai", user.id);
  if (!limited.allowed) return tooManyRequests(limited);

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const parsedNames = attachmentNamesSchema.safeParse(body.attachmentNames ?? []);
  const sharedAttachmentNames = parsedNames.success ? parsedNames.data : [];
  const rawVariantCount = Number(body.variantCount ?? 1);
  const multiVariantMode = Number.isFinite(rawVariantCount) && rawVariantCount >= 2;
  const variantCount = multiVariantMode ? Math.min(5, Math.max(2, Math.floor(rawVariantCount))) : 1;

  const runId = crypto.randomUUID();
  const reserved = await reserveFeatureOp(user.id, "email_drafts", runId);
  if (reserved.outcome === "quota_exhausted") {
    return NextResponse.json(
      { error: "Ihr E-Mail-AI-Limit ist erreicht.", code: "quota_exhausted" },
      { status: 429 },
    );
  }
  if (reserved.outcome === "feature_disabled") {
    return NextResponse.json(
      { error: "E-Mail-Entwürfe sind mit Ihrem aktuellen Tarif nicht verfügbar.", code: "feature_disabled" },
      { status: 403 },
    );
  }
  if (reserved.outcome === "error") {
    return NextResponse.json(
      { error: reserved.message ?? "Quota service temporarily unavailable.", code: "quota_unavailable" },
      { status: 503 },
    );
  }

  const profile = await getAutoBewerbProfile(user.id);
  const applicantGender = profile?.extracted?.candidate?.gender ?? null;
  const applicationMode: "ausbildung" | "arbeit" =
    body.applicationMode === "arbeit" || body.applicationMode === "job"
      ? "arbeit"
      : body.applicationMode === "ausbildung"
        ? "ausbildung"
        : profile?.extracted?.preferences?.target === "arbeit"
          ? "arbeit"
          : "ausbildung";

  const applyingFromAbroad = body.applyingFromAbroad === true;
  const profileBlock = formatProfileForPrompt(profile?.extracted ?? null);

  const prompt = multiVariantMode
    ? buildAutoBewerbEmailVariantsPrompt({
        sharedAttachmentNames,
        applicationMode,
        applyingFromAbroad,
        variantCount,
        gender: applicantGender,
      }) + `\n\n${profileBlock}`
    : buildAutoBewerbEmailTemplatePrompt({
        sharedAttachmentNames,
        applicationMode,
        applyingFromAbroad,
        gender: applicantGender,
      }) + `\n\n${profileBlock}`;

  const genOpts = {
    temperature: multiVariantMode ? 0.45 : 0.3,
    maxTokens: multiVariantMode ? EMAIL_VARIANTS_MAX_TOKENS : EMAIL_MAX_TOKENS,
    systemPrompt: multiVariantMode
      ? AUTO_BEWERB_EMAIL_VARIANTS_SYSTEM_PROMPT
      : AUTO_BEWERB_EMAIL_SYSTEM_PROMPT,
  };

  try {
    let raw: string;
    // Prefer idle/least-loaded Gemini keys first (GEMINI_GROUNDING_API_KEY →
    // GEMINI_SMART_INPUT_API_KEY → GEMINI_API_KEY) so the primary AI_API_KEY
    // stays free for CV & cover letter generation.
    const idleResult = await generateEmailJsonWithIdleKeys({
      systemPrompt: genOpts.systemPrompt,
      userPrompt: prompt,
      maxTokens: genOpts.maxTokens,
      temperature: genOpts.temperature,
      timeoutMs: 15_000,
    });
    if (idleResult) {
      raw = idleResult.text;
    } else {
      try {
        raw = await provider().generateText(
          [{ role: "user", content: prompt }],
          25_000,
          genOpts,
        );
      } catch (firstError) {
        if (!isRetryableProviderError(firstError)) throw firstError;
        await wait(EMAIL_RETRY_DELAY_MS);
        raw = await provider().generateText(
          [{ role: "user", content: prompt }],
          15_000,
          genOpts,
        );
      }
    }

    const parsedJson = parseJsonObject(raw);
    if (multiVariantMode) {
      const parsedMulti = emailVariantsSchema.safeParse(parsedJson);
      if (parsedMulti.success) {
        await completeFeatureOp(user.id, "email_drafts", runId);
        const first = parsedMulti.data.variants[0];
        return NextResponse.json(
          { subject: first.subject, body: first.body, variants: parsedMulti.data.variants },
          { headers: rateLimitHeaders(limited) },
        );
      }
      // Graceful fallback if the model returned a single { subject, body } object:
      const parsedSingleFallback = studioEmailDraftSchema.safeParse(parsedJson);
      if (parsedSingleFallback.success) {
        await completeFeatureOp(user.id, "email_drafts", runId);
        const curated = getEmailTemplatesForMode(applicationMode)
          .slice(0, variantCount - 1)
          .map((t) => ({ subject: t.subject, body: t.body }));
        return NextResponse.json(
          {
            ...parsedSingleFallback.data,
            variants: [parsedSingleFallback.data, ...curated],
          },
          { headers: rateLimitHeaders(limited) },
        );
      }
      await releaseFeatureOp(user.id, "email_drafts", runId);
      return NextResponse.json(
        { error: "E-Mail-Vorlage konnte nicht ausgewertet werden. Bitte erneut versuchen.", code: "invalid_ai_output" },
        { status: 502 },
      );
    }

    const parsed = studioEmailDraftSchema.safeParse(parsedJson);
    if (!parsed.success) {
      await releaseFeatureOp(user.id, "email_drafts", runId);
      return NextResponse.json(
        { error: "E-Mail-Vorlage konnte nicht ausgewertet werden. Bitte erneut versuchen.", code: "invalid_ai_output" },
        { status: 502 },
      );
    }
    await completeFeatureOp(user.id, "email_drafts", runId);
    return NextResponse.json(parsed.data, { headers: rateLimitHeaders(limited) });
  } catch (error) {
    await releaseFeatureOp(user.id, "email_drafts", runId);
    if (isRetryableProviderError(error)) {
      const fallback = buildDeterministicEmailDraft({
        profile: profile?.extracted ?? null,
        sharedAttachmentNames,
        applicationMode,
        applyingFromAbroad,
      });
      const curatedVariants = multiVariantMode
        ? [
            fallback,
            ...getEmailTemplatesForMode(applicationMode)
              .slice(0, variantCount - 1)
              .map((t) => ({ subject: t.subject, body: t.body })),
          ]
        : undefined;
      console.warn("[auto-bewerb-email] transient AI outage — served deterministic template fallback", {
        code: (error as AIProviderError).code,
      });
      return NextResponse.json(
        { ...fallback, ...(curatedVariants ? { variants: curatedVariants } : {}), source: "template" },
        { headers: rateLimitHeaders(limited) },
      );
    }
    return NextResponse.json(
      { error: sanitizePublicError(error, "AI request failed.") },
      { status: 400 },
    );
  }
}
