import Link from "next/link";
import { redirect } from "next/navigation";

import { Card } from "@/components/ui";
import { Icon } from "@/components/icon";
import { getCurrentUserAndProfile } from "@/lib/auth";
import {
  COMMERCIAL_PLAN_IDS,
  COMMERCIAL_PLANS,
  FEATURE_QUOTA_KIND,
  canonicalCommercialPlanId,
  type CommercialPlanId,
  type FeatureId,
} from "@/lib/billing/commercial-plans";
import { PLUS_PRO_FEATURE_LIMITS } from "@/lib/billing/plans";
import {
  ALL_FEATURE_IDS,
  UPLOAD_PLATFORM_CAP_MB,
  getBillingStatus,
  type BillingStatus,
} from "@/lib/billing/entitlement-service";
import {
  getPaymentHistory,
  type GetPaymentHistoryResult,
} from "@/lib/billing/payment-history";
import {
  BILLING_WHATSAPP_NUMBER_DISPLAY,
  buildBillingWhatsAppUrl,
} from "@/lib/billing/whatsapp";
import {
  DAILY_EMAIL_SENDING_LIMIT,
  getUsageSnapshot,
  type UsageSnapshot,
} from "@/lib/email-campaigns";
import { localeForLang, type TranslateVars } from "@/lib/i18n/core";
import { getServerT, getRequestLang } from "@/lib/i18n/server";
import {
  QuotaIndicator,
  makeQuotaLabels,
  quotaDataFromEntitlement,
} from "@/components/quota-indicator";

import { TrialActivationForm } from "./trial-activation-form";

/** Per-feature unit noun for the shared indicator (quota.* keys). */
const BILLING_FEATURE_UNIT: Partial<Record<FeatureId, string>> = {
  ai_assistant: "unitAi",
  email_drafts: "unitEmailDrafts",
  cover_letter: "unitCoverLetters",
  resume_ai: "unitResumes",
  scanner: "unitScans",
  deckblatt: "unitDesigns",
  opportunity_search: "unitSearches",
  saved_opportunities: "unitSavedOpportunities",
  saved_applications: "unitSavedApplications",
  automation: "unitEmails",
};

/** Retired UI surfaces removed from the platform navigation (AI chat, legacy
 *  email drafts, gross-to-net calculator) — kept out of the live usage cards
 *  so users only see the real tools active on the site today. */
const RETIRED_UI_FEATURES = new Set<FeatureId>([
  "ai_assistant",
  "email_drafts",
  "salary_calculator",
]);

export const dynamic = "force-dynamic";

/** Plain (non-component) helper: remaining time until the persisted period
 *  end, measured with the server clock (fresh per request — the page is
 *  force-dynamic, so no client cache is involved). The impure `Date.now()`
 *  lives HERE, outside the component body, so render stays pure under
 *  react-hooks/purity. */
function remainingLabel(
  t: (path: string, vars?: TranslateVars) => string,
  endMs: number | null,
): string {
  if (endMs === null) return "—";
  const ms = Math.max(0, endMs - Date.now());
  const days = Math.floor(ms / 86_400_000);
  if (days >= 1) return t("billing.offers.remainingDays", { days });
  const hours = Math.max(1, Math.ceil(ms / 3_600_000));
  return t("billing.offers.remainingHours", { hours });
}

/**
 * Builds accurate, localized plan specifications reflecting the ACTUAL live
 * platform limits & tools today:
 *  - Paid plans (`premium_10d` → `plus`, `premium_monthly` → `pro`) pull from
 *    `PLUS_PRO_FEATURE_LIMITS` (unlimited Search, unlimited CVs & 20 DIN 5008
 *    Cover Letters, 15/30 Deckblatt Studio designs/day, 20/60 Scanner runs,
 *    200/500 saved items, 10 MB uploads) + the live Auto-Bewerb daily sending
 *    capacity (`DAILY_EMAIL_SENDING_LIMIT = 100/day` for Ausbildung & Arbeit
 *    via Gmail & Outlook/Hotmail).
 *  - Free 72h Trial pulls directly from `COMMERCIAL_PLANS.trial.featureLimits`.
 */
function buildPlanSpecs(
  planId: CommercialPlanId,
  t: (path: string, vars?: TranslateVars) => string,
): Array<{ text: string; included: boolean }> {
  if (planId === "trial") {
    const fl = COMMERCIAL_PLANS.trial.featureLimits;
    const uploadCap = Math.min(
      fl.upload ?? UPLOAD_PLATFORM_CAP_MB,
      UPLOAD_PLATFORM_CAP_MB,
    );
    const automationLimit = fl.automation ?? 5;
    return [
      {
        text: t("billing.offers.specTrialAutomation", {
          limit: automationLimit,
        }),
        included: automationLimit > 0,
      },
      {
        text: t("billing.offers.specSearch", {
          limit: fl.opportunity_search ?? 50,
        }),
        included: true,
      },
      {
        text: t("billing.offers.specCoverLetter", {
          limit: fl.cover_letter ?? 3,
        }),
        included: true,
      },
      {
        text: t("billing.offers.specCvAndScan", {
          cv: fl.resume_ai ?? 3,
          scans: fl.scanner ?? 1,
        }),
        included: true,
      },
      {
        text: t("billing.offers.specDeckblatt", { limit: fl.deckblatt ?? 5 }),
        included: true,
      },
      {
        text: t("billing.offers.specSaved", {
          limit: fl.saved_opportunities ?? 20,
        }),
        included: true,
      },
      {
        text: t("billing.offers.specUpload", { mb: uploadCap }),
        included: true,
      },
      {
        text: t("billing.offers.specTrialOnce"),
        included: true,
      },
    ];
  }

  const tier = planId === "premium_10d" ? "plus" : "pro";
  const limits = PLUS_PRO_FEATURE_LIMITS[tier];
  const uploadCap = Math.min(
    limits.upload ?? UPLOAD_PLATFORM_CAP_MB,
    UPLOAD_PLATFORM_CAP_MB,
  );

  return [
    {
      text: t("billing.offers.specAutomation", {
        limit: DAILY_EMAIL_SENDING_LIMIT,
      }),
      included: true,
    },
    {
      text: t("billing.offers.specUnlimitedSearch"),
      included: true,
    },
    {
      text: t("billing.offers.specUnlimitedDocs"),
      included: true,
    },
    {
      text: t("billing.offers.specDeckblatt", {
        limit: limits.deckblatt ?? 15,
      }),
      included: true,
    },
    {
      text: t("billing.offers.specScannerOnly", {
        scans: limits.scanner ?? 20,
      }),
      included: true,
    },
    {
      text: t("billing.offers.specSaved", {
        limit: limits.saved_opportunities ?? 200,
      }),
      included: true,
    },
    {
      text: t("billing.offers.specUpload", { mb: uploadCap }),
      included: true,
    },
    {
      text: t("billing.offers.specNoAutoRenew"),
      included: true,
    },
  ];
}

/**
 * Billing & plans — `/settings/billing`.
 *
 * Lightweight, server-rendered subscription hub aligned with the active
 * platform tools:
 *  - `getBillingStatus(user.id)` resolves the active plan and feature meters
 *    server-side (fail-closed on lookup errors while keeping static offers visible).
 *  - `getUsageSnapshot(user.id)` synchronizes the live daily email sending
 *    meter (`0 / 100`) with `/dashboard` and `/settings/usage`.
 *  - Offer cards and every displayed limit come strictly from `COMMERCIAL_PLANS`
 *    and `PLUS_PRO_FEATURE_LIMITS` (never client-supplied parameters or body input).
 *  - Free 72h trial activates via `<TrialActivationForm />` (server-checked).
 *  - Paid plans (`Premium 10 Days` & `Premium Monthly`) purchase directly via a
 *    prominent wide WhatsApp CTA (`+212 701-217861`) pre-filled with the chosen
 *    plan, price, and the user's verified account email.
 */
export default async function BillingSettingsPage() {
  const { user, profile } = await getCurrentUserAndProfile();
  if (!user || !profile || profile.account_status !== "active")
    redirect("/login");

  const [t, lang, billing, history, dailyEmailUsage] = await Promise.all([
    getServerT(),
    getRequestLang(),
    getBillingStatus(user.id).catch((): BillingStatus | null => null),
    getPaymentHistory(user.id).catch(
      (): GetPaymentHistoryResult => ({ ok: false, error: "failed" }),
    ),
    getUsageSnapshot(user.id).catch((): UsageSnapshot | null => null),
  ]);
  const locale = localeForLang(lang);

  const priceUsd = (cents: number) =>
    `$${(cents / 100).toLocaleString(locale, {
      minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
      maximumFractionDigits: 2,
    })}`;

  const formatDate = (ms: number | null) =>
    ms !== null ? new Date(ms).toLocaleDateString(locale) : "—";

  const durationLabel = (planId: CommercialPlanId) => {
    const duration = COMMERCIAL_PLANS[planId].duration;
    switch (duration.kind) {
      case "fixed_hours":
        return t("billing.offers.durationHours", { hours: duration.hours });
      case "fixed_days":
        return t("billing.offers.durationDays", { days: duration.days });
      case "calendar_month":
        return t("billing.offers.durationCalendarMonth");
      case "none":
        return t("billing.offers.durationForever");
      default:
        return "—";
    }
  };

  const planTagline = (planId: CommercialPlanId) => {
    switch (planId) {
      case "trial":
        return t("billing.offers.taglineTrial");
      case "premium_10d":
        return t("billing.offers.tagline10d");
      case "premium_monthly":
        return t("billing.offers.taglineMonthly");
    }
  };

  const statusKey =
    billing?.status === "active"
      ? "statusActive"
      : billing?.status === "canceled"
        ? "statusCanceled"
        : billing?.status === "expired"
          ? "statusExpired"
          : "statusNone";

  // Server-derived active offer card mapping: plus → premium_10d,
  // pro → premium_monthly, commercial ids → themselves, else null.
  const canonicalPlan =
    billing !== null && billing.status === "active"
      ? canonicalCommercialPlanId(billing.planId)
      : null;

  const hasActivePaidPlan =
    canonicalPlan === "premium_10d" || canonicalPlan === "premium_monthly";

  const activeFeatureIds = ALL_FEATURE_IDS.filter(
    (fid) => !RETIRED_UI_FEATURES.has(fid),
  );

  const hasMeteredUsage =
    billing !== null &&
    activeFeatureIds.some((fid) => {
      const kind = FEATURE_QUOTA_KIND[fid];
      if (kind === "none" || kind === "static_mb") return false;
      const entitlement = billing.features[fid];
      return (
        entitlement !== undefined &&
        entitlement.limit !== null &&
        entitlement.limit !== 0
      );
    });

  const generalWhatsAppUrl = buildBillingWhatsAppUrl({
    lang,
    userEmail: user.email,
  });

  const usageCell = (fid: (typeof ALL_FEATURE_IDS)[number]) => {
    const entitlement = billing!.features[fid];
    if (!entitlement) return <span className="text-xs text-muted">—</span>;
    const kind = FEATURE_QUOTA_KIND[fid];
    if (kind === "none")
      return (
        <span className="text-xs text-muted">{t("billing.usage.noLimit")}</span>
      );
    if (kind === "static_mb") {
      const mb =
        entitlement.limit !== null
          ? Math.min(entitlement.limit, UPLOAD_PLATFORM_CAP_MB)
          : null;
      return (
        <span className="text-xs font-semibold text-ink-soft">
          {mb !== null ? `${mb} MB` : "—"}
        </span>
      );
    }
    // Sync Auto-Bewerb daily sending display with the live 100/day snapshot
    // shown on /dashboard and /settings/usage.
    if (fid === "automation" && dailyEmailUsage && hasActivePaidPlan) {
      return (
        <QuotaIndicator
          variant="bar"
          data={{
            used: dailyEmailUsage.emails_sent,
            limit: dailyEmailUsage.daily_limit,
            remaining: dailyEmailUsage.remaining,
          }}
          unit={t("quota.unitEmails")}
          resetLabel={t("quota.resetsDaily")}
          labels={makeQuotaLabels(t)}
          upgradeHint={t("quota.upgrade")}
        />
      );
    }
    const data = quotaDataFromEntitlement(entitlement);
    const unitKey = BILLING_FEATURE_UNIT[fid] ?? "unitDocuments";
    const resetKey =
      kind === "per_day"
        ? "resetsDaily"
        : kind === "per_cycle"
          ? "resetsOnExpiry"
          : "noReset";
    return (
      <QuotaIndicator
        variant="bar"
        data={data}
        unit={t(`quota.${unitKey}`)}
        resetLabel={t(`quota.${resetKey}`)}
        labels={makeQuotaLabels(t)}
        upgradeHint={t("quota.upgrade")}
      />
    );
  };

  return (
    <div className="px-4 py-6 sm:px-6 lg:px-10">
      <div className="mx-auto max-w-5xl space-y-6">
        {/* ----------------------------------------- Hero & Current Plan */}
        <section className="rounded-3xl border border-line bg-surface p-5 shadow-[var(--shadow-card)] sm:p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <p className="text-xs font-bold uppercase tracking-[0.12em] text-accent">
                {t("billing.offers.sectionTitle")}
              </p>
              <h1 className="text-2xl font-extrabold tracking-tight text-ink sm:text-[1.7rem]">
                {t("billing.offers.heroTitle")}
              </h1>
              <p className="max-w-2xl text-sm leading-6 text-muted">
                {t("billing.offers.heroSubtitle")}
              </p>
            </div>

            {billing !== null && (
              <div className="flex shrink-0 flex-col items-start gap-1.5 rounded-2xl border border-line bg-surface-2/70 px-4 py-3 sm:items-end">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-semibold text-muted">
                    {t("billing.currentPlan.title")}:
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                      billing.status === "active"
                        ? "bg-success-soft text-success"
                        : "bg-surface text-muted"
                    }`}
                  >
                    {t(`billing.currentPlan.${statusKey}`)}
                  </span>
                </div>
                <p className="text-base font-extrabold text-ink">
                  {billing.planLabel}
                </p>
                {billing.status === "active" && (
                  <p className="text-xs font-semibold text-success">
                    {t("billing.currentPlan.remaining")}:{" "}
                    {billing.periodEndMs === null
                      ? t("billing.offers.durationForever")
                      : remainingLabel(t, billing.periodEndMs)}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Compact persisted subscription metadata strip */}
          {billing !== null && (
            <dl className="mt-5 grid grid-cols-2 gap-3 border-t border-line pt-4 sm:grid-cols-4">
              <div className="rounded-xl bg-surface-2/60 px-3 py-2">
                <dt className="text-[11px] text-muted">
                  {t("billing.currentPlan.periodStart")}
                </dt>
                <dd className="mt-0.5 text-xs font-bold text-ink">
                  {formatDate(billing.periodStartMs)}
                </dd>
              </div>
              <div className="rounded-xl bg-surface-2/60 px-3 py-2">
                <dt className="text-[11px] text-muted">
                  {t("billing.currentPlan.periodEnd")}
                </dt>
                <dd className="mt-0.5 text-xs font-bold text-ink">
                  {billing.status === "active" && billing.periodEndMs === null
                    ? t("billing.offers.durationForever")
                    : formatDate(billing.periodEndMs)}
                </dd>
              </div>
              <div className="rounded-xl bg-surface-2/60 px-3 py-2">
                <dt className="text-[11px] text-muted">
                  {t("billing.currentPlan.remaining")}
                </dt>
                <dd className="mt-0.5 text-xs font-bold text-ink">
                  {billing.status === "active"
                    ? billing.periodEndMs === null
                      ? t("billing.offers.durationForever")
                      : remainingLabel(t, billing.periodEndMs)
                    : "—"}
                </dd>
              </div>
              <div className="rounded-xl bg-surface-2/60 px-3 py-2">
                <dt className="text-[11px] text-muted">
                  {t("billing.currentPlan.trial")}
                </dt>
                <dd className="mt-0.5 text-xs font-bold text-ink">
                  {billing.trialUsed
                    ? t("billing.currentPlan.trialUsed")
                    : t("billing.currentPlan.trialNotUsed")}
                </dd>
              </div>
            </dl>
          )}

          {billing?.lookupFailed ? (
            <p className="mt-3 rounded-xl border border-warning/30 bg-warning-soft px-3.5 py-2.5 text-xs font-medium leading-5 text-warning">
              {t("billing.currentPlan.lookupFailed")}
            </p>
          ) : billing?.mockPaymentsEnabled ? (
            <p className="mt-3 rounded-xl border border-warning/30 bg-warning-soft px-3.5 py-2.5 text-xs font-medium leading-5 text-warning">
              {t("billing.checkout.demoBanner")} —{" "}
              {t("billing.checkout.simulatedNotice")}
            </p>
          ) : null}
        </section>

        {/* Degraded lookup warning (offers remain visible below) */}
        {billing === null && (
          <Card className="border-warning/30 bg-warning-soft p-5">
            <p className="text-sm font-bold text-warning">
              {t("billing.offers.errorTitle")}
            </p>
            <p className="mt-1 text-xs leading-5 text-warning">
              {t("billing.offers.errorBody")}
            </p>
            <Link
              href="/settings/billing"
              className="mt-2 inline-block text-xs font-semibold text-warning underline"
            >
              {t("billing.offers.retry")}
            </Link>
          </Card>
        )}

        {/* -------------------------------------------- Plan Offer Cards */}
        <section aria-label={t("billing.offers.sectionTitle")}>
          <div className="grid gap-5 lg:grid-cols-3">
            {COMMERCIAL_PLAN_IDS.map((planId) => {
              const plan = COMMERCIAL_PLANS[planId];
              // Server-derived only: persisted row's plan while active.
              const isCurrent = canonicalPlan === planId;
              const isFeatured = planId === "premium_monthly" && !isCurrent;
              const priceLabel =
                plan.priceCents === 0
                  ? t("billing.offers.freePrice")
                  : priceUsd(plan.priceCents);
              const specs = buildPlanSpecs(planId, t);
              const whatsAppHref = buildBillingWhatsAppUrl({
                lang,
                planTitle: plan.marketing.title,
                priceLabel,
                userEmail: user.email,
              });

              return (
                <Card
                  key={planId}
                  className={`relative flex flex-col p-5 transition-shadow duration-200 hover:shadow-[var(--shadow-float)] ${
                    isCurrent
                      ? "border-success ring-1 ring-success/30"
                      : isFeatured
                        ? "border-accent/60 ring-1 ring-accent/20"
                        : "border-line"
                  }`}
                >
                  {/* Top Header + Badge */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-lg font-extrabold tracking-tight text-ink">
                        {plan.marketing.title}
                      </h3>
                      <p className="mt-1 text-xs leading-5 text-muted">
                        {planTagline(planId)}
                      </p>
                    </div>
                    {isCurrent ? (
                      <span className="shrink-0 rounded-full bg-success-soft px-2.5 py-1 text-[10px] font-bold text-success">
                        {t("billing.offers.yourActivePlan")}
                      </span>
                    ) : isFeatured ? (
                      <span className="shrink-0 rounded-full bg-accent px-2.5 py-1 text-[10px] font-bold text-white">
                        {t("billing.offers.bestValue")}
                      </span>
                    ) : null}
                  </div>

                  {/* Price & Duration */}
                  <div className="mt-5 flex items-baseline gap-2 border-b border-line pb-4">
                    <span className="text-3xl font-black tracking-tight text-ink">
                      {priceLabel}
                    </span>
                    <span className="text-xs font-semibold text-muted">
                      / {durationLabel(planId)}
                    </span>
                  </div>

                  {/* Persisted active window details */}
                  {isCurrent && billing !== null && (
                    <div className="mt-4 space-y-1 rounded-xl border border-success/25 bg-success-soft/50 px-3.5 py-2.5 text-[11px] leading-5">
                      <p className="text-muted">
                        {t("billing.currentPlan.periodStart")}:{" "}
                        <span className="font-semibold text-ink">
                          {formatDate(billing.periodStartMs)}
                        </span>
                      </p>
                      <p className="text-muted">
                        {t("billing.currentPlan.periodEnd")}:{" "}
                        <span className="font-semibold text-ink">
                          {billing.periodEndMs === null
                            ? t("billing.offers.durationForever")
                            : formatDate(billing.periodEndMs)}
                        </span>
                      </p>
                      <p className="text-muted">
                        {t("billing.offers.remaining")}:{" "}
                        <span className="font-bold text-success">
                          {billing.periodEndMs === null
                            ? t("billing.offers.durationForever")
                            : remainingLabel(t, billing.periodEndMs)}
                        </span>
                      </p>
                    </div>
                  )}

                  {/* Accurate current-platform feature breakdown */}
                  <ul className="mt-4 flex-1 space-y-2.5">
                    {specs.map((spec) => (
                      <li
                        key={spec.text}
                        className={`flex items-start gap-2 text-xs leading-5 ${
                          spec.included ? "text-ink-soft" : "text-muted"
                        }`}
                      >
                        <span
                          className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full ${
                            spec.included
                              ? "bg-success-soft text-success"
                              : "bg-surface-2 text-faint"
                          }`}
                          aria-hidden="true"
                        >
                          {spec.included ? (
                            <Icon name="check" size={11} />
                          ) : (
                            <span className="text-[10px] font-bold">—</span>
                          )}
                        </span>
                        <span>{spec.text}</span>
                      </li>
                    ))}
                  </ul>

                  {/* Action CTA */}
                  <div className="mt-6 pt-1">
                    {planId === "trial" ? (
                      billing === null ||
                      billing.lookupFailed ? null : isCurrent ? null : !billing.trialUsed ? (
                        <TrialActivationForm />
                      ) : hasActivePaidPlan ? (
                        <p className="rounded-xl bg-surface-2 px-3 py-2.5 text-center text-xs font-medium leading-5 text-muted">
                          {t("billing.trial.resultPaidActive")}
                        </p>
                      ) : (
                        <p className="rounded-xl bg-surface-2 px-3 py-2.5 text-center text-xs font-medium leading-5 text-muted">
                          {t("billing.trial.resultTrialUsed")}
                        </p>
                      )
                    ) : isCurrent ? (
                      <div
                        aria-disabled="true"
                        className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-success-soft text-sm font-bold text-success"
                      >
                        <Icon name="check" size={16} />
                        <span>{t("billing.offers.current")}</span>
                      </div>
                    ) : (
                      <a
                        href={whatsAppHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-billing-whatsapp-plan={planId}
                        className="flex h-12 w-full items-center justify-center gap-2.5 rounded-2xl bg-[#25D366] px-4 text-sm font-bold text-white shadow-sm transition-all duration-150 hover:bg-[#1EB958] hover:shadow-md active:scale-[0.98]"
                      >
                        <Icon name="whatsapp" size={18} />
                        <span>{t("billing.offers.orderWhatsApp")}</span>
                      </a>
                    )}
                  </div>
                </Card>
              );
            })}
          </div>
        </section>

        {/* ----------------------------- Wide Direct WhatsApp Activation */}
        <section className="overflow-hidden rounded-3xl border border-[#25D366]/35 bg-surface p-5 shadow-[var(--shadow-card)] sm:p-6">
          <div className="flex flex-col gap-5">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#25D366]/15 text-[#16A34A] dark:text-[#25D366]">
                  <Icon name="whatsapp" size={22} />
                </span>
                <div>
                  <h2 className="text-base font-extrabold text-ink sm:text-lg">
                    {t("billing.offers.whatsappBannerTitle")}
                  </h2>
                  <p className="mt-0.5 text-xs leading-5 text-muted">
                    {t("billing.offers.whatsappBannerSubtitle")}
                  </p>
                </div>
              </div>
              <span
                dir="ltr"
                className="inline-flex w-fit items-center rounded-full border border-[#25D366]/30 bg-[#25D366]/10 px-3.5 py-1.5 text-xs font-extrabold tracking-wide text-[#15803D] dark:text-[#4ADE80]"
              >
                {BILLING_WHATSAPP_NUMBER_DISPLAY}
              </span>
            </div>

            {/* 3 clear steps */}
            <div className="grid gap-3 sm:grid-cols-3">
              {[
                { num: "1", text: t("billing.offers.step1") },
                { num: "2", text: t("billing.offers.step2") },
                { num: "3", text: t("billing.offers.step3") },
              ].map((step) => (
                <div
                  key={step.num}
                  className="flex items-start gap-2.5 rounded-2xl border border-line bg-surface-2/60 p-3.5"
                >
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#25D366] text-xs font-extrabold text-white">
                    {step.num}
                  </span>
                  <p className="text-xs font-medium leading-5 text-ink-soft">
                    {step.text}
                  </p>
                </div>
              ))}
            </div>

            {/* Extra-wide full-width WhatsApp purchase button */}
            <a
              href={generalWhatsAppUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-h-[54px] w-full flex-wrap items-center justify-center gap-3 rounded-2xl bg-[#25D366] px-6 py-3.5 text-center text-base font-extrabold text-white shadow-md transition-all duration-150 hover:bg-[#1EB958] hover:shadow-lg active:scale-[0.99]"
            >
              <Icon name="whatsapp" size={22} />
              <span>{t("billing.offers.whatsappWideCta")}</span>
              <span
                dir="ltr"
                className="rounded-lg bg-black/15 px-2.5 py-0.5 text-sm font-bold tracking-wide"
              >
                {BILLING_WHATSAPP_NUMBER_DISPLAY}
              </span>
            </a>
          </div>
        </section>

        {/* --------------------------------------- Live Quota Breakdown */}
        {billing !== null && !billing.lookupFailed && (
          <section>
            <Card className="p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-xs font-bold uppercase tracking-[0.1em] text-faint">
                  {t("billing.usage.title")}
                </h2>
                <Link
                  href="/settings/usage"
                  className="text-xs font-semibold text-accent hover:underline"
                >
                  {t("account.linkUsage")}
                </Link>
              </div>
              {hasMeteredUsage ? (
                <dl className="mt-4 grid gap-4 md:grid-cols-2">
                  {activeFeatureIds.map((fid) => (
                    <div
                      key={fid}
                      className="rounded-2xl border border-line bg-surface-2/40 p-3.5"
                    >
                      <dt className="mb-1.5 text-xs font-semibold text-ink-soft">
                        {t(`billing.featureNames.${fid}`)}
                      </dt>
                      <dd className="min-w-0 [&_.whitespace-nowrap]:whitespace-normal">
                        {usageCell(fid)}
                      </dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <p className="mt-3 text-xs leading-5 text-muted">
                  {t("billing.offers.usageEmpty")}
                </p>
              )}
              <p className="mt-5 text-xs leading-5 text-muted">
                {t("account.footnote1")}{" "}
                <Link
                  href="/settings/usage"
                  className="font-semibold text-accent hover:underline"
                >
                  {t("account.linkUsage")}
                </Link>{" "}
                {t("account.footnote2")}{" "}
                <Link
                  href="/settings/data"
                  className="font-semibold text-accent hover:underline"
                >
                  {t("account.linkData")}
                </Link>
                .
              </p>
            </Card>
          </section>
        )}

        {/* ----------------------- Collapsible Activation & Payment Log */}
        {(() => {
          const h = history.ok ? history.history : null;
          const onlineStatusKey = (s: string) =>
            s === "succeeded"
              ? "statusSucceeded"
              : s === "failed"
                ? "statusFailed"
                : s === "canceled"
                  ? "statusCanceled"
                  : s === "expired"
                    ? "statusExpired"
                    : "statusPending";
          const manualActionKey = (a: string) =>
            a === "reactivate_subscription"
              ? "actionReactivate"
              : a === "cancel_subscription"
                ? "actionCancel"
                : "actionGrant";
          const totalRecords =
            (h?.onlinePayments.length ?? 0) + (h?.manualGrants.length ?? 0);

          return (
            <section>
              <Card className="p-5 sm:p-6">
                <details open={totalRecords > 0} className="group">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-xs font-bold uppercase tracking-[0.1em] text-faint select-none">
                    <span>{t("billing.history.title")}</span>
                    <span className="rounded-full bg-surface-2 px-2.5 py-0.5 text-[11px] font-semibold text-muted">
                      {totalRecords}
                    </span>
                  </summary>

                  <div className="mt-4 border-t border-line pt-4">
                    {h === null ? (
                      <p className="text-xs leading-5 text-muted">
                        {t("billing.history.unavailable")}
                      </p>
                    ) : (
                      <div className="grid gap-5 md:grid-cols-2">
                        <div>
                          <h3 className="text-xs font-bold uppercase tracking-[0.08em] text-faint">
                            {t("billing.history.manualTitle")}
                          </h3>
                          {h.manualGrants.length === 0 ? (
                            <p className="mt-2 text-xs leading-5 text-muted">
                              {t("billing.history.manualEmpty")}
                            </p>
                          ) : (
                            <ul className="mt-2 space-y-2">
                              {h.manualGrants.map((g, i) => (
                                <li
                                  key={`${g.createdAtMs}-${i}`}
                                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line px-3 py-2"
                                >
                                  <span className="text-xs font-semibold text-ink-soft">
                                    {t(
                                      `billing.history.${manualActionKey(g.action)}`,
                                    )}
                                    {g.plan
                                      ? ` — ${g.plan}${
                                          g.periodDays !== null
                                            ? ` · ${t("billing.history.periodDays", { days: g.periodDays })}`
                                            : ""
                                        }`
                                      : ""}
                                  </span>
                                  <span className="text-xs text-muted">
                                    {formatDate(g.createdAtMs)}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>

                        <div>
                          <h3 className="text-xs font-bold uppercase tracking-[0.08em] text-faint">
                            {t("billing.history.onlineTitle")}
                          </h3>
                          {h.onlinePayments.length === 0 ? (
                            <p className="mt-2 text-xs leading-5 text-muted">
                              {t("billing.history.onlineEmpty")}
                            </p>
                          ) : (
                            <ul className="mt-2 space-y-2">
                              {h.onlinePayments.map((p) => (
                                <li
                                  key={p.id}
                                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line px-3 py-2"
                                >
                                  <span className="text-xs font-semibold text-ink-soft">
                                    {p.planId} · {priceUsd(p.amountCents)} ·{" "}
                                    {t("billing.history.simulated")}
                                  </span>
                                  <span className="text-xs text-muted">
                                    {t(
                                      `billing.history.${onlineStatusKey(p.status)}`,
                                    )}{" "}
                                    · {formatDate(p.createdAtMs)}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </details>
              </Card>
            </section>
          );
        })()}
      </div>
    </div>
  );
}
