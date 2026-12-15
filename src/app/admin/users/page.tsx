import Link from "next/link";
import { redirect } from "next/navigation";
import { Icon } from "@/components/icon";
import { getCurrentUserAndProfile } from "@/lib/auth";
import { requireAdmin } from "@/lib/billing/admin";
import { listAdminUsers } from "@/lib/billing/admin-users";
import { getServerT, getRequestLang } from "@/lib/i18n/server";
import { localeForLang } from "@/lib/i18n/core";
import { AdminUserTable } from "@/components/admin-user-table";

export const dynamic = "force-dynamic";

type T = (path: string, vars?: Record<string, string | number>) => string;
type StatusFilter = "all" | "online" | "subscribed" | "sent_today" | "banned";

function normalizeStatusFilter(raw: string | undefined): StatusFilter {
  if (
    raw === "online" ||
    raw === "subscribed" ||
    raw === "sent_today" ||
    raw === "banned"
  ) {
    return raw;
  }
  return "all";
}

/** Phase 10 — admin foundation. Gated twice: the page requires an active
 *  session AND a verified admin membership (server-side). */
export default async function AdminPage({
  searchParams,
}: {
  searchParams: Promise<{ email?: string; status?: string; feedback?: string }>;
}) {
  const { user } = await getCurrentUserAndProfile();
  if (!user) redirect("/login");
  const admin = await requireAdmin();
  if (!admin) redirect("/dashboard");

  const params = await searchParams;
  const emailQuery = params.email?.trim() ?? "";
  const statusFilter = normalizeStatusFilter(params.status);

  const [allUsers, t, lang] = await Promise.all([
    listAdminUsers(emailQuery || undefined),
    getServerT(),
    getRequestLang(),
  ]);
  const locale = localeForLang(lang);

  const onlineCount = allUsers.filter((u) => u.is_online).length;
  const activePlansCount = allUsers.filter((u) => u.has_active_plan).length;
  const emailsTodayTotal = allUsers.reduce(
    (sum, u) => sum + u.usage_today.emails_sent,
    0,
  );
  const sentTodayUsersCount = allUsers.filter(
    (u) => u.usage_today.emails_sent > 0,
  ).length;
  const bannedCount = allUsers.filter((u) => u.ban_type !== "none").length;

  const filteredUsers = allUsers.filter((row) => {
    if (statusFilter === "online") return row.is_online;
    if (statusFilter === "subscribed") return row.has_active_plan;
    if (statusFilter === "sent_today") return row.usage_today.emails_sent > 0;
    if (statusFilter === "banned") return row.ban_type !== "none";
    return true;
  });

  const buildFilterHref = (nextStatus: StatusFilter) => {
    const q = new URLSearchParams();
    if (emailQuery) q.set("email", emailQuery);
    if (nextStatus !== "all") q.set("status", nextStatus);
    const qs = q.toString();
    return qs ? `/admin/users?${qs}` : "/admin/users";
  };

  const statusTabs: Array<{
    key: StatusFilter;
    label: string;
    count: number;
  }> = [
    { key: "all", label: t("admin.filterAll"), count: allUsers.length },
    { key: "online", label: t("admin.filterOnline"), count: onlineCount },
    {
      key: "subscribed",
      label: t("admin.filterSubscribed"),
      count: activePlansCount,
    },
    {
      key: "sent_today",
      label: t("admin.filterSentToday"),
      count: sentTodayUsersCount,
    },
    { key: "banned", label: t("admin.filterBanned"), count: bannedCount },
  ];

  return (
    <>
      <div className="mt-8 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <span
            aria-hidden="true"
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-white shadow-[var(--shadow-card)]"
            style={{ background: "var(--gradient-neon)" }}
          >
            <Icon name="user" size={22} />
          </span>
          <div>
            <h1 className="text-2xl font-bold tracking-[-0.03em] text-ink sm:text-3xl">
              {t("admin.title")}
            </h1>
            <p className="mt-1 text-sm text-muted">{t("admin.subtitle")}</p>
          </div>
        </div>
        <AdminFilterForm
          t={t}
          initial={emailQuery}
          status={statusFilter}
        />
      </div>

      {/* Compact server-computed KPI overview strip (zero extra DB load) */}
      <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <KpiCard
          label={t("admin.statUsers")}
          value={allUsers.length}
          tone="neutral"
        />
        <KpiCard
          label={t("admin.statOnline")}
          value={onlineCount}
          tone="online"
        />
        <KpiCard
          label={t("admin.statActivePlans")}
          value={activePlansCount}
          tone="accent"
        />
        <KpiCard
          label={t("admin.statEmailsToday")}
          value={emailsTodayTotal}
          tone="ai"
        />
        <KpiCard
          label={t("admin.statBanned")}
          value={bannedCount}
          tone="danger"
        />
      </div>

      {/* Quick status filter bar */}
      <div className="mt-5 flex flex-wrap items-center gap-2">
        {statusTabs.map((tab) => {
          const active = statusFilter === tab.key;
          return (
            <Link
              key={tab.key}
              href={buildFilterHref(tab.key)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors ${
                active
                  ? "border-accent bg-accent text-white shadow-sm"
                  : "border-line-strong bg-surface text-ink-soft hover:bg-surface-2"
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                  active
                    ? "bg-white/20 text-white"
                    : "bg-surface-2 text-muted"
                }`}
              >
                {tab.count}
              </span>
            </Link>
          );
        })}

        {(emailQuery || statusFilter !== "all") && (
          <Link
            href="/admin/users"
            className="rounded-xl px-2.5 py-1.5 text-xs font-semibold text-muted transition-colors hover:bg-surface-2 hover:text-ink"
          >
            {t("admin.clearFilter")}
          </Link>
        )}
      </div>

      {params.feedback && (
        <p className="mt-4 flex items-center gap-2 rounded-2xl border border-success/25 bg-success-soft px-4 py-3 text-sm font-semibold text-success">
          <Icon name="check" size={15} className="shrink-0" />
          {params.feedback}
        </p>
      )}

      <AdminUserTable
        t={t}
        locale={locale}
        users={filteredUsers}
        actorId={admin.id}
      />
    </>
  );
}

function KpiCard({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: "neutral" | "online" | "accent" | "ai" | "danger";
}) {
  const valueColor =
    tone === "online"
      ? "text-emerald-600 dark:text-emerald-400"
      : tone === "accent"
        ? "text-accent"
        : tone === "ai"
          ? "text-ai"
          : tone === "danger" && value > 0
            ? "text-danger"
            : "text-ink";

  return (
    <div className="rounded-2xl border border-line bg-surface px-4 py-3.5 shadow-[var(--shadow-card)]">
      <div className="flex items-center gap-1.5 text-xs font-medium text-muted">
        {tone === "online" && (
          <span
            aria-hidden="true"
            className="h-2 w-2 rounded-full bg-emerald-500"
          />
        )}
        <span className="truncate">{label}</span>
      </div>
      <p className={`mt-1.5 text-2xl font-bold tracking-tight ${valueColor}`}>
        {value}
      </p>
    </div>
  );
}

function AdminFilterForm({
  t,
  initial,
  status,
}: {
  t: T;
  initial: string;
  status: StatusFilter;
}) {
  return (
    <form
      action="/admin/users"
      method="GET"
      className="flex w-full items-center gap-2 rounded-2xl border border-line-strong bg-surface p-1.5 shadow-[var(--shadow-card)] sm:w-auto"
    >
      {status !== "all" && (
        <input type="hidden" name="status" value={status} />
      )}
      <div className="relative flex-1 sm:flex-initial">
        <span className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-faint">
          <Icon name="search" size={15} />
        </span>
        <input
          type="search"
          name="email"
          defaultValue={initial}
          placeholder={t("admin.filterPlaceholder")}
          aria-label={t("admin.filterPlaceholder")}
          className="w-full rounded-xl bg-surface-2/70 py-2 pe-3 ps-9 text-sm text-ink outline-none transition placeholder:text-faint focus:bg-surface focus:ring-2 focus:ring-accent/30 sm:w-60"
        />
      </div>
      <button
        type="submit"
        className="shrink-0 rounded-xl bg-accent px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-accent-deep"
      >
        {t("admin.filter")}
      </button>
    </form>
  );
}
