"use client";

import { useEffect, useMemo, useState } from "react";
import { Building2, CalendarClock, CheckCheck, CheckSquare, ChevronRight, Pencil, RefreshCw, Search, Sparkles, Square, Trash2, X, Zap } from "lucide-react";
import { Button, Input, Modal, Textarea } from "@/components/ui";
import { EmptyState } from "@/components/ui/feedback";
import { useI18n } from "@/lib/i18n";
import {
  addCompanyAction,
  deleteCompaniesBatchAction,
  deleteCompanyAction,
  updateCompanyAction,
} from "@/app/auto-bewerb/actions";
import { buildQuickAddPayload, normalizeAdTextForCache } from "@/lib/auto-bewerb/ad-preprocess";
import {
  AUTO_BEWERB_COMPANY_LIMIT,
  isValidEmail,
  normalizeCompanyKey,
  type AdAnalysis,
  type AdExtract,
  type AutoBewerbCompanyRow,
  type AutoBewerbCompanyView,
} from "@/lib/auto-bewerb/schema";
import { Note, SectionCard, companyLabel, statusPill, useAutoBewerb } from "./shared";

/** True when a company row is locked by workflow status (scheduled/sending/sent)
 *  and therefore cannot be edited or deleted in Step 2. */
function isCompanyLocked(c: AutoBewerbCompanyRow): boolean {
  return c.status === "sent" || c.status === "sending" || c.status === "scheduled";
}

/** Case-insensitive search across the user-visible company fields (name, job
 *  title, occupation, location, email, contact person). */
function matchesCompanyQuery(c: AutoBewerbCompanyRow, normalizedQuery: string): boolean {
  if (!normalizedQuery) return true;
  const { name, job } = companyLabel(c);
  const ex = c.ad_extracted;
  const haystack = [
    name,
    job,
    c.company,
    ex?.company,
    ex?.jobTitle,
    ex?.occupation,
    ex?.location,
    ex?.applicationEmail,
    ex?.contactPerson,
  ]
    .filter((v): v is string => typeof v === "string" && v.length > 0)
    .join(" ")
    .toLowerCase();
  return haystack.includes(normalizedQuery);
}

interface PendingAnalysis {
  extract: AdExtract;
  analysis: AdAnalysis;
  profileHash: string | null;
  reused: boolean;
  /** Normalized source text fingerprint — prevents accidental double AI calls
   *  for the exact same already-analyzed ad text. */
  sourceKey: string;
}

/** localStorage key for the in-progress vacancy draft (Step 2 only). */
const AD_DRAFT_KEY = "auto-bewerb:step2-ad-draft";

function analyzeErrorFor(code: string | undefined, serverError: string | undefined, t: (k: string) => string): string {
  switch (code) {
    case "provider_timeout":
      return t("autoBewerb.analyzeErrTimeout");
    case "provider_unavailable":
    case "provider_network":
      return t("autoBewerb.analyzeErrUnavailable");
    case "provider_rate_limited":
      return t("autoBewerb.analyzeErrRateLimited");
    case "provider_quota":
      return t("autoBewerb.analyzeErrProviderQuota");
    case "provider_auth":
    case "provider_not_configured":
      return t("autoBewerb.analyzeErrConfiguration");
    case "provider_invalid_response":
    case "provider_request_rejected":
      return t("autoBewerb.analyzeErrResponse");
    case "invalid_ai_output":
      return t("autoBewerb.analyzeErrOutput");
    default:
      return serverError ?? t("autoBewerb.analyzeError");
  }
}

// mergeAutoAnalysis (source-documented fields always win over the model's
// extraction) lives in the pure lib module — the job-search page reuses it for
// the background auto-analysis after "Add to application" (no navigation).
import { mergeAutoAnalysis } from "@/lib/auto-bewerb/schema";
export { mergeAutoAnalysis };

function toInitialCompanyView(row: AutoBewerbCompanyRow): AutoBewerbCompanyView {
  return {
    company: row,
    cv: null,
    cvVersion: null,
    cvPdfName: null,
    letter: null,
    letterVersion: null,
    letterPdfName: null,
    latestAttempt: null,
    letterTemplate: null,
    suggestedTemplate: null,
  };
}

export function Step2Companies() {
  const { ws, refresh, notify, companyId, selectCompany, goToStep, patchWs } = useAutoBewerb();
  const { t } = useI18n();
  const [inputMode, setInputMode] = useState<"ai" | "quick">("ai");
  // Draft persistence: a failed analysis (provider outage, timeout, …) must
  // never cost the user the vacancy text — the draft survives the in-session
  // error AND a page refresh, so a retry re-uses the stored text instead of
  // forcing a re-paste. Cleared only when the company is actually saved.
  const [adText, setAdText] = useState(() => {
    if (typeof window === "undefined") return "";
    try {
      return window.localStorage.getItem(AD_DRAFT_KEY) ?? "";
    } catch {
      return "";
    }
  });
  const [analyzing, setAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingAnalysis | null>(null);
  const [editingPreview, setEditingPreview] = useState(false);
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  // Quick-Add (zero-AI direct entry when user already has company + email + role)
  const [quickCompany, setQuickCompany] = useState("");
  const [quickJob, setQuickJob] = useState("");
  const [quickEmail, setQuickEmail] = useState("");
  const [quickLocation, setQuickLocation] = useState("");
  const [quickContact, setQuickContact] = useState("");
  const [quickStart, setQuickStart] = useState("");

  const [editing, setEditing] = useState<AutoBewerbCompanyRow | null>(null);
  const [deleting, setDeleting] = useState<AutoBewerbCompanyRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedForDelete, setSelectedForDelete] = useState<Set<string>>(() => new Set());
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);

  const capacity = ws.capacity?.capacity ?? AUTO_BEWERB_COMPANY_LIMIT;
  const capacityUnknown = ws.capacity === null;
  const listCount = ws.companies.length;
  const reserved = ws.capacity ? Math.max(ws.capacity.reserved, listCount) : listCount;
  if (ws.capacity && ws.capacity.reserved < listCount) {
    console.warn(
      `[auto-bewerb][capacity] UI cross-check: server counter ${ws.capacity.reserved} < active list ${listCount} — showing the list length (stale/degraded counter in the workspace response)`,
    );
  }
  const atLimit = !capacityUnknown && reserved >= capacity;

  // Debounced draft persistence (the vacancy text is expensive to re-type;
  // a transient provider failure — or a refresh — must not destroy it).
  useEffect(() => {
    const id = window.setTimeout(() => {
      try {
        if (adText.trim()) window.localStorage.setItem(AD_DRAFT_KEY, adText);
        else window.localStorage.removeItem(AD_DRAFT_KEY);
      } catch {
        /* storage unavailable (private mode) — the in-memory draft still works */
      }
    }, 300);
    return () => window.clearTimeout(id);
  }, [adText]);

  const [autoAnalyzeId, setAutoAnalyzeId] = useState<string | null>(() =>
    typeof window === "undefined"
      ? null
      : new URLSearchParams(window.location.search).get("auto_analyze"),
  );
  const [autoAnalyzing, setAutoAnalyzing] = useState(false);
  useEffect(() => {
    if (autoAnalyzeId && typeof window !== "undefined") {
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, [autoAnalyzeId]);
  useEffect(() => {
    if (!autoAnalyzeId || autoAnalyzing) return;
    const row = ws.companies.find((c) => c.company.id === autoAnalyzeId)?.company;
    if (!row || row.ad_analysis || !row.ad_raw?.trim()) {
      return;
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setAutoAnalyzing(true);
    setAnalyzeError(null);
    void (async () => {
      try {
        const res = await fetch("/api/auto-bewerb/analyze-ad", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ adText: row.ad_raw, companyId: row.id }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          error?: string;
          code?: string;
          extract?: AdExtract;
          analysis?: AdAnalysis;
        };
        if (!res.ok || !data.extract || !data.analysis) {
          setAnalyzeError(analyzeErrorFor(data.code, data.error, t));
          return;
        }
        const saved = await updateCompanyAction(row.id, {
          extract: mergeAutoAnalysis(row.ad_extracted, data.extract),
          analysis: data.analysis,
        });
        if (saved.ok) {
          if (patchWs && saved.value) {
            patchWs((prev) => ({
              ...prev,
              companies: prev.companies.map((c) =>
                c.company.id === row.id ? { ...c, company: saved.value } : c,
              ),
            }));
          } else {
            await refresh();
          }
          notify("success", t("autoBewerb.saved"));
        } else {
          setAnalyzeError(t("autoBewerb.saveError"));
        }
      } catch {
        setAnalyzeError(t("autoBewerb.analyzeError"));
      } finally {
        setAutoAnalyzing(false);
        setAutoAnalyzeId(null);
      }
    })();
  }, [autoAnalyzeId, autoAnalyzing, ws.companies, refresh, patchWs, notify, t]);

  const currentSourceKey = useMemo(() => normalizeAdTextForCache(adText), [adText]);
  const alreadyAnalyzedCurrent = Boolean(pending && pending.sourceKey === currentSourceKey);

  const analyze = async () => {
    setAnalyzing(true);
    setAnalyzeError(null);
    setPending(null);
    setEditingPreview(false);
    try {
      const res = await fetch("/api/auto-bewerb/analyze-ad", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ adText }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        code?: string;
        retryable?: boolean;
        extract?: AdExtract;
        analysis?: AdAnalysis;
        reused?: boolean;
        profileHash?: string | null;
      };
      if (!res.ok || !data.extract || !data.analysis) {
        setAnalyzeError(analyzeErrorFor(data.code, data.error, t));
      } else {
        setPending({
          extract: data.extract,
          analysis: data.analysis,
          profileHash: data.profileHash ?? null,
          reused: Boolean(data.reused),
          sourceKey: normalizeAdTextForCache(adText),
        });
      }
    } catch {
      setAnalyzeError(t("autoBewerb.analyzeError"));
    } finally {
      setAnalyzing(false);
    }
  };

  const updatePendingField = <K extends keyof AdExtract>(field: K, value: AdExtract[K]) => {
    setPending((prev) => (prev ? { ...prev, extract: { ...prev.extract, [field]: value } } : prev));
    setAddError(null);
  };

  const pendingKey = pending ? normalizeCompanyKey(pending.extract.company ?? "") : "";
  const duplicateOf = pending
    ? pendingKey
      ? ws.companies.find((c) => normalizeCompanyKey(c.company.company_key) === pendingKey)
      : ws.companies.find((c) => c.company.ad_raw === adText.trim().slice(0, 30_000))
    : undefined;

  const quickCompanyKey = normalizeCompanyKey(quickCompany);
  const quickDuplicateOf = quickCompanyKey
    ? ws.companies.find((c) => normalizeCompanyKey(c.company.company_key) === quickCompanyKey)
    : undefined;
  const quickEmailInvalid = quickEmail.trim().length > 0 && !isValidEmail(quickEmail.trim());
  const quickCanSubmit =
    quickCompany.trim().length >= 2 &&
    quickJob.trim().length >= 2 &&
    isValidEmail(quickEmail.trim()) &&
    !quickDuplicateOf;

  const applySavedCompanyLocally = async (savedRow?: AutoBewerbCompanyRow) => {
    if (patchWs && savedRow) {
      patchWs((prev) => {
        if (prev.companies.some((c) => c.company.id === savedRow.id)) return prev;
        const nextCompanies = [...prev.companies, toInitialCompanyView(savedRow)].sort(
          (a, b) => (a.company.slot_no ?? 0) - (b.company.slot_no ?? 0),
        );
        return {
          ...prev,
          companies: nextCompanies,
          capacity: prev.capacity
            ? {
                ...prev.capacity,
                reserved: Math.min(prev.capacity.capacity, Math.max(prev.capacity.reserved + 1, nextCompanies.length)),
                available: Math.max(0, prev.capacity.capacity - Math.max(prev.capacity.reserved + 1, nextCompanies.length)),
              }
            : prev.capacity,
        };
      });
      return;
    }
    await refresh();
  };

  const handleAddError = async (code?: string) => {
    setAddError(
      code === "workflow_full"
        ? t("autoBewerb.companyLimitNote")
        : code === "company_duplicate"
          ? t("autoBewerb.companyDuplicateNote")
          : code === "slot_conflict"
            ? t("autoBewerb.slotConflictNote")
            : t("autoBewerb.saveError"),
    );
    if (code === "workflow_full") await refresh();
  };

  const addCompany = async () => {
    if (!pending) return;
    setAdding(true);
    setAddError(null);
    const res = await addCompanyAction({
      adRaw: adText,
      company: pending.extract.company || null,
      extract: pending.extract,
      analysis: pending.analysis,
      profileHash: pending.profileHash,
    });
    setAdding(false);
    if (res.ok) {
      setAdText("");
      setPending(null);
      setEditingPreview(false);
      try {
        window.localStorage.removeItem(AD_DRAFT_KEY);
      } catch {
        /* ignore */
      }
      notify("success", t("autoBewerb.saved"));
      await applySavedCompanyLocally(res.value);
    } else {
      await handleAddError(res.code);
    }
  };

  const addQuickCompany = async () => {
    if (!quickCanSubmit) return;
    setAdding(true);
    setAddError(null);
    const { adRaw, extract } = buildQuickAddPayload({
      company: quickCompany,
      jobTitle: quickJob,
      applicationEmail: quickEmail,
      location: quickLocation,
      contactPerson: quickContact,
      startDate: quickStart,
    });
    const res = await addCompanyAction({
      adRaw,
      company: extract.company,
      extract,
      analysis: null,
      profileHash: ws.profile?.cvHash ?? null,
    });
    setAdding(false);
    if (res.ok) {
      setQuickCompany("");
      setQuickJob("");
      setQuickEmail("");
      setQuickLocation("");
      setQuickContact("");
      setQuickStart("");
      notify("success", t("autoBewerb.saved"));
      await applySavedCompanyLocally(res.value);
    } else {
      await handleAddError(res.code);
    }
  };

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredCompanies = useMemo(() => {
    if (!normalizedQuery) return ws.companies;
    return ws.companies.filter((c) => matchesCompanyQuery(c.company, normalizedQuery));
  }, [ws.companies, normalizedQuery]);

  const deletableIdSet = useMemo(
    () => new Set(ws.companies.filter((c) => !isCompanyLocked(c.company)).map((c) => c.company.id)),
    [ws.companies],
  );

  const effectiveSelectedIds = useMemo(() => {
    const next = new Set<string>();
    for (const id of selectedForDelete) {
      if (deletableIdSet.has(id)) next.add(id);
    }
    return next;
  }, [selectedForDelete, deletableIdSet]);

  const visibleDeletableIds = useMemo(
    () => filteredCompanies.filter((c) => !isCompanyLocked(c.company)).map((c) => c.company.id),
    [filteredCompanies],
  );

  const allVisibleSelected =
    visibleDeletableIds.length > 0 && visibleDeletableIds.every((id) => effectiveSelectedIds.has(id));

  const selectedCompanies = useMemo(
    () => ws.companies.filter((c) => effectiveSelectedIds.has(c.company.id)),
    [ws.companies, effectiveSelectedIds],
  );

  const toggleSelectOne = (id: string) => {
    setSelectedForDelete((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllVisible = () => {
    setSelectedForDelete((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const id of visibleDeletableIds) next.delete(id);
      } else {
        for (const id of visibleDeletableIds) next.add(id);
      }
      return next;
    });
  };

  const clearSelection = () => setSelectedForDelete(new Set());

  const doDelete = async () => {
    if (!deleting) return;
    const id = deleting.id;
    const wasSelected = id === companyId;
    setDeleting(null);
    setSelectedForDelete((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    patchWs?.((prev) => ({
      ...prev,
      companies: prev.companies.filter((c) => c.company.id !== id),
      capacity: prev.capacity
        ? {
            ...prev.capacity,
            reserved: Math.max(0, prev.capacity.reserved - 1),
            available: Math.min(prev.capacity.capacity, prev.capacity.available + 1),
          }
        : prev.capacity,
    }));
    setBusy(true);
    const res = await deleteCompanyAction(id);
    setBusy(false);
    if (res.ok) {
      if (wasSelected) selectCompany(null);
      notify("success", t("autoBewerb.saved"));
      if (!patchWs) void refresh(true);
    } else {
      void refresh(true);
      notify(
        "error",
        res.code === "scheduled_protected" ? t("autoBewerb.scheduledProtectedNote") : t("autoBewerb.saveError"),
      );
    }
  };

  const doBulkDelete = async () => {
    const ids = Array.from(effectiveSelectedIds);
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    const wasActiveSelected = companyId !== null && idSet.has(companyId);
    setConfirmBulkDelete(false);
    setSelectedForDelete(new Set());
    patchWs?.((prev) => ({
      ...prev,
      companies: prev.companies.filter((c) => !idSet.has(c.company.id)),
      capacity: prev.capacity
        ? {
            ...prev.capacity,
            reserved: Math.max(0, prev.capacity.reserved - ids.length),
            available: Math.min(prev.capacity.capacity, prev.capacity.available + ids.length),
          }
        : prev.capacity,
    }));
    setBusy(true);
    const res = await deleteCompaniesBatchAction(ids);
    setBusy(false);
    if (res.ok) {
      if (wasActiveSelected) selectCompany(null);
      const deletedCount = res.value.deletedIds.length;
      const skippedCount = res.value.protectedIds.length + res.value.sendingIds.length;
      if (skippedCount > 0) {
        notify("info", t("autoBewerb.bulkDeletePartialProtected", { deleted: deletedCount, skipped: skippedCount }));
        void refresh(true);
      } else {
        if (deletedCount > 0) {
          notify("success", t("autoBewerb.bulkDeleteSuccess", { count: deletedCount }));
        }
        if (!patchWs) void refresh(true);
      }
    } else {
      void refresh(true);
      notify("error", t("autoBewerb.saveError"));
    }
  };

  const pendingReqCount = pending
    ? (pending.extract.requiredQualifications?.length ?? 0) + (pending.extract.preferredQualifications?.length ?? 0)
    : 0;
  const pendingSkillCount = pending
    ? (pending.extract.technicalSkills?.length ?? 0) + (pending.extract.softSkills?.length ?? 0)
    : 0;
  const pendingLangCount = pending ? (pending.extract.languageRequirements?.length ?? 0) : 0;

  return (
    <div className="space-y-4">
      {/* Ad input */}
      <SectionCard
        title={t("autoBewerb.adInputTitle")}
        icon="file"
        aside={
          <div className="flex items-center gap-2 text-xs">
            <span className="rounded-full border border-line bg-surface-2 px-2.5 py-0.5 font-bold tabular-nums text-ink-soft">
              {capacityUnknown ? "—" : `${reserved} / ${capacity}`}
            </span>
            <span className="hidden font-medium text-faint sm:inline">
              {capacityUnknown
                ? t("autoBewerb.capacityUnavailable")
                : t("autoBewerb.capacityAvailable", { count: Math.max(0, capacity - reserved) })}
            </span>
          </div>
        }
      >
        <div className="space-y-3.5">
          {/* Compact 2-mode toggle: Full AI Ad Analysis vs Zero-AI Quick Add */}
          {!atLimit && (
            <div
              role="tablist"
              aria-label={t("autoBewerb.adInputTitle")}
              className="inline-flex w-full flex-wrap gap-1 rounded-xl border border-line bg-surface-2/60 p-1 sm:w-auto"
            >
              <button
                type="button"
                role="tab"
                aria-selected={inputMode === "ai"}
                onClick={() => {
                  setInputMode("ai");
                  setAddError(null);
                }}
                className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all sm:flex-initial ${
                  inputMode === "ai"
                    ? "bg-surface text-ink shadow-sm ring-1 ring-line"
                    : "text-muted hover:text-ink"
                }`}
              >
                <Sparkles size={13} className={inputMode === "ai" ? "text-accent" : ""} />
                {t("autoBewerb.adTabAi")}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={inputMode === "quick"}
                onClick={() => {
                  setInputMode("quick");
                  setAddError(null);
                }}
                className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all sm:flex-initial ${
                  inputMode === "quick"
                    ? "bg-surface text-ink shadow-sm ring-1 ring-line"
                    : "text-muted hover:text-ink"
                }`}
              >
                <Zap size={13} className={inputMode === "quick" ? "text-accent" : ""} />
                {t("autoBewerb.adTabQuick")}
              </button>
            </div>
          )}

          {atLimit ? (
            <Note kind="info">{t("autoBewerb.companyLimitNote")}</Note>
          ) : inputMode === "ai" ? (
            <div className="space-y-3">
              <Textarea
                label={t("autoBewerb.adInputLabel")}
                hint={t("autoBewerb.adInputHint")}
                rows={4}
                value={adText}
                disabled={atLimit}
                onChange={(e) => {
                  setAdText(e.target.value);
                  setAddError(null);
                  setAnalyzeError(null);
                }}
                placeholder={t("autoBewerb.adPlaceholder")}
              />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <Button
                    variant="secondary"
                    onClick={() => void analyze()}
                    disabled={analyzing || adText.trim().length < 40 || alreadyAnalyzedCurrent}
                  >
                    {analyzing ? <RefreshCw size={15} className="animate-spin" /> : <Sparkles size={15} />}
                    {analyzing ? t("autoBewerb.analyzingButton") : t("autoBewerb.analyzeButton")}
                  </Button>
                  <Button
                    variant="primary"
                    onClick={() => void addCompany()}
                    disabled={adding || !pending || Boolean(duplicateOf)}
                  >
                    {adding ? <RefreshCw size={15} className="animate-spin" /> : <Building2 size={15} />}
                    {adding ? t("autoBewerb.addingButton") : t("autoBewerb.addCompanyButton")}
                  </Button>
                </div>
                {adText.trim().length > 0 && adText.trim().length < 40 ? (
                  <span className="text-xs text-muted">{t("autoBewerb.adTooShort")}</span>
                ) : alreadyAnalyzedCurrent ? (
                  <span className="text-xs font-medium text-accent">{t("autoBewerb.adAlreadyAnalyzedHint")}</span>
                ) : null}
              </div>

              {analyzeError && <Note kind="error">{analyzeError}</Note>}
              {addError && <Note kind="error">{addError}</Note>}

              {pending && (
                <div className="space-y-3 rounded-2xl border border-accent/25 bg-accent-soft/25 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <p className="text-xs font-semibold text-accent">
                        {t("autoBewerb.analysisPreviewTitle")}
                        {pending.reused ? ` · ${t("autoBewerb.reusedNote")}` : ""}
                      </p>
                      <p className="text-[11px] text-muted">
                        {t("autoBewerb.extractedFieldsSummary", {
                          skills: pendingSkillCount,
                          reqs: pendingReqCount,
                          langs: pendingLangCount,
                        })}
                      </p>
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setEditingPreview((v) => !v)}
                    >
                      <Pencil size={13} />
                      {editingPreview ? t("autoBewerb.doneEditingPreview") : t("autoBewerb.editPreviewBeforeSave")}
                    </Button>
                  </div>

                  <div className="grid gap-x-4 gap-y-1.5 text-xs text-ink-soft sm:grid-cols-2">
                    <span>{t("autoBewerb.fCompany")}: <b>{pending.extract.company || t("autoBewerb.unavailable")}</b></span>
                    <span>{t("autoBewerb.fJobTitle")}: <b>{pending.extract.jobTitle || t("autoBewerb.unavailable")}</b></span>
                    <span>{t("autoBewerb.fOccupation")}: <b>{pending.extract.occupation || t("autoBewerb.unavailable")}</b></span>
                    <span>{t("autoBewerb.fContact")}: <b>{pending.extract.contactPerson || t("autoBewerb.unavailable")}</b></span>
                    <span>{t("autoBewerb.fEmail")}: <b>{pending.extract.applicationEmail || t("autoBewerb.unavailable")}</b></span>
                    <span>{t("autoBewerb.fDeadline")}: <b>{pending.extract.applicationDeadline || t("autoBewerb.unavailable")}</b></span>
                  </div>

                  {editingPreview && (
                    <div className="grid gap-3 border-t border-accent/20 pt-3 sm:grid-cols-2">
                      <Input
                        label={t("autoBewerb.fCompany")}
                        value={pending.extract.company}
                        onChange={(e) => updatePendingField("company", e.target.value)}
                      />
                      <Input
                        label={t("autoBewerb.fJobTitle")}
                        value={pending.extract.jobTitle}
                        onChange={(e) => updatePendingField("jobTitle", e.target.value)}
                      />
                      <Input
                        label={t("autoBewerb.fEmail")}
                        type="email"
                        value={pending.extract.applicationEmail}
                        onChange={(e) => updatePendingField("applicationEmail", e.target.value)}
                      />
                      <Input
                        label={t("autoBewerb.fContact")}
                        value={pending.extract.contactPerson}
                        onChange={(e) => updatePendingField("contactPerson", e.target.value)}
                      />
                      <Input
                        label={t("autoBewerb.fLocation")}
                        value={pending.extract.location}
                        onChange={(e) => updatePendingField("location", e.target.value)}
                      />
                      <Input
                        label={t("autoBewerb.fDeadline")}
                        value={pending.extract.applicationDeadline}
                        onChange={(e) => updatePendingField("applicationDeadline", e.target.value)}
                      />
                    </div>
                  )}

                  {duplicateOf && <Note kind="error">{t("autoBewerb.companyDuplicateNote")}</Note>}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-xs text-muted">{t("autoBewerb.quickAddHint")}</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <Input
                  label={t("autoBewerb.quickAddCompanyLabel")}
                  value={quickCompany}
                  onChange={(e) => {
                    setQuickCompany(e.target.value);
                    setAddError(null);
                  }}
                  placeholder="z. B. Mustermann GmbH"
                />
                <Input
                  label={t("autoBewerb.quickAddJobLabel")}
                  value={quickJob}
                  onChange={(e) => {
                    setQuickJob(e.target.value);
                    setAddError(null);
                  }}
                  placeholder="z. B. Ausbildung Pflegefachmann (m/w/d)"
                />
                <Input
                  label={t("autoBewerb.quickAddEmailLabel")}
                  type="email"
                  value={quickEmail}
                  onChange={(e) => {
                    setQuickEmail(e.target.value);
                    setAddError(null);
                  }}
                  placeholder="bewerbung@firma.de"
                />
                <Input
                  label={t("autoBewerb.quickAddLocationLabel")}
                  value={quickLocation}
                  onChange={(e) => setQuickLocation(e.target.value)}
                  placeholder="z. B. Berlin"
                />
                <Input
                  label={t("autoBewerb.quickAddContactLabel")}
                  value={quickContact}
                  onChange={(e) => setQuickContact(e.target.value)}
                  placeholder="z. B. Frau Müller"
                />
                <Input
                  label={t("autoBewerb.quickAddStartLabel")}
                  value={quickStart}
                  onChange={(e) => setQuickStart(e.target.value)}
                  placeholder="z. B. 01.08.2027"
                />
              </div>
              {quickEmailInvalid && <Note kind="error">{t("autoBewerb.quickAddInvalidEmail")}</Note>}
              {quickDuplicateOf && <Note kind="error">{t("autoBewerb.companyDuplicateNote")}</Note>}
              {addError && <Note kind="error">{addError}</Note>}
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Button
                  variant="primary"
                  onClick={() => void addQuickCompany()}
                  disabled={adding || !quickCanSubmit}
                >
                  {adding ? <RefreshCw size={15} className="animate-spin" /> : <Building2 size={15} />}
                  {adding ? t("autoBewerb.addingButton") : t("autoBewerb.addCompanyButton")}
                </Button>
              </div>
            </div>
          )}
        </div>
      </SectionCard>

      {/* Preserved history note — sent companies auto-leave THIS list */}
      {(ws.sendHistory?.length ?? 0) > 0 && <Note kind="info">{t("autoBewerb.sentAutoRemovedNote")}</Note>}

      {/* Company cards */}
      {ws.companies.length === 0 ? (
        <EmptyState title={t("autoBewerb.noCompaniesTitle")} body={t("autoBewerb.noCompaniesBody")} illustration={<Building2 size={34} strokeWidth={1.6} />} />
      ) : (
        <div className="space-y-3">
          {/* Search + bulk-select / bulk-delete toolbar */}
          <div className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative min-w-0 flex-1">
              <Search
                size={15}
                className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-muted"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t("autoBewerb.searchCompaniesPlaceholder")}
                aria-label={t("autoBewerb.searchCompaniesPlaceholder")}
                className="w-full rounded-xl border border-line bg-surface-2/60 py-2 pe-9 ps-9 text-sm text-ink placeholder:text-faint transition-colors focus:border-accent focus:bg-surface focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label={t("autoBewerb.clearSearch")}
                  title={t("autoBewerb.clearSearch")}
                  className="absolute end-2 top-1/2 -translate-y-1/2 rounded-lg p-1 text-muted transition-colors hover:bg-surface-2 hover:text-ink"
                >
                  <X size={14} />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {normalizedQuery && (
                <span className="rounded-full bg-surface-2 px-2.5 py-1 text-xs font-semibold text-muted">
                  {t("autoBewerb.searchCompaniesCount", {
                    shown: filteredCompanies.length,
                    total: ws.companies.length,
                  })}
                </span>
              )}
              <Button
                variant="secondary"
                size="sm"
                onClick={toggleSelectAllVisible}
                disabled={busy || visibleDeletableIds.length === 0}
              >
                {allVisibleSelected ? <CheckSquare size={14} /> : <Square size={14} />}
                {allVisibleSelected ? t("autoBewerb.deselectAllCompanies") : t("autoBewerb.selectAllCompanies")}
              </Button>
              {effectiveSelectedIds.size > 0 && (
                <>
                  {!allVisibleSelected && (
                    <Button variant="ghost" size="sm" onClick={clearSelection} disabled={busy}>
                      {t("autoBewerb.deselectAllCompanies")}
                    </Button>
                  )}
                  <Button
                    variant="secondary"
                    size="sm"
                    className="border-danger/40 bg-danger-soft/40 text-danger hover:bg-danger-soft"
                    onClick={() => setConfirmBulkDelete(true)}
                    disabled={busy}
                  >
                    <Trash2 size={14} />
                    {t("autoBewerb.bulkDeleteButton", { count: effectiveSelectedIds.size })}
                  </Button>
                </>
              )}
            </div>
          </div>

          {filteredCompanies.length === 0 ? (
            <div className="flex flex-col items-center gap-3 rounded-3xl border border-line bg-surface p-8 text-center">
              <Search size={28} className="text-faint" />
              <div className="space-y-1">
                <p className="text-sm font-bold text-ink">{t("autoBewerb.searchNoMatchesTitle")}</p>
                <p className="text-xs text-muted">{t("autoBewerb.searchNoMatchesBody")}</p>
              </div>
              <Button variant="secondary" size="sm" onClick={() => setSearchQuery("")}>
                {t("autoBewerb.clearSearch")}
              </Button>
            </div>
          ) : (
            <div className="flex flex-col gap-2.5">
              {filteredCompanies.map((c) => (
                <CompanyCard
                  key={c.company.id}
                  view={c}
                  selected={companyId === c.company.id}
                  checked={effectiveSelectedIds.has(c.company.id)}
                  analyzing={autoAnalyzing && autoAnalyzeId === c.company.id}
                  onToggleCheck={() => toggleSelectOne(c.company.id)}
                  onSelect={() => selectCompany(c.company.id)}
                  onEdit={() => setEditing(c.company)}
                  onDelete={() => setDeleting(c.company)}
                  onGoToReview={() => goToStep(7)}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* Edit modal */}
      <EditCompanyModal
        row={editing}
        onClose={() => setEditing(null)}
        onSaved={async () => {
          setEditing(null);
          await refresh();
        }}
      />

      {/* Delete modal (single) */}
      <Modal open={Boolean(deleting)} onClose={() => !busy && setDeleting(null)} title={t("autoBewerb.deleteTitle")}>
        <p className="text-sm leading-6 text-muted">
          {t("autoBewerb.deleteBody")}
          {deleting ? ` ${companyLabel(deleting).name}` : ""}
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setDeleting(null)} disabled={busy}>
            {t("common.cancel")}
          </Button>
          <Button variant="secondary" className="border-danger/40 text-danger hover:bg-danger-soft" onClick={() => void doDelete()} disabled={busy}>
            {t("autoBewerb.deleteButton")}
          </Button>
        </div>
      </Modal>

      {/* Bulk delete modal */}
      <Modal
        open={confirmBulkDelete && effectiveSelectedIds.size > 0}
        onClose={() => !busy && setConfirmBulkDelete(false)}
        title={t("autoBewerb.bulkDeleteTitle")}
      >
        <p className="text-sm leading-6 text-muted">
          {t("autoBewerb.bulkDeleteBody", { count: effectiveSelectedIds.size })}
        </p>
        {selectedCompanies.length > 0 && (
          <ul className="mt-3 max-h-40 space-y-1 overflow-y-auto rounded-2xl bg-surface-2/60 p-3 text-xs text-ink-soft">
            {selectedCompanies.slice(0, 5).map((item) => (
              <li key={item.company.id} className="truncate font-medium">
                • {companyLabel(item.company).name}
              </li>
            ))}
            {selectedCompanies.length > 5 && (
              <li className="font-semibold text-muted">
                … {t("autoBewerb.bulkDeleteMore", { count: selectedCompanies.length - 5 })}
              </li>
            )}
          </ul>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setConfirmBulkDelete(false)} disabled={busy}>
            {t("common.cancel")}
          </Button>
          <Button
            variant="secondary"
            className="border-danger/40 text-danger hover:bg-danger-soft"
            onClick={() => void doBulkDelete()}
            disabled={busy}
          >
            {t("autoBewerb.bulkDeleteButton", { count: effectiveSelectedIds.size })}
          </Button>
        </div>
      </Modal>
    </div>
  );
}

// ---------------------------------------------------------------------------

/**
 * Compact company card — COLLAPSED by default (the essential row: checkbox,
 * expand arrow, name, job title, status, edit, delete). The full stored analysis
 * is revealed inside the same card via `expanded` — a per-card local state,
 * so expanding one company never touches another card.
 *
 * Status chip: a server-confirmed company (ad_confirmed_at — stamped inside
 * the successful insert, re-stamped on content edits) shows the green
 * "Confirmed" indicator; legacy rows saved before auto-confirmation show
 * their workflow status instead.
 */
function CompanyCard({
  view,
  selected,
  checked,
  analyzing,
  onToggleCheck,
  onSelect,
  onEdit,
  onDelete,
  onGoToReview,
}: {
  view: { company: AutoBewerbCompanyRow };
  selected: boolean;
  checked: boolean;
  /** True while the transferred offer's AI analysis is running. */
  analyzing?: boolean;
  onToggleCheck: () => void;
  onSelect: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onGoToReview: () => void;
}) {
  const { t } = useI18n();
  const c = view.company;
  const ex = c.ad_extracted;
  const an = c.ad_analysis;
  const { name, job } = companyLabel(c);
  // Scheduled = PENDING application: the server protects it (delete is
  // refused with scheduled_protected); the UI shows the scheduled indicator
  // and disables the manual actions so the user cannot fight the server.
  const scheduled = c.status === "scheduled";
  const locked = isCompanyLocked(c);
  const [expanded, setExpanded] = useState(false);

  return (
    <div
      style={{ contentVisibility: "auto", containIntrinsicSize: "auto 76px" }}
      className={`rounded-2xl border transition-colors ${
        checked
          ? "border-danger/50 bg-danger-soft/20"
          : selected
            ? "border-accent bg-accent-soft/20"
            : "border-line bg-surface"
      }`}
    >
      {/* Collapsed header — the only thing visible by default */}
      <div className="flex items-center gap-2 px-3 py-2.5 sm:px-4 sm:py-3">
        <label
          className={`flex shrink-0 items-center justify-center rounded-lg p-1.5 ${
            locked ? "cursor-not-allowed opacity-40" : "cursor-pointer hover:bg-surface-2"
          }`}
          title={scheduled ? t("autoBewerb.scheduledProtectedNote") : t("autoBewerb.selectCompanyCheckbox")}
        >
          <input
            type="checkbox"
            checked={checked}
            disabled={locked}
            onChange={onToggleCheck}
            aria-label={`${t("autoBewerb.selectCompanyCheckbox")}: ${name}`}
            className="h-4 w-4 cursor-pointer rounded border-line-strong accent-danger disabled:cursor-not-allowed"
          />
        </label>
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          title={expanded ? t("autoBewerb.detailsHide") : t("autoBewerb.detailsToggle")}
          className="shrink-0 rounded-lg p-1.5 text-muted transition-colors hover:bg-surface-2 hover:text-ink"
        >
          <ChevronRight size={16} className={`transition-transform duration-150 ${expanded ? "rotate-90" : ""}`} />
        </button>
        <div className="min-w-0 flex-1">
          <button type="button" onClick={onSelect} className="block max-w-full truncate text-start text-sm font-bold text-ink hover:text-accent">
            {name}
          </button>
          {job && <p className="truncate text-xs text-muted">{job}</p>}
        </div>
        {scheduled ? (
          <span
            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-accent-soft px-2.5 py-0.5 text-[11px] font-semibold text-accent"
            title={t("autoBewerb.scheduledProtectedNote")}
          >
            <CalendarClock size={12} /> {t("autoBewerb.statusScheduled")}
          </span>
        ) : c.ad_confirmed_at ? (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-success-soft px-2.5 py-0.5 text-[11px] font-semibold text-success">
            <CheckCheck size={12} /> {t("autoBewerb.confirmedLabel")}
          </span>
        ) : (
          <span className="shrink-0">{statusPill(c.status, t)}</span>
        )}
        {analyzing && (
          <span
            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-surface-2 px-2.5 py-0.5 text-[11px] font-semibold text-muted"
            title={t("autoBewerb.analyzingButton")}
          >
            <RefreshCw size={12} className="animate-spin" /> {t("autoBewerb.analyzingButton")}
          </span>
        )}
        <div className="flex shrink-0 items-center gap-1">
          <Button variant="ghost" size="sm" onClick={onEdit} disabled={locked} title={t("autoBewerb.editCompany")}>
            <Pencil size={14} />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={onDelete}
            disabled={locked}
            title={scheduled ? t("autoBewerb.scheduledProtectedNote") : t("autoBewerb.deleteCompany")}
          >
            <Trash2 size={14} />
          </Button>
        </div>
      </div>

      {/* Expanded details — stored analysis only, never invented values */}
      {expanded && (
        <div className="space-y-3.5 border-t border-line p-4 sm:px-5">
          {ex ? (
            <div className="grid gap-x-6 gap-y-1.5 text-xs text-ink-soft sm:grid-cols-2">
              <DetailField label={t("autoBewerb.fCompany")} value={ex.company} />
              <DetailField label={t("autoBewerb.fJobTitle")} value={ex.jobTitle || ex.occupation} />
              <DetailField label={t("autoBewerb.fAddress")} value={ex.companyAddress} />
              <DetailField label={t("autoBewerb.fLocation")} value={ex.location} />
              <DetailField label={t("autoBewerb.fContact")} value={ex.contactPerson} />
              <DetailField label={t("autoBewerb.fEmail")} value={ex.applicationEmail || undefined} ok={ex.applicationEmail ? isValidEmail(ex.applicationEmail) : undefined} />
              <DetailField label={t("autoBewerb.fDeadline")} value={ex.applicationDeadline} />
              <DetailField label={t("autoBewerb.fStartDate")} value={ex.startDate} />
              <DetailField label={t("autoBewerb.fEducation")} value={ex.educationRequirement} />
              <DetailField label={t("autoBewerb.fMethod")} value={ex.applicationMethod} />
            </div>
          ) : (
            <Note kind="info">{t("autoBewerb.noExtract")}</Note>
          )}

          {ex && (
            <div className="space-y-2 text-xs text-ink-soft">
              <ChipList label={t("autoBewerb.fRequired")} items={ex.requiredQualifications} />
              <ChipList label={t("autoBewerb.fPreferred")} items={ex.preferredQualifications} />
              <ChipList label={t("autoBewerb.fTechnical")} items={ex.technicalSkills} />
              <ChipList label={t("autoBewerb.fSoft")} items={ex.softSkills} />
              <ChipList label={t("autoBewerb.fLanguages")} items={ex.languageRequirements} />
              <ChipList label={t("autoBewerb.fRequestedDocs")} items={ex.requestedDocuments} />
              <ChipList label={t("autoBewerb.fMissing")} items={ex.missingOrAmbiguous} warn />
            </div>
          )}

          {an && (
            <div className="space-y-2 rounded-xl bg-surface-2/40 p-3 text-xs">
              <p className="font-semibold text-ink">
                {t("autoBewerb.matchScore")}: <span className="text-accent">{an.matchScore}/100</span>
              </p>
              <ChipList label={t("autoBewerb.matchedLabel")} items={an.matched.map((m) => m.requirement)} />
              <ChipList label={t("autoBewerb.missingLabel")} items={an.missing.map((m) => m.requirement)} warn />
              {an.questions.length > 0 && (
                <div className="rounded-xl bg-warning-soft/60 p-3">
                  <p className="mb-1 font-semibold text-warning">{t("autoBewerb.questionsLabel")}</p>
                  <ul className="list-inside list-disc space-y-0.5 text-ink-soft">
                    {an.questions.map((q, i) => (
                      <li key={i}>{q}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          <div>
            <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-faint">{t("autoBewerb.originalAdTitle")}</p>
            <pre className="max-h-44 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-surface-2/60 p-3 text-[11px] leading-4 text-muted">{c.ad_raw}</pre>
          </div>

          <div className="flex justify-end border-t border-line pt-3">
            <Button variant="ghost" size="sm" onClick={onGoToReview}>
              {t("autoBewerb.reviewStep")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Label + value that WRAPS (long emails / company names) instead of
 *  truncating; empty values render the translated "not specified". */
function DetailField({ label, value, ok }: { label: string; value: string | null | undefined; ok?: boolean | null }) {
  const { t } = useI18n();
  return (
    <p className="min-w-0 break-words text-xs text-ink-soft">
      <span className="text-faint">{label}:</span>{" "}
      <b className={ok === false ? "text-warning" : "font-semibold"}>{value || t("autoBewerb.unavailable")}</b>
    </p>
  );
}

function ChipList({ label, items, warn = false }: { label: string; items: string[]; warn?: boolean }) {
  if (items.length === 0) return null;
  return (
    <div>
      <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-faint">{label}</p>
      <div className="flex flex-wrap gap-1.5">
        {items.map((it, i) => (
          <span key={i} className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${warn ? "bg-warning-soft text-warning" : "bg-surface-2 text-ink-soft"}`}>
            {it}
          </span>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

function EditCompanyModal({ row, onClose, onSaved }: { row: AutoBewerbCompanyRow | null; onClose: () => void; onSaved: () => Promise<void> }) {
  const { notify } = useAutoBewerb();
  const { t } = useI18n();
  const [saving, setSaving] = useState(false);
  const [company, setCompany] = useState("");
  const [adRaw, setAdRaw] = useState("");
  const [contact, setContact] = useState("");
  const [email, setEmail] = useState("");
  const [deadline, setDeadline] = useState("");
  const [key, setKey] = useState<string | null>(null);

  // Re-init when a different row is opened.
  if (row && row.id !== key) {
    setKey(row.id);
    setCompany(row.company || row.ad_extracted?.company || "");
    setAdRaw(row.ad_raw);
    setContact(row.ad_extracted?.contactPerson ?? "");
    setEmail(row.ad_extracted?.applicationEmail ?? "");
    setDeadline(row.ad_extracted?.applicationDeadline ?? "");
  }

  const save = async () => {
    if (!row) return;
    setSaving(true);
    const extract: AdExtract | null = row.ad_extracted
      ? {
          ...row.ad_extracted,
          company: company || row.ad_extracted.company,
          contactPerson: contact || row.ad_extracted.contactPerson,
          applicationEmail: email || row.ad_extracted.applicationEmail,
          applicationDeadline: deadline || row.ad_extracted.applicationDeadline,
        }
      : null;
    const res = await updateCompanyAction(row.id, {
      company: company || undefined,
      adRaw,
      extract,
    });
    setSaving(false);
    if (res.ok) {
      await onSaved();
      notify("success", t("autoBewerb.saved"));
    } else {
      notify("error", t("autoBewerb.saveError"));
    }
  };

  return (
    <Modal open={Boolean(row)} onClose={() => !saving && onClose()} title={t("autoBewerb.editCompany")}>
      {row && (
        <div className="space-y-3">
          <Input label={t("autoBewerb.fCompany")} value={company} onChange={(e) => setCompany(e.target.value)} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Input label={t("autoBewerb.fContact")} value={contact} onChange={(e) => setContact(e.target.value)} />
            <Input label={t("autoBewerb.fEmail")} value={email} onChange={(e) => setEmail(e.target.value)} error={email && !isValidEmail(email) ? t("autoBewerb.invalidEmail") : undefined} />
            <Input label={t("autoBewerb.fDeadline")} value={deadline} onChange={(e) => setDeadline(e.target.value)} />
          </div>
          <Textarea label={t("autoBewerb.originalAdTitle")} rows={6} value={adRaw} onChange={(e) => setAdRaw(e.target.value)} />
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="secondary" onClick={onClose} disabled={saving}>
              {t("common.cancel")}
            </Button>
            <Button variant="primary" onClick={() => void save()} disabled={saving || adRaw.trim().length < 40}>
              {t("autoBewerb.saveButton")}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
