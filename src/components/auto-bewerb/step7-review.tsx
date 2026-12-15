"use client";

import { Fragment, useState } from "react";
import Link from "next/link";
import { Ban, Building2, CalendarClock, CheckCircle2, ChevronDown, Clock, FileText, List, Paperclip, Send, ShieldCheck, XCircle } from "lucide-react";
import { Button, Modal } from "@/components/ui";
import { EmptyState, StatusPill, type StatusTone } from "@/components/ui/feedback";
import { ScheduleForm } from "@/components/schedule-form";
import { useI18n } from "@/lib/i18n";
import { HARD_MIN_SEND_INTERVAL_MS, MAX_SEND_INTERVAL_MS, MIN_SEND_INTERVAL_MS } from "@/lib/email-rate-limit";
import {
  AUTO_BEWERB_COMPANY_LIMIT,
  isValidEmail,
  resolveAutoBewerbRecipient,
  type AutoBewerbBatchStatus,
  type AutoBewerbCompanyView,
} from "@/lib/auto-bewerb/schema";
import type {
  AutoBewerbBatchItemError,
  AutoBewerbBatchItemResult,
  AutoBewerbBatchResult,
  AutoBewerbScheduleInput,
} from "@/lib/auto-bewerb/engine";
import { AUTO_BEWERB_SENDING_WINDOW, formatWindowTime, windowLabel } from "@/lib/auto-bewerb/sending-window";
import {
  cancelSendAction,
  createBatchAction,
  scheduleCompaniesAction,
  sendCompaniesAction,
} from "@/app/auto-bewerb/actions";
import { Note, companyLabel, statusPill, useAutoBewerb } from "./shared";

/**
 * Step 7 — final review, explicit confirmation, multi-batch send / schedule.
 *
  * Safety contract (mirrors the engine):
  *  - there is NO manual per-company approval ("Genehmigen" was removed —
  *    companies are auto-approved, migration 20261223000000); the send gate
  *    is the explicit CONFIRMATION modal below (exact shared content +
  *    every verified destination + the companies excluded for gaps);
  *  - the ONE global e-mail configuration (Step 6) is the exact content for
  *    EVERY company in the batch — the client passes only company ids;
  *  - a batch is a persistent unit: an immutable snapshot + per-company
  *    attempts are stored server-side and survive refresh / logout / restart;
  *  - partial exclusion: an incomplete selected company is dropped from the
  *    batch with its exact reason (shown in the results panel) and NEVER
  *    blocks the eligible subset;
  *  - the 3:30 inter-batch delay and the 5s per-account e-mail interval are
  *    enforced SERVER-SIDE (RPC gate + sender slots);
  *  - there is NO queue panel in this step (removed for UI simplification):
  *    the review list (scheduled times + per-company states), the persisted
  *    statistics and the "Versand-Historie" section are the tracking surface.
  *    The backend (batches, attempts, cron scheduler, batch cancel API) is
  *    unchanged — only the display section went away;
  *  - databases without the batches migration fall back to the legacy
  *    per-company send/schedule path (batchesSupported = false).
  */

/** The status set a company can still (re-)enter a batch from — sent,
 *  scheduled and sending companies are already committed to a delivery. */
const BASE_SELECTABLE: ReadonlyArray<AutoBewerbCompanyView["company"]["status"]> = [
  "draft",
  "ready",
  "failed",
  "cancelled",
];

const BATCH_TONE: Record<AutoBewerbBatchStatus, StatusTone> = {
  scheduled: "neutral",
  waiting: "neutral",
  sending: "running",
  completed: "success",
  partially_failed: "blocked",
  failed: "blocked",
  cancelled: "skipped",
};

function StatTile({ label, value, hint }: { label: string; value: number | string; hint?: string }) {
  return (
    <div className="rounded-2xl border border-line bg-surface-2/50 px-4 py-3">
      <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-faint">{label}</p>
      <p className="mt-1 text-2xl font-bold tabular-nums text-ink">{value}</p>
      {hint && <p className="mt-0.5 text-[11px] font-semibold text-accent">{hint}</p>}
    </div>
  );
}

export function Step7Review() {
  const { ws, refresh, notify, goToStep } = useAutoBewerb();
  const { t, lang } = useI18n();
  const locale = { de: "de-DE", en: "en-GB", fr: "fr-FR", ar: "ar-EG" }[lang] ?? "de-DE";
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [scheduling, setScheduling] = useState(false);
  const [results, setResults] = useState<AutoBewerbBatchItemResult[] | null>(null);
  const [batchMeta, setBatchMeta] = useState<AutoBewerbBatchResult | null>(null);
  const [batchErrors, setBatchErrors] = useState<AutoBewerbBatchItemError[] | null>(null);
  // Versand-Historie: collapsed to a single clickable bar by default so the
  // page stays compact even with 50+ sent rows; clicking the header arrow
  // reveals the full history table/cards.
  const [historyOpen, setHistoryOpen] = useState(false);
  // Versand-Historie: which row's details expansion is open (client-only).
  const [expandedHistory, setExpandedHistory] = useState<string | null>(null);
  // Section 2 mode switch — "Jetzt senden" (explicit confirmation flow) vs.
  // "Zeitlich planen" (validated future datetime form). UI state only.
  const [sendMode, setSendMode] = useState<"now" | "schedule">("now");

  const s = ws.emailSettings; // null = legacy database (per-company rows)
  const defaultAccount =
    ws.emailAccounts.find((a) => a.is_active && !a.requires_reconnect && a.provider === "gmail") ??
    ws.emailAccounts.find((a) => a.is_active && !a.requires_reconnect) ??
    null;
  const resolvedGlobalAccount =
    (s?.accountId
      ? ws.emailAccounts.find((a) => a.id === s.accountId && a.is_active && !a.requires_reconnect) ??
        ws.emailAccounts.find((a) => a.id === s.accountId)
      : null) ?? defaultAccount;
  const globalComplete = Boolean(s && s.body.trim() && s.subject.trim() && resolvedGlobalAccount);
  const batchMode = ws.batchesSupported;
  // GLOBAL capacity from PERSISTED server counters (fallback: the active list
  // is the same reserved set — honest even pre-migration).
  const cap = ws.capacity ?? {
    reserved: ws.companies.length,
    capacity: AUTO_BEWERB_COMPANY_LIMIT,
    available: Math.max(0, AUTO_BEWERB_COMPANY_LIMIT - ws.companies.length),
  };

  const fmtTime = (iso: string) => new Date(iso).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });

  /** The e-mail configuration that will actually be sent for this company —
   *  global settings (supported) or the legacy stored row values. */
  const emailCfg = (v: AutoBewerbCompanyView) => {
    const r = v.company;
    if (s) {
      return {
        dest: resolveAutoBewerbRecipient("", r.recipient_email, r.ad_extracted),
        subject: s.subject.trim(),
        body: s.body.trim(),
        attachCv: s.attachCv,
        attachLetter: s.attachLetter,
        account: resolvedGlobalAccount,
      };
    }
    return {
      dest: (r.recipient_email ?? "").trim(),
      subject: (r.email_subject ?? "").trim(),
      body: ws.emailTemplate.trim(),
      attachCv: r.email_attach_cv,
      attachLetter: r.email_attach_letter,
      account: ws.emailAccounts.find((a) => a.id === (r.email_account_id ?? "")) ?? null,
    };
  };

  /** Send-readiness = base status + complete data (verified recipient + the
   *  documents the attachment flags demand + a complete global
   *  configuration). NO manual approval: companies are auto-approved — the
   *  engine re-checks every condition server-side at prepare/dispatch. */
  const sendable = (v: AutoBewerbCompanyView): boolean => {
    const r = v.company;
    const base = r.status === "draft" || r.status === "ready" || r.status === "failed" || r.status === "cancelled";
    if (!base) return false;
    const cfg = emailCfg(v);
    if (s) {
      // Global configuration: complete settings + a resolvable verified
      // destination + the documents the global attachment flags demand.
      return globalComplete && Boolean(cfg.dest) && isValidEmail(cfg.dest) && (!cfg.attachCv || Boolean(v.cv)) && (!cfg.attachLetter || Boolean(v.letter));
    }
    // Legacy (settings migration not applied): stored per-company values.
    return Boolean(cfg.dest) && isValidEmail(cfg.dest) && Boolean(cfg.subject) && Boolean(v.cv) && Boolean(v.letter) && Boolean(cfg.account);
  };

  /** Checkbox eligibility: batch mode allows selecting INCOMPLETE companies
   *  (the readiness is shown, gaps are actionable); legacy mode only
   *  fully-ready rows (the old per-company isolation). */
  const selectable = (v: AutoBewerbCompanyView): boolean =>
    batchMode ? BASE_SELECTABLE.includes(v.company.status) : sendable(v);

  /** The REAL send blockers only (recipient, documents, configuration) —
   *  no approval item exists anymore. */
  const missing = (v: AutoBewerbCompanyView): string[] => {
    const out: string[] = [];
    const cfg = emailCfg(v);
    if (!cfg.body) out.push(t("autoBewerb.templateEmptyNote"));
    if (!cfg.subject) out.push(t("autoBewerb.missingSubject"));
    if (!cfg.dest) out.push(t("autoBewerb.missingRecipient"));
    else if (!isValidEmail(cfg.dest)) out.push(t("autoBewerb.invalidRecipient"));
    if (cfg.attachCv && !v.cv) out.push(t("autoBewerb.missingCv"));
    if (cfg.attachLetter && !v.letter) out.push(t("autoBewerb.missingLetter"));
    if (!cfg.account) out.push(t("autoBewerb.missingAccount"));
    return out;
  };

  /** Attachment count exactly as the engine resolves it: the GLOBAL document
   *  library + this company's own CV/letter PDF (per the attachment flags). */
  const attachmentCount = (v: AutoBewerbCompanyView): number => {
    const cfg = emailCfg(v);
    let n = ws.attachments.length;
    if (cfg.attachCv && v.cv) n += 1;
    if (cfg.attachLetter && v.letter) n += 1;
    return n;
  };

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      // Per-batch max = the global limit (server: AUTO_BEWERB_BATCH_COMPANY_LIMIT
      // = AUTO_BEWERB_COMPANY_LIMIT); the reserved set is already bounded by it.
      else if (next.size < AUTO_BEWERB_COMPANY_LIMIT) next.add(id);
      return next;
    });
  };

  // Derived, never an effect: the server row is the truth. Companies that
  // entered a delivery (scheduled/sending/sent) — e.g. after a refresh —
  // silently drop out of the selection, so "Current batch" only shows
  // actionable companies and stale ids never consume the 10-company cap.
  const selection = new Set(
    ws.companies.filter((c) => selectable(c) && selected.has(c.company.id)).map((c) => c.company.id),
  );
  const selectedViews = ws.companies.filter((c) => selected.has(c.company.id) && selectable(c));
  const readyViews = selectedViews.filter(sendable);
  const allReady = selectedViews.length > 0 && readyViews.length === selectedViews.length;
  const atCap = selection.size >= AUTO_BEWERB_COMPANY_LIMIT;
  // Select-all (section 1 header row): toggles every SELECTABLE company in
  // one gesture, still bounded by the global 100-company cap.
  const selectableViews = ws.companies.filter(selectable);
  const allSelected = selectableViews.length > 0 && selectableViews.every((v) => selection.has(v.company.id));
  const toggleAll = () => {
    if (allSelected) setSelected(new Set());
    else setSelected(new Set(selectableViews.slice(0, AUTO_BEWERB_COMPANY_LIMIT).map((v) => v.company.id)));
  };

  // Versand-Historie summary — derived from the EXACT persisted rows shown
  // below (never hardcoded, never demo numbers).
  const history = ws.sendHistory ?? [];
  const historySentCount = history.filter((h) => h.status === "sent").length;
  const historyFailedCount = history.filter((h) => (h.status as string) === "failed").length;

  /** The ACTUAL, actionable text for a persisted failure code — the ONE
   *  mapping shared by the results panel, the active list (where the
   *  engine-persisted `last_failure_code` survives refresh) and the
   *  pre-validation error list. A bare "failed (reconnect_required)" told
   *  the user nothing they could act on.
   *
   *  Semantics verified against src/lib/email-providers.ts:
   *  - `token_invalid` = "OAuth access token rejected" (Gmail 401/403 with
   *    a refresh path) — NOT a rate limit. By the time the code is persisted
   *    (terminal), the provider's one-shot refresh AND the engine's
   *    automatic retry budget (3 attempts, 2/4/8 min backoff) are exhausted,
   *    so the remedy is reconnecting the account.
   *  - `gmail_scope_missing` = the send permission was never granted —
   *    reconnecting the account grants it (the provider's own wording).
   *  - `provider_rate_limited` / `provider_temporary` are retried
   *    AUTOMATICALLY by the engine (2/4/8 min backoff, max 3 attempts); a
   *    code that reaches the user has used up those retries — hence
   *    "please send again later", never "will be retried automatically". */
  const failureCodeText = (code: string): string => {
    switch (code) {
      case "already_sent": return t("autoBewerb.alreadySentNote");
      case "no_email_account":
      case "reconnect_required":
      case "token_invalid":
      case "gmail_scope_missing":
        return t("autoBewerb.sendFailedReconnect");
      case "provider_rejected": return t("autoBewerb.sendFailedProviderRejected");
      case "provider_rate_limited": return t("autoBewerb.sendFailedRateLimited");
      case "provider_temporary": return t("autoBewerb.sendFailedProviderTemporary");
      case "provider_not_configured": return t("autoBewerb.sendFailedNotConfigured");
      case "attachment_unavailable": return t("autoBewerb.sendFailedAttachment");
      case "cv_render_failed":
      case "cv_upload_failed":
        return t("autoBewerb.sendFailedCv");
      case "letter_render_failed":
      case "letter_upload_failed":
        return t("autoBewerb.sendFailedLetter");
      default: return t("autoBewerb.resultFailed", { code });
    }
  };

  /** One honest result line per company of the last accepted batch. */
  const resultText = (r: AutoBewerbBatchItemResult): string => {
    if (r.ok) {
      if (r.scheduledAt) return t("autoBewerb.resultScheduled", { time: fmtTime(r.scheduledAt) });
      if (r.dispatchStatus === "sent") return t("autoBewerb.resultSent");
      if (r.dispatchStatus === "duplicate") return t("autoBewerb.resultDuplicate");
      if (r.dispatchStatus === "queued" || r.dispatchStatus === "skipped") return t("autoBewerb.resultQueued");
      return t("autoBewerb.resultSent");
    }
    return failureCodeText(r.failureCode ?? r.code ?? "");
  };

  /** Account/token-related codes get a direct CTA to the e-mail settings. */
  const isAccountFailureCode = (code: string | null | undefined) =>
    code === "no_email_account" ||
    code === "reconnect_required" ||
    code === "token_invalid" ||
    code === "gmail_scope_missing";

  /** Actionable per-company gap text for batch pre-validation failures.
   *  Provider/document codes (already_sent, reconnect, render/attachment…)
   *  delegate to the ONE shared failureCodeText mapping. */
  const itemErrorText = (code: string): string => {
    switch (code) {
      case "invalid_recipient": return t("autoBewerb.invalidRecipient");
      case "missing_cv": return t("autoBewerb.missingCv");
      case "missing_letter": return t("autoBewerb.missingLetter");
      case "schedule_after_deadline": return t("autoBewerb.scheduleAfterDeadline");
      case "schedule_outside_window": return t("autoBewerb.scheduleWindowInvalid");
      case "send_in_progress": return t("autoBewerb.sendInProgress");
      case "not_found": return t("autoBewerb.companyNotFound");
      default: return failureCodeText(code);
    }
  };

  const globalErrorText = (code: string): string => {
    switch (code) {
      case "no_settings":
      case "incomplete_settings": return t("autoBewerb.emailSettingsIncomplete");
      case "no_email_account": return t("autoBewerb.emailAccountNoneBody");
      case "invalid_schedule": return t("autoBewerb.invalidScheduleNote");
      case "schedule_outside_window": return t("autoBewerb.scheduleWindowInvalid");
      case "sending_unavailable": return t("autoBewerb.sendingUnavailableNote");
      case "batch_too_large": return t("autoBewerb.currentBatchMaxHint");
      case "schema_pending": return t("autoBewerb.batchesPendingNote");
      default: return t("autoBewerb.resultFailed", { code });
    }
  };

  const handleBatchCreated = (res: AutoBewerbBatchResult) => {
    setResults(res.items ?? []);
    setBatchMeta(res);
    // Partial exclusion: companies dropped server-side for gaps travel with
    // the SUCCESS result — shown alongside the per-company send results.
    setBatchErrors(res.errors ?? null);
    setSelected(new Set()); // spec: accepted batch leaves the active selection
    void refresh();
    if (res.windowDeferred) {
      // Honest status: the batch was accepted but starts only inside the
      // daily sending window (07:30–10:30 Europe/Berlin) — never "started".
      notify("info", t("autoBewerb.windowDeferredNote", { label: ws.sendingWindow?.label ?? windowLabel() }));
      return;
    }
    notify(
      "success",
      res.scheduledAt
        ? t("autoBewerb.batchCreatedScheduled", { no: res.batchNo ?? "", time: fmtTime(res.scheduledAt) })
        : t("autoBewerb.batchCreatedStarted", { no: res.batchNo ?? "" }),
    );
  };

  const handleBatchError = (code: string, errors: AutoBewerbBatchItemError[] | undefined) => {
    if (errors && errors.length > 0) {
      setBatchErrors(errors);
      setResults([]);
      setBatchMeta(null);
    } else {
      setBatchErrors(null);
      notify("error", globalErrorText(code));
    }
  };

  const doSend = async () => {
    setSending(true);
    setConfirmOpen(false);
    if (batchMode) {
      // The client passes ONLY company ids + the explicit confirmation —
      // every e-mail setting is resolved server-side into the batch snapshot.
      const res = await createBatchAction(selectedViews.map((v) => v.company.id), null, true);
      setSending(false);
      if (res.ok) handleBatchCreated(res.value);
      else handleBatchError(res.code, "errors" in res ? res.errors : undefined);
    } else {
      // Legacy path (batches migration pending): per-company isolation.
      const inputs = selectedViews.map((v) => ({ companyId: v.company.id, confirmed: true }));
      const res = await sendCompaniesAction(inputs);
      setSending(false);
      if (res.ok) {
        setResults(res.value);
        setBatchMeta(null);
        setBatchErrors(null);
        setSelected(new Set());
        await refresh();
        // Honest status: an out-of-window "Send Now" is accepted but HELD at
        // the next window start — never falsely reported as sent.
        const deferred =
          res.value.some((r) => r.dispatchStatus === "queued" && r.scheduledAt) &&
          !res.value.some((r) => r.dispatchStatus === "sent");
        if (deferred) notify("info", t("autoBewerb.windowDeferredNote", { label: ws.sendingWindow?.label ?? windowLabel() }));
      } else {
        notify("error", t("autoBewerb.saveError"));
      }
    }
  };

  const onSchedule = (formData: FormData) => {
    setScheduling(true);
    if (batchMode) {
      const num = (k: string) => Number(formData.get(k) ?? 0);
      const schedule: AutoBewerbScheduleInput = {
        timeZone: String(formData.get("scheduleTimezone") ?? "Europe/Berlin"),
        year: num("scheduleYear"),
        month: num("scheduleMonth"),
        day: num("scheduleDay"),
        hour: num("scheduleHour"),
        minute: num("scheduleMinute"),
      };
              // ALL selected ids go to the server: the engine excludes the
              // not-ready companies itself and reports each with its exact
              // reason (shown in the results panel) — never a silent drop.
              void createBatchAction(selectedViews.map((v) => v.company.id), schedule, true).then((res) => {
        setScheduling(false);
        if (res.ok) handleBatchCreated(res.value);
        else handleBatchError(res.code, "errors" in res ? res.errors : undefined);
      });
      return;
    }
    void scheduleCompaniesAction(Array.from(selection), formData).then((res) => {
      setScheduling(false);
      if (res.ok) {
        setResults(res.value);
        setBatchMeta(null);
        setBatchErrors(null);
        setSelected(new Set());
        void refresh();
      } else {
        notify("error", t("autoBewerb.saveError"));
      }
    });
  };

  const cancelScheduled = async (attemptId: string) => {
    const res = await cancelSendAction(attemptId);
    if (res.ok) {
      await refresh();
      notify("success", t("autoBewerb.cancelledNote"));
    } else notify("error", t("autoBewerb.saveError"));
  };

  const batchStatusLabel = (status: AutoBewerbBatchStatus): string =>
    status === "scheduled"
      ? t("autoBewerb.batchStatusScheduled")
      : status === "waiting"
        ? t("autoBewerb.batchStatusWaiting")
        : status === "sending"
          ? t("autoBewerb.batchStatusSending")
          : status === "completed"
            ? t("autoBewerb.batchStatusCompleted")
            : status === "partially_failed"
              ? t("autoBewerb.batchStatusPartiallyFailed")
              : status === "failed"
                ? t("autoBewerb.batchStatusFailed")
                : t("autoBewerb.batchStatusCancelled");

  // Empty ONLY when there is truly nothing: no active companies and no
  // preserved history. With automatic removal a fully-delivered campaign
  // leaves the active list — the history must still show. (No queue panel
  // exists anymore: an active batch implies reserved companies, which are
  // shown in the review list with their scheduled times.)
  if (ws.companies.length === 0 && (ws.sendHistory?.length ?? 0) === 0) {
    return <EmptyState title={t("autoBewerb.reviewEmpty")} body={t("autoBewerb.reviewEmptyBody")} illustration={<Send size={34} strokeWidth={1.6} />} ctaIcon={<Button variant="primary" onClick={() => goToStep(2)}>{t("autoBewerb.goToCompanies")}</Button>} />;
  }

  const resultFor = (id: string) => results?.find((r) => r.companyId === id) ?? null;

  return (
    <div className="space-y-5">
      <Note kind="info">{t("autoBewerb.draftNote")}</Note>

      {/* Live sending-window state (server-computed, IANA Europe/Berlin,
          DST-aware): new batch STARTS only happen while open; waiting
          batches start automatically in the next window. */}
       {ws.sendingWindow && (
         <Note kind={ws.sendingWindow.open ? "success" : "info"}>
           {ws.sendingWindow.open
             ? t("autoBewerb.windowBannerOpen", { label: ws.sendingWindow.label })
             : t("autoBewerb.windowBannerClosed", {
                 label: ws.sendingWindow.label,
                 // The instant is correct; format it in the window's OWN zone
                 // (Europe/Berlin, DST-aware) — never browser-local or UTC.
                 time: ws.sendingWindow.nextStartMs ? formatWindowTime(ws.sendingWindow.nextStartMs, locale) : "–",
               })}
         </Note>
       )}

       {/* Admin window bypass (server-computed flag, DISPLAY ONLY — every
           enforcement point re-checks public.admins server-side): an
           administrator starts/sends at any time, so the closed-window note
           above would mislead. */}
       {ws.isAdmin === true && (
         <Note kind="success">{t("autoBewerb.adminWindowNote")}</Note>
       )}

      {ws.emailAccounts.length === 0 && (
        <Note kind="error">
          {t("autoBewerb.emailAccountNoneBody")}{" "}
          <Link href="/settings/email" className="font-semibold text-accent underline underline-offset-2">
            {t("autoBewerb.emailAccountNoneCta")}
          </Link>
        </Note>
      )}

      {/* A. Versand-Regeln — the SERVER-enforced rules with their REAL values.
          The system has no per-hour or per-day e-mail counters (verified in
          email-rate-limit.ts / engine.ts) — only the fixed 5–6 s per-account
          interval, the daily 07:30–10:30 Europe/Berlin window and the
          server-side dedupe. Those three are displayed; no fake limits. */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border border-accent/40 bg-accent-soft/25 px-4 py-3">
        <span className="flex items-center gap-2 text-sm font-bold text-ink">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent-soft/70 text-accent">
            <ShieldCheck size={15} />
          </span>
          {t("autoBewerb.rulesTitle")}
        </span>
        <span className="flex items-center gap-1.5 text-xs font-semibold text-muted">
          <Clock size={14} aria-hidden="true" />
          {t("autoBewerb.rulesInterval", { n: `${HARD_MIN_SEND_INTERVAL_MS / 1000}–${MAX_SEND_INTERVAL_MS / 1000}` })}
        </span>
        <span className="hidden text-line-strong sm:inline" aria-hidden="true">|</span>
        <span className="flex items-center gap-1.5 text-xs font-semibold text-muted">
          <CalendarClock size={14} aria-hidden="true" />
          {t("autoBewerb.rulesWindow", { label: windowLabel() })}
        </span>
        <span className="hidden text-line-strong sm:inline" aria-hidden="true">|</span>
        <span className="flex items-center gap-1.5 text-xs font-semibold text-muted">
          <Ban size={14} aria-hidden="true" />
          {t("autoBewerb.rulesNoDuplicates")}
        </span>
      </div>

      {/* B. The two adjacent sections (reference layout): company selection
          (wider, left) + the sending & schedule panel (right). Stacks
          vertically on mobile; no horizontal overflow. */}
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(340px,420px)]">
        {/* 1. Unternehmen auswählen — selection + full per-company review
            data (status, recipient, subject, attachments, gaps, scheduled
            time, legacy per-attempt cancel) — nothing dropped, compact rows. */}
        <section className="rounded-3xl border border-line bg-surface p-5 shadow-[var(--shadow-card)] sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-accent-soft/70 text-accent">
                <Building2 size={18} />
              </span>
              <div>
                <h2 className="text-base font-bold text-ink">{t("autoBewerb.section1Title")}</h2>
                <p className="mt-0.5 text-xs text-muted">{t("autoBewerb.section1Subtitle")}</p>
              </div>
            </div>
            <span className="rounded-full border border-accent/40 bg-accent-soft/50 px-3 py-1 text-xs font-bold text-accent">
              {t("autoBewerb.selectedBadge", { x: selection.size, y: ws.companies.length })}
            </span>
          </div>

          {/* Select-all row + live counter (selection state unchanged — the
              derived `selection` + the 100-company cap still apply). */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-surface-2/40 px-3 py-2">
            <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-ink">
              <input
                type="checkbox"
                aria-label={t("autoBewerb.selectAll")}
                checked={allSelected}
                disabled={selectableViews.length === 0}
                onChange={toggleAll}
                className="h-4 w-4 accent-[var(--color-accent)]"
              />
              {t("autoBewerb.selectAll")}
            </label>
            <span className="text-xs font-semibold text-muted">
              {t("autoBewerb.selectedCountLine", { x: selection.size, y: ws.companies.length })}
            </span>
          </div>

          <ul className="mt-1 divide-y divide-line">
            {ws.companies.map((v) => {
              const r = v.company;
              const { name, job } = companyLabel(r);
              const canSelect = selectable(v);
              const gaps = missing(v);
              const cfg = emailCfg(v);
              const res = resultFor(r.id);
              const isReady = sendable(v);
              return (
                <li key={r.id} className="py-3">
                  <div className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      aria-label={name}
                      checked={selection.has(r.id)}
                      disabled={!canSelect || (!selection.has(r.id) && atCap)}
                      onChange={() => toggle(r.id)}
                      className="mt-1 h-4 w-4 shrink-0 accent-[var(--color-accent)]"
                    />
                    {/* Monogram tile — the data carries no logo, so the
                        company initial is the neutral visual anchor (same
                        convention as the Versand-Historie table). */}
                    <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-line bg-surface-2/60 text-sm font-bold text-muted">
                      {(name.trim().charAt(0) || "?").toUpperCase()}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                        <span className="truncate text-sm font-bold text-ink">{name}</span>
                        {job && <span className="truncate text-xs text-muted">{job}</span>}
                        <span className={`ml-auto min-w-0 truncate text-xs ${cfg.dest && isValidEmail(cfg.dest) ? "text-muted" : "text-warning"}`}>
                          {cfg.dest || t("autoBewerb.unavailable")}
                        </span>
                      </div>
                       <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted">
                        {statusPill(r.status, t)}
                        {/* The ENGINE-persisted failure cause (survives refresh,
                            unlike the last-batch results): a failed company shows
                            WHY it failed — never just a red "failed" pill. */}
                        {r.status === "failed" && r.last_failure_code && (
                          <span className="flex min-w-0 items-center gap-1 font-semibold text-danger">
                            <span className="truncate">{failureCodeText(r.last_failure_code)}</span>
                            {isAccountFailureCode(r.last_failure_code) && (
                              <Link href="/settings/email" className="shrink-0 font-bold underline underline-offset-2">
                                {t("autoBewerb.emailAccountNoneCta")}
                              </Link>
                            )}
                          </span>
                        )}
                        {selection.has(r.id) &&
                          (isReady ? (
                            <span className="rounded-full border border-success/30 bg-success-soft/50 px-2 py-0.5 text-[10px] font-bold text-success">
                              {t("autoBewerb.currentBatchReadyChip")}
                            </span>
                          ) : (
                            <span className="rounded-full border border-warning/40 bg-warning-soft/50 px-2 py-0.5 text-[10px] font-bold text-warning">
                              {t("autoBewerb.currentBatchNotReady")}
                            </span>
                          ))}
                        {res && (
                          <span className={`font-semibold ${res.ok ? "text-success" : "text-danger"}`}>
                            {res.ok ? (res.dispatchStatus === "queued" || res.dispatchStatus === "skipped" || res.scheduledAt ? t("autoBewerb.resultQueued") : t("autoBewerb.resultSent")) : resultText(res)}
                          </span>
                        )}
                        <span className="flex items-center gap-1">
                          <Paperclip size={11} aria-hidden="true" />
                          {attachmentCount(v)}
                        </span>
                        <span className="min-w-0 truncate">
                          <span className="text-faint">{t("autoBewerb.subjectLabel")}: </span>
                          <span className={cfg.subject ? "text-ink-soft" : "text-warning"}>{cfg.subject || t("autoBewerb.unavailable")}</span>
                        </span>
                        {ws.attachments.length > 0 && (
                          <span className="min-w-0 truncate">
                            <span className="text-faint">{t("autoBewerb.attachSharedDocs")} </span>
                            <span className="text-ink-soft">{ws.attachments.map((a) => a.display_name).join(", ")}</span>
                          </span>
                        )}
                        {r.scheduled_at && (
                          <span className="text-ink-soft">
                            {t("autoBewerb.scheduledAtLabel")}: {new Date(r.scheduled_at).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" })}
                          </span>
                        )}
                        {/* Legacy per-attempt cancel (batch mode: the batch
                            cancel API remains server-side). */}
                        {!batchMode && r.status === "scheduled" && v.latestAttempt && (
                          <Button variant="ghost" size="sm" className="h-6 px-2 text-[11px]" onClick={() => void cancelScheduled(v.latestAttempt!.id)}>
                            <XCircle size={12} />
                            {t("autoBewerb.cancelSchedule")}
                          </Button>
                        )}
                      </div>
                      {gaps.length > 0 && (
                        <p className="mt-1 text-xs text-warning">
                          {gaps.join(" · ")}
                          {" — "}
                          <button type="button" className="font-semibold underline underline-offset-2" onClick={() => goToStep(6)}>
                            {t("autoBewerb.fixInStep6")}
                          </button>
                        </p>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
          {selectedViews.length === 0 && <p className="mt-3 text-xs text-muted">{t("autoBewerb.noneSelectable")}</p>}
        </section>

        {/* 2. Versand & Zeitplan — mode switch (send now / schedule), the
            single primary action, the REAL enforced sending settings
            (read-only), the persisted statistics, the Smart Sending policy
            and the results of the last accepted batch. Every flow below is
            the pre-existing logic — only its container changed. */}
        <section className="rounded-3xl border border-line bg-surface p-5 shadow-[var(--shadow-card)] sm:p-6">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-accent-soft/70 text-accent">
              <CalendarClock size={18} />
            </span>
            <div>
              <h2 className="text-base font-bold text-ink">{t("autoBewerb.section2Title")}</h2>
              <p className="mt-0.5 text-xs text-muted">{t("autoBewerb.section2Subtitle")}</p>
            </div>
          </div>

          {/* Mode switch — both flows are the pre-existing ones (explicit
              confirmation for now; validated future datetime for schedule). */}
          <div className="mt-4 grid grid-cols-2 gap-1 rounded-2xl border border-line bg-surface-2/40 p-1">
            <button
              type="button"
              aria-pressed={sendMode === "now"}
              onClick={() => setSendMode("now")}
              className={`flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-sm font-bold transition-colors ${
                sendMode === "now" ? "bg-accent text-white" : "text-muted hover:text-ink"
              }`}
            >
              <Send size={14} />
              {t("autoBewerb.sendModeNow")}
            </button>
            <button
              type="button"
              aria-pressed={sendMode === "schedule"}
              onClick={() => setSendMode("schedule")}
              className={`flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-sm font-bold transition-colors ${
                sendMode === "schedule" ? "bg-accent text-white" : "text-muted hover:text-ink"
              }`}
            >
              <CalendarClock size={14} />
              {t("autoBewerb.sendModeSchedule")}
            </button>
          </div>

          {sendMode === "schedule" &&
            (selectedViews.length > 0 ? (
              <div id="schedule-form" className="mt-4">
                <p className="mb-2 text-xs font-bold uppercase tracking-wide text-faint">{t("autoBewerb.scheduleTitle")}</p>
                 <ScheduleForm
                   action={onSchedule}
                   submitLabel={scheduling ? t("autoBewerb.scheduling") : t("autoBewerb.scheduleSubmit", { count: selectedViews.length })}
                   pendingLabel={t("autoBewerb.scheduling")}
                   // Admins may schedule at ANY time (server re-validates via
                   // the trusted public.admins membership — this flag is UI
                   // convenience only).
                   adminBypass={ws.isAdmin === true}
                   window={{
                     timeZone: AUTO_BEWERB_SENDING_WINDOW.timeZone,
                     startMinute: AUTO_BEWERB_SENDING_WINDOW.startHour * 60 + AUTO_BEWERB_SENDING_WINDOW.startMinute,
                     endMinute: AUTO_BEWERB_SENDING_WINDOW.endHour * 60 + AUTO_BEWERB_SENDING_WINDOW.endMinute,
                   }}
                 />
              </div>
            ) : (
              <p className="mt-4 rounded-2xl border border-dashed border-line-strong px-4 py-4 text-center text-xs text-muted">
                {t("autoBewerb.currentBatchEmpty")}
              </p>
            ))}

          {sendMode === "now" && (
            <div className="mt-4 space-y-2">
              {selectedViews.length === 0 ? (
                <p className="rounded-2xl border border-dashed border-line-strong px-4 py-4 text-center text-xs text-muted">
                  {t("autoBewerb.currentBatchEmpty")}
                </p>
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-full border px-2.5 py-1 text-[11px] font-bold ${
                        allReady ? "border-success/30 bg-success-soft/50 text-success" : "border-warning/40 bg-warning-soft/50 text-warning"
                      }`}
                    >
                      {t("autoBewerb.currentBatchReady", { ready: readyViews.length, total: selectedViews.length })}
                    </span>
                    {atCap && <span className="text-[11px] text-faint">{t("autoBewerb.currentBatchMaxHint")}</span>}
                  </div>
                  {!allReady && (
                    <p className="text-xs text-warning">
                      {t("autoBewerb.partialBatchWarning", { ready: readyViews.length, total: selectedViews.length })}
                    </p>
                  )}
                  <Button variant="primary" className="w-full" onClick={() => setConfirmOpen(true)} disabled={readyViews.length === 0 || sending}>
                    <Send size={14} />
                    {sending ? t("autoBewerb.sendingNote") : t("autoBewerb.sendNowConfirm", { count: readyViews.length })}
                  </Button>
                </>
              )}
            </div>
          )}

          {/* Versand-Einstellungen — read-only mirror of the REAL enforced
              values (the engine clamps the interval server-side; the window
              and the dedupe are enforced in Postgres / the worker). */}
          <div className="mt-5">
            <p className="text-xs font-bold uppercase tracking-wide text-faint">{t("autoBewerb.settingsTitle")}</p>
            <dl className="mt-2 divide-y divide-line rounded-2xl border border-line bg-surface-2/30 px-4 text-xs">
              <div className="flex items-center justify-between gap-3 py-2.5">
                <dt className="shrink-0 text-muted">{t("autoBewerb.settingsInterval")}</dt>
                <dd className="text-right font-bold text-ink">
                  {t("autoBewerb.settingsIntervalValue", { n: String(MIN_SEND_INTERVAL_MS / 1000), range: `${HARD_MIN_SEND_INTERVAL_MS / 1000}–${MAX_SEND_INTERVAL_MS / 1000}` })}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 py-2.5">
                <dt className="shrink-0 text-muted">{t("autoBewerb.settingsWindow")}</dt>
                <dd className="text-right font-bold text-ink">{windowLabel()}</dd>
              </div>
              <div className="flex items-center justify-between gap-3 py-2.5">
                <dt className="shrink-0 text-muted">{t("autoBewerb.settingsDedup")}</dt>
                <dd className="text-right font-bold text-ink">{t("autoBewerb.settingsDedupValue")}</dd>
              </div>
            </dl>
          </div>

          {/* Results of the last accepted batch (honest, per company) — the
              pre-existing results panel, relocated into this column. */}
          {(results || batchErrors) && (
            <div className="mt-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold uppercase tracking-wide text-faint">{t("autoBewerb.resultsTitle")}</p>
                {batchMeta && batchMeta.status && (
                  <span className="flex items-center gap-2 text-xs font-semibold text-muted">
                    {t("autoBewerb.queueBatchNo", { no: batchMeta.batchNo ?? "" })}
                    <StatusPill tone={BATCH_TONE[batchMeta.status]} label={batchStatusLabel(batchMeta.status)} />
                  </span>
                )}
              </div>
              {batchErrors && batchErrors.length > 0 && (
                <ul className="mt-2 space-y-2">
                  {batchErrors.map((e) => {
                    const v = ws.companies.find((c) => c.company.id === e.companyId);
                    const label = v ? companyLabel(v.company).name : e.companyId;
                    return (
                      <li key={e.companyId} className="rounded-2xl border border-danger/25 bg-danger-soft/50 px-4 py-3 text-sm text-danger">
                        {/* cv_overflow carries the actionable guidance in its message */}
                        <span className="font-bold">{label}:</span> <span>{e.code === "cv_overflow" ? e.message : itemErrorText(e.code)}</span>
                      </li>
                    );
                  })}
                </ul>
              )}
              {results && results.length > 0 && (
                <ul className="mt-2 space-y-2">
                  {results.map((r) => {
                    const v = ws.companies.find((c) => c.company.id === r.companyId);
                    const label = v ? companyLabel(v.company).name : r.companyId;
                    const tone = r.ok ? "success" : "error";
                    const text = resultText(r);
                    return (
                      <li key={r.companyId} className={`rounded-2xl border px-4 py-3 text-sm ${tone === "success" ? "border-success/25 bg-success-soft/50 text-success" : "border-danger/25 bg-danger-soft/50 text-danger"}`}>
                        <span className="font-bold">{label}:</span> <span>{text}</span>
                        {/* Account-related failures: the actionable fix is the
                            e-mail settings — a direct link, never just text. */}
                        {!r.ok && isAccountFailureCode(r.failureCode ?? r.code) && (
                          <>
                            {" · "}
                            <Link href="/settings/email" className="font-bold underline underline-offset-2">
                              {t("autoBewerb.emailAccountNoneCta")}
                            </Link>
                          </>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}

          {/* Versand-Statistik — always derived from PERSISTED server
              counters (never client state, never demo numbers). */}
          <div className="mt-5">
            <p className="text-xs font-bold uppercase tracking-wide text-faint">{t("autoBewerb.statsTitle")}</p>
            {ws.companies.length === 0 && (ws.sendHistory?.length ?? 0) > 0 && (
              <p className="mt-1 text-[11px] leading-4 text-muted">{t("autoBewerb.sentAutoRemovedNote")}</p>
            )}
            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
              <StatTile
                label={t("autoBewerb.statsReserved")}
                value={`${cap.reserved} / ${cap.capacity}`}
                hint={t("autoBewerb.capacityAvailable", { count: Math.max(0, cap.available) })}
              />
              <StatTile label={t("autoBewerb.statsSentToday")} value={ws.sendStats.sentToday} />
              <StatTile label={t("autoBewerb.statsScheduled")} value={ws.sendStats.scheduled} />
              <StatTile label={t("autoBewerb.statsProcessing")} value={ws.sendStats.processing} />
              <StatTile label={t("autoBewerb.statsFailed")} value={ws.sendStats.failed} />
              <StatTile label={t("autoBewerb.statsTotalToday")} value={ws.sendStats.totalToday} />
            </div>
          </div>

          {/* Smart Sending — the actual server-enforced policy (no bypass
              UI), compact: status + real interval constants + footnotes. */}
          <div className="mt-5 rounded-2xl border border-line bg-surface-2/30 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold uppercase tracking-wide text-faint">{t("autoBewerb.smartSendingTitle")}</p>
              <span className="rounded-full border border-success/40 bg-success-soft/50 px-2.5 py-1 font-mono text-[10px] font-bold tracking-wider text-success">
                {t("autoBewerb.smartSendingAlwaysOn")}
              </span>
            </div>
            <div className="mt-2 flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-success" aria-hidden="true" />
              <span className="text-xs font-bold text-success">{t("autoBewerb.smartSendingEnabled")}</span>
            </div>
            <p className="mt-1.5 text-[11px] leading-4 text-muted">{t("autoBewerb.smartSendingDesc")}</p>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
              {(
                [
                  [t("autoBewerb.smartSendingMinInterval"), t("autoBewerb.smartSendingSeconds", { n: `${HARD_MIN_SEND_INTERVAL_MS / 1000}–${MAX_SEND_INTERVAL_MS / 1000}` })],
                  [t("autoBewerb.smartSendingRecommended"), t("autoBewerb.smartSendingSeconds", { n: String(MIN_SEND_INTERVAL_MS / 1000) })],
                  [t("autoBewerb.smartSendingAllowedMin"), t("autoBewerb.smartSendingSeconds", { n: String(HARD_MIN_SEND_INTERVAL_MS / 1000) })],
                ] as Array<[string, string]>
              ).map(([label, value]) => (
                <div key={label} className="rounded-2xl border border-line bg-surface-2/50 px-3 py-2">
                  <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-faint">{label}</p>
                  <p className="mt-1 text-xs font-bold text-ink">{value}</p>
                </div>
              ))}
            </div>
            <p className="mt-2 text-[11px] leading-4 text-faint">{t("autoBewerb.smartSendingFootnote")}</p>
            <p className="mt-1 text-[11px] leading-4 text-faint">{t("autoBewerb.smartSendingInterBatch")}</p>
          </div>
        </section>
      </div>

      {/* G. Versand-Ergebnisse (Versand-Historie) — the preserved audit
          records of companies that auto-left the active list (sent / safely
          cancelled). Nothing is ever cascade-deleted: name, recipient,
          position, result, timestamp, sending account and batch id stay
          accessible here (data source = ws.sendHistory, unchanged).
          Redesign per the reference: icon + numbered title + subtitle,
          REAL summary badges (computed from the displayed rows — never
          hardcoded), responsive table (desktop) / compact cards (mobile).
          Note: the persisted history carries the terminal statuses
          "sent" / "cancelled"; a "failed" badge + counter are supported by
          the design and count from real data (0 today — failed sends keep
          their company in the ACTIVE list, where they are tracked). */}
      <section className="rounded-3xl border border-line bg-surface shadow-[var(--shadow-card)]">
        <button
          type="button"
          aria-expanded={historyOpen}
          aria-controls="send-history-panel"
          onClick={() => setHistoryOpen((open) => !open)}
          className="flex w-full flex-wrap items-center justify-between gap-3 rounded-3xl p-5 text-start transition-colors hover:bg-surface-2/40 sm:p-6"
        >
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-accent-soft/70 text-accent">
              <List size={18} />
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-ink">{t("autoBewerb.historyTitle")}</h2>
              <p className="mt-0.5 text-xs text-muted">{t("autoBewerb.historySubtitle")}</p>
            </div>
          </div>
          {/* Summary badges + toggle arrow — counts of the EXACT rows below. */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-success/30 bg-success-soft/50 px-3 py-1 text-xs font-bold text-success">
              <CheckCircle2 size={13} />
              {t("autoBewerb.historyBadgeSuccess")}: {historySentCount}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-danger/30 bg-danger-soft/50 px-3 py-1 text-xs font-bold text-danger">
              <XCircle size={13} />
              {t("autoBewerb.historyBadgeFailed")}: {historyFailedCount}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface-2/70 px-3 py-1 text-xs font-bold text-ink-soft">
              {t("autoBewerb.historyBadgeTotal")}: {history.length}
            </span>
            <span
              aria-hidden="true"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-line bg-surface-2/70 text-ink-soft transition-colors"
            >
              <ChevronDown
                size={16}
                className={`transition-transform duration-200 ${historyOpen ? "rotate-180" : ""}`}
              />
            </span>
          </div>
        </button>

        {historyOpen && (
          <div id="send-history-panel" className="border-t border-line px-5 pb-5 pt-4 sm:px-6 sm:pb-6">
        {history.length === 0 ? (
          <p className="text-sm text-muted">{t("autoBewerb.historyEmpty")}</p>
        ) : (
          <>
            {/* Desktop: clean table with subtle row separators + hover */}
            <div className="hidden overflow-x-clip md:block">
              <table className="w-full border-collapse text-left">
                <thead>
                  {/* Subtle rounded header band — matches the reference mock. */}
                  <tr className="text-[11px] font-semibold uppercase tracking-wide text-faint">
                    <th className="rounded-l-lg bg-surface-2/60 py-2 pr-4 font-semibold">{t("autoBewerb.historyColCompany")}</th>
                    <th className="bg-surface-2/60 py-2 pr-4 font-semibold">{t("autoBewerb.historyColPosition")}</th>
                    <th className="bg-surface-2/60 py-2 pr-4 font-semibold">{t("autoBewerb.historyColEmail")}</th>
                    <th className="bg-surface-2/60 py-2 pr-4 font-semibold">{t("autoBewerb.historyColSentAt")}</th>
                    <th className="bg-surface-2/60 py-2 pr-4 font-semibold">{t("autoBewerb.historyColStatus")}</th>
                    <th className="w-12 rounded-r-lg bg-surface-2/60 py-2" aria-hidden="true" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {history.map((h) => (
                    <Fragment key={h.companyId}>
                      <tr className="transition-colors duration-150 hover:bg-surface-2/40">
                        <td className="py-2.5 pr-4">
                          <span className="flex items-center gap-2.5">
                            {/* Monogram tile — the data carries no logo, so the
                                company initial is the neutral visual anchor. */}
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-surface-2/60 text-xs font-bold text-muted">
                              {(h.company.trim().charAt(0) || "?").toUpperCase()}
                            </span>
                            <span className="text-sm font-semibold text-ink">{h.company}</span>
                          </span>
                        </td>
                        <td className="py-2.5 pr-4 text-sm text-muted">{h.position || "—"}</td>
                        <td className="py-2.5 pr-4 text-sm text-muted">{h.recipient || "—"}</td>
                        <td className="py-2.5 pr-4 text-sm text-ink-soft">{h.sentAt ? fmtTime(h.sentAt) : "—"}</td>
                        <td className="py-2.5 pr-4">
                          <StatusPill
                            tone={(h.status as string) === "failed" ? "blocked" : h.status === "sent" ? "success" : "skipped"}
                            label={
                              (h.status as string) === "failed"
                                ? t("autoBewerb.historyBadgeFailed")
                                : h.status === "sent"
                                  ? t("autoBewerb.historyStatusSent")
                                  : t("autoBewerb.historyStatusCancelled")
                            }
                          />
                        </td>
                        <td className="py-2.5 text-right">
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={`${t("autoBewerb.historyColDetails")} — ${h.company}`}
                            onClick={() => setExpandedHistory(expandedHistory === h.companyId ? null : h.companyId)}
                          >
                            <FileText size={15} />
                          </Button>
                        </td>
                      </tr>
                      {expandedHistory === h.companyId && (
                        <tr className="bg-surface-2/30">
                          <td colSpan={6} className="px-1 pb-3 pt-0">
                            <dl className="grid gap-x-4 gap-y-0.5 pl-1 text-xs text-muted sm:grid-cols-2">
                              <div>
                                <dt className="inline font-semibold text-faint">{t("autoBewerb.recipientLabel")}: </dt>
                                <dd className="inline text-ink-soft">{h.recipient || "—"}</dd>
                              </div>
                              <div>
                                <dt className="inline font-semibold text-faint">{t("autoBewerb.historyAccount")}: </dt>
                                <dd className="inline text-ink-soft">{h.accountEmail || "—"}</dd>
                              </div>
                              <div>
                                <dt className="inline font-semibold text-faint">
                                  {h.status === "sent" ? t("autoBewerb.historySentAt", { time: h.sentAt ? fmtTime(h.sentAt) : "—" }) : t("autoBewerb.historyCancelledAt", { time: h.sentAt ? fmtTime(h.sentAt) : "—" })}
                                </dt>
                              </div>
                              {h.batchId && (
                                <div>
                                  <dt className="inline font-semibold text-faint">{t("autoBewerb.historyBatch")}: </dt>
                                  <dd className="inline font-mono text-[11px] text-ink-soft">{h.batchId.slice(0, 8)}</dd>
                                </div>
                              )}
                            </dl>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile: compact cards (no horizontal overflow) */}
            <ul className="space-y-3 md:hidden">
              {history.map((h) => (
                <li key={h.companyId} className="rounded-2xl border border-line bg-surface-2/30 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-surface-2/60 text-xs font-bold text-muted">
                        {(h.company.trim().charAt(0) || "?").toUpperCase()}
                      </span>
                      <span className="truncate text-sm font-semibold text-ink">{h.company}</span>
                    </span>
                    <StatusPill
                      tone={(h.status as string) === "failed" ? "blocked" : h.status === "sent" ? "success" : "skipped"}
                      label={
                        (h.status as string) === "failed"
                          ? t("autoBewerb.historyBadgeFailed")
                          : h.status === "sent"
                            ? t("autoBewerb.historyStatusSent")
                            : t("autoBewerb.historyStatusCancelled")
                      }
                    />
                  </div>
                  <p className="mt-2 text-xs text-muted">{h.position || "—"}</p>
                  <p className="mt-1 text-xs text-muted">
                    {t("autoBewerb.historyColEmail")}: {h.recipient || "—"}
                  </p>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <span className="text-xs text-faint">{h.sentAt ? fmtTime(h.sentAt) : "—"}</span>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`${t("autoBewerb.historyColDetails")} — ${h.company}`}
                      onClick={() => setExpandedHistory(expandedHistory === h.companyId ? null : h.companyId)}
                    >
                      <FileText size={15} />
                    </Button>
                  </div>
                  {expandedHistory === h.companyId && (
                    <dl className="mt-2 space-y-0.5 border-t border-line pt-2 text-xs text-muted">
                      <div>
                        <dt className="inline font-semibold text-faint">{t("autoBewerb.historyAccount")}: </dt>
                        <dd className="inline text-ink-soft">{h.accountEmail || "—"}</dd>
                      </div>
                      {h.batchId && (
                        <div>
                          <dt className="inline font-semibold text-faint">{t("autoBewerb.historyBatch")}: </dt>
                          <dd className="inline font-mono text-[11px] text-ink-soft">{h.batchId.slice(0, 8)}</dd>
                        </div>
                      )}
                    </dl>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
          </div>
        )}
      </section>

      {/* Explicit confirmation — the EXACT shared e-mail configuration +
          the verified delivery destination for EVERY recipient */}
      {/* `size="sheet"`: on phones the card fits the real viewport (100dvh minus
          safe areas + the bottom nav's reserved footprint), the review list
          scrolls INSIDE it, and the action row stays pinned below the scroll —
          the confirm button is always visible and tappable. lg+ renders the
          previous "md" dialog unchanged. */}
      <Modal
        open={confirmOpen}
        onClose={() => !sending && setConfirmOpen(false)}
        title={t("autoBewerb.confirmTitle")}
        size="sheet"
        footer={
          /* Mobile: stacked FULL-WIDTH buttons (primary send on top, cancel
             below) — the organized, thumb-friendly action layout. lg+ keeps
             the previous side-by-side right-aligned row (desktop unchanged). */
          <div className="flex flex-col-reverse gap-2 lg:flex-row lg:justify-end">
            <Button
              variant="secondary"
              className="w-full lg:w-auto"
              onClick={() => setConfirmOpen(false)}
              disabled={sending}
            >
              {t("common.cancel")}
            </Button>
            <Button
              variant="primary"
              className="w-full lg:w-auto"
              onClick={() => void doSend()}
              disabled={sending}
            >
              <Send size={14} />
              {sending ? t("autoBewerb.sendingNote") : t("autoBewerb.confirmSendButton", { count: readyViews.length })}
            </Button>
          </div>
        }
      >
        <p className="text-sm leading-6 text-muted">{t("autoBewerb.confirmIntro")}</p>
        <p className="mt-2 text-xs text-muted">{t("autoBewerb.confirmBodySharedNote")}</p>

        {/* The ONE shared e-mail (identical for every recipient) */}
        {selectedViews.length > 0 && (
          <div className="mt-3 rounded-2xl border border-accent/30 bg-accent-soft/20 p-3 text-xs">
            <p className="font-bold text-ink">{t("autoBewerb.globalPreviewTitle")}</p>
            <p className="mt-1 text-ink-soft">
              {t("autoBewerb.previewSubject")}: <b>{emailCfg(selectedViews[0]).subject || "—"}</b>
            </p>
            <p className="text-ink-soft">
              {t("autoBewerb.previewAccount")}: <b>{emailCfg(selectedViews[0]).account?.email ?? t("autoBewerb.missingAccount")}</b>
            </p>
            <p className="mt-1 flex items-center gap-1 text-muted">
              <Paperclip size={11} />
              {[emailCfg(selectedViews[0]).attachCv ? t("autoBewerb.attachCvPdf") : null, emailCfg(selectedViews[0]).attachLetter ? t("autoBewerb.attachLetterPdf") : null]
                .filter(Boolean)
                .join(", ") || t("autoBewerb.noAttachments")}
              {ws.attachments.length > 0 && ` · ${t("autoBewerb.attachSharedDocs")} ${ws.attachments.map((a) => a.display_name).join(", ")}`}
            </p>
            <pre className="mt-2 max-h-32 overflow-auto whitespace-pre-wrap rounded-lg bg-surface p-2 text-[11px] leading-4 text-ink-soft">
              {(() => {
                const body = emailCfg(selectedViews[0]).body;
                return body ? `${body.slice(0, 400)}${body.length > 400 ? "…" : ""}` : t("autoBewerb.templateEmptyNote");
              })()}
            </pre>
            <p className="mt-1.5 text-faint">{t("autoBewerb.previewCount", { count: readyViews.length })}</p>
          </div>
        )}

        {/* Partial exclusion — the selected companies that will NOT be sent
            (client mirror of the server-side pre-validation; the engine is
            authoritative and re-checks everything at batch creation). */}
        {selectedViews.length > 0 && !allReady && (
          <div className="mt-3 rounded-2xl border border-warning/40 bg-warning-soft/40 p-3 text-xs">
            <p className="font-bold text-warning">
              {t("autoBewerb.confirmExcludedTitle", { count: selectedViews.length - readyViews.length })}
            </p>
            <ul className="mt-1 space-y-1">
              {selectedViews
                .filter((v) => !sendable(v))
                .map((v) => (
                  <li key={v.company.id} className="text-warning">
                    <span className="font-semibold">{companyLabel(v.company).name}:</span> {missing(v).join(" · ")}
                  </li>
                ))}
            </ul>
          </div>
        )}

        {/* Per-company breakdown (verified, read-only): each company's own
            recipient + its OWN CV/letter filenames, plus the shared subject/docs. */}
        {/* Mobile/tablet (<lg): no inner cap — the sheet's body IS the single
            scroll region (a capped inner list would scroll-within-scroll and
            hide rows behind the pinned footer). lg+ keeps the previous
            16rem internal cap (desktop unchanged). */}
        <div className="mt-3 max-h-64 space-y-2 overflow-auto max-lg:max-h-none max-lg:overflow-visible">
          {readyViews.map((v) => {
            const { name, job } = companyLabel(v.company);
            const cfg = emailCfg(v);
            return (
              <div key={v.company.id} className="rounded-2xl border border-line bg-surface-2/40 p-3 text-xs">
                <p className="font-bold text-ink">
                  {name} {job ? `— ${job}` : ""}
                </p>
                <p className="mt-1 text-ink-soft">
                  {t("autoBewerb.recipientLabel")}: <b>{cfg.dest || t("autoBewerb.deliveryNoDest")}</b>
                </p>
                <p className="text-ink-soft">
                  {t("autoBewerb.subjectLabel")}: <b>{cfg.subject || t("autoBewerb.unavailable")}</b>
                </p>
                {/* This company's OWN application documents (exact filenames). */}
                <p className="mt-0.5 flex items-center gap-1 text-muted">
                  <Paperclip size={11} />
                  {[cfg.attachCv && v.cv ? v.cvPdfName : null, cfg.attachLetter && v.letter ? v.letterPdfName : null]
                    .filter(Boolean)
                    .join(", ") || t("autoBewerb.noAttachments")}
                </p>
                {ws.attachments.length > 0 && (
                  <p className="text-muted">
                    <span className="text-faint">{t("autoBewerb.attachSharedDocs")} </span>
                    {ws.attachments.map((a) => a.display_name).join(", ")}
                  </p>
                )}
              </div>
            );
          })}
        </div>
        {/* The action row lives in the sheet's pinned `footer` prop (above) —
            it is NOT part of the scrollable body. */}
      </Modal>
    </div>
  );
}
