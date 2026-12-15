"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { ErrorState, Skeleton } from "@/components/ui/feedback";
import { useI18n } from "@/lib/i18n";
import type {
  AutoBewerbLetter,
  AutoBewerbWorkspace,
} from "@/lib/auto-bewerb/schema";
import type { CvDocument } from "@/lib/templates/cv";
import { refreshWorkspaceAction } from "@/app/auto-bewerb/actions";
import {
  AutoBewerbContext,
  StepShell,
  ToastHost,
  type AutoBewerbDrafts,
  type ToastKind,
} from "./shared";
import { Step1Cv } from "./step1-cv";
import { Step2Companies } from "./step2-companies";

// Steps 3-7 are only reached by walking the wizard — their chunks (CV
// generation, cover letter, the e-mail rich editor, the PDF review) load on
// demand so the center's FIRST paint (steps 1-2) stays fast. Same components,
// same behavior; only the load timing changes.
const stepFallback = (
  <div className="space-y-3">
    <Skeleton className="h-6 w-1/2 rounded-full" />
    <Skeleton className="h-24 w-full rounded-2xl" />
    <Skeleton className="h-10 w-2/3 rounded-2xl" />
  </div>
);
const Step3Documents = dynamic(
  () => import("./step3-documents").then((m) => m.Step3Documents),
  { loading: () => stepFallback },
);
const Step4CvGeneration = dynamic(
  () => import("./step4-cv-generation").then((m) => m.Step4CvGeneration),
  { loading: () => stepFallback },
);
const Step5CoverLetter = dynamic(
  () => import("./step5-cover-letter").then((m) => m.Step5CoverLetter),
  { loading: () => stepFallback },
);
const Step6Email = dynamic(
  () => import("./step6-email").then((m) => m.Step6Email),
  { loading: () => stepFallback },
);
const Step7Review = dynamic(
  () => import("./step7-review").then((m) => m.Step7Review),
  { loading: () => stepFallback },
);

const STEP_TITLE_KEYS = [
  "autoBewerb.step1Title",
  "autoBewerb.step2Title",
  "autoBewerb.step3Title",
  "autoBewerb.step4Title",
  "autoBewerb.step5Title",
  "autoBewerb.step6Title",
  "autoBewerb.step7Title",
] as const;

const STEP_SUBTITLE_KEYS = [
  "autoBewerb.step1Subtitle",
  "autoBewerb.step2Subtitle",
  "autoBewerb.step3Subtitle",
  "autoBewerb.step4Subtitle",
  "autoBewerb.step5Subtitle",
  "autoBewerb.step6Subtitle",
  "autoBewerb.step7Subtitle",
] as const;

/**
 * AUTO BEWERB — the workflow controller.
 *
 * Owns the workspace snapshot (initialized by the server page), the step
 * position, the shared company selection, and unsaved generated documents.
 * Every durable change flows through the server actions in
 * `@/app/auto-bewerb/actions` and is followed by `refresh()` — the database
 * is the single source of truth, the UI is a projection of it.
 */
export function AutoBewerbClient({ initial }: { initial: AutoBewerbWorkspace }) {
  const { t } = useI18n();
  const [ws, setWs] = useState<AutoBewerbWorkspace>(initial);
  const [step, setStep] = useState(1);
  const [toast, setToast] = useState<{ kind: ToastKind; text: string } | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [companyId, setCompanyId] = useState<string | null>(
    initial.companies[0]?.company.id ?? null,
  );
  const [drafts, setDrafts] = useState<AutoBewerbDrafts>({ cv: {}, letter: {} });

  const notify = useCallback((kind: ToastKind, text: string) => {
    setToast({ kind, text });
  }, []);

  const dismissToast = useCallback(() => {
    setToast(null);
  }, []);

  // PERFORMANCE: monotonically increasing request id — when several refreshes
  // overlap (fast clicks + the 15s background sync), only the NEWEST response
  // is applied, so a slow older read can never overwrite fresher state.
  const refreshSeq = useRef(0);

  const runRefresh = useCallback(
    async (silent: boolean, catchUp: boolean) => {
      const seq = ++refreshSeq.current;
      setSyncing(true);
      try {
        const res = await refreshWorkspaceAction({ catchUp });
        if (seq !== refreshSeq.current) return; // a newer refresh superseded this one
        if (res.ok) {
          setWs(res.value);
        } else if (!silent) {
          notify("error", t("autoBewerb.refreshError"));
        }
      } catch {
        if (seq === refreshSeq.current && !silent) notify("error", t("autoBewerb.refreshError"));
      } finally {
        if (seq === refreshSeq.current) setSyncing(false);
      }
    },
    [notify, t],
  );

  // Re-read after a user action: skips the server's due-send catch-up so the
  // button responds immediately (the background sync below still runs it).
  const refresh = useCallback((silent = false) => runRefresh(silent, false), [runRefresh]);

  /** Optimistic local patch (instant UI feedback, e.g. a deleted card
   *  disappears at once). The server stays the source of truth: every patch
   *  is followed by a refresh that reconciles with the database. */
  const patchWs = useCallback((updater: (prev: AutoBewerbWorkspace) => AutoBewerbWorkspace) => {
    // Invalidate reads that started BEFORE this patch so a stale response
    // cannot resurrect e.g. a just-deleted card.
    refreshSeq.current += 1;
    setSyncing(false);
    setWs((prev) => updater(prev));
  }, []);

  // Page-load catch-up: due scheduled sends are processed server-side by the
  // refresh action itself, so the first read shows an HONEST current status.
  // The state update happens in the promise callback (not synchronously in
  // the effect body); on error the server-rendered snapshot stays honest.
  useEffect(() => {
    let cancelled = false;
    void refreshWorkspaceAction()
      .then((res) => {
        if (!cancelled && res.ok) setWs(res.value);
      })
      .catch(() => {
        /* silent catch-up — keep the server-rendered snapshot */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Background sync: while the page is open, silently re-read the workspace.
  // This is what makes a successfully sent company DISAPPEAR from the active
  // list without a manual reload — and since refreshWorkspaceAction runs the
  // server-side due-send catch-up first, an open tab also advances scheduled
  // sends (the cron tick covers closed tabs). Safe: refresh() is the single
  // sync path (silent = no toast), and drafts/inputs are separate state that
  // a refresh never touches.
  const wsReady = ws.ready;
  useEffect(() => {
    if (!wsReady) return;
    const id = setInterval(() => {
      void runRefresh(true, true);
    }, 15_000);
    return () => clearInterval(id);
  }, [wsReady, runRefresh]);

  const goToStep = useCallback((n: number) => {
    setStep(Math.min(7, Math.max(1, n)));
  }, []);

  const selectCompany = useCallback((id: string | null) => {
    setCompanyId(id);
  }, []);

  const setDraft = useCallback(
    (kind: "cv" | "letter", id: string, value: CvDocument | AutoBewerbLetter | null) => {
      setDrafts((d) => ({ ...d, [kind]: { ...d[kind], [id]: value } }));
    },
    [],
  );

  // Keep the shared selection valid when companies are added/removed —
  // DERIVED during render (no state-sync effect): an unknown id or no
  // selection falls back honestly to the first company.
  const effectiveCompanyId =
    companyId && ws.companies.some((c) => c.company.id === companyId)
      ? companyId
      : (ws.companies[0]?.company.id ?? null);

  const value = useMemo(
    () => ({
      ws,
      refresh,
      step,
      goToStep,
      toast,
      notify,
      dismissToast,
      syncing,
      companyId: effectiveCompanyId,
      selectCompany,
      drafts,
      setDraft,
      patchWs,
    }),
    [ws, refresh, step, goToStep, toast, notify, dismissToast, syncing, effectiveCompanyId, selectCompany, drafts, setDraft, patchWs],
  );

  // SETUP PENDING: the database is not ready. Be honest about WHY —
  // missing tables and a blocked probe (permissions/connectivity) are
  // different states with different remedies; no fake workflow data either way.
  if (!ws.ready) {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-16 sm:px-6">
        <ErrorState
          title={t("autoBewerb.setupPendingTitle")}
          reason={
            ws.setupIssue === "probe_error"
              ? t("autoBewerb.setupProbeErrorBody")
              : t("autoBewerb.setupPendingBody")
          }
          onRetry={() => void refresh()}
          retryLabel={t("autoBewerb.retry")}
        />
      </div>
    );
  }

  return (
    <AutoBewerbContext.Provider value={value}>
      <ToastHost />
      <StepShell title={t(STEP_TITLE_KEYS[step - 1])} subtitle={t(STEP_SUBTITLE_KEYS[step - 1])}>
        {step === 1 && <Step1Cv />}
        {step === 2 && <Step2Companies />}
        {step === 3 && <Step3Documents />}
        {step === 4 && <Step4CvGeneration />}
        {step === 5 && <Step5CoverLetter />}
        {step === 6 && <Step6Email />}
        {step === 7 && <Step7Review />}
      </StepShell>
    </AutoBewerbContext.Provider>
  );
}
