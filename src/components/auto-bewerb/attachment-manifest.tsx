"use client";

import type { ReactNode } from "react";
import { AlertTriangle, Building2, CheckCircle2, FileStack, FileText, Mail } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import {
  resolveAutoBewerbRecipient,
  type AutoBewerbCompanyView,
  type AutoBewerbAttachmentRow,
} from "@/lib/auto-bewerb/schema";
import {
  filterAttachmentsForBundleMode,
  isMergeableIntoPdf,
  mergedBundlePdfFilename,
  orderAttachmentsForMergedBundle,
} from "@/lib/auto-bewerb/pdf-bundle";
import { companyLabel, useAutoBewerb } from "./shared";

/**
 * Step 6 — "Companies and attachments": the clean, READ-ONLY company list.
 *
 * Reflects the Step 1 delivery format (`separate` vs. `merged` single PDF):
 *   - `separate`: individual CV, Cover Letter, and regular Step-3 docs
 *     (`doc_category === "deckblatt"` is excluded completely).
 *   - `merged`: one unified German Bewerbungsmappe PDF in the exact order
 *     (Deckblatt → Lebenslauf → Anschreiben → Zeugnisse → Sprachzertifikat),
 *     plus any non-PDF fallback (e.g. `.docx`) if present.
 */

type Entry = { name: string; kind: "cv" | "letter" | "shared" | "merged"; detail?: string };

function buildSeparateEntries(
  v: AutoBewerbCompanyView,
  attachCv: boolean,
  attachLetter: boolean,
  shared: AutoBewerbAttachmentRow[],
): Entry[] {
  const seen = new Set<string>();
  const out: Entry[] = [];
  const push = (name: string | null | undefined, kind: Entry["kind"]) => {
    const n = (name ?? "").trim();
    if (!n || seen.has(n)) return; // never attach a duplicate filename
    seen.add(n);
    out.push({ name: n, kind });
  };
  if (attachCv) push(v.cvPdfName, "cv");
  if (attachLetter) push(v.letterPdfName, "letter");
  for (const a of shared) push(a.display_name, "shared");
  return out;
}

function buildMergedEntries(
  v: AutoBewerbCompanyView,
  attachCv: boolean,
  attachLetter: boolean,
  shared: AutoBewerbAttachmentRow[],
  candidateName: string,
  t: (path: string) => string,
): Entry[] {
  const buckets = orderAttachmentsForMergedBundle(shared);
  const mergeableDeckblatt = buckets.deckblatt.filter((a) => isMergeableIntoPdf(a.mime_type));
  const mergeableZeugnisse = buckets.zeugnisse.filter((a) => isMergeableIntoPdf(a.mime_type));
  const mergeableSprach = buckets.sprachzertifikat.filter((a) => isMergeableIntoPdf(a.mime_type));
  const unmergeable = shared.filter((a) => !isMergeableIntoPdf(a.mime_type));

  const sections: string[] = [];
  if (mergeableDeckblatt.length > 0) sections.push(t("autoBewerb.bundleSecDeckblatt"));
  if (attachCv && v.cv) sections.push(t("autoBewerb.bundleSecCv"));
  if (attachLetter && v.letter) sections.push(t("autoBewerb.bundleSecLetter"));
  if (mergeableZeugnisse.length > 0) sections.push(t("autoBewerb.bundleSecZeugnisse"));
  if (mergeableSprach.length > 0) sections.push(t("autoBewerb.bundleSecSprach"));

  const out: Entry[] = [];
  if (sections.length > 0) {
    out.push({
      name: mergedBundlePdfFilename(candidateName || v.cv?.personal.fullName),
      kind: "merged",
      detail: sections.join(" → "),
    });
  }
  for (const extra of unmergeable) {
    out.push({ name: extra.display_name, kind: "shared" });
  }
  return out;
}

export function AttachmentManifest({ footer }: { footer?: ReactNode }) {
  const { ws, attachmentBundleMode = "separate" } = useAutoBewerb();
  const { t } = useI18n();
  const s = ws.emailSettings; // null = legacy (per-company flags)

  if (ws.companies.length === 0) return null;

  const isMerged = attachmentBundleMode === "merged";
  const activeShared = filterAttachmentsForBundleMode(ws.attachments, attachmentBundleMode);

  const kindLabel = (k: Entry["kind"]) =>
    k === "merged"
      ? t("autoBewerb.bundleModeMerged")
      : k === "cv"
        ? t("autoBewerb.attachCvPdf")
        : k === "letter"
          ? t("autoBewerb.attachLetterPdf")
          : t("autoBewerb.attachSharedDocs");

  const rows = ws.companies.map((v) => {
    const attachCv = s ? s.attachCv : v.company.email_attach_cv;
    const attachLetter = s ? s.attachLetter : v.company.email_attach_letter;
    // The recipient is ALWAYS the company's own verified address (legacy
    // manual value → the ad's extracted applicationEmail) — the removed
    // shared-recipient override is never consulted here or in the engine.
    const dest = resolveAutoBewerbRecipient("", v.company.recipient_email, v.company.ad_extracted);
    const entries = isMerged
      ? buildMergedEntries(v, attachCv, attachLetter, activeShared, ws.candidateName, t)
      : buildSeparateEntries(v, attachCv, attachLetter, activeShared);
    const missing: string[] = [];
    if (!dest) missing.push(t("autoBewerb.missingRecipientStep2"));
    if (attachCv && !v.cv) missing.push(t("autoBewerb.missingCv"));
    if (attachLetter && !v.letter) missing.push(t("autoBewerb.missingLetter"));
    return { v, dest, entries, missing, count: entries.length };
  });
  const total = rows.reduce((n, r) => n + r.count, 0);

  return (
    <section className="rounded-2xl border border-line bg-surface p-4 shadow-sm sm:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-line/60 pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-[15px] font-bold text-ink">{t("autoBewerb.companiesTitle")}</h3>
          <span
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
              isMerged
                ? "border-accent/35 bg-accent-soft/50 text-accent"
                : "border-line bg-surface-2 text-muted"
            }`}
          >
            {isMerged ? <FileStack size={11} /> : <FileText size={11} />}
            {isMerged ? t("autoBewerb.bundleModeMerged") : t("autoBewerb.bundleModeSeparate")}
          </span>
        </div>
        <span className="rounded-full border border-line bg-surface-2 px-2.5 py-0.5 text-xs font-semibold text-ink-soft">
          {t("autoBewerb.manifestTotal", { count: total })}
        </span>
      </div>
      <p className="text-xs text-muted">
        {isMerged ? t("autoBewerb.bundleModeMergedHint") : t("autoBewerb.companiesHint")}
      </p>

      {/* Column header (desktop); on mobile the two columns stack */}
      <div className="mt-4 hidden grid-cols-[minmax(0,5fr)_minmax(0,7fr)] gap-4 border-b border-line pb-2 text-xs font-semibold text-muted sm:grid">
        <span>{t("autoBewerb.companiesColCompany")}</span>
        <span>{t("autoBewerb.companiesColAttachments")}</span>
      </div>

      <ul className="divide-y divide-line">
        {rows.map((r) => {
          const { name, job } = companyLabel(r.v.company);
          return (
            <li key={r.v.company.id} className="grid grid-cols-1 gap-2 py-3 sm:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] sm:gap-4">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-line bg-surface-2">
                  <Building2 size={16} className="text-accent" strokeWidth={1.8} />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold text-ink">{name}</span>
                  {job ? <span className="block truncate text-xs text-muted">{job}</span> : null}
                  {r.dest ? (
                    // READ-ONLY verified recipient (never an input, never overridable):
                    <span className="mt-0.5 flex items-center gap-1.5 text-xs text-muted">
                      <Mail size={12} className="shrink-0 text-faint" />
                      <span className="truncate">{r.dest}</span>
                      <CheckCircle2 size={12} className="shrink-0 text-success" aria-label={t("autoBewerb.recipientVerified")} />
                      <span className="sr-only">{t("autoBewerb.recipientVerified")}</span>
                    </span>
                  ) : null}
                </span>
              </div>

              <div className="min-w-0">
                {r.entries.length > 0 ? (
                  <div className="flex flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {r.entries.map((e) => (
                        <span
                          key={`${e.kind}-${e.name}`}
                          title={e.detail ? `${kindLabel(e.kind)}: ${e.detail}` : kindLabel(e.kind)}
                          className={`flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium ${
                            e.kind === "merged"
                              ? "border-accent/35 bg-accent-soft/45 text-ink"
                              : "border-line bg-surface-2 text-ink-soft"
                          }`}
                        >
                          {e.kind === "merged" ? (
                            <FileStack size={12} className="shrink-0 text-accent" />
                          ) : (
                            <FileText size={12} className="shrink-0 text-faint" />
                          )}
                          <span className="max-w-[240px] truncate">{e.name}</span>
                        </span>
                      ))}
                    </div>
                    {r.entries[0]?.detail && (
                      <p className="text-[11px] leading-4 text-muted">
                        {r.entries[0].detail}
                      </p>
                    )}
                  </div>
                ) : (
                  <span className="text-xs text-muted">{t("autoBewerb.noAttachments")}</span>
                )}
                {r.missing.length > 0 && (
                  <p className="mt-1.5 flex items-center gap-1.5 text-xs font-semibold leading-5 text-warning">
                    <AlertTriangle size={12} className="shrink-0" />
                    {r.missing.join(" · ")}
                  </p>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      {footer && <div className="mt-3">{footer}</div>}
    </section>
  );
}
