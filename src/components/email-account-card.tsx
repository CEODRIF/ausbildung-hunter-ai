import Link from "next/link";
import { Icon } from "@/components/icon";
import type { SafeEmailAccount } from "@/lib/email-oauth";
import { getServerT } from "@/lib/i18n/server";

export async function EmailAccountCard({
  account,
}: {
  account: SafeEmailAccount | null;
}) {
  const t = await getServerT();
  const label = account
    ? t(
        account.provider === "gmail"
          ? "account.connectedGmail"
          : "account.connectedOutlook",
      )
    : t("account.notConnected");
  return (
    <div className="surface-elevated flex flex-col gap-4 rounded-3xl p-5 sm:p-6">
      <div className="min-w-0">
        <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-faint">
          {t("pages.settingsEmail.title")}
        </p>
        <div className="mt-2 flex items-center gap-2">
          <span
            className={`h-2.5 w-2.5 shrink-0 rounded-full ${
              account ? "bg-success" : "bg-warning"
            }`}
          />
          <h2 className="truncate font-bold text-ink">{label}</h2>
        </div>
        {account && (
          <p className="mt-1 truncate text-xs text-muted" dir="ltr">
            {account.email}
          </p>
        )}
      </div>
      <Link
        href="/settings/email"
        className="inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-2xl border border-line-strong bg-surface px-4 text-xs font-bold text-accent transition-colors hover:border-accent/40 hover:bg-accent-soft"
      >
        {account ? t("account.manageAccount") : t("empty.noEmail.cta")}
        <Icon name="arrowRight" size={14} className="rtl:-scale-x-100" />
      </Link>
    </div>
  );
}
