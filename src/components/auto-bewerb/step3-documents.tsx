"use client";

import { useMemo, useRef, useState } from "react";
import { FilePlus2, Paperclip, Pencil, ShieldCheck, Trash2 } from "lucide-react";
import { Button, Input, Modal } from "@/components/ui";
import { EmptyState } from "@/components/ui/feedback";
import { useI18n } from "@/lib/i18n";
import type { AutoBewerbAttachmentRow } from "@/lib/auto-bewerb/schema";
import {
  evaluateAttachmentWeight,
  optimizeSupportingDocument,
} from "@/lib/auto-bewerb/document-compress";
import { isDeckblattAttachment } from "@/lib/auto-bewerb/pdf-bundle";
import { Note, SectionCard, useAutoBewerb } from "./shared";

const CATEGORY_KEYS: Record<string, string> = {
  school_certificate: "autoBewerb.catSchool",
  professional_qualification: "autoBewerb.catProQual",
  language_certificate: "autoBewerb.catLanguage",
  reference: "autoBewerb.catReference",
  other: "autoBewerb.catOther",
};

const DOC_ACCEPT = ".pdf,.doc,.docx,.png,.jpg,.jpeg";

function fmtSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.ceil(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Step 3 — the GLOBAL supporting-document library (user-level). Every
 * document uploaded here is automatically attached to EVERY application in
 * the workflow — the library is the single source of truth, there is no
 * per-company selection.
 *
 * Before uploading, heavy images and scanned/unoptimized PDFs are compressed
 * client-side (`optimizeSupportingDocument`) without degrading readability or
 * losing digital text, keeping email payloads lightweight and Inbox-safe.
 * Uploads go through POST /api/auto-bewerb/upload-document (sha256 dedupe:
 * identical bytes reuse the stored row — surfaced as "already in your
 * library", never a duplicate).
 */
export function Step3Documents() {
  const { ws, refresh, notify, patchWs } = useAutoBewerb();
  const { t, lang } = useI18n();
  const locale = { de: "de-DE", en: "en-GB", fr: "fr-FR", ar: "ar-EG" }[lang] ?? "de-DE";
  const fileInput = useRef<HTMLInputElement>(null);
  const [category, setCategory] = useState("other");
  const [uploadPhase, setUploadPhase] = useState<"idle" | "optimizing" | "uploading">("idle");
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [lastSavings, setLastSavings] = useState<{ before: number; after: number; percent: number } | null>(null);
  const [renaming, setRenaming] = useState<AutoBewerbAttachmentRow | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [deleting, setDeleting] = useState<AutoBewerbAttachmentRow | null>(null);
  const [busy, setBusy] = useState(false);

  const uploading = uploadPhase !== "idle";
  // Deckblatt files belong exclusively to the Step-1 unified-PDF uploader and
  // are never mixed into Step 3's regular supporting-document library.
  const regularAttachments = useMemo(
    () => ws.attachments.filter((a) => !isDeckblattAttachment(a)),
    [ws.attachments],
  );
  const weightStatus = useMemo(
    () => evaluateAttachmentWeight(regularAttachments),
    [regularAttachments],
  );

  const uploadOne = async (file: File, categoryValue: string) => {
    const fd = new FormData();
    fd.append("file", file);
    fd.append("category", categoryValue);
    const res = await fetch("/api/auto-bewerb/upload-document", { method: "POST", body: fd });
    const data = (await res.json().catch(() => ({}))) as { error?: string; reused?: boolean };
    if (!res.ok) throw new Error(data.error ?? t("autoBewerb.uploadError"));
    return data;
  };

  /** Each selected file is first optimized client-side (sequentially to keep
   *  browser memory bounded on large PDFs), then uploaded with bounded
   *  concurrency (up to 3 in parallel; sha256-deduped server-side). A single
   *  failure does not abort the rest. */
  const upload = async (files: FileList | null | undefined) => {
    if (!files || files.length === 0) return;
    setUploadPhase("optimizing");
    setUploadError(null);
    setLastSavings(null);

    const rawList = Array.from(files);
    const prepared: File[] = [];
    let batchOriginalBytes = 0;
    let batchFinalBytes = 0;
    let anyOptimized = false;

    for (const rawFile of rawList) {
      const opt = await optimizeSupportingDocument(rawFile);
      prepared.push(opt.file);
      batchOriginalBytes += opt.originalBytes;
      batchFinalBytes += opt.finalBytes;
      if (opt.mode !== "original" && opt.savedBytes > 0) {
        anyOptimized = true;
      }
    }

    setUploadPhase("uploading");
    let firstError: string | null = null;
    let anyOk = false;
    const queue = [...prepared];
    const workers = Array.from({ length: Math.min(3, queue.length) }, async () => {
      while (queue.length > 0) {
        const file = queue.shift();
        if (!file) break;
        try {
          const data = await uploadOne(file, category);
          anyOk = true;
          if (data.reused && !firstError) firstError = t("autoBewerb.docReusedNote");
        } catch (error) {
          if (!firstError) firstError = error instanceof Error ? error.message : t("autoBewerb.uploadError");
        }
      }
    });
    await Promise.all(workers);
    if (anyOk) await refresh();
    setUploadPhase("idle");
    if (fileInput.current) fileInput.current.value = "";
    if (anyOk && anyOptimized && batchOriginalBytes > batchFinalBytes) {
      const savedPercent = Math.round(
        ((batchOriginalBytes - batchFinalBytes) / batchOriginalBytes) * 100,
      );
      setLastSavings({
        before: batchOriginalBytes,
        after: batchFinalBytes,
        percent: savedPercent,
      });
    }
    if (firstError) {
      setUploadError(firstError);
      if (anyOk) notify("success", t("autoBewerb.saved"));
    } else if (anyOk) {
      notify("success", t("autoBewerb.saved"));
    }
  };

  const doRename = async () => {
    if (!renaming || !renameValue.trim()) return;
    const targetId = renaming.id;
    const nextName = renameValue.trim();
    setBusy(true);
    const res = await fetch("/api/auto-bewerb/upload-document", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ attachmentId: targetId, name: nextName }),
    }).then((r) => r.json().catch(() => ({}))).then((d: { error?: string }) => d);
    setBusy(false);
    setRenaming(null);
    if ("error" in res && res.error) notify("error", res.error);
    else {
      if (patchWs) {
        patchWs((prev) => ({
          ...prev,
          attachments: prev.attachments.map((a) =>
            a.id === targetId ? { ...a, display_name: nextName } : a,
          ),
        }));
      } else {
        void refresh(true);
      }
      notify("success", t("autoBewerb.saved"));
    }
  };

  const doDelete = async () => {
    if (!deleting) return;
    const id = deleting.id;
    // INSTANT feedback: close the dialog and hide the file at once; a server
    // failure re-reads the workspace so the file reappears honestly.
    setDeleting(null);
    patchWs?.((prev) => ({ ...prev, attachments: prev.attachments.filter((a) => a.id !== id) }));
    setBusy(true);
    const data = (await fetch("/api/auto-bewerb/upload-document", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ attachmentId: id }),
    })
      .then((r) => r.json().catch(() => ({})))
      .catch(() => ({ error: t("autoBewerb.saveError") }))) as { error?: string };
    setBusy(false);
    if (data.error) {
      notify("error", data.error);
      void refresh(true);
    } else {
      notify("success", t("autoBewerb.saved"));
      if (!patchWs) void refresh(true);
    }
  };

  return (
    <div className="space-y-4">
      {/* Global library — single source of truth for every application */}
      <SectionCard
        title={t("autoBewerb.docsUploadTitle")}
        icon="folder"
        aside={
          <span className="inline-flex items-center gap-1.5 rounded-full bg-success-soft px-2.5 py-0.5 text-[11px] font-semibold text-success">
            <ShieldCheck size={13} />
            {t("autoBewerb.docsGlobalNote")}
          </span>
        }
      >
        <input ref={fileInput} type="file" accept={DOC_ACCEPT} multiple className="hidden" onChange={(e) => void upload(e.target.files)} />

        <p className="mb-3.5 text-xs leading-5 text-muted">{t("autoBewerb.docsOptionalNote")}</p>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="w-full sm:w-56">
            <select
              aria-label={t("autoBewerb.docCategoryLabel")}
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="h-10 w-full rounded-xl border border-line-strong bg-surface px-3 text-sm font-medium text-ink outline-none focus:border-accent"
            >
              {Object.entries(CATEGORY_KEYS).map(([value, key]) => (
                <option key={value} value={value}>
                  {t(key)}
                </option>
              ))}
            </select>
          </div>
          <Button variant="primary" size="md" onClick={() => fileInput.current?.click()} disabled={uploading}>
            <FilePlus2 size={15} />
            {uploadPhase === "optimizing"
              ? t("autoBewerb.docOptimizing")
              : uploadPhase === "uploading"
                ? t("autoBewerb.uploading")
                : t("autoBewerb.docsUploadButton")}
          </Button>
        </div>

        <p className="mt-2.5 flex items-center gap-1.5 text-[11px] text-muted">
          <ShieldCheck size={13} className="shrink-0 text-success" />
          <span>{t("autoBewerb.docAutoCompressHint")}</span>
        </p>

        {lastSavings && (
          <div className="mt-3">
            <Note kind="success">
              {t("autoBewerb.docOptimizedSummary", {
                before: fmtSize(lastSavings.before),
                after: fmtSize(lastSavings.after),
                percent: lastSavings.percent,
              })}
            </Note>
          </div>
        )}

        {uploadError && (
          <div className="mt-3">
            <Note kind="error">{uploadError}</Note>
          </div>
        )}

        {regularAttachments.length === 0 ? (
          <div className="mt-4">
            <EmptyState title={t("autoBewerb.noDocs")} body={t("autoBewerb.noDocsBody")} illustration={<Paperclip size={26} strokeWidth={1.6} />} className="py-7" />
          </div>
        ) : (
          <>
            {/* Compact Inbox-safe attachment weight meter */}
            <div className="mt-4 rounded-xl border border-line bg-surface-2/50 px-3.5 py-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-ink-soft">
                  {t("autoBewerb.docWeightTitle")}:{" "}
                  <strong className="text-ink">{fmtSize(weightStatus.estimatedTotalBytes)}</strong>
                </span>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                    weightStatus.level === "optimal"
                      ? "bg-success-soft text-success"
                      : weightStatus.level === "moderate"
                        ? "bg-warning-soft text-warning"
                        : "bg-danger-soft text-danger"
                  }`}
                >
                  {weightStatus.level === "optimal"
                    ? t("autoBewerb.docWeightOptimal")
                    : weightStatus.level === "moderate"
                      ? t("autoBewerb.docWeightModerate")
                      : t("autoBewerb.docWeightHeavy")}
                </span>
              </div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-line">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    weightStatus.level === "optimal"
                      ? "bg-success"
                      : weightStatus.level === "moderate"
                        ? "bg-warning"
                        : "bg-danger"
                  }`}
                  style={{ width: `${Math.max(4, weightStatus.meterPercent)}%` }}
                />
              </div>
            </div>

            <ul className="mt-4 divide-y divide-line">
              {regularAttachments.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center gap-3 py-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-muted">
                    <Paperclip size={15} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-ink">{a.display_name}</p>
                    <p className="text-xs text-muted">
                      {t(CATEGORY_KEYS[a.doc_category] ?? "autoBewerb.catOther")} · {fmtSize(a.size_bytes)} ·{" "}
                      {new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(a.created_at))}
                    </p>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setRenaming(a);
                      setRenameValue(a.display_name);
                    }}
                  >
                    <Pencil size={14} />
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setDeleting(a)}>
                    <Trash2 size={14} />
                  </Button>
                </li>
              ))}
            </ul>
          </>
        )}
      </SectionCard>

      {/* Rename modal */}
      <Modal open={Boolean(renaming)} onClose={() => !busy && setRenaming(null)} title={t("autoBewerb.docRenameTitle")}>
        <div className="space-y-4">
          <Input label={t("autoBewerb.docName")} value={renameValue} onChange={(e) => setRenameValue(e.target.value)} />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setRenaming(null)} disabled={busy}>
              {t("common.cancel")}
            </Button>
            <Button variant="primary" onClick={() => void doRename()} disabled={busy || !renameValue.trim()}>
              {t("autoBewerb.saveButton")}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Delete modal */}
      <Modal open={Boolean(deleting)} onClose={() => !busy && setDeleting(null)} title={t("autoBewerb.docDeleteTitle")}>
        <p className="text-sm leading-6 text-muted">
          {t("autoBewerb.docDeleteBody")} {deleting?.display_name}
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
    </div>
  );
}
