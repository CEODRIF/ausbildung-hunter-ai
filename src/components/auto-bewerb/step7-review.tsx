"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Ban,
  Building2,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  Circle,
  Clock,
  Download,
  FileText,
  List,
  Loader2,
  Paperclip,
  Radio,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { Button, Modal } from "@/components/ui";
import { EmptyState, StatusPill, type StatusTone } from "@/components/ui/feedback";
import { ScheduleForm } from "@/components/schedule-form";
import { useI18n } from "@/lib/i18n";
import {
  AUTO_BEWERB_COMPANY_LIMIT,
  isValidEmail,
  resolveAutoBewerbRecipient,
  type AutoBewerbBatchStatus,
  type AutoBewerbCompanyView,
  type AutoBewerbSendHistoryItem,
} from "@/lib/auto-bewerb/schema";
import type {
  AutoBewerbBatchItemError,
  AutoBewerbBatchItemResult,
  AutoBewerbBatchResult,
  AutoBewerbLiveSendStatus,
  AutoBewerbScheduleInput,
} from "@/lib/auto-bewerb/engine";
import { AUTO_BEWERB_SENDING_WINDOW, formatWindowTime, windowLabel } from "@/lib/auto-bewerb/sending-window";
import { buildSendHistoryCsv } from "@/lib/auto-bewerb/send-history-csv";
import {
  SAFE_PACING_MAX_SECONDS,
  SAFE_PACING_MIN_SECONDS,
  estimateBatchDurationMinutes,
  evaluateDeliverabilityShield,
  type RecipientDeliverabilityResult,
} from "@/lib/auto-bewerb/deliverability";
import {
  cancelSendAction,
  checkStep7RecipientsMxAction,
  createBatchAction,
  scheduleCompaniesAction,
  sendCompaniesAction,
} from "@/app/auto-bewerb/actions";
import { Note, companyLabel, statusPill, useAutoBewerb } from "./shared";

/**
 * Step 7 — final review, explicit confirmation, multi-batch send / schedule,
 * and live 2-second background delivery tracking.
 *
 * Safety contract (mirrors the engine — zero rule changes):
 *  - NO manual per-company approval (auto-approved, migration 20261223000000);
 *    the send gate is the explicit CONFIRMATION modal below;
 *  - the ONE global e-mail configuration (Step 6) is the exact content for
 *    EVERY company in the batch — the client passes only company ids;
 *  - partial exclusion drops incomplete companies with their exact reason;
 *  - the 3:30 inter-batch delay, 5–6 s per-account interval, 07:30–10:30
 *    Europe/Berlin sending window, and server-side dedupe stay 100% enforced
 *    server-side;
 *  - live 2-second background polling reads `/api/auto-bewerb/send-status`
 *    without reloading the page so per-company status badges and sending
 *    statistics stay continuously fresh.
 */

const LIVE_POLL_INTERVAL_MS = 2_000;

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

type ListFilter = "all" | "pending" | "sent" | "failed";

function StatTile({
  label,
  value,
  hint,
  tone = "neutral",
}: {
  label: string;
  value: number | string;
  hint?: string;
  tone?: "neutral" | "success" | "running" | "warning" | "danger";
}) {
  const accentClass =
    tone === "success"
      ? "border-success/30 bg-success-soft/30"
      : tone === "running"
        ? "border-accent/35 bg-accent-soft/30"
        : tone === "warning"
          ? "border-warning/35 bg-warning-soft/30"
          : tone === "danger"
            ? "border-danger/35 bg-danger-soft/30"
            : "border-line bg-surface-2/50";
  const valueClass =
    tone === "success"
      ? "text-success"
      : tone === "running"
        ? "text-accent"
        : tone === "warning"
          ? "text-warning"
          : tone === "danger"
            ? "text-danger"
            : "text-ink";
  return (
    <div className={`rounded-2xl border px-3.5 py-2.5 transition-colors ${accentClass}`}>
      <p className="text-[10px] font-bold uppercase tracking-[0.11em] text-faint">{label}</p>
      <p className={`mt-1 text-xl font-bold tabular-nums sm:text-2xl ${valueClass}`}>{value}</p>
      {hint && <p className="mt-0.5 truncate text-[11px] font-semibold text-accent">{hint}</p>}
    </div>
  );
}

export function Step7Review() {
  const { ws, refresh, notify, goToStep, patchWs } = useAutoBewerb();
  const { t, lang } = useI18n();
  const locale = { de: "de-DE", en: "en-GB", fr: "fr-FR", ar: "ar-EG" }[lang] ?? "de-DE";
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [scheduling, setScheduling] = useState(false);
  const [results, setResults] = useState<AutoBewerbBatchItemResult[] | null>(null);
  const [batchMeta, setBatchMeta] = useState<AutoBewerbBatchResult | null>(null);
  const [batchErrors, setBatchErrors] = useState<AutoBewerbBatchItemError[] | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [expandedHistory, setExpandedHistory] = useState<string | null>(null);
  const [sendMode, setSendMode] = useState<"now" | "schedule">("now");
  const [searchQuery, setSearchQuery] = useState("");
  const [listFilter, setListFilter] = useState<ListFilter>("all");
  // Companies that transitioned to "sent" during THIS active session — kept
  // visible with an unmistakable green "Sent" badge in the list without
  // leaking historical collapsed Send History rows.
  const [sessionSent, setSessionSent] = useState<AutoBewerbSendHistoryItem[]>([]);
  const [livePulse, setLivePulse] = useState(false);
  const [mxResults, setMxResults] = useState<Record<string, RecipientDeliverabilityResult>>({});
  const [mxChecking, setMxChecking] = useState(false);

  // Track company ids seen in the active list during this session so when the
  // 2-second poll removes a just-delivered company into `sendHistory`, we
  // display its live green "Sent" badge right in place.
  const activeIdsRef = useRef<Set<string>>(new Set(ws.companies.map((c) => c.company.id)));
  const companiesRef = useRef(ws.companies);
  useEffect(() => {
    companiesRef.current = ws.companies;
    for (const c of ws.companies) {
      activeIdsRef.current.add(c.company.id);
    }
  }, [ws.companies]);

  const hasActiveBackgroundSending =
    ws.sendStats.processing > 0 ||
    ws.sendStats.scheduled > 0 ||
    ws.companies.some((c) => c.company.status === "sending" || c.company.status === "scheduled") ||
    ws.batches.some((b) => b.status === "sending" || b.status === "waiting" || b.status === "scheduled");

  // Adaptive live background polling: runs ONLY while the user actually has an
  // active sending or scheduled batch (0 requests/min when idle — zero server
  // bloat). Actual delivery runs independently on the server even if the user
  // closes the browser or navigates to another page.
  const pollInFlightRef = useRef(false);
  useEffect(() => {
    if (
      !hasActiveBackgroundSending ||
      !patchWs ||
      typeof window === "undefined" ||
      typeof fetch !== "function"
    ) {
      return;
    }
    let cancelled = false;
    const poll = async () => {
      if (cancelled || pollInFlightRef.current) return;
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      pollInFlightRef.current = true;
      try {
        const res = await fetch("/api/auto-bewerb/send-status", {
          method: "GET",
          cache: "no-store",
        });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as AutoBewerbLiveSendStatus;
        if (!data || !Array.isArray(data.companies) || cancelled) return;

        const statusById = new Map(data.companies.map((c) => [c.id, c]));
        const historyList = Array.isArray(data.sendHistory) ? data.sendHistory : [];

        // Detect any company that belonged to our active list and just finished
        // sending so it turns green ("Sent") right in front of the user.
        const newlySent = historyList.filter(
          (h) => h.status === "sent" && activeIdsRef.current.has(h.companyId) && !statusById.has(h.companyId),
        );
        if (newlySent.length > 0) {
          setSessionSent((prev) => {
            const byId = new Map(prev.map((item) => [item.companyId, item]));
            for (const item of newlySent) byId.set(item.companyId, item);
            return Array.from(byId.values());
          });
        }

        patchWs((prev) => {
          const updatedCompanies = prev.companies
            .filter((v) => statusById.has(v.company.id))
            .map((v) => {
              const live = statusById.get(v.company.id)!;
              if (
                v.company.status === live.status &&
                v.company.sent_at === live.sent_at &&
                v.company.scheduled_at === live.scheduled_at &&
                v.company.last_failure_code === live.last_failure_code
              ) {
                return v;
              }
              return {
                ...v,
                company: {
                  ...v.company,
                  status: live.status,
                  sent_at: live.sent_at,
                  scheduled_at: live.scheduled_at,
                  last_failure_code: live.last_failure_code,
                },
              };
            });
          return {
            ...prev,
            companies: updatedCompanies,
            sendStats: data.sendStats ?? prev.sendStats,
            sendHistory:
              historyList.length > 0 || (prev.sendHistory?.length ?? 0) > 0
                ? historyList
                : prev.sendHistory,
            capacity: data.capacity ?? prev.capacity,
            sendingWindow: data.sendingWindow ?? prev.sendingWindow,
          };
        });
        setLivePulse((p) => !p);
      } catch {
        // Silent background poll: keep current UI state on transient hiccup.
      } finally {
        pollInFlightRef.current = false;
      }
    };

    const id = window.setInterval(() => {
      void poll();
    }, LIVE_POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [hasActiveBackgroundSending, patchWs]);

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
  const cap = ws.capacity ?? {
    reserved: ws.companies.length,
    capacity: AUTO_BEWERB_COMPANY_LIMIT,
    available: Math.max(0, AUTO_BEWERB_COMPANY_LIMIT - ws.companies.length),
  };

  const fmtTime = (iso: string) => new Date(iso).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });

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

  const sendable = (v: AutoBewerbCompanyView): boolean => {
    const r = v.company;
    const base = r.status === "draft" || r.status === "ready" || r.status === "failed" || r.status === "cancelled";
    if (!base) return false;
    const cfg = emailCfg(v);
    if (s) {
      return globalComplete && Boolean(cfg.dest) && isValidEmail(cfg.dest) && (!cfg.attachCv || Boolean(v.cv)) && (!cfg.attachLetter || Boolean(v.letter));
    }
    return Boolean(cfg.dest) && isValidEmail(cfg.dest) && Boolean(cfg.subject) && Boolean(v.cv) && Boolean(v.letter) && Boolean(cfg.account);
  };

  const selectable = (v: AutoBewerbCompanyView): boolean =>
    batchMode ? BASE_SELECTABLE.includes(v.company.status) : sendable(v);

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
      else if (next.size < AUTO_BEWERB_COMPANY_LIMIT) next.add(id);
      return next;
    });
  };

  const selection = new Set(
    ws.companies.filter((c) => selectable(c) && selected.has(c.company.id)).map((c) => c.company.id),
  );
  const selectedViews = ws.companies.filter((c) => selected.has(c.company.id) && selectable(c));
  const readyViews = selectedViews.filter(sendable);
  const allReady = selectedViews.length > 0 && readyViews.length === selectedViews.length;
  const atCap = selection.size >= AUTO_BEWERB_COMPANY_LIMIT;
  const selectableViews = ws.companies.filter(selectable);
  const failedSelectableViews = selectableViews.filter((v) => v.company.status === "failed");
  const allSelected = selectableViews.length > 0 && selectableViews.every((v) => selection.has(v.company.id));
  const toggleAll = () => {
    if (allSelected) setSelected(new Set());
    else setSelected(new Set(selectableViews.slice(0, AUTO_BEWERB_COMPANY_LIMIT).map((v) => v.company.id)));
  };
  const selectFailedOnly = () => {
    if (failedSelectableViews.length === 0) return;
    setSelected(
      new Set(
        failedSelectableViews
          .slice(0, AUTO_BEWERB_COMPANY_LIMIT)
          .map((v) => v.company.id),
      ),
    );
    setListFilter("failed");
  };

  const history = ws.sendHistory ?? [];
  const historySentCount = history.filter((h) => h.status === "sent").length;
  const historyFailedCount = history.filter((h) => (h.status as string) === "failed").length;

  const exportHistoryCsv = () => {
    if (history.length === 0 || typeof window === "undefined") return;
    const csv = buildSendHistoryCsv(
      history,
      {
        company: t("autoBewerb.historyColCompany"),
        position: t("autoBewerb.historyColPosition"),
        recipient: t("autoBewerb.historyColEmail"),
        status: t("autoBewerb.historyColStatus"),
        sentAt: t("autoBewerb.historyColSentAt"),
        account: t("autoBewerb.historySender"),
        statusSent: t("autoBewerb.statusSent"),
        statusCancelled: t("autoBewerb.statusCancelled"),
      },
      locale,
    );
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const dateStamp = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.download = `ausbildungsweg-send-history-${dateStamp}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    notify("success", t("autoBewerb.historyExportedNote"));
  };

  // Compact search & status filtering for Section 1 (keeps large lists tidy).
  const normalizedQuery = searchQuery.trim().toLowerCase();
  const matchesQuery = (name: string, job: string, email: string) => {
    if (!normalizedQuery) return true;
    return (
      name.toLowerCase().includes(normalizedQuery) ||
      job.toLowerCase().includes(normalizedQuery) ||
      email.toLowerCase().includes(normalizedQuery)
    );
  };

  const activeCompanyIds = new Set(ws.companies.map((c) => c.company.id));
  const visibleSessionSent = sessionSent.filter(
    (item) =>
      !activeCompanyIds.has(item.companyId) &&
      (listFilter === "all" || listFilter === "sent") &&
      matchesQuery(item.company, item.position, item.recipient ?? ""),
  );

  const filteredActiveCompanies = ws.companies.filter((v) => {
    const r = v.company;
    if (listFilter === "sent" && r.status !== "sent") return false;
    if (listFilter === "failed" && r.status !== "failed") return false;
    if (listFilter === "pending" && (r.status === "sent" || r.status === "failed")) return false;
    const { name, job } = companyLabel(r);
    const cfg = emailCfg(v);
    return matchesQuery(name, job, cfg.dest);
  });

  const failedActiveCount = ws.companies.filter((v) => v.company.status === "failed").length;
  const pendingActiveCount = ws.companies.filter(
    (v) => v.company.status !== "sent" && v.company.status !== "failed",
  ).length;
  const sentDisplayCount =
    ws.companies.filter((v) => v.company.status === "sent").length +
    sessionSent.filter((item) => !activeCompanyIds.has(item.companyId)).length;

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

  const isAccountFailureCode = (code: string | null | undefined) =>
    code === "no_email_account" ||
    code === "reconnect_required" ||
    code === "token_invalid" ||
    code === "gmail_scope_missing";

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

  const recordImmediateSentItems = (items: AutoBewerbBatchItemResult[]) => {
    const sentNow = items.filter((i) => i.ok && i.dispatchStatus === "sent");
    if (sentNow.length === 0) return;
    const nowIso = new Date().toISOString();
    const mapped: AutoBewerbSendHistoryItem[] = [];
    for (const item of sentNow) {
      const view = companiesRef.current.find((c) => c.company.id === item.companyId);
      if (!view) continue;
      const { name, job } = companyLabel(view.company);
      const cfg = emailCfg(view);
      mapped.push({
        companyId: item.companyId,
        company: name,
        position: job,
        recipient: cfg.dest || null,
        status: "sent",
        sentAt: nowIso,
        accountId: cfg.account?.id ?? null,
        accountEmail: cfg.account?.email ?? null,
        batchId: null,
      });
    }
    if (mapped.length > 0) {
      setSessionSent((prev) => {
        const byId = new Map(prev.map((x) => [x.companyId, x]));
        for (const m of mapped) byId.set(m.companyId, m);
        return Array.from(byId.values());
      });
    }
  };

  const handleBatchCreated = (res: AutoBewerbBatchResult) => {
    const items = res.items ?? [];
    recordImmediateSentItems(items);
    setResults(items);
    setBatchMeta(res);
    setBatchErrors(res.errors ?? null);
    setSelected(new Set());
    void refresh(true);
    if (res.windowDeferred) {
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

  const submitBatch = (
    ids: string[],
    schedule: AutoBewerbScheduleInput | null,
  ) => createBatchAction(ids, schedule, true);

  const doSend = async () => {
    setSending(true);
    setConfirmOpen(false);
    if (batchMode) {
      const res = await submitBatch(selectedViews.map((v) => v.company.id), null);
      setSending(false);
      if (res.ok) handleBatchCreated(res.value);
      else handleBatchError(res.code, "errors" in res ? res.errors : undefined);
    } else {
      const inputs = selectedViews.map((v) => ({ companyId: v.company.id, confirmed: true }));
      const res = await sendCompaniesAction(inputs);
      setSending(false);
      if (res.ok) {
        recordImmediateSentItems(res.value);
        setResults(res.value);
        setBatchMeta(null);
        setBatchErrors(null);
        setSelected(new Set());
        await refresh(true);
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
      void submitBatch(selectedViews.map((v) => v.company.id), schedule).then((res) => {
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
        void refresh(true);
      } else {
        notify("error", t("autoBewerb.saveError"));
      }
    });
  };

  const shieldViews = selectedViews.length > 0 ? selectedViews : selectableViews;
  const sharedAttachmentBytes = ws.attachments.reduce(
    (sum, att) => sum + (Number(att.size_bytes) || 0),
    0,
  );
  const estimatedBatchMin = estimateBatchDurationMinutes(selectedViews.length);
  const deliverabilityReport = evaluateDeliverabilityShield({
    pacingMode: "safe_drip",
    subject: ws.emailSettings?.subject ?? "",
    bodyHtml: ws.emailSettings?.body ?? ws.emailTemplate ?? "",
    selectedCount: selectedViews.length,
    sentToday: ws.sendStats.sentToday,
    sharedAttachmentBytes,
    attachCv: ws.emailSettings?.attachCv ?? true,
    attachLetter: ws.emailSettings?.attachLetter ?? true,
    recipientEmails: shieldViews.map((v) => ({
      companyId: v.company.id,
      email: emailCfg(v).dest,
    })),
    mxResults,
  });

  const runMxCheck = async () => {
    const ids = shieldViews.map((v) => v.company.id);
    if (ids.length === 0 || mxChecking) return;
    setMxChecking(true);
    try {
      const res = await checkStep7RecipientsMxAction(ids);
      if (res.ok) {
        setMxResults((prev) => {
          const next = { ...prev };
          for (const item of res.value) next[item.companyId] = item;
          return next;
        });
      } else {
        notify("error", t("autoBewerb.saveError"));
      }
    } catch {
      notify("error", t("autoBewerb.saveError"));
    } finally {
      setMxChecking(false);
    }
  };

  const deselectRiskyRecipients = () => {
    if (deliverabilityReport.riskyRecipientIds.length === 0) return;
    const riskySet = new Set(deliverabilityReport.riskyRecipientIds);
    setSelected((prev) => new Set(Array.from(prev).filter((id) => !riskySet.has(id))));
  };

  const cancelScheduled = async (attemptId: string) => {
    const res = await cancelSendAction(attemptId);
    if (res.ok) {
      await refresh(true);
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

  if (ws.companies.length === 0 && (ws.sendHistory?.length ?? 0) === 0) {
    return (
      <EmptyState
        title={t("autoBewerb.reviewEmpty")}
        body={t("autoBewerb.reviewEmptyBody")}
        illustration={<Send size={34} strokeWidth={1.6} />}
        ctaIcon={
          <Button variant="primary" onClick={() => goToStep(2)}>
            {t("autoBewerb.goToCompanies")}
          </Button>
        }
      />
    );
  }

  const resultFor = (id: string) => results?.find((r) => r.companyId === id) ?? null;

  // Live progress bar ratio (derived strictly from persisted server counters).
  const activePipelineTotal = ws.sendStats.sentToday + ws.sendStats.processing + ws.sendStats.scheduled;
  const activeProgressPct =
    activePipelineTotal > 0 ? Math.min(100, Math.round((ws.sendStats.sentToday / activePipelineTotal) * 100)) : 0;

  return (
    <div className="space-y-4">
      {/* Unified Command & Rules Header (replaces 4 stacked loose banners) */}
      <div className="rounded-3xl border border-accent/30 bg-surface p-4 shadow-[var(--shadow-card)] sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className="flex items-center gap-2 text-sm font-bold text-ink">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent-soft/70 text-accent">
                <ShieldCheck size={15} />
              </span>
              {t("autoBewerb.rulesTitle")}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-2 px-2.5 py-1 text-[11px] font-semibold text-muted">
              <Clock size={12} aria-hidden="true" />
              {t("autoBewerb.rulesInterval", {
                n: `${SAFE_PACING_MIN_SECONDS}–${SAFE_PACING_MAX_SECONDS}`,
              })}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-2 px-2.5 py-1 text-[11px] font-semibold text-muted">
              <CalendarClock size={12} aria-hidden="true" />
              {t("autoBewerb.rulesWindow", { label: windowLabel() })}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-2 px-2.5 py-1 text-[11px] font-semibold text-muted">
              <Ban size={12} aria-hidden="true" />
              {t("autoBewerb.rulesNoDuplicates")}
            </span>
          </div>

          <span className="inline-flex items-center gap-1.5 rounded-full border border-success/30 bg-success-soft/40 px-2.5 py-1 text-[11px] font-bold text-success">
            <Radio size={12} className={livePulse ? "animate-pulse" : ""} aria-hidden="true" />
            {t("autoBewerb.liveSyncBadge")}
          </span>
        </div>

        {/* Compact status strip: sending window / admin bypass + draft guarantee */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            {ws.sendingWindow && (
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-semibold ${
                  ws.sendingWindow.open
                    ? "bg-success-soft/60 text-success"
                    : "bg-surface-2 text-muted"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 rounded-full ${ws.sendingWindow.open ? "bg-success" : "bg-faint"}`}
                />
                {ws.sendingWindow.open
                  ? t("autoBewerb.windowBannerOpen", { label: ws.sendingWindow.label })
                  : t("autoBewerb.windowBannerClosed", {
                      label: ws.sendingWindow.label,
                      time: ws.sendingWindow.nextStartMs ? formatWindowTime(ws.sendingWindow.nextStartMs, locale) : "–",
                    })}
              </span>
            )}
            {ws.isAdmin === true && (
              <span className="inline-flex items-center gap-1 rounded-full border border-success/30 bg-success-soft/50 px-2.5 py-0.5 font-semibold text-success">
                {t("autoBewerb.adminWindowNote")}
              </span>
            )}
          </div>
          <span className="text-[11px] text-faint">{t("autoBewerb.draftNote")}</span>
        </div>
      </div>

      {hasActiveBackgroundSending && (
        <div
          data-testid="step7-background-sending-banner"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-success/35 bg-success-soft/30 px-4 py-3 text-xs"
        >
          <div className="flex items-start gap-2.5">
            <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-success/15 text-success">
              <Loader2 size={14} className="animate-spin" />
            </span>
            <div>
              <p className="font-bold text-success">{t("autoBewerb.backgroundSendingTitle")}</p>
              <p className="mt-0.5 leading-5 text-ink-soft">{t("autoBewerb.backgroundSendingBody")}</p>
            </div>
          </div>
          {activePipelineTotal > 0 && (
            <span className="shrink-0 rounded-full border border-success/35 bg-surface px-3 py-1 text-[11px] font-bold tabular-nums text-success">
              {ws.sendStats.sentToday} / {activePipelineTotal}
            </span>
          )}
        </div>
      )}

      {ws.emailAccounts.length === 0 && (
        <Note kind="error">
          {t("autoBewerb.emailAccountNoneBody")}{" "}
          <Link href="/settings/email" className="font-semibold text-accent underline underline-offset-2">
            {t("autoBewerb.emailAccountNoneCta")}
          </Link>
        </Note>
      )}

      {/* Main two-column workspace: compact searchable company list (left) +
          sticky send controls & live 2s statistics (right). */}
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(340px,430px)]">
        {/* 1. Unternehmen auswählen — structured, bounded, searchable list with
            clear per-company Sent / Sending / Scheduled / Failed / Not-sent badges. */}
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

          {/* Compact toolbar: select-all + search + quick status filter pills */}
          <div className="mt-4 space-y-2.5 rounded-2xl border border-line bg-surface-2/40 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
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
              <div className="flex flex-wrap items-center gap-2">
                {failedSelectableViews.length > 0 && (
                  <button
                    type="button"
                    data-testid="step7-select-failed"
                    onClick={selectFailedOnly}
                    className="inline-flex items-center gap-1 rounded-full border border-danger/35 bg-danger-soft/60 px-2.5 py-1 text-[11px] font-bold text-danger transition-colors hover:bg-danger-soft"
                  >
                    <RotateCcw size={12} aria-hidden="true" />
                    <span>
                      {t("autoBewerb.selectFailedButton", {
                        count: failedSelectableViews.length,
                      })}
                    </span>
                  </button>
                )}
                <span className="text-xs font-semibold text-muted">
                  {t("autoBewerb.selectedCountLine", { x: selection.size, y: ws.companies.length })}
                </span>
              </div>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="relative flex-1">
                <Search
                  size={14}
                  aria-hidden="true"
                  className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-faint"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t("autoBewerb.filterSearchPlaceholder")}
                  aria-label={t("autoBewerb.filterSearchPlaceholder")}
                  className="h-9 w-full rounded-xl border border-line bg-surface pe-3 ps-8 text-xs text-ink outline-none transition placeholder:text-faint focus:border-accent/60 focus:ring-2 focus:ring-accent/20"
                />
              </div>
              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    ["all", t("autoBewerb.filterAll"), ws.companies.length + visibleSessionSent.length],
                    ["pending", t("autoBewerb.filterNotSent"), pendingActiveCount],
                    ["sent", t("autoBewerb.filterSentSession"), sentDisplayCount],
                    ["failed", t("autoBewerb.filterFailed"), failedActiveCount],
                  ] as Array<[ListFilter, string, number]>
                ).map(([key, label, count]) => {
                  const active = listFilter === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setListFilter(key)}
                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                        active
                          ? "bg-accent text-white"
                          : "bg-surface text-muted hover:bg-surface-2 hover:text-ink"
                      }`}
                    >
                      <span>{label}</span>
                      <span className={`tabular-nums ${active ? "text-white/80" : "text-faint"}`}>
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Bounded scrollable list so 10–100 companies stay neat and never stretch the page */}
          <div className="mt-3 max-h-[560px] overflow-y-auto pe-1">
            {filteredActiveCompanies.length === 0 && visibleSessionSent.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-line px-4 py-8 text-center text-xs text-muted">
                {t("autoBewerb.filterEmpty")}
              </p>
            ) : (
              <ul className="space-y-2">
                {filteredActiveCompanies.map((v) => {
                  const r = v.company;
                  const { name, job } = companyLabel(r);
                  const canSelect = selectable(v);
                  const gaps = missing(v);
                  const cfg = emailCfg(v);
                  const res = resultFor(r.id);
                  const isReady = sendable(v);
                  const isChecked = selection.has(r.id);
                  const isSent = r.status === "sent" || (res?.ok && res.dispatchStatus === "sent");
                  const isSendingRow = r.status === "sending";
                  const isScheduledRow = r.status === "scheduled";
                  const isFailedRow = r.status === "failed";

                  return (
                    <li
                      key={r.id}
                      className={`rounded-2xl border p-3 transition-colors ${
                        isSent
                          ? "border-success/35 bg-success-soft/20"
                          : isFailedRow
                            ? "border-danger/30 bg-danger-soft/15"
                            : isChecked
                              ? "border-accent/45 bg-accent-soft/15"
                              : "border-line bg-surface-2/25 hover:bg-surface-2/50"
                      }`}
                    >
                      <div className="flex items-start gap-2.5">
                        <input
                          type="checkbox"
                          aria-label={name}
                          checked={isChecked}
                          disabled={!canSelect || (!isChecked && atCap)}
                          onChange={() => toggle(r.id)}
                          className="mt-1.5 h-4 w-4 shrink-0 accent-[var(--color-accent)]"
                        />
                        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-surface text-xs font-bold text-muted">
                          {(name.trim().charAt(0) || "?").toUpperCase()}
                        </span>

                        <div className="min-w-0 flex-1">
                          {/* Row 1: Company name + clear Sent/Not-Sent indicator right in front of it */}
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-bold text-ink">{name}</p>
                              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted">
                                {job && <span className="truncate">{job}</span>}
                                {job && <span aria-hidden="true" className="text-line-strong">·</span>}
                                <span
                                  dir="ltr"
                                  className={`truncate ${
                                    cfg.dest && isValidEmail(cfg.dest) ? "text-muted" : "font-semibold text-warning"
                                  }`}
                                >
                                  {cfg.dest || t("autoBewerb.unavailable")}
                                </span>
                              </div>
                            </div>

                            {/* Unmistakable per-company delivery badge */}
                            <div className="flex shrink-0 items-center gap-1.5">
                              {isSent ? (
                                <span className="inline-flex items-center gap-1 rounded-full border border-success/35 bg-success-soft px-2.5 py-1 text-[11px] font-bold text-success">
                                  <CheckCircle2 size={12} />
                                  {t("autoBewerb.deliveryBadgeSent")}
                                </span>
                              ) : isSendingRow ? (
                                <span className="inline-flex items-center gap-1 rounded-full border border-accent/35 bg-accent-soft px-2.5 py-1 text-[11px] font-bold text-accent">
                                  <Loader2 size={12} className="animate-spin" />
                                  {t("autoBewerb.statusSending")}
                                </span>
                              ) : isScheduledRow ? (
                                statusPill(r.status, t)
                              ) : isFailedRow ? (
                                statusPill(r.status, t)
                              ) : (
                                <span className="inline-flex items-center gap-1 rounded-full border border-line bg-surface px-2.5 py-1 text-[11px] font-semibold text-muted">
                                  <Circle size={10} />
                                  {t("autoBewerb.deliveryBadgeNotSent")}
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Row 2: Compact metadata line (attachments, subject, scheduled time, selection chip) */}
                          <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-muted">
                            {isChecked &&
                              (isReady ? (
                                <span className="rounded-full border border-success/30 bg-success-soft/50 px-2 py-0.5 text-[10px] font-bold text-success">
                                  {t("autoBewerb.currentBatchReadyChip")}
                                </span>
                              ) : (
                                <span className="rounded-full border border-warning/40 bg-warning-soft/50 px-2 py-0.5 text-[10px] font-bold text-warning">
                                  {t("autoBewerb.currentBatchNotReady")}
                                </span>
                              ))}

                            {mxResults[r.id] && (
                              mxResults[r.id].status === "ok" ? (
                                <span className="rounded-full border border-success/30 bg-success-soft/45 px-2 py-0.5 text-[10px] font-bold text-success">
                                  {t("autoBewerb.deliverabilityMxTagOk")}
                                </span>
                              ) : mxResults[r.id].status === "noreply_trap" ? (
                                <span className="rounded-full border border-danger/35 bg-danger-soft/55 px-2 py-0.5 text-[10px] font-bold text-danger">
                                  {t("autoBewerb.deliverabilityMxTagNoreply")}
                                </span>
                              ) : mxResults[r.id].status === "typo_domain" ? (
                                <span className="rounded-full border border-warning/40 bg-warning-soft/55 px-2 py-0.5 text-[10px] font-bold text-warning">
                                  {t("autoBewerb.deliverabilityMxTagTypo", {
                                    suggestion: mxResults[r.id].suggestedDomain ?? "",
                                  })}
                                </span>
                              ) : mxResults[r.id].status === "no_mx" || mxResults[r.id].status === "invalid_syntax" ? (
                                <span className="rounded-full border border-danger/35 bg-danger-soft/55 px-2 py-0.5 text-[10px] font-bold text-danger">
                                  {t("autoBewerb.deliverabilityMxTagRisky")}
                                </span>
                              ) : null
                            )}

                            {res && (
                              <span className={`font-semibold ${res.ok ? "text-success" : "text-danger"}`}>
                                {res.ok
                                  ? res.dispatchStatus === "queued" || res.dispatchStatus === "skipped" || res.scheduledAt
                                    ? t("autoBewerb.resultQueued")
                                    : t("autoBewerb.resultSent")
                                  : resultText(res)}
                              </span>
                            )}

                            <span className="inline-flex items-center gap-1">
                              <Paperclip size={11} aria-hidden="true" />
                              {attachmentCount(v)}
                            </span>

                            <span className="min-w-0 max-w-[220px] truncate">
                              <span className="text-faint">{t("autoBewerb.subjectLabel")}: </span>
                              <span className={cfg.subject ? "text-ink-soft" : "text-warning"}>
                                {cfg.subject || t("autoBewerb.unavailable")}
                              </span>
                            </span>

                            {ws.attachments.length > 0 && (
                              <span className="min-w-0 max-w-[200px] truncate">
                                <span className="text-faint">{t("autoBewerb.attachSharedDocs")} </span>
                                <span className="text-ink-soft">
                                  {ws.attachments.map((a) => a.display_name).join(", ")}
                                </span>
                              </span>
                            )}

                            {r.scheduled_at && (
                              <span className="font-medium text-ink-soft">
                                {t("autoBewerb.scheduledAtLabel")}:{" "}
                                {new Date(r.scheduled_at).toLocaleString(locale, {
                                  dateStyle: "medium",
                                  timeStyle: "short",
                                })}
                              </span>
                            )}

                            {!batchMode && r.status === "scheduled" && v.latestAttempt && (
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-6 px-2 text-[11px]"
                                onClick={() => void cancelScheduled(v.latestAttempt!.id)}
                              >
                                <XCircle size={12} />
                                {t("autoBewerb.cancelSchedule")}
                              </Button>
                            )}
                          </div>

                          {/* Failure cause + reconnect CTA (persisted across refreshes) */}
                          {r.status === "failed" && r.last_failure_code && (
                            <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs font-semibold text-danger">
                              <span>{failureCodeText(r.last_failure_code)}</span>
                              {isAccountFailureCode(r.last_failure_code) && (
                                <Link href="/settings/email" className="shrink-0 font-bold underline underline-offset-2">
                                  {t("autoBewerb.emailAccountNoneCta")}
                                </Link>
                              )}
                            </p>
                          )}

                          {gaps.length > 0 && (
                            <p className="mt-1.5 text-xs text-warning">
                              {gaps.join(" · ")}
                              {" — "}
                              <button
                                type="button"
                                className="font-semibold underline underline-offset-2"
                                onClick={() => goToStep(6)}
                              >
                                {t("autoBewerb.fixInStep6")}
                              </button>
                            </p>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}

                {/* Companies delivered live during this session: stay visible with a green Sent badge */}
                {visibleSessionSent.map((h) => (
                  <li
                    key={`session-sent-${h.companyId}`}
                    className="rounded-2xl border border-success/35 bg-success-soft/20 p-3"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-success/30 bg-success-soft text-xs font-bold text-success">
                          {(h.company.trim().charAt(0) || "?").toUpperCase()}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold text-ink">{h.company}</p>
                          <p className="truncate text-xs text-muted" dir="ltr">
                            {h.recipient || "—"}
                          </p>
                        </div>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-0.5">
                        <span className="inline-flex items-center gap-1 rounded-full border border-success/35 bg-success-soft px-2.5 py-1 text-[11px] font-bold text-success">
                          <CheckCircle2 size={12} />
                          {t("autoBewerb.deliveryBadgeSent")}
                        </span>
                        {h.sentAt && (
                          <span className="text-[10px] text-faint">{fmtTime(h.sentAt)}</span>
                        )}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {selectedViews.length === 0 && (
            <p className="mt-3 text-xs text-muted">{t("autoBewerb.noneSelectable")}</p>
          )}
        </section>

        {/* 2. Versand & Zeitplan + Live 2s Sending Statistics (sticky on desktop) */}
        <section className="rounded-3xl border border-line bg-surface p-5 shadow-[var(--shadow-card)] sm:p-6 lg:sticky lg:top-6">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-accent-soft/70 text-accent">
              <CalendarClock size={18} />
            </span>
            <div>
              <h2 className="text-base font-bold text-ink">{t("autoBewerb.section2Title")}</h2>
              <p className="mt-0.5 text-xs text-muted">{t("autoBewerb.section2Subtitle")}</p>
            </div>
          </div>

          {/* Mode switch */}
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
                <p className="mb-2 text-xs font-bold uppercase tracking-wide text-faint">
                  {t("autoBewerb.scheduleTitle")}
                </p>
                <ScheduleForm
                  action={onSchedule}
                  submitLabel={
                    scheduling
                      ? t("autoBewerb.scheduling")
                      : t("autoBewerb.scheduleSubmit", { count: selectedViews.length })
                  }
                  pendingLabel={t("autoBewerb.scheduling")}
                  adminBypass={ws.isAdmin === true}
                  window={{
                    timeZone: AUTO_BEWERB_SENDING_WINDOW.timeZone,
                    startMinute:
                      AUTO_BEWERB_SENDING_WINDOW.startHour * 60 + AUTO_BEWERB_SENDING_WINDOW.startMinute,
                    endMinute:
                      AUTO_BEWERB_SENDING_WINDOW.endHour * 60 + AUTO_BEWERB_SENDING_WINDOW.endMinute,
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
                        allReady
                          ? "border-success/30 bg-success-soft/50 text-success"
                          : "border-warning/40 bg-warning-soft/50 text-warning"
                      }`}
                    >
                      {t("autoBewerb.currentBatchReady", {
                        ready: readyViews.length,
                        total: selectedViews.length,
                      })}
                    </span>
                    {atCap && (
                      <span className="text-[11px] text-faint">{t("autoBewerb.currentBatchMaxHint")}</span>
                    )}
                  </div>
                  {!allReady && (
                    <p className="text-xs text-warning">
                      {t("autoBewerb.partialBatchWarning", {
                        ready: readyViews.length,
                        total: selectedViews.length,
                      })}
                    </p>
                  )}
                  <Button
                    variant="primary"
                    className="w-full"
                    onClick={() => setConfirmOpen(true)}
                    disabled={readyViews.length === 0 || sending}
                  >
                    <Send size={14} />
                    {sending
                      ? t("autoBewerb.sendingNote")
                      : t("autoBewerb.sendNowConfirm", { count: readyViews.length })}
                  </Button>
                </>
              )}
            </div>
          )}

          {/* Inbox Deliverability Shield (Anti-Spam Score, Human Pacing, MX Check) */}
          <div
            data-testid="step7-deliverability-shield"
            className="mt-5 rounded-2xl border border-accent/25 bg-gradient-to-br from-accent-soft/20 via-surface to-surface p-3.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
                  <ShieldCheck size={15} />
                </span>
                <div>
                  <p className="text-xs font-bold text-ink">{t("autoBewerb.deliverabilityTitle")}</p>
                  <p className="text-[10px] leading-4 text-muted">{t("autoBewerb.deliverabilitySubtitle")}</p>
                </div>
              </div>
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold tabular-nums ${
                  deliverabilityReport.grade === "excellent"
                    ? "border-success/35 bg-success-soft/60 text-success"
                    : deliverabilityReport.grade === "good"
                      ? "border-accent/35 bg-accent-soft/60 text-accent"
                      : "border-warning/40 bg-warning-soft/60 text-warning"
                }`}
              >
                <span>{deliverabilityReport.score}/100</span>
                <span>·</span>
                <span>
                  {deliverabilityReport.grade === "excellent"
                    ? t("autoBewerb.deliverabilityGradeExcellent")
                    : deliverabilityReport.grade === "good"
                      ? t("autoBewerb.deliverabilityGradeGood")
                      : t("autoBewerb.deliverabilityGradeNeedsAttention")}
                </span>
              </span>
            </div>

            {/* Unified always-on Inbox-Safe cadence (no confusing multi-mode toggles) */}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-success/30 bg-success-soft/35 px-3 py-2 text-[11px]">
              <span className="flex items-center gap-1.5 font-bold text-success">
                <CheckCircle2 size={13} className="shrink-0" />
                {t("autoBewerb.deliverabilityPacingSafeDrip")}
              </span>
              {estimatedBatchMin > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-surface px-2 py-0.5 text-[10px] font-bold text-ink-soft">
                  <Clock size={11} className="text-accent" />
                  ~{estimatedBatchMin} min
                </span>
              )}
            </div>

            {/* Live checklist */}
            <ul className="mt-3 space-y-1.5 text-[11px]">
              {deliverabilityReport.checks.map((chk) => {
                const label = (() => {
                  switch (chk.id) {
                    case "pacing":
                      return chk.tone === "good"
                        ? t("autoBewerb.deliverabilityCheckPacingGood")
                        : t("autoBewerb.deliverabilityCheckPacingWarn");
                    case "variation":
                      return t("autoBewerb.deliverabilityCheckVariation");
                    case "attachments":
                      return chk.tone === "good"
                        ? t("autoBewerb.deliverabilityCheckAttachmentsGood", {
                            mb: String(chk.meta?.mb ?? 0),
                          })
                        : t("autoBewerb.deliverabilityCheckAttachmentsWarn", {
                            mb: String(chk.meta?.mb ?? 0),
                          });
                    case "subject":
                      return chk.tone === "good"
                        ? t("autoBewerb.deliverabilityCheckSubjectGood")
                        : t("autoBewerb.deliverabilityCheckSubjectWarn");
                    case "links":
                      return chk.tone === "good"
                        ? t("autoBewerb.deliverabilityCheckLinksGood")
                        : t("autoBewerb.deliverabilityCheckLinksWarn", {
                            count: String(chk.meta?.count ?? 0),
                          });
                    case "daily_volume":
                      return chk.tone === "good"
                        ? t("autoBewerb.deliverabilityCheckVolumeGood", {
                            total: String(chk.meta?.total ?? 0),
                          })
                        : t("autoBewerb.deliverabilityCheckVolumeWarn", {
                            total: String(chk.meta?.total ?? 0),
                          });
                    case "domains":
                      return Number(chk.meta?.shared ?? 0) > 0
                        ? t("autoBewerb.deliverabilityCheckDomainsGood", {
                            shared: String(chk.meta?.shared ?? 0),
                          })
                        : t("autoBewerb.deliverabilityCheckDomainsNone");
                    case "mx": {
                      const risky = Number(chk.meta?.risky ?? 0);
                      const checked = Number(chk.meta?.checked ?? 0);
                      const total = Number(chk.meta?.total ?? 0);
                      if (risky > 0) {
                        return t("autoBewerb.deliverabilityMxRisky", { risky: String(risky) });
                      }
                      if (checked > 0) {
                        return t("autoBewerb.deliverabilityMxOk", {
                          checked: String(checked),
                          total: String(total),
                        });
                      }
                      return t("autoBewerb.deliverabilityMxPending");
                    }
                  }
                })();
                return (
                  <li key={chk.id} className="flex items-start gap-1.5 leading-4">
                    {chk.tone === "good" ? (
                      <CheckCircle2 size={13} className="mt-0.5 shrink-0 text-success" />
                    ) : chk.tone === "bad" ? (
                      <XCircle size={13} className="mt-0.5 shrink-0 text-danger" />
                    ) : (
                      <AlertTriangle size={13} className="mt-0.5 shrink-0 text-warning" />
                    )}
                    <span
                      className={
                        chk.tone === "bad"
                          ? "font-semibold text-danger"
                          : chk.tone === "warn"
                            ? "text-ink-soft"
                            : "text-muted"
                      }
                    >
                      {label}
                    </span>
                  </li>
                );
              })}
            </ul>

            {/* 1-click Pre-Send MX Check + Deselect Risky actions */}
            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line/70 pt-2.5">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void runMxCheck()}
                disabled={mxChecking || shieldViews.length === 0}
              >
                {mxChecking ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <ShieldCheck size={13} />
                )}
                {mxChecking
                  ? t("autoBewerb.deliverabilityMxChecking")
                  : t("autoBewerb.deliverabilityMxButton")}
              </Button>
              {deliverabilityReport.riskyRecipientIds.length > 0 && (
                <button
                  type="button"
                  onClick={deselectRiskyRecipients}
                  className="inline-flex items-center gap-1 rounded-xl border border-danger/35 bg-danger-soft/55 px-2.5 py-1.5 text-[11px] font-bold text-danger transition-colors hover:bg-danger-soft"
                >
                  <Ban size={12} />
                  {t("autoBewerb.deliverabilityMxDeselectRisky", {
                    count: String(deliverabilityReport.riskyRecipientIds.length),
                  })}
                </button>
              )}
            </div>
          </div>

          {/* Upgraded Live Sending Statistics (updates every 2s automatically) */}
          <div className="mt-5 rounded-2xl border border-line bg-surface-2/25 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold uppercase tracking-wide text-ink">
                {t("autoBewerb.statsTitle")}
              </p>
              <span className="inline-flex items-center gap-1 rounded-full bg-success-soft/60 px-2 py-0.5 text-[10px] font-bold text-success">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-success" aria-hidden="true" />
                {t("autoBewerb.liveSyncBadge")}
              </span>
            </div>

            {ws.companies.length === 0 && (ws.sendHistory?.length ?? 0) > 0 && (
              <p className="mt-1 text-[11px] leading-4 text-muted">{t("autoBewerb.sentAutoRemovedNote")}</p>
            )}

            {/* Live progress bar when emails are actively processing or sent today */}
            {activePipelineTotal > 0 && (
              <div className="mt-2.5">
                <div className="flex items-center justify-between text-[11px] text-muted">
                  <span>{t("autoBewerb.liveProgressLabel")}</span>
                  <span className="font-bold tabular-nums text-ink">{activeProgressPct}%</span>
                </div>
                <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
                  <div
                    className="h-full rounded-full bg-success transition-all duration-500"
                    style={{ width: `${activeProgressPct}%` }}
                  />
                </div>
              </div>
            )}

            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
              <StatTile
                label={t("autoBewerb.statsReserved")}
                value={`${cap.reserved} / ${cap.capacity}`}
                hint={t("autoBewerb.capacityAvailable", { count: Math.max(0, cap.available) })}
              />
              <StatTile
                label={t("autoBewerb.statsSentToday")}
                value={ws.sendStats.sentToday}
                tone={ws.sendStats.sentToday > 0 ? "success" : "neutral"}
              />
              <StatTile
                label={t("autoBewerb.statsProcessing")}
                value={ws.sendStats.processing}
                tone={ws.sendStats.processing > 0 ? "running" : "neutral"}
              />
              <StatTile
                label={t("autoBewerb.statsScheduled")}
                value={ws.sendStats.scheduled}
                tone={ws.sendStats.scheduled > 0 ? "warning" : "neutral"}
              />
              <StatTile
                label={t("autoBewerb.statsFailed")}
                value={ws.sendStats.failed}
                tone={ws.sendStats.failed > 0 ? "danger" : "neutral"}
              />
              <StatTile label={t("autoBewerb.statsTotalToday")} value={ws.sendStats.totalToday} />
            </div>
          </div>

          {/* Results of the last accepted batch */}
          {(results || batchErrors) && (
            <div className="mt-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold uppercase tracking-wide text-faint">
                  {t("autoBewerb.resultsTitle")}
                </p>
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
                      <li
                        key={e.companyId}
                        className="rounded-2xl border border-danger/25 bg-danger-soft/50 px-3.5 py-2.5 text-xs text-danger"
                      >
                        <span className="font-bold">{label}:</span>{" "}
                        <span>{e.code === "cv_overflow" ? e.message : itemErrorText(e.code)}</span>
                      </li>
                    );
                  })}
                </ul>
              )}
              {results && results.length > 0 && (
                <ul className="mt-2 max-h-48 space-y-1.5 overflow-y-auto">
                  {results.map((r) => {
                    const v = ws.companies.find((c) => c.company.id === r.companyId);
                    const label = v ? companyLabel(v.company).name : r.companyId;
                    const tone = r.ok ? "success" : "error";
                    const text = resultText(r);
                    return (
                      <li
                        key={r.companyId}
                        className={`rounded-xl border px-3 py-2 text-xs ${
                          tone === "success"
                            ? "border-success/25 bg-success-soft/40 text-success"
                            : "border-danger/25 bg-danger-soft/40 text-danger"
                        }`}
                      >
                        <span className="font-bold">{label}:</span> <span>{text}</span>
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

          {/* Compact read-only Sending Settings + Smart Sending policy */}
          <div className="mt-5">
            <p className="text-xs font-bold uppercase tracking-wide text-faint">
              {t("autoBewerb.settingsTitle")}
            </p>
            <dl className="mt-2 divide-y divide-line rounded-2xl border border-line bg-surface-2/30 px-3.5 text-xs">
              <div className="flex items-center justify-between gap-3 py-2">
                <dt className="shrink-0 text-muted">{t("autoBewerb.settingsInterval")}</dt>
                <dd className="text-end font-bold text-ink">
                  {t("autoBewerb.settingsIntervalValue", {
                    n: `${SAFE_PACING_MIN_SECONDS}–${SAFE_PACING_MAX_SECONDS}`,
                    range: `${SAFE_PACING_MIN_SECONDS}–${SAFE_PACING_MAX_SECONDS}`,
                  })}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 py-2">
                <dt className="shrink-0 text-muted">{t("autoBewerb.settingsWindow")}</dt>
                <dd className="text-end font-bold text-ink">{windowLabel()}</dd>
              </div>
              <div className="flex items-center justify-between gap-3 py-2">
                <dt className="shrink-0 text-muted">{t("autoBewerb.settingsDedup")}</dt>
                <dd className="text-end font-bold text-ink">{t("autoBewerb.settingsDedupValue")}</dd>
              </div>
            </dl>
          </div>

          <div className="mt-4 rounded-2xl border border-line bg-surface-2/25 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold uppercase tracking-wide text-faint">
                {t("autoBewerb.smartSendingTitle")}
              </p>
              <span className="rounded-full border border-success/40 bg-success-soft/50 px-2.5 py-0.5 font-mono text-[10px] font-bold tracking-wider text-success">
                {t("autoBewerb.smartSendingAlwaysOn")}
              </span>
            </div>
            <div className="mt-1.5 flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-success" aria-hidden="true" />
              <span className="text-xs font-bold text-success">{t("autoBewerb.smartSendingEnabled")}</span>
            </div>
            <p className="mt-1 text-[11px] leading-4 text-muted">{t("autoBewerb.smartSendingDesc")}</p>
            <div className="mt-2 grid grid-cols-3 gap-1.5">
              {(
                [
                  [
                    t("autoBewerb.smartSendingMinInterval"),
                    t("autoBewerb.smartSendingSeconds", {
                      n: `${SAFE_PACING_MIN_SECONDS}–${SAFE_PACING_MAX_SECONDS}`,
                    }),
                  ],
                  [
                    t("autoBewerb.smartSendingRecommended"),
                    t("autoBewerb.smartSendingSeconds", {
                      n: `${SAFE_PACING_MIN_SECONDS}–${SAFE_PACING_MAX_SECONDS}`,
                    }),
                  ],
                  [
                    t("autoBewerb.smartSendingAllowedMin"),
                    t("autoBewerb.smartSendingSeconds", { n: String(SAFE_PACING_MIN_SECONDS) }),
                  ],
                ] as Array<[string, string]>
              ).map(([label, value]) => (
                <div key={label} className="rounded-xl border border-line bg-surface-2/50 px-2.5 py-2">
                  <p className="truncate text-[9px] font-bold uppercase tracking-[0.1em] text-faint">{label}</p>
                  <p className="mt-0.5 text-xs font-bold text-ink">{value}</p>
                </div>
              ))}
            </div>
            <p className="mt-2 text-[11px] leading-4 text-faint">{t("autoBewerb.smartSendingFootnote")}</p>
            <p className="mt-0.5 text-[11px] leading-4 text-faint">{t("autoBewerb.smartSendingInterBatch")}</p>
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
        <div className="flex flex-wrap items-center justify-between gap-2 p-5 sm:p-6">
          <button
            type="button"
            aria-expanded={historyOpen}
            aria-controls="send-history-panel"
            onClick={() => setHistoryOpen((open) => !open)}
            className="-m-2 flex min-w-0 flex-1 flex-wrap items-center justify-between gap-3 rounded-2xl p-2 text-start transition-colors hover:bg-surface-2/40"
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

          {history.length > 0 && (
            <button
              type="button"
              data-testid="step7-export-history-csv"
              onClick={exportHistoryCsv}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-3.5 text-xs font-bold text-ink transition-colors hover:border-accent/50 hover:bg-accent-soft/40 hover:text-accent"
            >
              <Download size={13} aria-hidden="true" />
              <span>{t("autoBewerb.historyExportCsv")}</span>
            </button>
          )}
        </div>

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
