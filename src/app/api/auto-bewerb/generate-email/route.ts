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
  buildAutoBewerbEmailTemplatePrompt,
} from "@/lib/auto-bewerb/prompts";
import { buildDeterministicEmailDraft } from "@/lib/auto-bewerb/email-fallback";
import { isSessionProfileActive } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getAutoBewerbProfile } from "@/lib/auto-bewerb/engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const EMAIL_MAX_TOKENS = 350;
const EMAIL_RETRY_DELAY_MS = 600;

function isRetryableProviderError(error: unknown): boolean {
  return error instanceof AIProviderError && error.retryable;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * AUTO BEWERB — Step 6: AI draft for the SHARED application e-mail template.
 *
 * ONE reusable, tokenized ({{company_name}} / {{position}} / {{contact_person}})
 * German e-mail template per user — the result is a SUGGESTION for the global
 * template, applied to EVERY company (incl. newly added ones). This route
 * therefore takes NO company input: the template must stay company-neutral,
 * and the per-company facts are substituted by the send engine at send time
 * (missing values stay empty — nothing is invented).
 *
 * The server never persists — the UI puts the draft into the template
 * editor and the user saves it explicitly. Metered on the existing
 * `email_drafts` quota. On transient AI outages, falls back seamlessly to a
 * grounded deterministic German template (releasing the AI quota).
 */

const attachmentNamesSchema = z.array(z.string().trim().max(255)).max(10);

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
  // One parse, fallback [] — a missing/invalid field is simply "no shared
  // documents", never a crash (the template prompt degrades gracefully).
  const parsedNames = attachmentNamesSchema.safeParse(body.attachmentNames ?? []);
  const sharedAttachmentNames = parsedNames.success ? parsedNames.data : [];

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

  // The verified candidate profile grounds the motivation — never invented
  // facts (a missing profile yields an explicit "no data" marker).
  const profile = await getAutoBewerbProfile(user.id);
  const applicationMode: "ausbildung" | "arbeit" =
    body.applicationMode === "arbeit" || body.applicationMode === "job"
      ? "arbeit"
      : body.applicationMode === "ausbildung"
        ? "ausbildung"
        : profile?.extracted?.preferences?.target === "arbeit"
          ? "arbeit"
          : "ausbildung";

  const applyingFromAbroad = body.applyingFromAbroad === true;

  const prompt =
    buildAutoBewerbEmailTemplatePrompt({ sharedAttachmentNames, applicationMode, applyingFromAbroad }) +
    `\n\n${formatProfileForPrompt(profile?.extracted ?? null)}`;

  const genOpts = {
    temperature: 0.3,
    maxTokens: EMAIL_MAX_TOKENS,
    systemPrompt: AUTO_BEWERB_EMAIL_SYSTEM_PROMPT,
  };

  try {
    let raw: string;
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
    const parsed = studioEmailDraftSchema.safeParse(parseJsonObject(raw));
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
      console.warn("[auto-bewerb-email] transient AI outage — served deterministic template fallback", {
        code: (error as AIProviderError).code,
      });
      return NextResponse.json(
        { ...fallback, source: "template" },
        { headers: rateLimitHeaders(limited) },
      );
    }
    return NextResponse.json(
      { error: sanitizePublicError(error, "AI request failed.") },
      { status: 400 },
    );
  }
}
