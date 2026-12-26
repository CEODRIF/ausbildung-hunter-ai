"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Check, CheckCircle2, Download, Eye, Loader2, Mail, Pencil, RefreshCw, Sparkles, Square } from "lucide-react";
import { Button, Modal, Textarea } from "@/components/ui";
import { EmptyState } from "@/components/ui/feedback";
import { useI18n } from "@/lib/i18n";
import { localeForLang } from "@/lib/i18n/meta";
import type { AutoBewerbCompanyView, AutoBewerbLetter } from "@/lib/auto-bewerb/schema";
import {
  getGenerationAllowanceAction,
  markDocumentReviewedAction,
  saveCompanyDocumentAction,
  saveCompanyDocumentsBatchAction,
  type GenerationAllowance,
} from "@/app/auto-bewerb/actions";
import { companyLabel, Note, SectionCard, useAutoBewerb } from "./shared";
import { LetterPdfPreview } from "./letter-pdf-preview";

const LETTER_BATCH_SIZE = 3;

/**
 * Step 5 — BULK individualized cover letters (Anschreiben) for ALL companies.
 *
 * Same UX and interaction pattern as Step 4 (Tailored CV Generation): one
 * action generates + SAVES an individualized letter for every company in
 * the workflow, sending compact batches of up to 3 companies per AI call
 * where every letter explicitly names its company and cites concrete
 * reasons from its job ad. Each letter is persisted via
 * saveCompanyDocumentAction BEFORE it counts as successful; a failure in
 * one company never stops the others and can be retried individually.
 *
 * Companies that already have a saved letter are skipped (a valid letter
 * is never overwritten). The per-company preview shows the SAVED letter on
 * its actual A4 PDF pages (inline, never a download); PDF export renders
 * that company's saved letter server-side (same bytes as the preview).
 */
export function Step5CoverLetter() {
  const {
    ws,
    refresh,
    patchWs,
    notify,
    drafts,
    setDraft,
    goToStep,
    applicationMode = "ausbildung",
    applyingFromAbroad = false,
  } = useAutoBewerb();
  const { t, lang } = useI18n();

  /** Per-company in-flight / failure state (saved letters derive from ws).
   *  A string value is the ACTUAL error message to display. */
  const [perCompany, setPerCompany] = useState<Record<string, "generating" | string>>({});
  /** Bulk run progress (null = never started / finished and summarized). */
  const [bulk, setBulk] = useState<{ total: number; done: number; failed: number; currentId: string | null; finished: boolean } | null>(null);
  // Plan allowance for `cover_letter` (per DAY) — see step 4.
  const [allowance, setAllowance] = useState<GenerationAllowance | null>(null);
  const [quotaStop, setQuotaStop] = useState(false);
  const [stopped, setStopped] = useState(false);
  const stopRef = useRef(false);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<"doc" | "edit">("doc");
  const [saving, setSaving] = useState(false);
  const [reviewing, setReviewing] = useState(false);

  /** Refreshed after every run (and once on mount). */
  const loadAllowance = async () => {
    try {
      const next = await getGenerationAllowanceAction();
      setAllowance(next.letter);
    } catch {
      // Non-fatal — the route still enforces the real limit.
    }
  };

  // Declared BEFORE the empty-state return so the hook order never changes.
  useEffect(() => {
    let alive = true;
    getGenerationAllowanceAction()
      .then((next) => {
        if (alive) setAllowance(next.letter);
      })
      .catch(() => {
        // Non-fatal (see loadAllowance).
      });
    return () => {
      alive = false;
    };
  }, []);

  const running = Boolean(bulk && !bulk.finished);
  const targets = ws.companies.filter((c) => !c.letter);

  if (ws.companies.length === 0) {
    return <EmptyState title={t("autoBewerb.letterGenEmpty")} body={t("autoBewerb.letterGenEmptyBody")} illustration={<Mail size={34} strokeWidth={1.6} />} ctaIcon={<Button variant="primary" onClick={() => goToStep(2)}>{t("autoBewerb.goToCompanies")}</Button>} />;
  }

  /** Patch a freshly saved letter straight into local workspace state so the
   *  row flips to "ready" in 0ms without refetching the full workspace. */
  const applySavedLetter = (companyId: string, letter: AutoBewerbLetter, version?: number) => {
    patchWs?.((prev) => ({
      ...prev,
      companies: prev.companies.map((entry) =>
        entry.company.id === companyId
          ? { ...entry, letter, letterVersion: version ?? (entry.letterVersion || 1) }
          : entry,
      ),
    }));
  };

  /** Generate AND persist one company's letter. Resolves to `null` on
   *  success (only after the server confirmed the save) or the ACTUAL
   *  error message (provider / quota / network / persistence). */
  const generateOne = async (
    view: AutoBewerbCompanyView,
  ): Promise<{ code?: string; message: string } | null> => {
    // Regeneration is anchored on the user's current wording when present
    // (the unsaved draft for THIS company — never another company's).
    const draftText = drafts.letter[view.company.id]?.text;
    try {
      const res = await fetch("/api/auto-bewerb/generate-letter", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyId: view.company.id,
          currentText: draftText,
          applicationMode,
          applyingFromAbroad,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        code?: string;
        letter?: AutoBewerbLetter;
      };
      if (!res.ok || !data.letter)
        return { code: data.code, message: data.error ?? t("autoBewerb.generateError") };
      const saveRes = await saveCompanyDocumentAction(view.company.id, "cover_letter", data.letter);
      if (saveRes.ok) {
        applySavedLetter(view.company.id, data.letter, saveRes.value.version);
        return null;
      }
      return { message: t("autoBewerb.saveError") };
    } catch {
      return { message: t("autoBewerb.generateError") };
    }
  };

  /** Generate AND persist a compact batch of up to 3 individualized letters in ONE AI call. */
  const generateBatch = async (
    batch: AutoBewerbCompanyView[],
  ): Promise<{
    fatal?: { code?: string; message: string };
    succeeded: string[];
    failed: Record<string, string>;
  }> => {
    try {
      const res = await fetch("/api/auto-bewerb/generate-letter", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyIds: batch.map((v) => v.company.id),
          applicationMode,
          applyingFromAbroad,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        code?: string;
        items?: Array<{ companyId: string; letter: AutoBewerbLetter }>;
      };
      if (!res.ok || !Array.isArray(data.items)) {
        return {
          fatal: { code: data.code, message: data.error ?? t("autoBewerb.generateError") },
          succeeded: [],
          failed: {},
        };
      }
      const byId = new Map(data.items.map((it) => [it.companyId, it.letter]));
      const succeeded: string[] = [];
      const failed: Record<string, string> = {};
      const toSave: Array<{ companyId: string; content: AutoBewerbLetter }> = [];
      for (const view of batch) {
        const letter = byId.get(view.company.id);
        if (!letter) {
          failed[view.company.id] = t("autoBewerb.generateError");
        } else {
          toSave.push({ companyId: view.company.id, content: letter });
        }
      }
      if (toSave.length > 0) {
        if (typeof saveCompanyDocumentsBatchAction === "function") {
          const batchSaveRes = await saveCompanyDocumentsBatchAction("cover_letter", toSave);
          if (batchSaveRes.ok) {
            for (const entry of toSave) {
              const savedEntry = batchSaveRes.value.saved[entry.companyId];
              if (savedEntry) {
                applySavedLetter(entry.companyId, entry.content, savedEntry.version);
                succeeded.push(entry.companyId);
              } else {
                failed[entry.companyId] = t("autoBewerb.saveError");
              }
            }
          } else {
            for (const entry of toSave) {
              failed[entry.companyId] = t("autoBewerb.saveError");
            }
          }
        } else {
          await Promise.all(
            toSave.map(async (entry) => {
              const saveRes = await saveCompanyDocumentAction(entry.companyId, "cover_letter", entry.content);
              if (saveRes.ok) {
                applySavedLetter(entry.companyId, entry.content, saveRes.value.version);
                succeeded.push(entry.companyId);
              } else {
                failed[entry.companyId] = t("autoBewerb.saveError");
              }
            }),
          );
        }
      }
      return { succeeded, failed };
    } catch {
      return {
        fatal: { message: t("autoBewerb.generateError") },
        succeeded: [],
        failed: {},
      };
    }
  };

  const clearCompanyState = (id: string) =>
    setPerCompany((p) => {
      const next = { ...p };
      delete next[id];
      return next;
    });

  const failedViews = ws.companies.filter(
    (c) =>
      !c.letter &&
      typeof perCompany[c.company.id] === "string" &&
      perCompany[c.company.id] !== "generating",
  );

  /** The bulk operation — sends compact batches of up to 3 companies per AI
   *  call (or 1 single call when only 1 target remains), persists each batch
   *  in ONE server round-trip, updates UI instantly via patchWs, supports
   *  clean Stop mid-run, and skips companies that already have a saved letter. */
  const quotaLeft = allowance?.remaining ?? null;
  const quotaBlocked = quotaLeft === 0;
  const resetLabel =
    allowance?.resetsAt != null
      ? new Intl.DateTimeFormat(localeForLang(lang), { dateStyle: "medium", timeStyle: "short" }).format(
          new Date(allowance.resetsAt),
        )
      : null;

  const runBulkQueue = async (queue: AutoBewerbCompanyView[]) => {
    if (running || queue.length === 0 || !ws.profile?.extracted) return;
    stopRef.current = false;
    setStopped(false);
    setBulk({ total: queue.length, done: 0, failed: 0, currentId: queue[0].company.id, finished: false });
    setQuotaStop(false);

    if (queue.length === 1) {
      for (const c of queue) {
        if (stopRef.current) {
          setStopped(true);
          break;
        }
        setBulk((b) => (b ? { ...b, currentId: c.company.id } : b));
        setPerCompany((p) => ({ ...p, [c.company.id]: "generating" }));
        const failure = await generateOne(c);
        // QUOTA: stop at the first exhausted day-unit instead of repeating the
        // same failure on every remaining company.
        if (failure?.code === "quota_exhausted" || failure?.code === "page_daily_limit") {
          clearCompanyState(c.company.id);
          setQuotaStop(true);
          break;
        }
        if (failure === null) {
          clearCompanyState(c.company.id);
        } else {
          setPerCompany((p) => ({ ...p, [c.company.id]: failure.message }));
        }
        setBulk((b) => (b ? { ...b, done: b.done + 1, failed: b.failed + (failure === null ? 0 : 1), currentId: null } : b));
      }
    } else {
      for (let i = 0; i < queue.length; i += LETTER_BATCH_SIZE) {
        if (stopRef.current) {
          setStopped(true);
          break;
        }
        const chunk = queue.slice(i, i + LETTER_BATCH_SIZE);
        setBulk((b) => (b ? { ...b, currentId: chunk[0].company.id } : b));
        setPerCompany((p) => {
          const next = { ...p };
          for (const c of chunk) next[c.company.id] = "generating";
          return next;
        });

        const result = await generateBatch(chunk);
        if (result.fatal?.code === "quota_exhausted" || result.fatal?.code === "page_daily_limit") {
          for (const c of chunk) clearCompanyState(c.company.id);
          setQuotaStop(true);
          break;
        }
        if (result.fatal) {
          const msg = result.fatal.message;
          setPerCompany((p) => {
            const next = { ...p };
            for (const c of chunk) next[c.company.id] = msg;
            return next;
          });
          setBulk((b) => (b ? { ...b, done: b.done + chunk.length, failed: b.failed + chunk.length, currentId: null } : b));
          continue;
        }
        for (const id of result.succeeded) clearCompanyState(id);
        const failedIds = Object.keys(result.failed);
        if (failedIds.length > 0) {
          setPerCompany((p) => ({ ...p, ...result.failed }));
        }
        setBulk((b) =>
          b ? { ...b, done: b.done + chunk.length, failed: b.failed + failedIds.length, currentId: null } : b,
        );
      }
    }

    setBulk((b) => (b ? { ...b, finished: true, currentId: null } : b));
    if (!patchWs) void refresh(true);
    void loadAllowance();
  };

  const generateAll = async () => {
    if (running || targets.length === 0 || !ws.profile?.extracted) return;
    await runBulkQueue(targets);
  };

  const retryFailed = async () => {
    if (running || failedViews.length === 0 || !ws.profile?.extracted) return;
    await runBulkQueue(failedViews);
  };

  /** Retry ONE failed company — successful letters are never regenerated. */
  const retryOne = async (c: AutoBewerbCompanyView) => {
    if (running) return;
    setPerCompany((p) => ({ ...p, [c.company.id]: "generating" }));
    const failure = await generateOne(c);
    if (failure === null) {
      clearCompanyState(c.company.id);
      if (!patchWs) void refresh(true);
      notify("success", t("autoBewerb.generatedNote"));
    } else if (failure.code === "quota_exhausted" || failure.code === "page_daily_limit") {
      clearCompanyState(c.company.id);
      setQuotaStop(true);
    } else {
      setPerCompany((p) => ({ ...p, [c.company.id]: failure.message }));
    }
    void loadAllowance();
  };

  const stateOf = (c: AutoBewerbCompanyView): "none" | "generating" | "failed" | "ready" => {
    const p = perCompany[c.company.id];
    if (p === "generating") return "generating";
    if (typeof p === "string") return "failed";
    return c.letter ? "ready" : "none";
  };

  // --- per-company preview (independent; keyed by company id) -------------
  const previewView = previewId ? (ws.companies.find((c) => c.company.id === previewId) ?? null) : null;
  const previewDraft = previewView ? (drafts.letter[previewView.company.id] ?? null) : null;
  const savedLetter: AutoBewerbLetter | null = previewView?.letter ?? null;
  const previewReviewed = Boolean(previewView?.company.letter_reviewed_at);
  // The saved-letter document view is the wide "document workspace" modal;
  // the edit view stays in the compact dialog (same split as Step 4).
  const showDocWorkspace = Boolean(savedLetter && viewMode === "doc" && !previewDraft);

  const openPreview = (c: AutoBewerbCompanyView, mode: "doc" | "edit") => {
    setPreviewId(c.company.id);
    setViewMode(mode);
    // Edit seeds an editable draft from the SAVED letter (nothing is
    // overwritten silently — the explicit Save creates a NEW version).
    if (mode === "edit" && c.letter && !drafts.letter[c.company.id]) {
      setDraft("letter", c.company.id, { ...c.letter });
    }
  };

  const savePreview = async () => {
    if (!previewView || !previewDraft) return;
    setSaving(true);
    const res = await saveCompanyDocumentAction(previewView.company.id, "cover_letter", previewDraft);
    setSaving(false);
    if (res.ok) {
      setDraft("letter", previewView.company.id, null);
      if (patchWs) {
        applySavedLetter(previewView.company.id, previewDraft, res.value.version);
      } else {
        await refresh();
      }
      notify("success", t("autoBewerb.docSavedVersion", { version: res.value.version }));
    } else notify("error", t("autoBewerb.saveError"));
  };

  const markPreviewReviewed = async () => {
    if (!previewView) return;
    setReviewing(true);
    const res = await markDocumentReviewedAction(previewView.company.id, "cover_letter");
    setReviewing(false);
    if (res.ok) {
      if (patchWs) {
        const nowIso = new Date().toISOString();
        patchWs((prev) => ({
          ...prev,
          companies: prev.companies.map((entry) =>
            entry.company.id === previewView.company.id
              ? { ...entry, company: { ...entry.company, letter_reviewed_at: nowIso } }
              : entry,
          ),
        }));
      } else {
        await refresh();
      }
      notify("success", t("autoBewerb.docReviewedNote"));
    } else notify("error", t("autoBewerb.saveError"));
  };

  const currentName = bulk?.currentId ? companyLabel(ws.companies.find((c) => c.company.id === bulk.currentId)?.company ?? ws.companies[0].company).name : null;

  return (
    <div className="space-y-4">
      {!ws.profile?.extracted && (
        <Note kind="error">
          {t("autoBewerb.profileRequired")}{" "}
          <button type="button" className="font-semibold text-accent underline underline-offset-2" onClick={() => goToStep(1)}>
            {t("autoBewerb.goToStep1")}
          </button>
        </Note>
      )}

      {/* ------------------------------------------------------------------ */}
      {/* Global generation panel                                            */}
      {/* ------------------------------------------------------------------ */}
      <SectionCard
        title={t("autoBewerb.letterBulkTitle")}
        icon="mail"
        aside={
          <span className="rounded-full border border-line bg-surface-2 px-2.5 py-0.5 text-xs font-semibold text-muted">
            {targets.length > 0
              ? t("autoBewerb.letterBulkCount", { count: targets.length })
              : t("autoBewerb.letterBulkAllDone")}
          </span>
        }
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="max-w-xl text-xs leading-5 text-muted sm:text-sm">{t("autoBewerb.letterBulkDesc")}</p>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button
              variant="primary"
              onClick={() => void generateAll()}
              disabled={running || targets.length === 0 || !ws.profile?.extracted || quotaBlocked}
              className="w-full sm:w-auto"
            >
              {running ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
              {running ? t("autoBewerb.letterBulkRunning") : t("autoBewerb.letterBulkButton")}
            </Button>
            {running && (
              <Button
                variant="secondary"
                onClick={() => {
                  stopRef.current = true;
                }}
                className="w-full sm:w-auto"
              >
                <Square size={14} />
                {t("autoBewerb.bulkStopButton")}
              </Button>
            )}
            {!running && failedViews.length > 0 && !quotaBlocked && (
              <Button
                variant="secondary"
                data-testid="step5-retry-failed"
                onClick={() => void retryFailed()}
                className="w-full border-danger/35 text-danger hover:bg-danger-soft/60 sm:w-auto"
              >
                <RefreshCw size={14} />
                {t("autoBewerb.retryFailedButton", { count: failedViews.length })}
              </Button>
            )}
          </div>
        </div>

        {(quotaBlocked || quotaStop) && (
          <div className="mt-3.5">
            <Note kind="error">
              <span className="font-semibold">{t("autoBewerb.quotaLetterTitle")}</span>
              {" "}
              {quotaBlocked
                ? t("autoBewerb.quotaLetterBody", {
                    limit: allowance?.limit ?? 0,
                    reset: resetLabel ?? "—",
                  })
                : t("autoBewerb.quotaStoppedBody", {
                    done: bulk?.done ?? 0,
                    total: bulk?.total ?? targets.length,
                    reset: resetLabel ?? "—",
                  })}
            </Note>
          </div>
        )}

        {/* Live progress */}
        {bulk && !bulk.finished && (
          <div className="mt-4 rounded-xl border border-line bg-surface-2/50 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold sm:text-sm">
              <span className="text-ink">
                {t("autoBewerb.letterBulkProgress", { done: bulk.done, total: bulk.total })}
              </span>
              {currentName && (
                <span className="flex min-w-0 items-center gap-1.5 text-accent">
                  <Loader2 size={13} className="shrink-0 animate-spin" />
                  <span className="truncate">{currentName}</span>
                </span>
              )}
            </div>
            <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuenow={bulk.done} aria-valuemin={0} aria-valuemax={bulk.total}>
              <div className="h-full rounded-full bg-accent transition-all duration-300" style={{ width: `${Math.round((bulk.done / bulk.total) * 100)}%` }} />
            </div>
            <p className="mt-1.5 text-xs text-muted">
              {t("autoBewerb.letterBulkOk", { count: bulk.done - bulk.failed })}
              {bulk.failed > 0 && <> · {t("autoBewerb.letterBulkFailedSummary", { count: bulk.failed })}</>}
            </p>
          </div>
        )}

        {/* Completion summary */}
        {bulk?.finished && (
          <div className="mt-4">
            {stopped ? (
              <Note kind="info">{t("autoBewerb.bulkStoppedNote", { done: bulk.done - bulk.failed })}</Note>
            ) : bulk.failed === 0 ? (
              <Note kind="success">{t("autoBewerb.letterBulkOk", { count: bulk.done })}</Note>
            ) : (
              <Note kind="error">
                {t("autoBewerb.letterBulkOk", { count: bulk.done - bulk.failed })} · {t("autoBewerb.letterBulkFailedSummary", { count: bulk.failed })}
              </Note>
            )}
          </div>
        )}
      </SectionCard>

      {/* ------------------------------------------------------------------ */}
      {/* Companies list                                                     */}
      {/* ------------------------------------------------------------------ */}
      <SectionCard title={t("autoBewerb.letterCompaniesTitle", { count: ws.companies.length })}>
        <ul className="divide-y divide-line">
          {ws.companies.map((c) => {
            const st = stateOf(c);
            const { name, job } = companyLabel(c.company);
            return (
              <li
                key={c.company.id}
                className="flex flex-col gap-2.5 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:gap-4"
                style={{ contentVisibility: "auto", containIntrinsicSize: "auto 68px" }}
              >
                {/* Company */}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-ink">{name}</p>
                  <p className="truncate text-xs text-muted">{job || "—"}</p>
                </div>

                {/* Status */}
                <div className="sm:w-48">
                  {st === "none" && (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-danger-soft/70 px-2.5 py-0.5 text-[11px] font-semibold text-danger">
                      <AlertTriangle size={12} /> {t("autoBewerb.letterStatusNone")}
                    </span>
                  )}
                  {st === "generating" && (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-soft px-2.5 py-0.5 text-[11px] font-semibold text-accent">
                      <Loader2 size={12} className="animate-spin" /> {t("autoBewerb.letterStatusGenerating")}
                    </span>
                  )}
                  {st === "ready" && (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-success-soft px-2.5 py-0.5 text-[11px] font-semibold text-success">
                      <CheckCircle2 size={12} /> {t("autoBewerb.letterStatusReady")}
                    </span>
                  )}
                  {st === "failed" && (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-danger-soft px-2.5 py-0.5 text-[11px] font-semibold text-danger">
                      <AlertTriangle size={12} /> {t("autoBewerb.letterStatusFailed")}
                    </span>
                  )}
                  {st === "failed" && (
                    <p className="mt-1 line-clamp-2 text-xs leading-4 text-danger/85 sm:max-w-56">{perCompany[c.company.id] as string}</p>
                  )}
                </div>

                {/* Actions */}
                <div className="flex flex-wrap items-center gap-1.5">
                  {st === "failed" ? (
                    <Button variant="secondary" size="sm" onClick={() => void retryOne(c)} disabled={running}>
                      <RefreshCw size={13} /> {t("autoBewerb.letterRetry")}
                    </Button>
                  ) : null}
                  <Button
                    variant={st === "ready" ? "secondary" : "ghost"}
                    size="sm"
                    onClick={() => openPreview(c, "doc")}
                    disabled={st !== "ready"}
                    title={st !== "ready" ? t("autoBewerb.letterPreviewDisabledHint") : undefined}
                  >
                    <Eye size={13} /> {t("autoBewerb.letterPreviewButton")}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => openPreview(c, "edit")}
                    disabled={st !== "ready"}
                    title={st !== "ready" ? t("autoBewerb.letterPreviewDisabledHint") : undefined}
                  >
                    <Pencil size={13} /> {t("autoBewerb.letterEditButton")}
                  </Button>
                  {st === "ready" && (
                    <Button
                      variant="ghost"
                      size="sm"
                      title={t("autoBewerb.exportPdfButton")}
                      onClick={() => window.open(`/api/auto-bewerb/export-pdf?companyId=${encodeURIComponent(c.company.id)}&doc=letter`, "_blank")}
                    >
                      <Download size={13} />
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </SectionCard>

      {/* ------------------------------------------------------------------ */}
      {/* Per-company letter preview modal (saved version, editable as draft) */}
      {/* ------------------------------------------------------------------ */}
      <Modal
        open={Boolean(previewView && (savedLetter || previewDraft))}
        onClose={() => setPreviewId(null)}
        title={previewView ? companyLabel(previewView.company).name : ""}
        size={showDocWorkspace ? "wide" : "form"}
      >
        {previewView && (savedLetter || previewDraft) && (
          <div className="flex min-h-0 flex-1 flex-col gap-2.5 sm:gap-3">
            {/* Stable toolbar — never scrolls away: clean non-wrapping controls */}
            <div className="flex shrink-0 flex-wrap items-center gap-2 justify-between rounded-xl border border-line/70 bg-surface-2/40 px-2.5 py-2">
              <div className="flex flex-wrap items-center gap-2">
                {previewDraft && <Note kind="info">{t("autoBewerb.letterUnsavedNote")}</Note>}
                {!previewDraft && savedLetter && (
                  <span className="inline-flex items-center rounded-lg border border-line bg-surface px-2 py-0.5 text-[11px] font-semibold text-muted">
                    {t("autoBewerb.cvVersion", { version: previewView.letterVersion ?? 1 })}
                  </span>
                )}
                {previewReviewed && !previewDraft && (
                  <span className="inline-flex items-center gap-1 rounded-lg bg-success-soft px-2 py-0.5 text-[11px] font-semibold text-success">
                    <Check size={12} /> {t("autoBewerb.docReviewedNote")}
                  </span>
                )}
              </div>

              <div className="ms-auto flex flex-wrap items-center gap-1.5 sm:gap-2">
                {savedLetter && (
                  <>
                    {/* Document / Edit toggle */}
                    <div className="flex items-center gap-1 rounded-xl border border-line/70 bg-surface-2 p-0.5">
                      <button
                        type="button"
                        onClick={() => setViewMode("doc")}
                        className={`whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors sm:px-3 ${viewMode === "doc" ? "bg-surface text-ink shadow-sm" : "text-muted hover:text-ink-soft"}`}
                      >
                        {t("autoBewerb.cvDocView")}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setViewMode("edit");
                          if (!previewDraft) setDraft("letter", previewView.company.id, { ...savedLetter });
                        }}
                        className={`whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors sm:px-3 ${viewMode === "edit" ? "bg-surface text-ink shadow-sm" : "text-muted hover:text-ink-soft"}`}
                      >
                        {t("autoBewerb.cvEditView")}
                      </button>
                    </div>
                    <Button
                      variant="secondary"
                      size="sm"
                      className="whitespace-nowrap"
                      title={t("autoBewerb.exportPdfButton")}
                      onClick={() => window.open(`/api/auto-bewerb/export-pdf?companyId=${encodeURIComponent(previewView.company.id)}&doc=letter`, "_blank")}
                    >
                      <Download size={13} /> {t("autoBewerb.exportPdfButton")}
                    </Button>
                  </>
                )}
                {previewDraft && (
                  <Button variant="primary" size="sm" className="whitespace-nowrap" onClick={() => void savePreview()} disabled={saving}>
                    {t("autoBewerb.docSaveButton")}
                  </Button>
                )}
                {savedLetter && !previewDraft && !previewReviewed && (
                  <Button variant="secondary" size="sm" className="whitespace-nowrap" onClick={() => void markPreviewReviewed()} disabled={reviewing}>
                    <Check size={13} /> {t("autoBewerb.docReviewMark")}
                  </Button>
                )}
              </div>
            </div>

            {/* A4 document view — the ACTUAL saved letter PDF */}
            {savedLetter && viewMode === "doc" && !previewDraft ? (
              <div className="flex min-h-0 flex-1 flex-col gap-1.5">
                <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl bg-ink/70 p-2 sm:p-3 border border-line/60 dark:bg-slate-950/90">
                  <LetterPdfPreview
                    companyId={previewView.company.id}
                    version={previewView.letterVersion ?? 0}
                    name={companyLabel(previewView.company).name}
                  />
                </div>
                <p className="hidden shrink-0 text-xs text-faint sm:block">{t("autoBewerb.letterDocViewHint")}</p>
              </div>
            ) : (
              /* Edit view: the form scrolls INSIDE the capped dialog —
                 the header + toolbar above stay visible at all times. */
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                {savedLetter && viewMode === "doc" && previewDraft && (
                  <Note kind="info">{t("autoBewerb.cvDocDraftNote")}</Note>
                )}
                <Textarea
                  label={t("autoBewerb.letterPreviewTitle")}
                  rows={18}
                  value={(previewDraft ?? savedLetter)!.text}
                  onChange={(e) =>
                    previewDraft
                      ? setDraft("letter", previewView.company.id, { ...previewDraft, text: e.target.value })
                      : undefined
                  }
                  className="font-serif text-[13px] leading-6"
                />
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
