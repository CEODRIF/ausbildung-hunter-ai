"use client";

import { useState } from "react";
import Link from "next/link";
import { Icon } from "@/components/icon";
import { useI18n } from "@/lib/i18n";
import { addOpportunityToApplicationCenterAction } from "@/app/auto-bewerb/actions";

export function DashboardAddToCenterButton({
  opportunityId,
  initialInCenter = false,
}: {
  opportunityId: string;
  initialInCenter?: boolean;
}) {
  const { t } = useI18n();
  const [inCenter, setInCenter] = useState(initialInCenter);
  const [adding, setAdding] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);

  async function handleAdd() {
    if (adding || inCenter) return;
    setAdding(true);
    setErrorCode(null);
    try {
      const result = await addOpportunityToApplicationCenterAction(opportunityId);
      if (result.ok) {
        setInCenter(true);
        return;
      }
      if (result.code === "already_in_center") {
        setInCenter(true);
        return;
      }
      setErrorCode(result.code);
    } catch {
      setErrorCode("unknown");
    } finally {
      setAdding(false);
    }
  }

  if (inCenter) {
    return (
      <Link
        href="/auto-bewerb"
        className="inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-xl bg-accent-soft px-3 py-1.5 text-xs font-bold text-accent transition-colors hover:bg-accent/20"
      >
        <Icon name="check" size={13} />
        <span>{t("search.addedToCenter")}</span>
      </Link>
    );
  }

  return (
    <div className="inline-flex flex-col items-end">
      <button
        type="button"
        disabled={adding}
        aria-busy={adding}
        onClick={() => void handleAdd()}
        className="inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-xl bg-accent px-3 py-1.5 text-xs font-bold text-white transition-colors hover:bg-accent-deep disabled:cursor-not-allowed disabled:opacity-60"
      >
        <Icon name="send" size={12} />
        <span>
          {adding ? t("search.addingToCenter") : t("search.addToCenter")}
        </span>
      </button>
      {errorCode && (
        <p role="alert" className="mt-1 text-[11px] font-semibold text-danger">
          {t(`search.addToCenterErrors.${errorCode}`)}
        </p>
      )}
    </div>
  );
}
