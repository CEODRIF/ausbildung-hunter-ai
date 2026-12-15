"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useI18n } from "@/lib/i18n";

export type AdminUserRow = {
  id: string;
  email: string;
  is_admin: boolean;
  account_status?: string;
  ban_type?: "none" | "temporary" | "permanent";
  banned_until?: string | null;
  subscription: {
    plan: string;
    status: string;
    provider: string | null;
    current_period_start: string | null;
    current_period_end: string | null;
    canceled_at: string | null;
    trial_activated_at: string | null;
  } | null;
};

type Result = { kind: "ok" | "error"; message: string } | null;

type ActionExtra = {
  plan?: string;
  periodDays?: number;
  banDuration?: "24h" | "168h" | "720h" | "permanent";
};

interface PendingAction {
  action: string;
  /** i18n key of the button label — shown in the confirmation so the
   *  administrator sees exactly which action on which user they approve. */
  labelKey: string;
  /** Detail line (plan + duration / current plan / ban duration) — the
   *  confirmation must identify target e-mail, details AND the exact action. */
  detailKey?: string;
  detailVars?: Record<string, string | number>;
  extra: ActionExtra;
}

/** Client-side action buttons for the admin table. The ACTOR identity is
 *  never sent: the API route derives it from the authenticated session.
 *  Only the action + documented parameters travel in the body (strict
 *  schema on the server; the server also re-validates plan and duration).
 *
 *  Two-step confirmation: EVERY access-changing action first shows an
 *  inline confirmation naming the TARGET user's e-mail, the action AND
 *  its details (plan + duration or ban duration); only the explicit second
 *  click fires the request (exactly one — the busy guard blocks repeats).
 *
 *  Reactivation reuses the user's PREVIOUS plan when it was a plus/pro
 *  grant (otherwise the historic default: plus). */
export function AdminUserActions({
  actorId,
  row,
}: {
  actorId: string;
  row: AdminUserRow;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const [result, setResult] = useState<Result>(null);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [banOpen, setBanOpen] = useState(false);

  const isBanned =
    row.ban_type === "temporary" ||
    row.ban_type === "permanent" ||
    row.account_status === "suspended";

  const previousPlan =
    row.subscription?.plan === "plus" || row.subscription?.plan === "pro"
      ? row.subscription.plan
      : "plus";

  // Strict plan↔duration pairing (Plus = 10 days, Pro = 30 days). The
  // server enforces it (executeAdminAction + the manage_subscription RPC,
  // migration 20261128) — the UI only ever sends the documented pairs.
  const reactivationDays = previousPlan === "pro" ? 30 : 10;

  const call = async (action: string, extra: ActionExtra = {}) => {
    setBusy(true);
    setResult(null);
    try {
      const response = await fetch(`/api/admin/users/${row.id}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, ...extra }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        message?: string;
      };
      setResult(
        response.ok
          ? { kind: "ok", message: data.message ?? t("admin.done") }
          : {
              kind: "error",
              message:
                data.error === "self_revoke_blocked"
                  ? t("admin.selfRevoke")
                  : data.error === "self_ban_blocked"
                    ? t("admin.selfBan")
                    : data.error === "no_subscription"
                      ? t("admin.noSubscription")
                      : data.error === "rpc_unavailable"
                        ? t("admin.rpcUnavailable")
                        : data.error === "audit_failed"
                          ? t("admin.auditFailed")
                          : t("admin.actionFailed", {
                              error: data.error ?? String(response.status),
                            }),
            },
      );
      if (response.ok) {
        setBanOpen(false);
        // Re-render the server data: the table must reflect the new
        // canonical subscription / moderation state immediately.
        router.refresh();
      }
    } catch {
      setResult({ kind: "error", message: t("admin.networkError") });
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    if (!pending) return;
    const action = pending;
    setPending(null);
    await call(action.action, action.extra);
  };

  const button =
    "rounded-lg border border-line-strong bg-surface px-2.5 py-1.5 text-xs font-semibold text-ink-soft transition-colors hover:bg-surface-2 disabled:opacity-50";

  const actionButton = (
    action: string,
    labelKey: string,
    extra: ActionExtra,
    detailKey?: string,
    detailVars?: Record<string, string | number>,
    className = "",
  ) => (
    <button
      type="button"
      className={`${button} ${className}`}
      disabled={busy}
      onClick={() => {
        setResult(null);
        setPending({ action, labelKey, extra, detailKey, detailVars });
      }}
    >
      {t(labelKey)}
    </button>
  );

  return (
    <div className="flex flex-col gap-2">
      {/* Row 1: Subscription management */}
      <div className="flex flex-wrap items-center gap-1.5">
        {actionButton(
          "set_plan",
          "admin.plus10",
          { plan: "plus", periodDays: 10 },
          "admin.detailPlan",
          { plan: "Plus", days: 10 },
        )}
        {actionButton(
          "set_plan",
          "admin.pro30",
          { plan: "pro", periodDays: 30 },
          "admin.detailPlan",
          { plan: "Pro", days: 30 },
        )}
        {row.subscription &&
          row.subscription.status === "active" &&
          actionButton(
            "cancel_subscription",
            "admin.cancelSub",
            {},
            "admin.detailCancel",
            { plan: row.subscription.plan },
          )}
        {row.subscription &&
          row.subscription.status !== "active" &&
          actionButton(
            "reactivate_subscription",
            "admin.reactivate",
            { plan: previousPlan, periodDays: reactivationDays },
            "admin.detailPlan",
            {
              plan: previousPlan === "pro" ? "Pro" : "Plus",
              days: reactivationDays,
            },
          )}
      </div>

      {/* Row 2: Account moderation (ban / unban) & admin role */}
      <div className="flex flex-wrap items-center gap-1.5">
        {row.id !== actorId &&
          (isBanned ? (
            actionButton(
              "unban_user",
              "admin.unbanUser",
              {},
              "admin.detailUnban",
              undefined,
              "border-success/35 bg-success-soft text-success hover:bg-success/15",
            )
          ) : (
            <button
              type="button"
              className={`${button} border-danger/30 text-danger hover:bg-danger-soft`}
              disabled={busy}
              aria-expanded={banOpen}
              onClick={() => setBanOpen((open) => !open)}
            >
              {t("admin.banMenu")}
            </button>
          ))}

        {row.is_admin ? (
          row.id === actorId ? (
            <span className="rounded-md bg-surface-2 px-2 py-1 text-[10px] font-semibold text-faint">
              {t("admin.you")}
            </span>
          ) : (
            actionButton(
              "revoke_admin",
              "admin.revokeAdmin",
              {},
              undefined,
              undefined,
              "text-danger",
            )
          )
        ) : (
          actionButton(
            "grant_admin",
            "admin.grantAdmin",
            {},
            undefined,
            undefined,
            "text-ai",
          )
        )}
      </div>

      {/* Expandable ban duration picker (each option uses two-step confirmation) */}
      {banOpen && !isBanned && row.id !== actorId && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-danger/25 bg-danger-soft/60 p-2">
          {actionButton(
            "ban_user",
            "admin.ban24h",
            { banDuration: "24h" },
            "admin.detailBanTemp",
            { duration: t("admin.ban24h") },
            "border-warning/35 bg-surface text-warning hover:bg-warning-soft",
          )}
          {actionButton(
            "ban_user",
            "admin.ban7d",
            { banDuration: "168h" },
            "admin.detailBanTemp",
            { duration: t("admin.ban7d") },
            "border-warning/35 bg-surface text-warning hover:bg-warning-soft",
          )}
          {actionButton(
            "ban_user",
            "admin.ban30d",
            { banDuration: "720h" },
            "admin.detailBanTemp",
            { duration: t("admin.ban30d") },
            "border-warning/35 bg-surface text-warning hover:bg-warning-soft",
          )}
          {actionButton(
            "ban_user",
            "admin.banPermanent",
            { banDuration: "permanent" },
            "admin.detailBanPerm",
            undefined,
            "border-danger/40 bg-danger text-white hover:bg-danger/90",
          )}
        </div>
      )}

      {result && (
        <span
          className={`text-xs font-semibold ${
            result.kind === "ok" ? "text-success" : "text-danger"
          }`}
          role="status"
        >
          {result.message}
        </span>
      )}

      {pending && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-warning/40 bg-warning-soft px-3 py-2">
          <span className="text-xs font-semibold text-warning">
            {t("admin.confirmBody", {
              email: row.email,
              action: t(pending.labelKey),
            })}
            {pending.detailKey && (
              <span className="block font-normal">
                {t("admin.confirmDetail", {
                  detail: t(pending.detailKey, pending.detailVars ?? {}),
                })}
              </span>
            )}
          </span>
          <button
            type="button"
            className="rounded-lg bg-warning px-2.5 py-1 text-xs font-bold text-white disabled:opacity-50"
            disabled={busy}
            onClick={confirm}
          >
            {t("admin.confirmYes")}
          </button>
          <button
            type="button"
            className={button}
            disabled={busy}
            onClick={() => setPending(null)}
          >
            {t("admin.confirmNo")}
          </button>
        </div>
      )}
    </div>
  );
}
