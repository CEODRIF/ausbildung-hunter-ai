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
import {
  getEmailTemplatesForMode,
  isBuiltInAutoEmailTemplate,
  type ApplicationMode,
} from "@/lib/auto-bewerb/email-templates";
import {
  refreshWorkspaceAction,
  saveEmailSettingsAction,
  saveProfileExtractAction,
} from "@/app/auto-bewerb/actions";
import {
  AutoBewerbContext,
  StepShell,
  ToastHost,
  type AutoBewerbDrafts,
  type ToastKind,
} from "./shared";
import { Step1Cv } from "./step1-cv";

// Steps 2-7 are only reached by walking the wizard — their chunks (companies,
// documents, CV generation, cover letter, e-mail rich editor, PDF review) load
// on demand so the center's FIRST paint (step 1) stays fast. Same components,
// same behavior; only the load timing changes.
const stepFallback = (
  <div className="space-y-3">
    <Skeleton className="h-6 w-1/2 rounded-full" />
    <Skeleton className="h-24 w-full rounded-2xl" />
    <Skeleton className="h-10 w-2/3 rounded-2xl" />
  </div>
);
const Step2Companies = dynamic(
  () => import("./step2-companies").then((m) => m.Step2Companies),
  { loading: () => stepFallback },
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
  const [applicationMode, setApplicationModeState] = useState<ApplicationMode>(
    (initial.profile?.extracted?.preferences?.target ?? initial.profile?.extracted?.goal) === "arbeit"
      ? "arbeit"
      : "ausbildung",
  );
  const [applyingFromAbroad, setApplyingFromAbroadState] = useState(false);
  const [attachmentBundleMode, setAttachmentBundleModeState] = useState<"separate" | "merged">("separate");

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

  // Restore last active step + local application mode, abroad flag, and PDF bundle mode.
  // Runs in a microtask callback (not synchronously in effect body) to avoid cascading renders.
  const initialStoredTarget = initial.profile?.extracted?.preferences?.target ?? null;
  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled) return;
      try {
        const saved = Number(window.sessionStorage.getItem("auto-bewerb:active-step"));
        if (Number.isInteger(saved) && saved >= 1 && saved <= 7) {
          setStep(saved);
        }
        if (!initialStoredTarget) {
          const savedMode = window.localStorage.getItem("auto-bewerb:application-mode");
          if (savedMode === "arbeit" || savedMode === "ausbildung") {
            setApplicationModeState(savedMode);
          }
        }
        const savedAbroad = window.localStorage.getItem("auto-bewerb:applying-from-abroad");
        if (savedAbroad === "1") {
          setApplyingFromAbroadState(true);
        }
        const savedBundleMode = window.localStorage.getItem("auto-bewerb:bundle-mode");
        if (savedBundleMode === "merged" || savedBundleMode === "separate") {
          setAttachmentBundleModeState(savedBundleMode);
        }
      } catch {
        /* storage unavailable */
      }
    });
    return () => {
      cancelled = true;
    };
  }, [initialStoredTarget]);

  const setApplyingFromAbroad = useCallback((value: boolean) => {
    setApplyingFromAbroadState(value);
    try {
      window.localStorage.setItem("auto-bewerb:applying-from-abroad", value ? "1" : "0");
    } catch {
      /* localStorage unavailable */
    }
  }, []);

  const setAttachmentBundleMode = useCallback((mode: "separate" | "merged") => {
    setAttachmentBundleModeState(mode);
    try {
      window.localStorage.setItem("auto-bewerb:bundle-mode", mode);
    } catch {
      /* localStorage unavailable */
    }
  }, []);

  const setApplicationMode = useCallback(
    (mode: ApplicationMode) => {
      setApplicationModeState(mode);
      try {
        window.localStorage.setItem("auto-bewerb:application-mode", mode);
      } catch {
        /* localStorage unavailable */
      }
      // If a verified Step-1 profile exists, persist preferences.target silently
      // so server-side CV/letter/email generators always agree with the toggle.
      const existing = ws.profile?.extracted;
      const updatedProfile =
        existing && existing.preferences?.target !== mode
          ? {
              ...existing,
              preferences: {
                ...existing.preferences,
                target: mode,
              },
            }
          : null;

      // Also keep Step 6's built-in email subject/body synced with the chosen
      // mode so jumping straight to Step 7 never dispatches the previous mode.
      const currentSettings = ws.emailSettings;
      const shouldSyncEmail =
        ws.emailSettingsSupported &&
        currentSettings &&
        (!currentSettings.body.trim() || isBuiltInAutoEmailTemplate(currentSettings.body));
      const modePreset = shouldSyncEmail ? getEmailTemplatesForMode(mode)[0] : null;
      const nextEmailHtml = modePreset
        ? modePreset.body
            .split(/\n{2,}/)
            .map((p) => `<p>${p.trim().replace(/\n/g, "<br>")}</p>`)
            .join("\n")
        : null;

      if (updatedProfile || (modePreset && nextEmailHtml && currentSettings)) {
        patchWs((prev) => ({
          ...prev,
          ...(updatedProfile && prev.profile
            ? { profile: { ...prev.profile, extracted: updatedProfile } }
            : {}),
          ...(modePreset && nextEmailHtml && prev.emailSettings
            ? {
                emailTemplate: nextEmailHtml,
                emailSettings: {
                  ...prev.emailSettings,
                  subject: modePreset.subject,
                  body: nextEmailHtml,
                },
              }
            : {}),
        }));
      }
      if (updatedProfile) {
        void saveProfileExtractAction(updatedProfile);
      }
      if (modePreset && nextEmailHtml && currentSettings) {
        void saveEmailSettingsAction({
          body: nextEmailHtml,
          recipient: currentSettings.recipient,
          subject: modePreset.subject,
          accountId: currentSettings.accountId,
          attachCv: currentSettings.attachCv,
          attachLetter: currentSettings.attachLetter,
        });
      }
    },
    [patchWs, ws.emailSettings, ws.emailSettingsSupported, ws.profile?.extracted],
  );

  // Page-load catch-up: only hit the server immediately on mount when there
  // are scheduled/sending companies or active batches that may have advanced
  // while the page was closed (otherwise the SSR snapshot is already fresh).
  const initialHasActiveSends = useMemo(
    () =>
      initial.companies.some(
        (c) => c.company.status === "scheduled" || c.company.status === "sending",
      ) ||
      initial.batches.some((b) => b.status === "sending" || b.status === "waiting"),
    [initial.batches, initial.companies],
  );
  useEffect(() => {
    if (!initialHasActiveSends) return;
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
  }, [initialHasActiveSends]);

  // Background sync: while the page is open, silently re-read the workspace
  // ONLY when there are active/scheduled sends or running batches (when idle
  // on Steps 1–6 there is nothing changing server-side, so polling wastes DB
  // queries and mobile battery). Step 7 keeps its own 2-second live poller.
  const wsReady = ws.ready;
  const hasActiveBackgroundWork = useMemo(
    () =>
      ws.companies.some(
        (c) => c.company.status === "scheduled" || c.company.status === "sending",
      ) ||
      ws.batches.some((b) => b.status === "sending" || b.status === "waiting"),
    [ws.batches, ws.companies],
  );
  useEffect(() => {
    if (!wsReady || step === 7 || !hasActiveBackgroundWork) return;
    const id = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      void runRefresh(true, true);
    }, 30_000);
    return () => clearInterval(id);
  }, [wsReady, step, hasActiveBackgroundWork, runRefresh]);

  const goToStep = useCallback((n: number) => {
    const next = Math.min(7, Math.max(1, n));
    setStep(next);
    try {
      window.sessionStorage.setItem("auto-bewerb:active-step", String(next));
    } catch {
      /* sessionStorage unavailable */
    }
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
      applicationMode,
      setApplicationMode,
      applyingFromAbroad,
      setApplyingFromAbroad,
      attachmentBundleMode,
      setAttachmentBundleMode,
    }),
    [ws, refresh, step, goToStep, toast, notify, dismissToast, syncing, effectiveCompanyId, selectCompany, drafts, setDraft, patchWs, applicationMode, setApplicationMode, applyingFromAbroad, setApplyingFromAbroad, attachmentBundleMode, setAttachmentBundleMode],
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
