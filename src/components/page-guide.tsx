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

/** Undo a permanent dismissal (used by the reopen chip). */
function clearDismissal(page: GuidePageKey): void {
  try {
    window.localStorage.removeItem(storageKey(page));
  } catch {
    // Nothing to clear when storage is unavailable.
  }
}

export function PageGuide({
  page,
  raised = false,
}: {
  page: GuidePageKey;
  /**
   * Lift the card above a bottom-docked composer. The AI page pins a chat
   * input bar to the bottom of the viewport, so the default `bottom-4` anchor
   * would land the guide ON the text field — `raised` clears it.
   */
  raised?: boolean;
}) {
  const { t, lang } = useI18n();
  const content = useMemo(() => GUIDE_CONTENT[page][lang], [page, lang]);
  const [visible, setVisible] = useState(false);
  const [step, setStep] = useState(0);
  // Hidden by the permanent flag or an earlier dismissal in this session:
  // the guide stays REACHABLE through a compact reopen chip instead of
  // vanishing for good (the AI page's report: a dismissed guide had no way
  // back and the user concluded the bar was broken).
  const [hidden, setHidden] = useState(false);

  // Decide visibility ONCE per mount (after hydration): permanently dismissed
  // or already dismissed for this session → stay quiet. Post-hydration on
  // purpose — localStorage is the client's persistence boundary (same pattern
  // as the i18n language restore in src/lib/i18n/index.tsx).
  useEffect(() => {
    if (sessionDismissed.has(page)) return;
    if (isPermanentlyDismissed(page)) {
      // Permanently dismissed → keep the card closed but leave the reopen
      // chip available (a guide can never become unreachable again).
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setHidden(true);
      return;
    }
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
    setHidden(true);
  }, [page, closeForSession]);

  /** Bring a permanently dismissed guide back (and forget the dismissal). */
  const reopen = useCallback(() => {
    clearDismissal(page);
    sessionDismissed.delete(page);
    setHidden(false);
    setStep(0);
    setVisible(true);
  }, [page]);

  // Bottom anchor shared by the card AND the chip. `raised` clears the AI
  // page's docked composer instead of covering it.
  const anchorClass = raised
    ? "bottom-[calc(11rem_+_env(safe-area-inset-bottom))] sm:bottom-[8.5rem]"
    : "bottom-[calc(6rem_+_env(safe-area-inset-bottom))] sm:bottom-4";

  if (!visible || content.steps.length === 0) {
    if (!hidden || content.steps.length === 0) return null;
    // Reopen chip: the guide was permanently dismissed, but the user can
    // always bring it back — on every page, without affecting any other page.
    return (
      <button
        type="button"
        onClick={reopen}
        aria-label={t("account.pageGuideReopenAria")}
        title={t("account.pageGuideReopen")}
        className={`fixed end-3 z-40 flex h-9 items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-[11px] font-semibold text-muted shadow-lg shadow-ink/10 transition-colors hover:text-accent sm:end-4 ${anchorClass}`}
      >
        {t("account.pageGuideReopen")}
      </button>
    );
  }

  const current = content.steps[step];

  return (
    <div
      className={`fixed inset-x-3 ${anchorClass} z-50 flex max-h-[min(42dvh,19rem)] flex-col overflow-hidden rounded-2xl border border-line bg-surface p-3 shadow-xl shadow-ink/10 sm:inset-x-auto sm:end-4 sm:max-h-[min(70vh,32rem)] sm:w-[min(92vw,22rem)] sm:p-4`}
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
