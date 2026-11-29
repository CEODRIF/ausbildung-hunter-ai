"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useI18n } from "@/lib/i18n";
import {
  GUIDE_CONTENT,
  type GuidePageKey,
} from "@/lib/guides/content";

/**
 * Per-page walkthrough guide ("how do I use this page?").
 *
 * Behaviour (product spec, exact):
 *  - On entering a page, the guide appears and explains the page
 *    PARAGRAPH BY PARAGRAPH with a light animation (fade-up, re-triggered
 *    per step via the React key).
 *  - Every paragraph offers exactly TWO buttons:
 *    • "فهمت" (Got it) → advances to the next paragraph; on the last one it
 *      closes. This dismissal is SESSION-ONLY (in-memory), so the guide
 *      shows again on every FRESH LOGIN / new page load.
 *    • "عدم الإظهار مرة أخرى" (Don't show again) → closes and writes a
 *      PERMANENT dismissal to localStorage — the guide never appears again.
 *
 * The card floats above the page content without blocking it (no overlay),
 * so it informs without interrupting the workflow.
 */

/** In-memory dismissal: lives only as long as the loaded app session.
 *  A fresh login / new tab / reload starts empty → the guide shows again. */
const sessionDismissed = new Set<GuidePageKey>();

function storageKey(page: GuidePageKey): string {
  return `ausbildungweg-guide:${page}`;
}

function isPermanentlyDismissed(page: GuidePageKey): boolean {
  try {
    return window.localStorage.getItem(storageKey(page)) === "1";
  } catch {
    return false;
  }
}

function persistDismissal(page: GuidePageKey): void {
  try {
    window.localStorage.setItem(storageKey(page), "1");
  } catch {
    // Storage unavailable (private mode) — the in-memory dismissal still
    // keeps this session quiet; the guide simply shows again next login.
  }
}

export function PageGuide({ page }: { page: GuidePageKey }) {
  const { t, lang } = useI18n();
  const content = useMemo(() => GUIDE_CONTENT[page][lang], [page, lang]);
  const [visible, setVisible] = useState(false);
  const [step, setStep] = useState(0);

  // Decide visibility ONCE per mount (after hydration): permanently dismissed
  // or already dismissed for this session → stay quiet. Post-hydration on
  // purpose — localStorage is the client's persistence boundary (same pattern
  // as the i18n language restore in src/lib/i18n/index.tsx).
  useEffect(() => {
    if (sessionDismissed.has(page)) return;
    if (isPermanentlyDismissed(page)) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setVisible(true);
  }, [page]);

  const closeForSession = useCallback(() => {
    sessionDismissed.add(page);
    setVisible(false);
  }, [page]);

  const handleGotIt = useCallback(() => {
    if (step < content.steps.length - 1) {
      setStep((current) => current + 1);
    } else {
      closeForSession();
    }
  }, [step, content.steps.length, closeForSession]);

  const handleDontShowAgain = useCallback(() => {
    persistDismissal(page);
    closeForSession();
  }, [page, closeForSession]);

  if (!visible || content.steps.length === 0) return null;

  const current = content.steps[step];

  return (
    <div
      className="fixed inset-x-3 bottom-[calc(6rem_+_env(safe-area-inset-bottom))] z-50 flex max-h-[min(42dvh,19rem)] flex-col overflow-hidden rounded-2xl border border-line bg-surface p-3 shadow-xl shadow-ink/10 sm:inset-x-auto sm:bottom-4 sm:end-4 sm:max-h-[min(70vh,32rem)] sm:w-[min(92vw,22rem)] sm:p-4"
      role="dialog"
      aria-label={content.heading}
    >
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-bold uppercase tracking-wide text-muted">
          {content.heading}
        </p>
        <p className="shrink-0 text-[11px] font-semibold text-muted">
          {t("account.pageGuideStep", {
            current: step + 1,
            total: content.steps.length,
          })}
        </p>
      </div>

      {/* Keyed by step index: the fade-up animation re-triggers per paragraph. */}
      <div key={step} className="anim-fade-up mt-2 min-h-0 overflow-y-auto overscroll-contain">
        <h3 className="text-sm font-bold text-ink">{current.title}</h3>
        <p className="mt-1 text-sm leading-6 text-muted">{current.body}</p>
      </div>

      <div className="mt-3 flex shrink-0 items-center gap-2 sm:mt-4">
        <button
          type="button"
          onClick={handleGotIt}
          className="min-h-10 flex-1 rounded-lg bg-accent px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-accent-dark focus:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:flex-none sm:px-4 sm:text-sm"
        >
          {t("account.pageGuideGotIt")}
        </button>
        <button
          type="button"
          onClick={handleDontShowAgain}
          className="min-h-10 flex-1 rounded-lg border border-line px-2 py-2 text-[11px] font-semibold leading-tight text-muted transition-colors hover:bg-ink/5 hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-line sm:flex-none sm:px-3 sm:text-sm"
        >
          {t("account.pageGuideDontShowAgain")}
        </button>
      </div>

      {/* Progress dots (visual only, not buttons — the spec allows exactly
          two buttons per paragraph). */}
      <div className="mt-2 flex shrink-0 items-center gap-1.5 sm:mt-3">
        {content.steps.map((_, index) => (
          <span
            key={index}
            className={`h-1.5 rounded-full transition-all duration-300 ${
              index === step ? "w-5 bg-accent" : "w-1.5 bg-line"
            }`}
          />
        ))}
      </div>
    </div>
  );
}
