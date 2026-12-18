"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui";
import { Icon, type IconName } from "@/components/icon";
import { EmptyState } from "@/components/empty-state";
import { GlassCard } from "@/components/ui/surfaces";
import type {
  DashboardAutoBewerbSummary,
  DashboardData,
  DashboardRecommendations,
  DashboardSubscription,
  RecommendationItem,
  SavedPreviewItem,
} from "@/lib/dashboard";
import { EmailAccountCard } from "@/components/email-account-card";
import {
  QuotaIndicator,
  makeQuotaLabels,
} from "@/components/quota-indicator";
import { SaveOpportunityButton } from "@/components/opportunity-save-button";
import { MatchSummaryPanel } from "@/components/match-badge";
import { DashboardAddToCenterButton } from "@/components/dashboard-add-to-center-button";
import { useI18n } from "@/lib/i18n";
import {
  localeForLang,
  type TranslateVars,
} from "@/lib/i18n/meta";

type T = (path: string, vars?: TranslateVars) => string;

// ---------------------------------------------------------------------------
// Streamlined, fast, mobile-first Dashboard layout.
//
//   1. Compact welcome bar  (date + greeting + goal + direct primary CTAs)
//   2. Quick workflow strip (5 working destinations, symmetrical on mobile)
//   3. 3 focused KPI cards  (emails today / active companies / saved)
//   4. 2-column workspace:
//        Left  → Live Application Center tracker & 4-step readiness checklist,
//                Recommended vacancies, Saved vacancies preview
//        Right → Connected email account, Subscription status
//
// Every value comes from getDashboardData — no synthetic data, no broken
// legacy links, no duplicate sidebar clutter. Rendered with client useI18n()
// so switching languages updates every label on /dashboard in 0ms.
// ---------------------------------------------------------------------------

export function DashboardContent({ data }: { data: DashboardData }) {
  const { t, lang } = useI18n();
  const locale = localeForLang(lang);
  const {
    profile,
    usageSnapshot,
    subscription,
    emailAccount,
    matching,
    candidateProfile,
    savedPreview,
    recommendations,
    autoBewerb,
  } = data;

  const isAusbildung = profile.selected_goal === "ausbildung";
  const goalLabel = t(isAusbildung ? "dash.goalAusbildung" : "dash.goalArbeit");
  const firstName = profile.full_name.trim().split(" ")[0] || "";
  const hasAnyProfile = Boolean(autoBewerb?.hasProfile || candidateProfile);

  const quotaLabels = makeQuotaLabels(t);
  const hour = new Date().getHours();
  const greetingKey =
    hour >= 5 && hour < 11
      ? "dash.greeting.morning"
      : hour >= 11 && hour < 18
        ? "dash.greeting.afternoon"
        : "dash.greeting.evening";
  const dateLabel = new Intl.DateTimeFormat(locale, {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date());

  const quickItems: Array<{
    key: string;
    icon: IconName;
    href: string;
    label: string;
    highlight?: boolean;
  }> = [
    {
      key: "autoBewerb",
      icon: "send",
      href: "/auto-bewerb",
      label: t("nav.autoBewerb"),
      highlight: true,
    },
    {
      key: "find",
      icon: "search",
      href: "/opportunities",
      label: t("workflow.find.label", { goal: goalLabel }),
    },
    {
      key: "scan",
      icon: "scan",
      href: "/bewerbung-scanner",
      label: t("workflow.scan.label"),
    },
    {
      key: "saved",
      icon: "bookmark",
      href: "/opportunities/saved",
      label: t("workflow.saved.label"),
    },
    {
      key: "email",
      icon: "mail",
      href: "/settings/email",
      label: t("workflow.email.label"),
    },
  ];

  const activeCompanies = autoBewerb?.activeCompanies ?? 0;
  const companyLimit = autoBewerb?.companyLimit ?? 100;
  const remainingSlots = autoBewerb?.remainingSlots ?? companyLimit;
  const readyCvs = autoBewerb?.readyCvs ?? 0;
  const readyLetters = autoBewerb?.readyLetters ?? 0;
  const sentTotal = autoBewerb?.sentTotal ?? 0;

  return (
    <div className="mx-auto max-w-7xl px-3.5 py-5 sm:px-6 sm:py-8 lg:px-10">
      {/* ----------------------------------------------------------------- */}
      {/* 1 · Compact Welcome Bar + Direct CTAs                              */}
      {/* ----------------------------------------------------------------- */}
      <section className="anim-fade-up">
        <GlassCard
          variant="surface-elevated"
          className="relative overflow-hidden p-5 sm:p-7"
        >
          <div className="hero-orb pointer-events-none absolute -end-24 -top-28 h-64 w-64 rounded-full opacity-55" />
          <div className="relative flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <p
                  suppressHydrationWarning
                  className="text-[11px] font-bold uppercase tracking-[0.12em] text-faint"
                >
                  {dateLabel}
                </p>
                <span className="rounded-full border border-accent/20 bg-accent-soft px-2.5 py-0.5 text-[11px] font-bold text-accent">
                  {t("dash.goalLabel", { goal: goalLabel })}
                </span>
              </div>
              <h1
                suppressHydrationWarning
                className="display-title mt-2 text-2xl text-ink sm:text-3xl lg:text-4xl"
              >
                {t(greetingKey, { name: firstName })}
              </h1>
            </div>

            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
              <Link href="/auto-bewerb" className="w-full sm:w-auto">
                <Button className="min-h-[44px] w-full rounded-2xl px-5 sm:w-auto">
                  <Icon name="send" size={16} />
                  {t("dash.hub.openCta")}
                </Button>
              </Link>
              <Link href="/opportunities" className="w-full sm:w-auto">
                <Button
                  variant="secondary"
                  className="min-h-[44px] w-full rounded-2xl px-5 sm:w-auto"
                >
                  <Icon name="search" size={16} />
                  {t("dash.hub.addCompaniesCta")}
                </Button>
              </Link>
            </div>
          </div>
        </GlassCard>
      </section>

      {/* ----------------------------------------------------------------- */}
      {/* 2 · Quick Workflow Strip (symmetrical on mobile & desktop)         */}
      {/* ----------------------------------------------------------------- */}
      <section
        className="mt-4 anim-fade-up"
        aria-label={t("dash.quick.title")}
      >
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3 lg:grid-cols-5">
          {quickItems.map((item, idx) => (
            <Link
              key={item.key}
              href={item.href}
              className={`group flex min-h-[56px] items-center gap-2.5 rounded-2xl border p-3 shadow-[var(--shadow-card)] transition-[transform,box-shadow,border-color] duration-200 hover:-translate-y-0.5 hover:border-accent/40 hover:shadow-[var(--shadow-float)] sm:gap-3 sm:p-3.5 ${
                item.highlight
                  ? "border-accent/25 bg-accent-soft/40"
                  : "border-line bg-surface"
              } ${idx === quickItems.length - 1 ? "col-span-2 sm:col-span-1" : ""}`}
            >
              <span
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-colors duration-200 sm:h-10 sm:w-10 ${
                  item.highlight
                    ? "bg-accent text-white"
                    : "bg-accent-soft text-accent group-hover:bg-accent group-hover:text-white"
                }`}
              >
                <Icon name={item.icon} size={17} />
              </span>
              <span className="min-w-0 flex-1 truncate text-xs font-bold leading-tight text-ink transition-colors group-hover:text-accent sm:text-sm">
                {item.label}
              </span>
              <Icon
                name="arrowRight"
                size={14}
                className="shrink-0 text-faint transition-colors group-hover:text-accent rtl:-scale-x-100"
              />
            </Link>
          ))}
        </div>
      </section>

      {/* ----------------------------------------------------------------- */}
      {/* 3 · 3 Focused KPI Cards (real backend values only)                 */}
      {/* ----------------------------------------------------------------- */}
      <section className="mt-4 grid grid-cols-1 gap-3.5 sm:grid-cols-3 sm:gap-4">
        <StatCard
          icon="mail"
          tone="accent"
          badge={t("badges.today")}
          value={usageSnapshot ? String(usageSnapshot.emails_sent) : "—"}
          suffix={
            usageSnapshot ? `/ ${usageSnapshot.daily_limit}` : undefined
          }
          label={t("dash.metrics.emailsSent")}
          href="/auto-bewerb"
          hrefLabel={t("nav.autoBewerb")}
          footer={
            <QuotaIndicator
              data={
                usageSnapshot
                  ? {
                      used: usageSnapshot.emails_sent,
                      limit: usageSnapshot.daily_limit,
                      remaining: usageSnapshot.remaining,
                    }
                  : { used: null, limit: null, remaining: null }
              }
              unit={t("account.emailsUnit")}
              resetLabel={t("quota.resetsDaily")}
              labels={quotaLabels}
              upgradeHint={t("quota.upgrade")}
              variant="bar"
            />
          }
        />

        <StatCard
          icon="send"
          tone={activeCompanies > 0 ? "success" : "accent"}
          badge={
            sentTotal > 0
              ? t("dash.metrics.sentTotalBadge", { count: sentTotal })
              : t("badges.you")
          }
          value={autoBewerb ? String(activeCompanies) : "—"}
          suffix={autoBewerb ? `/ ${companyLimit}` : undefined}
          label={t("dash.metrics.activeCompanies")}
          detail={
            autoBewerb && activeCompanies > 0
              ? t("dash.metrics.activeCompaniesDetail", {
                  cvs: readyCvs,
                  letters: readyLetters,
                  left: remainingSlots,
                })
              : t("dash.metrics.activeCompaniesEmpty")
          }
          href="/auto-bewerb"
          hrefLabel={t("dash.hub.openCta")}
        />

        <StatCard
          icon="bookmark"
          tone="accent"
          badge={t("badges.you")}
          value={String(matching.savedTotal)}
          label={t("dash.metrics.saved")}
          detail={
            matching.savedTotal > 0
              ? t("dash.metrics.savedDetail", {
                  count: matching.completeCount,
                })
              : t("dash.metrics.savedDetailEmpty")
          }
          href="/opportunities/saved"
          hrefLabel={t("dash.metrics.savedCta")}
        />
      </section>

      {/* ----------------------------------------------------------------- */}
      {/* 4 · Main Workspace | Focused Sidebar                               */}
      {/* ----------------------------------------------------------------- */}
      <section className="mt-5 grid items-start gap-5 xl:grid-cols-[1.35fr_0.65fr]">
        <div className="min-w-0 space-y-5">
          <AutoBewerbHubCard
            summary={autoBewerb}
            hasAnyProfile={hasAnyProfile}
            hasEmailAccount={Boolean(emailAccount)}
            t={t}
          />
          <RecommendationsCard
            recommendations={recommendations}
            userId={profile.id}
            t={t}
            locale={locale}
          />
          <SavedPreviewCard items={savedPreview} t={t} />
        </div>

        <aside className="min-w-0 space-y-5">
          <div className="[&>div]:mt-0">
            <EmailAccountCard account={emailAccount} />
          </div>
          {subscription && (
            <SubscriptionCard
              subscription={subscription}
              t={t}
              locale={locale}
            />
          )}
        </aside>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Live Application Center Tracker & 4-step Readiness Checklist
// ---------------------------------------------------------------------------

function AutoBewerbHubCard({
  summary,
  hasAnyProfile,
  hasEmailAccount,
  t,
}: {
  summary: DashboardAutoBewerbSummary | null;
  hasAnyProfile: boolean;
  hasEmailAccount: boolean;
  t: T;
}) {
  const activeCompanies = summary?.activeCompanies ?? 0;
  const companyLimit = summary?.companyLimit ?? 100;
  const remainingSlots = summary?.remainingSlots ?? companyLimit;
  const readyCvs = summary?.readyCvs ?? 0;
  const readyLetters = summary?.readyLetters ?? 0;
  const sentTotal = summary?.sentTotal ?? 0;

  const hasCompanies = activeCompanies > 0 || sentTotal > 0;
  const hasDocs = (readyCvs > 0 && readyLetters > 0) || sentTotal > 0;

  const steps: Array<{
    key: string;
    done: boolean;
    label: string;
    href: string;
    icon: IconName;
  }> = [
    {
      key: "profile",
      done: hasAnyProfile,
      label: t("dash.hub.stepProfile"),
      href: "/auto-bewerb",
      icon: "user",
    },
    {
      key: "companies",
      done: hasCompanies,
      label: t("dash.hub.stepCompanies"),
      href: "/opportunities",
      icon: "search",
    },
    {
      key: "docs",
      done: hasDocs,
      label: t("dash.hub.stepDocs"),
      href: "/auto-bewerb",
      icon: "file",
    },
    {
      key: "email",
      done: hasEmailAccount,
      label: t("dash.hub.stepEmail"),
      href: "/settings/email",
      icon: "mail",
    },
  ];

  const completedSteps = steps.filter((s) => s.done).length;
  const progressPercent = Math.round((completedSteps / steps.length) * 100);
  const allReady = completedSteps === steps.length;

  const nextMissing = steps.find((s) => !s.done);
  const primaryHref = nextMissing ? nextMissing.href : "/auto-bewerb";
  const primaryLabel = !hasCompanies && hasAnyProfile
    ? t("dash.hub.addCompaniesCta")
    : !hasEmailAccount && hasDocs
      ? t("dash.hub.connectEmailCta")
      : t("dash.hub.openCta");

  return (
    <GlassCard variant="surface" className="overflow-hidden" as="section">
      {/* Header */}
      <div className="flex flex-col gap-3 border-b border-line px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:py-5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-bold tracking-tight text-ink sm:text-lg">
              {t("dash.hub.title")}
            </h2>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                allReady
                  ? "bg-success-soft text-success"
                  : "bg-accent-soft text-accent"
              }`}
            >
              {t("dash.hub.progressLabel", {
                done: completedSteps,
                total: steps.length,
              })}
            </span>
          </div>
          <p className="mt-1 text-xs text-muted">{t("dash.hub.subtitle")}</p>
        </div>

        <Link
          href={primaryHref}
          className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-accent-deep"
        >
          {primaryLabel}
          <Icon name="arrowRight" size={14} className="rtl:-scale-x-100" />
        </Link>
      </div>

      {/* Live counters strip */}
      <div className="grid grid-cols-2 gap-2.5 border-b border-line bg-surface-2/35 p-4 sm:grid-cols-4 sm:gap-3 sm:px-6">
        <MiniMetric
          label={t("dash.hub.companies")}
          value={`${activeCompanies}/${companyLimit}`}
          sub={t("dash.hub.slotsLeft", { count: remainingSlots })}
        />
        <MiniMetric
          label={t("dash.hub.cvsReady")}
          value={String(readyCvs)}
          tone={readyCvs > 0 ? "success" : "neutral"}
        />
        <MiniMetric
          label={t("dash.hub.lettersReady")}
          value={String(readyLetters)}
          tone={readyLetters > 0 ? "success" : "neutral"}
        />
        <MiniMetric
          label={t("dash.hub.sentTotal")}
          value={String(sentTotal)}
          tone={sentTotal > 0 ? "accent" : "neutral"}
        />
      </div>

      {/* Progress bar + clickable 4-step readiness checklist */}
      <div className="p-4 sm:px-6 sm:py-5">
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs font-bold text-ink-soft">
            {allReady
              ? t("dash.hub.allReadyTitle")
              : t("dash.hub.checklistTitle")}
          </p>
          <span className="num text-xs font-extrabold text-accent">
            {progressPercent}%
          </span>
        </div>

        <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-2">
          <div
            className={`h-full rounded-full transition-[width] duration-300 ${
              allReady ? "bg-success" : "bg-accent"
            }`}
            style={{ width: `${progressPercent}%` }}
          />
        </div>

        {allReady ? (
          <p className="mt-3 text-xs leading-5 text-muted">
            {t("dash.hub.allReadyBody")}
          </p>
        ) : null}

        <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {steps.map((step) => (
            <Link
              key={step.key}
              href={step.href}
              className={`group flex min-h-[48px] items-center justify-between gap-2.5 rounded-2xl border px-3.5 py-2.5 transition-colors ${
                step.done
                  ? "border-success/25 bg-success-soft/35 hover:border-success/45"
                  : "border-line bg-surface hover:border-accent/40 hover:bg-surface-2/40"
              }`}
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
                    step.done
                      ? "bg-success text-white"
                      : "bg-surface-2 text-muted group-hover:bg-accent-soft group-hover:text-accent"
                  }`}
                >
                  <Icon name={step.done ? "check" : step.icon} size={13} />
                </span>
                <span
                  className={`truncate text-xs font-semibold ${
                    step.done ? "text-ink-soft" : "text-ink"
                  }`}
                >
                  {step.label}
                </span>
              </div>
              <span
                className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                  step.done
                    ? "bg-success-soft text-success"
                    : "bg-accent-soft text-accent"
                }`}
              >
                {step.done ? t("dash.hub.done") : t("dash.hub.todo")}
              </span>
            </Link>
          ))}
        </div>
      </div>
    </GlassCard>
  );
}

function MiniMetric({
  label,
  value,
  sub,
  tone = "neutral",
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: "neutral" | "accent" | "success";
}) {
  const valueColor =
    tone === "success"
      ? "text-success"
      : tone === "accent"
        ? "text-accent"
        : "text-ink";
  return (
    <div className="rounded-2xl border border-line/80 bg-surface p-3">
      <p className="truncate text-[11px] font-semibold text-muted">{label}</p>
      <p className={`num mt-1 text-lg font-extrabold sm:text-xl ${valueColor}`}>
        {value}
      </p>
      {sub ? (
        <p className="mt-0.5 truncate text-[10px] font-medium text-faint">
          {sub}
        </p>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Statistic card primitive
// ---------------------------------------------------------------------------

const toneStyles: Record<string, string> = {
  accent: "bg-accent-soft text-accent",
  success: "bg-success-soft text-success",
  warning: "bg-warning-soft text-warning",
};

function StatCard({
  icon,
  tone,
  badge,
  value,
  suffix,
  label,
  detail,
  href,
  hrefLabel,
  footer,
}: {
  icon: IconName;
  tone: keyof typeof toneStyles;
  badge: string;
  value: string;
  suffix?: string;
  label: string;
  detail?: string;
  href?: string;
  hrefLabel?: string;
  footer?: React.ReactNode;
}) {
  return (
    <div className="surface-elevated flex min-w-0 flex-col justify-between rounded-3xl p-4 transition-shadow duration-200 hover:shadow-[var(--shadow-float)] sm:p-5">
      <div>
        <div className="flex items-start justify-between gap-3">
          <span
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl sm:h-10 sm:w-10 ${toneStyles[tone]}`}
          >
            <Icon name={icon} size={17} />
          </span>
          <span className="rounded-full bg-surface-2 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.08em] text-faint">
            {badge}
          </span>
        </div>
        <p className="num mt-3.5 text-2xl font-extrabold text-ink sm:text-3xl">
          {value}
          {suffix ? (
            <span className="text-sm font-semibold text-muted sm:text-base">
              {" "}
              {suffix}
            </span>
          ) : null}
        </p>
        <p className="mt-1 text-sm font-semibold text-ink-soft">{label}</p>
        {detail ? (
          <p className="mt-1 line-clamp-2 text-xs leading-5 text-muted">
            {detail}
          </p>
        ) : null}
      </div>

      <div>
        {footer ? (
          <div className="mt-3 min-w-0 [&_.whitespace-nowrap]:whitespace-normal">
            {footer}
          </div>
        ) : null}
        {href && hrefLabel ? (
          <Link
            href={href}
            className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-accent transition-colors hover:text-accent-deep"
          >
            {hrefLabel}
            <Icon name="arrowRight" size={12} className="rtl:-scale-x-100" />
          </Link>
        ) : null}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Recommendations (server-resolved + matcher v2 — never fabricated)
// ---------------------------------------------------------------------------

const DIRECT_EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function hasApplicationEmail(
  opportunity: RecommendationItem["opportunity"],
): boolean {
  const contactEmail = opportunity.contact?.email;
  const enrichmentEmail = opportunity.enrichment?.email;
  return (
    (typeof contactEmail === "string" && DIRECT_EMAIL_SHAPE.test(contactEmail)) ||
    (typeof enrichmentEmail === "string" && DIRECT_EMAIL_SHAPE.test(enrichmentEmail))
  );
}

const CLIENT_RECS_TTL_MS = 3 * 60 * 1000;
const clientRecsCache = new Map<
  string,
  { expiresAt: number; data: DashboardRecommendations }
>();

function readClientRecsCache(userId: string): DashboardRecommendations | null {
  const entry = clientRecsCache.get(userId);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    clientRecsCache.delete(userId);
    return null;
  }
  return entry.data;
}

function RecommendationsSkeleton() {
  return (
    <div
      className="divide-y divide-line"
      aria-busy="true"
      aria-label="Loading recommendations"
    >
      {Array.from({ length: 3 }, (_, index) => (
        <div
          key={index}
          className="flex flex-col gap-3 px-4 py-4 sm:px-6"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 flex-1 items-start gap-3">
              <div className="shimmer h-10 w-10 shrink-0 rounded-xl" />
              <div className="min-w-0 flex-1 space-y-2">
                <div className="shimmer h-4 w-3/4 max-w-xs rounded-md" />
                <div className="shimmer h-3 w-1/2 max-w-[14rem] rounded-md" />
              </div>
            </div>
            <div className="shimmer h-7 w-16 shrink-0 rounded-full" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="shimmer h-8 w-36 rounded-xl" />
            <div className="shimmer h-8 w-24 rounded-xl" />
          </div>
        </div>
      ))}
    </div>
  );
}

function RecommendationsCard({
  recommendations,
  userId,
  t,
  locale,
}: {
  recommendations: DashboardRecommendations;
  userId: string;
  t: T;
  locale: string;
}) {
  const [fetched, setFetched] = useState<DashboardRecommendations | null>(() =>
    recommendations.pending ? readClientRecsCache(userId) : null,
  );

  // Persist server-provided (already resolved) recommendations into the
  // client cache so navigating back to /dashboard within 3 minutes renders
  // immediately without refetching.
  useEffect(() => {
    if (!recommendations.pending && recommendations.available) {
      clientRecsCache.set(userId, {
        expiresAt: Date.now() + CLIENT_RECS_TTL_MS,
        data: recommendations,
      });
    }
  }, [recommendations, userId]);

  const activeRecs: DashboardRecommendations = !recommendations.pending
    ? recommendations
    : (fetched ?? recommendations);

  const shouldFetch = Boolean(recommendations.pending && !fetched);

  useEffect(() => {
    if (!shouldFetch) return;

    const controller = new AbortController();
    let active = true;

    fetch("/api/dashboard/recommendations", {
      credentials: "same-origin",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
        return (await response.json()) as DashboardRecommendations;
      })
      .then((payload) => {
        if (!active) return;
        const next: DashboardRecommendations = {
          available: Boolean(payload?.available),
          blockedReason: payload?.blockedReason ?? null,
          pending: false,
          items: Array.isArray(payload?.items) ? payload.items : [],
        };
        if (next.available) {
          clientRecsCache.set(userId, {
            expiresAt: Date.now() + CLIENT_RECS_TTL_MS,
            data: next,
          });
        }
        setFetched(next);
      })
      .catch((error: unknown) => {
        if (!active) return;
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
        setFetched({
          available: false,
          blockedReason: "search_failed",
          pending: false,
          items: [],
        });
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [shouldFetch, userId]);

  return (
    <GlassCard variant="surface" className="overflow-hidden" as="section">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-4 sm:px-6 sm:py-5">
        <div className="min-w-0">
          <h2 className="font-bold tracking-tight text-ink">
            {t("dash.sections.recommended.title")}
          </h2>
          <p className="mt-0.5 text-xs text-muted">
            {t("dash.sections.recommended.directHint")}
          </p>
        </div>
        <Link
          href="/opportunities"
          className="shrink-0 rounded-xl border border-line-strong bg-surface px-3 py-2 text-xs font-bold text-accent transition-colors hover:bg-accent-soft"
        >
          {t("dash.buttons.searchAll")}
        </Link>
      </div>
      {activeRecs.pending ? (
        <RecommendationsSkeleton />
      ) : activeRecs.available ? (
        activeRecs.items.length > 0 ? (
          <div className="divide-y divide-line">
            {activeRecs.items.slice(0, 5).map((item) => (
              <RecommendationRow
                key={item.opportunity.id}
                item={item}
                t={t}
                locale={locale}
              />
            ))}
          </div>
        ) : (
          <EmptyState
            icon="search"
            title={t("dash.empty.noMatches.title")}
            body={t("dash.empty.noMatches.body")}
            cta={{
              label: t("dash.buttons.searchAll"),
              href: "/opportunities",
            }}
          />
        )
      ) : (
        <EmptyState
          icon="search"
          title={t("dash.empty.recsUnavailable.title")}
          body={
            activeRecs.blockedReason === "no_profile"
              ? t("dash.empty.recsUnavailable.bodyNoProfile")
              : activeRecs.blockedReason === "no_keyword"
                ? t("dash.empty.recsUnavailable.bodyNoKeyword")
                : t("dash.empty.recsUnavailable.bodySource")
          }
          cta={{
            label: t("dash.buttons.searchAll"),
            href: "/opportunities",
          }}
        />
      )}
    </GlassCard>
  );
}

function RecommendationRow({
  item,
  t,
  locale,
}: {
  item: RecommendationItem;
  t: T;
  locale: string;
}) {
  const { opportunity, match, saved, inCenter, alreadySent } = item;
  const initial = (opportunity.company_name || "?").trim().charAt(0) || "?";
  const canDirectApply = hasApplicationEmail(opportunity);

  return (
    <div className="flex flex-col gap-3 px-4 py-4 transition-colors hover:bg-surface-2/40 sm:px-6">
      {alreadySent && (
        <div className="inline-flex w-fit items-center gap-1.5 rounded-full border border-danger/25 bg-danger/10 px-2.5 py-0.5 text-[11px] font-bold text-danger">
          <Icon name="check" size={11} />
          <span>{t("search.alreadySentBefore")}</span>
        </div>
      )}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-accent-soft text-sm font-extrabold text-accent sm:h-11 sm:w-11 sm:text-base">
            {initial}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <Link
                href={`/opportunities/${encodeURIComponent(opportunity.id)}`}
                className="line-clamp-2 text-sm font-bold text-ink transition-colors hover:text-accent"
              >
                {opportunity.title || t("dash.untitled")}
              </Link>
              <span className="shrink-0 rounded-full bg-surface-2 px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.06em] text-muted">
                {opportunity.goal === "ausbildung"
                  ? t("dash.goalAusbildung")
                  : t("dash.goalArbeit")}
              </span>
            </div>
            <p className="mt-1 truncate text-xs text-muted">
              {[
                opportunity.company_name,
                opportunity.location,
                opportunity.posted_at
                  ? t("dash.posted", {
                      date: formatDate(opportunity.posted_at, locale),
                    })
                  : null,
                opportunity.salary?.label ?? null,
              ]
                .filter(Boolean)
                .join(" · ") || t("common.notDocumented")}
            </p>
            {match && (
              <MatchSummaryPanel match={match} t={t} variant="compact" />
            )}
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
          {canDirectApply && (
            <DashboardAddToCenterButton
              opportunityId={opportunity.id}
              initialInCenter={Boolean(inCenter)}
            />
          )}
          <Link
            href={`/opportunities/${encodeURIComponent(opportunity.id)}`}
            className="inline-flex min-h-[36px] items-center rounded-xl border border-line-strong bg-surface px-3 py-1.5 text-xs font-bold text-accent transition-colors hover:bg-accent-soft"
          >
            {t("dash.buttons.view")}
          </Link>
          <SaveOpportunityButton
            opportunityKey={opportunity.id}
            initialSaved={saved}
          />
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Saved preview (compact mobile & desktop list)
// ---------------------------------------------------------------------------

function SavedPreviewCard({ items, t }: { items: SavedPreviewItem[]; t: T }) {
  return (
    <GlassCard variant="surface" className="overflow-hidden" as="section">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-4 sm:px-6 sm:py-5">
        <div className="min-w-0">
          <h2 className="font-bold tracking-tight text-ink">
            {t("dash.sections.saved.title")}
          </h2>
          <p className="mt-0.5 text-xs text-muted">
            {t("dash.sections.saved.hint")}
          </p>
        </div>
        <Link
          href="/opportunities/saved"
          className="shrink-0 rounded-xl border border-line-strong bg-surface px-3 py-2 text-xs font-bold text-accent transition-colors hover:bg-accent-soft"
        >
          {t("dash.buttons.allSaved")}
        </Link>
      </div>
      {items.length > 0 ? (
        <div className="divide-y divide-line">
          {items.map((item) => (
            <div
              key={item.id}
              className="flex flex-col gap-2.5 px-4 py-3.5 transition-colors hover:bg-surface-2/40 sm:flex-row sm:items-center sm:justify-between sm:px-6"
            >
              <div className="min-w-0 flex-1">
                <Link
                  href={`/opportunities/${encodeURIComponent(item.opportunity_key)}`}
                  className="block truncate text-sm font-semibold text-ink transition-colors hover:text-accent"
                >
                  {item.title || t("dash.untitled")}
                </Link>
                <p className="mt-0.5 truncate text-xs text-muted">
                  {item.company_name || t("dash.noCompany")}
                  {item.location ? ` · ${item.location}` : ""} ·{" "}
                  {t("dash.savedOn", {
                    date: item.savedAtLabel ?? "—",
                  })}
                </p>
              </div>
              <div className="flex shrink-0 items-center justify-end gap-2">
                {item.match_score !== null && (
                  <span
                    className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${
                      item.stale
                        ? "bg-surface-2 text-faint"
                        : "bg-accent-soft text-accent"
                    }`}
                    title={
                      item.stale
                        ? item.staleReasons.join(" ")
                        : t("dash.status.snapshot")
                    }
                  >
                    {item.match_score}%
                    {item.stale ? ` · ${t("dash.status.stale")}` : ""}
                  </span>
                )}
                {item.match_score === null &&
                  item.match_status === "incomplete" && (
                    <span className="rounded-full bg-warning-soft px-2.5 py-1 text-[11px] font-bold text-warning">
                      {t("dash.status.incomplete")}
                    </span>
                  )}
                <Link
                  href={`/opportunities/${encodeURIComponent(item.opportunity_key)}`}
                  className="inline-flex min-h-[34px] items-center rounded-xl border border-line-strong bg-surface px-3 py-1.5 text-xs font-bold text-accent transition-colors hover:bg-accent-soft"
                >
                  {t("dash.buttons.view")}
                </Link>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <EmptyState
          icon="bookmark"
          title={t("dash.empty.nothingSaved.title")}
          body={t("dash.empty.nothingSaved.body")}
          cta={{
            label: t("dash.buttons.searchAll"),
            href: "/opportunities",
          }}
        />
      )}
    </GlassCard>
  );
}

// ---------------------------------------------------------------------------
// Subscription card — display-only summary of the user's own subscription.
// Never grants anything: plan identity comes from the server-resolved
// BillingStatus row (historical plans keep their label), entitlements are
// decided exclusively by the entitlement service elsewhere.
// ---------------------------------------------------------------------------

/** Exported for behavioral tests: the card is display-only — it renders
 *  the server-resolved summary and nothing else (no entitlement logic). */
export function SubscriptionCard({
  subscription,
  t,
  locale,
}: {
  subscription: DashboardSubscription;
  t: T;
  locale: string;
}) {
  const statusKey =
    subscription.status === "active"
      ? "statusActive"
      : subscription.status === "canceled"
        ? "statusCanceled"
        : subscription.status === "expired"
          ? "statusExpired"
          : "statusNone";
  const tone =
    subscription.status === "active"
      ? "bg-success-soft text-success"
      : subscription.status === "none"
        ? "bg-line/60 text-muted"
        : "bg-warning-soft text-warning";
  return (
    <GlassCard variant="surface" className="p-5 sm:p-6" as="section">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-bold text-ink">{t("dash.subscription.title")}</h2>
        <Link
          href="/settings/billing"
          className="text-xs font-semibold text-accent hover:underline"
        >
          {t("dash.subscription.manage")}
        </Link>
      </div>
      {subscription.lookupFailed ? (
        <p className="mt-3 text-xs leading-5 text-muted">
          {t("billing.currentPlan.lookupFailed")}
        </p>
      ) : (
        <>
          <div className="mt-4 flex flex-wrap items-center gap-2.5">
            <span className="text-base font-bold text-ink">
              {subscription.planLabel}
            </span>
            <span
              className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.08em] ${tone}`}
            >
              {t(`billing.currentPlan.${statusKey}`)}
            </span>
          </div>
          {subscription.status === "none" && (
            <p className="mt-2.5 text-xs text-muted">
              {t("dash.subscription.none")}
            </p>
          )}
          {(subscription.status === "canceled" ||
            subscription.status === "expired") && (
            <p className="mt-2.5 text-xs text-muted">
              {t("dash.subscription.lapsed")}
            </p>
          )}
          {(subscription.periodStartMs !== null ||
            subscription.periodEndMs !== null ||
            subscription.provider !== null) && (
            <dl className="mt-5 space-y-3.5 text-sm">
              {subscription.periodStartMs !== null && (
                <Detail
                  label={t("billing.currentPlan.periodStart")}
                  value={formatDate(
                    new Date(subscription.periodStartMs).toISOString(),
                    locale,
                  )}
                />
              )}
              {subscription.periodEndMs !== null && (
                <Detail
                  label={t("billing.currentPlan.periodEnd")}
                  value={formatDate(
                    new Date(subscription.periodEndMs).toISOString(),
                    locale,
                  )}
                />
              )}
              {subscription.provider !== null && (
                <Detail
                  label={t("billing.currentPlan.provider")}
                  value={
                    subscription.provider === "mock"
                      ? t("billing.currentPlan.providerMock")
                      : subscription.provider
                  }
                />
              )}
            </dl>
          )}
        </>
      )}
    </GlassCard>
  );
}

// ---------------------------------------------------------------------------
// Small shared pieces
// ---------------------------------------------------------------------------

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-line pb-3">
      <dt className="shrink-0 text-xs text-muted">{label}</dt>
      <dd className="max-w-[62%] break-words text-end text-xs font-semibold text-ink-soft">
        {value}
      </dd>
    </div>
  );
}

/** Locale-aware short date (de-DE / en-US / fr-FR / ar). */
function formatDate(value: string, locale: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
  }).format(date);
}
