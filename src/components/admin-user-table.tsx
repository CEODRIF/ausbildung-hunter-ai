import { Card } from "@/components/ui";
import { Icon } from "@/components/icon";
import {
  AdminUserActions,
  type AdminUserRow,
} from "@/components/admin-user-actions";
import { AdminAuditLog } from "@/components/admin-audit-log";
import type { AdminUserListRow } from "@/lib/billing/admin-users";

/**
 * Presentational table for /admin/users — rendered by the page (which owns
 * the double server-side gate + listAdminUsers). Pure layout; the row data
 * is the trusted, server-derived list (AdminUserListRow).
 */

type T = (path: string, vars?: Record<string, string | number>) => string;

function formatRelativeActivity(
  iso: string | null,
  t: T,
  locale: string,
): string {
  if (!iso) return t("admin.neverActive");
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return t("admin.neverActive");
  const diffMin = Math.max(0, Math.floor((Date.now() - ms) / 60_000));
  if (diffMin < 2) return t("admin.justNow");
  if (diffMin < 60) return t("admin.minutesAgo", { count: diffMin });
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return t("admin.hoursAgo", { count: diffHours });
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays <= 14) return t("admin.daysAgo", { count: diffDays });
  return new Date(ms).toLocaleDateString(locale);
}

export function AdminUserTable({
  t,
  locale,
  users,
  actorId,
}: {
  t: T;
  locale: string;
  users: AdminUserListRow[];
  actorId: string;
}) {
  const fmtDate = (iso: string) => new Date(iso).toLocaleDateString(locale);

  return (
    <Card className="mt-5 overflow-hidden rounded-3xl shadow-[var(--shadow-card)]">
      {users.length === 0 ? (
        <p className="px-6 py-12 text-center text-sm text-muted">
          {t("admin.noMatch")}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-start text-sm">
            <thead>
              <tr className="border-b border-line bg-surface-2/70 text-[11px] uppercase tracking-[0.08em] text-faint">
                <th className="px-5 py-3.5 text-start">{t("admin.user")}</th>
                <th className="px-4 py-3.5 text-start">{t("admin.plan")}</th>
                <th className="px-4 py-3.5 text-start">
                  {t("admin.emailsColumn")}
                </th>
                <th className="px-5 py-3.5 text-start">{t("admin.actions")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {users.map((row) => {
                const isBanned = row.ban_type !== "none";
                const initials = (row.full_name || row.email)
                  .split(/\s+/)
                  .map((p) => p[0])
                  .slice(0, 2)
                  .join("")
                  .toUpperCase();

                return (
                  <tr
                    key={row.id}
                    className={`align-top transition-colors ${
                      isBanned
                        ? "bg-danger-soft/30 hover:bg-danger-soft/45"
                        : "hover:bg-surface-2/40"
                    }`}
                  >
                    {/* User identity + presence + account info */}
                    <td className="px-5 py-4">
                      <div className="flex items-start gap-3">
                        <div className="relative shrink-0">
                          <span
                            aria-hidden="true"
                            className={`flex h-10 w-10 items-center justify-center rounded-full text-xs font-bold ${
                              isBanned
                                ? "bg-danger-soft text-danger"
                                : "bg-accent-soft text-accent"
                            }`}
                          >
                            {initials}
                          </span>
                          <span
                            title={
                              isBanned
                                ? t("admin.bannedPermBadge")
                                : row.is_online
                                  ? t("admin.onlineNow")
                                  : t("admin.offline")
                            }
                            className={`absolute -bottom-0.5 -end-0.5 h-3 w-3 rounded-full border-2 border-surface ${
                              isBanned
                                ? "bg-danger"
                                : row.is_online
                                  ? "bg-emerald-500"
                                  : "bg-line-strong"
                            }`}
                          />
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="truncate font-semibold text-ink">
                              {row.full_name || "—"}
                            </p>
                            {row.is_admin && (
                              <span className="rounded-md bg-ai-soft px-1.5 py-0.5 text-[10px] font-bold text-ai">
                                {t("admin.adminBadge")}
                              </span>
                            )}
                            {row.ban_type === "permanent" && (
                              <span className="rounded-md bg-danger-soft px-1.5 py-0.5 text-[10px] font-bold text-danger">
                                {t("admin.bannedPermBadge")}
                              </span>
                            )}
                            {row.ban_type === "temporary" && (
                              <span className="rounded-md bg-warning-soft px-1.5 py-0.5 text-[10px] font-bold text-warning">
                                {t("admin.bannedTempBadge", {
                                  date: row.banned_until
                                    ? fmtDate(row.banned_until)
                                    : "—",
                                })}
                              </span>
                            )}
                          </div>

                          <p
                            className="mt-0.5 truncate text-xs text-muted"
                            dir="ltr"
                          >
                            {row.email}
                          </p>

                          <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-muted">
                            {row.is_online ? (
                              <span className="inline-flex items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-400">
                                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                                {t("admin.onlineNow")}
                              </span>
                            ) : (
                              <span>
                                {t("admin.lastActive", {
                                  time: formatRelativeActivity(
                                    row.last_active_at,
                                    t,
                                    locale,
                                  ),
                                })}
                              </span>
                            )}

                            <span aria-hidden="true" className="text-line-strong">
                              ·
                            </span>

                            <span>
                              {t("admin.joined", {
                                date: fmtDate(row.created_at),
                              })}
                            </span>

                            {row.selected_goal && (
                              <>
                                <span
                                  aria-hidden="true"
                                  className="text-line-strong"
                                >
                                  ·
                                </span>
                                <span className="rounded-md bg-surface-2 px-1.5 py-0.5 font-medium capitalize text-ink-soft">
                                  {row.selected_goal}
                                </span>
                              </>
                            )}

                            {row.email_provider && (
                              <>
                                <span
                                  aria-hidden="true"
                                  className="text-line-strong"
                                >
                                  ·
                                </span>
                                <span className="inline-flex items-center gap-1 rounded-md bg-accent-soft/70 px-1.5 py-0.5 font-semibold capitalize text-accent">
                                  <Icon name="mail" size={11} />
                                  {t("admin.mailConnected", {
                                    provider: row.email_provider,
                                  })}
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    </td>

                    {/* Subscription & validity */}
                    <td className="px-4 py-4">
                      {describePlanCell(row.subscription, t, locale)}
                    </td>

                    {/* Daily emails + total sent + active companies + AI */}
                    <td className="px-4 py-4">
                      <div className="flex flex-col gap-1.5">
                        <span
                          className={`inline-flex w-fit items-center gap-1.5 rounded-xl px-2.5 py-1 text-xs font-bold ${
                            row.usage_today.emails_sent > 0
                              ? "bg-accent-soft text-accent"
                              : "bg-surface-2 text-muted"
                          }`}
                        >
                          <Icon name="mail" size={13} />
                          {t("admin.emailsToday", {
                            count: row.usage_today.emails_sent,
                          })}
                        </span>

                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-muted">
                          <span>
                            {t("admin.emailsTotal", {
                              count: row.emails_sent_total,
                            })}
                          </span>
                          <span aria-hidden="true" className="text-line-strong">
                            ·
                          </span>
                          <span>
                            {t("admin.activeCompanies", {
                              count: row.active_companies,
                            })}
                          </span>
                          {row.usage_today.ai_requests > 0 && (
                            <>
                              <span
                                aria-hidden="true"
                                className="text-line-strong"
                              >
                                ·
                              </span>
                              <span>
                                {t("admin.aiToday", {
                                  count: row.usage_today.ai_requests,
                                })}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </td>

                    {/* Subscription, ban & role actions + audit trail */}
                    <td className="px-5 py-4">
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
                        <AdminUserActions actorId={actorId} row={row} />
                        <AdminAuditLog userId={row.id} />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

/** Canonical subscription state cell — computed SERVER-side from the
 *  trusted row (never client state): plan + source (admin grants are
 *  labeled as such, never as payments) + effective state (active until /
 *  canceled / expired, with the relevant date) + the trial window for
 *  trial rows (start = the one-shot activation stamp). */
function describePlanCell(
  sub: AdminUserRow["subscription"],
  t: T,
  locale: string,
) {
  if (!sub) {
    return (
      <span className="inline-flex rounded-lg bg-surface-2 px-2 py-1 text-xs font-medium text-muted">
        {t("admin.noPlan")}
      </span>
    );
  }
  const now = Date.now();
  const fmt = (iso: string) => new Date(iso).toLocaleDateString(locale);
  const endIso = sub.current_period_end;
  const endMs = endIso ? Date.parse(endIso) : null;
  let state: string;
  let isLive = false;
  if (sub.plan === "free") {
    state = t("admin.noPlan");
  } else if (sub.status === "canceled") {
    state = t("admin.stateCanceled", {
      date: sub.canceled_at ? fmt(sub.canceled_at) : "—",
    });
  } else if (
    sub.status === "expired" ||
    (sub.status === "active" && endMs !== null && endMs <= now)
  ) {
    state = t("admin.stateExpired", { date: endIso ? fmt(endIso) : "—" });
  } else {
    isLive = true;
    state = t("admin.stateActiveUntil", { date: endIso ? fmt(endIso) : "—" });
  }
  const adminGrant = sub.provider === "manual" && sub.plan !== "trial";
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-1.5">
        <span
          className={`inline-flex rounded-lg px-2 py-0.5 text-xs font-bold uppercase tracking-wide ${
            isLive
              ? sub.plan === "pro"
                ? "bg-ai-soft text-ai"
                : "bg-success-soft text-success"
              : "bg-surface-2 text-muted"
          }`}
        >
          {sub.plan}
        </span>
        {adminGrant && (
          <span className="text-[11px] font-semibold text-ai">
            {t("admin.grantedByAdmin")}
          </span>
        )}
      </div>
      <span className="text-[11px] text-muted">{state}</span>
      {sub.plan === "trial" && sub.trial_activated_at && endIso && (
        <span className="text-[11px] text-muted">
          {t("admin.trialRange", {
            start: fmt(sub.trial_activated_at),
            end: fmt(endIso),
          })}
        </span>
      )}
    </div>
  );
}
