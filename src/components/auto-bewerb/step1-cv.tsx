"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  Briefcase,
  CheckCircle2,
  ChevronDown,
  FilePlus2,
  Files,
  FileStack,
  FileText,
  Globe,
  GraduationCap,
  Image as ImageIcon,
  Pencil,
  RefreshCw,
  ScanSearch,
  Trash2,
  UserCheck,
} from "lucide-react";
import { Button, Modal } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { optimizeSupportingDocument } from "@/lib/auto-bewerb/document-compress";
import { isDeckblattAttachment } from "@/lib/auto-bewerb/pdf-bundle";
import { saveProfileExtractAction } from "@/app/auto-bewerb/actions";
import { SignatureUpload } from "./signature-upload";
import { Note, SectionCard, useAutoBewerb } from "./shared";

const PHOTO_ACCEPT = ".jpg,.jpeg,.png,.webp";
const DECKBLATT_ACCEPT = ".pdf,.png,.jpg,.jpeg";
const PHOTO_MAX_BYTES = 5 * 1024 * 1024;
/** Client pre-check only — the server re-validates from magic bytes. */
const PHOTO_CLIENT_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);
/**
 * Same-origin, cookie-authenticated preview (private bucket, no public
 * URL, no blob-URL lifecycle). The upload timestamp in the query is the
 * cache-buster — it changes on every upload/replace, and the server
 * answers `no-store`, so a replaced photo can never render a stale cached
 * image. `attempt` re-busts on explicit retry after a load failure.
 */
const photoPreviewUrl = (uploadedAt: string, attempt = 0) =>
  `/api/auto-bewerb/profile-photo?ts=${encodeURIComponent(uploadedAt)}${attempt > 0 ? `&r=${attempt}` : ""}`;

/**
 * The uploaded photo, with an explicit failure state: a retrieval error
 * (expired session, storage hiccup) renders a clean placeholder + Retry —
 * never the browser's broken-image icon. Mount per upload timestamp
 * (`key={uploadedAt}` upstream) so a replace/reset re-arms the loader and
 * a removed photo unmounts the whole card state.
 */
export function ProfilePhotoImage({ uploadedAt, alt }: { uploadedAt: string; alt: string }) {
  const { t } = useI18n();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  if (failed) {
    return (
      <div className="flex h-36 w-28 shrink-0 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-line bg-surface-2/40 p-2 text-center">
        <AlertTriangle size={18} className="text-danger" />
        <Button
          variant="secondary"
          size="sm"
          onClick={() => {
            setFailed(false);
            setAttempt((a) => a + 1);
          }}
        >
          <RefreshCw size={12} /> {t("autoBewerb.retry")}
        </Button>
      </div>
    );
  }
  return (
    <img
      src={photoPreviewUrl(uploadedAt, attempt)}
      alt={alt}
      onError={() => setFailed(true)}
      className="h-36 w-28 shrink-0 rounded-2xl border border-line bg-surface-2 object-cover"
    />
  );
}

/** Compact byte size (de-style). */
function fmtSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.ceil(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function fmtDate(iso: string, locale: string): string {
  try {
    return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));
  } catch {
    return iso;
  }
}

/**
 * Step 1 — CV profile auto-synced from the Bewerbung Scanner (`/bewerbung-scanner`),
 * application target mode (`Ausbildung` vs. `Arbeit`), attachment delivery format
 * (`separate` vs. `merged` single PDF with optional Deckblatt upload), optional
 * profile photo, and global signature.
 *
 * Single source of truth: users fill in their detailed CV data ONCE on
 * `/bewerbung-scanner`; Step 1 loads it automatically with zero duplicate form
 * state and guides new users straight to `/bewerbung-scanner`.
 */
export function Step1Cv() {
  const {
    ws,
    refresh,
    notify,
    patchWs,
    syncing,
    applicationMode = "ausbildung",
    setApplicationMode,
    applyingFromAbroad = false,
    setApplyingFromAbroad,
    attachmentBundleMode = "separate",
    setAttachmentBundleMode,
  } = useAutoBewerb();
  const { t, lang } = useI18n();
  const locale = { de: "de-DE", en: "en-GB", fr: "fr-FR", ar: "ar-EG" }[lang] ?? "de-DE";
  const photoInput = useRef<HTMLInputElement>(null);
  const photoReplaceInput = useRef<HTMLInputElement>(null);
  const deckblattInput = useRef<HTMLInputElement>(null);

  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [confirmPhotoRemove, setConfirmPhotoRemove] = useState(false);
  const [removingPhoto, setRemovingPhoto] = useState(false);
  const [deckblattBusy, setDeckblattBusy] = useState(false);
  const [deckblattError, setDeckblattError] = useState<string | null>(null);
  const [profileExpanded, setProfileExpanded] = useState(false);

  const profile = ws.profile;
  const extracted = profile?.extracted ?? null;
  const deckblattAttachments = ws.attachments.filter(isDeckblattAttachment);
  const currentDeckblatt = deckblattAttachments[deckblattAttachments.length - 1] ?? null;

  // --- optional Deckblatt upload (ONLY used & visible in merged PDF mode) --
  const onDeckblattFile = async (file: File | undefined | null) => {
    if (!file) return;
    setDeckblattError(null);
    setDeckblattBusy(true);
    try {
      const optimized = await optimizeSupportingDocument(file);
      const previousIds = deckblattAttachments.map((a) => a.id);
      const fd = new FormData();
      fd.append("file", optimized.file);
      fd.append("category", "deckblatt");
      const res = await fetch("/api/auto-bewerb/upload-document", { method: "POST", body: fd });
      const data = (await res.json().catch(() => ({}))) as { error?: string; attachment?: { id?: string } };
      if (!res.ok) {
        setDeckblattError(data.error ?? t("autoBewerb.uploadError"));
        return;
      }
      // Replace mode: clean up any older deckblatt attachment so only the
      // newest Deckblatt is merged as Page 1 (zero duplicate storage rows).
      const newId = data.attachment?.id;
      for (const oldId of previousIds) {
        if (oldId && oldId !== newId) {
          await fetch("/api/auto-bewerb/upload-document", {
            method: "DELETE",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ attachmentId: oldId }),
          }).catch(() => undefined);
        }
      }
      await refresh();
      notify("success", t("autoBewerb.saved"));
    } catch {
      setDeckblattError(t("autoBewerb.uploadError"));
    } finally {
      setDeckblattBusy(false);
      if (deckblattInput.current) deckblattInput.current.value = "";
    }
  };

  const onDeckblattRemove = async () => {
    const ids = deckblattAttachments.map((a) => a.id);
    if (ids.length === 0) return;
    setDeckblattBusy(true);
    setDeckblattError(null);
    patchWs?.((prev) => ({
      ...prev,
      attachments: prev.attachments.filter((a) => !isDeckblattAttachment(a)),
    }));
    try {
      for (const id of ids) {
        await fetch("/api/auto-bewerb/upload-document", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ attachmentId: id }),
        });
      }
      notify("success", t("autoBewerb.saved"));
      void refresh(true);
    } catch {
      notify("error", t("autoBewerb.saveError"));
      void refresh(true);
    } finally {
      setDeckblattBusy(false);
    }
  };

  // --- profile photo (optional — the workflow continues without one) ------
  const photo = ws.photo;

  const onPhotoFile = async (file: File | undefined | null) => {
    if (!file) return;
    setPhotoError(null);
    if (!PHOTO_CLIENT_MIME.has(file.type)) {
      setPhotoError(t("autoBewerb.photoErrorType"));
      return;
    }
    if (file.size > PHOTO_MAX_BYTES) {
      setPhotoError(t("autoBewerb.photoErrorSize"));
      return;
    }
    setPhotoBusy(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/auto-bewerb/profile-photo", { method: "POST", body: fd });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setPhotoError(data.error ?? t("autoBewerb.photoErrorUpload"));
      } else {
        await refresh();
        notify("success", t("autoBewerb.saved"));
      }
    } catch {
      setPhotoError(t("autoBewerb.photoErrorUpload"));
    } finally {
      setPhotoBusy(false);
      if (photoInput.current) photoInput.current.value = "";
      if (photoReplaceInput.current) photoReplaceInput.current.value = "";
    }
  };

  const onPhotoRemove = async () => {
    setConfirmPhotoRemove(false);
    patchWs?.((prev) => ({ ...prev, photo: null }));
    setRemovingPhoto(true);
    try {
      const res = await fetch("/api/auto-bewerb/profile-photo", { method: "DELETE" });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        notify("error", data.error ?? t("autoBewerb.photoErrorRemove"));
        void refresh(true);
        return;
      }
      notify("success", t("autoBewerb.saved"));
      void refresh(true);
    } catch {
      notify("error", t("autoBewerb.photoErrorRemove"));
      void refresh(true);
    } finally {
      setRemovingPhoto(false);
    }
  };

  const profileHasExtraDetails = Boolean(
    extracted &&
      (extracted.summary ||
        extracted.experience.length > 0 ||
        extracted.education.length > 0 ||
        extracted.skills.technical.length > 0 ||
        extracted.skills.soft.length > 0 ||
        extracted.skills.software_tools.length > 0 ||
        extracted.skills.it.length > 0 ||
        extracted.languages.length > 0),
  );

  const profileFacts = extracted
    ? [
        { label: t("autoBewerb.fullName"), value: extracted.candidate.full_name },
        {
          label: t("autoBewerb.manualProfessionalTitle").replace(" *", ""),
          value: extracted.target_roles?.[0]?.role ?? extracted.preferences?.preferred_job_titles?.[0],
        },
        { label: t("autoBewerb.email"), value: extracted.candidate.contact.email },
        { label: t("autoBewerb.phone"), value: extracted.candidate.contact.phone },
        {
          label: t("autoBewerb.currentLocation"),
          value: extracted.candidate.current_location ?? extracted.candidate.location,
        },
        { label: t("autoBewerb.nationality").replace(" *", ""), value: extracted.candidate.nationality },
        { label: t("autoBewerb.dateOfBirth").replace(" *", ""), value: extracted.candidate.date_of_birth },
        {
          label: t("autoBewerb.gender"),
          value:
            extracted.candidate.gender === "male"
              ? t("autoBewerb.genderMale")
              : extracted.candidate.gender === "female"
                ? t("autoBewerb.genderFemale")
                : null,
        },
        { label: t("autoBewerb.drivingLicense").replace(" *", ""), value: extracted.candidate.driving_license },
      ].filter((item) => Boolean(item.value))
    : [];

  return (
    <div className="space-y-4">
      <input ref={photoInput} type="file" accept={PHOTO_ACCEPT} className="hidden" onChange={(e) => void onPhotoFile(e.target.files?.[0])} />
      <input ref={photoReplaceInput} type="file" accept={PHOTO_ACCEPT} className="hidden" onChange={(e) => void onPhotoFile(e.target.files?.[0])} />
      <input ref={deckblattInput} type="file" accept={DECKBLATT_ACCEPT} className="hidden" onChange={(e) => void onDeckblattFile(e.target.files?.[0])} />

      {/* 1 — Unified Candidate Profile (auto-synced from /bewerbung-scanner) */}
      <SectionCard
        title={t("autoBewerb.manualFillTitle")}
        icon="user"
        aside={
          profile && extracted ? (
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href="/bewerbung-scanner"
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-ink transition-colors hover:border-accent/40 hover:bg-surface-2"
              >
                <Pencil size={13} />
                <span>{t("autoBewerb.scannerEditButton")}</span>
              </Link>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void refresh()}
                disabled={syncing}
                aria-label={t("autoBewerb.scannerRefreshButton")}
              >
                <RefreshCw size={14} className={syncing ? "animate-spin" : undefined} />
                <span className="hidden sm:inline">{t("autoBewerb.scannerRefreshButton")}</span>
              </Button>
            </div>
          ) : undefined
        }
      >
        {!profile || !extracted ? (
          <div className="flex flex-col items-center gap-3.5 rounded-2xl border-2 border-dashed border-accent/35 bg-accent-soft/10 px-5 py-8 text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft text-accent">
              <ScanSearch size={22} strokeWidth={1.7} />
            </span>
            <div className="max-w-lg space-y-1">
              <h3 className="text-sm font-bold text-ink sm:text-base">
                {t("autoBewerb.scannerMissingTitle")}
              </h3>
              <p className="text-xs leading-5 text-muted sm:text-sm">
                {t("autoBewerb.scannerMissingDesc")}
              </p>
            </div>
            <Link
              href="/bewerbung-scanner"
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-white shadow-sm transition-all hover:opacity-95 active:scale-[0.98] sm:text-sm"
            >
              <ScanSearch size={15} />
              <span>{t("autoBewerb.scannerOpenButton")}</span>
              <ArrowUpRight size={14} />
            </Link>
          </div>
        ) : (
          <div className="space-y-3.5">
            {/* Compact sync strip */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-success-soft px-2.5 py-0.5 text-[11px] font-semibold text-success">
                  <CheckCircle2 size={13} />
                  {t("autoBewerb.scannerLinkedBadge")}
                </span>
                <span className="text-muted">
                  {t("autoBewerb.manualUpdatedAt")}: {fmtDate(profile.analyzedAt, locale)}
                </span>
              </div>
              {profileHasExtraDetails && (
                <button
                  type="button"
                  onClick={() => setProfileExpanded((v) => !v)}
                  aria-expanded={profileExpanded}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-accent transition-colors hover:bg-accent-soft/50"
                >
                  <span>{profileExpanded ? t("autoBewerb.detailsHide") : t("autoBewerb.detailsToggle")}</span>
                  <ChevronDown
                    size={14}
                    className={`transition-transform duration-150 ${profileExpanded ? "rotate-180" : ""}`}
                  />
                </button>
              )}
            </div>

            {/* Core verified facts in a crisp 3-column grid */}
            {profileFacts.length > 0 && (
              <div className="grid gap-x-5 gap-y-2.5 rounded-xl border border-line/70 bg-surface-2/35 p-3.5 sm:grid-cols-2 lg:grid-cols-3">
                {profileFacts.map((fact) => (
                  <MetaLine key={fact.label} label={fact.label} value={fact.value} />
                ))}
              </div>
            )}

            {/* Collapsible extended CV profile details */}
            {profileExpanded && profileHasExtraDetails && (
              <div className="space-y-3 rounded-xl border border-line/70 bg-surface p-3.5 text-sm">
                {extracted.summary && (
                  <div>
                    <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-faint">
                      {t("autoBewerb.summarySection").replace(" *", "")}
                    </p>
                    <p className="whitespace-pre-line text-xs leading-5 text-ink-soft sm:text-sm">{extracted.summary}</p>
                  </div>
                )}
                <ReadOnlyList
                  label={t("autoBewerb.experienceSection")}
                  items={extracted.experience.map((e) =>
                    [e.job_title, e.company, e.location, [e.start_date, e.end_date].filter(Boolean).join(" – ")].filter(Boolean).join(" · "),
                  )}
                />
                <ReadOnlyList
                  label={t("autoBewerb.educationSection")}
                  items={extracted.education.map((e) =>
                    [
                      e.degree,
                      e.school ?? e.university,
                      e.field_of_study,
                      [e.start_date, e.graduation_year ? String(e.graduation_year) : ""].filter(Boolean).join(" – "),
                    ]
                      .filter(Boolean)
                      .join(" · "),
                  )}
                />
                <ReadOnlyList
                  label={t("autoBewerb.skillsSection")}
                  items={[...extracted.skills.technical, ...extracted.skills.soft, ...extracted.skills.software_tools, ...extracted.skills.it]}
                />
                <ReadOnlyList
                  label={t("autoBewerb.languagesSection")}
                  items={extracted.languages.map((l) => `${l.language}${l.level ? ` (${l.level})` : ""}`)}
                />
              </div>
            )}
          </div>
        )}
      </SectionCard>

      {/* 2 — Application Target & Attachment Format (clean 2-column settings grid) */}
      <SectionCard title={t("autoBewerb.modeSelectorTitle")} icon="spark">
        <div className="grid gap-4 lg:grid-cols-2">
          {/* Left: Ausbildung vs Arbeit + Abroad toggle */}
          <div className="space-y-3 rounded-xl border border-line/80 bg-surface-2/30 p-3.5">
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
              <div
                role="radiogroup"
                aria-label={t("autoBewerb.modeSelectorTitle")}
                className="inline-grid w-full grid-cols-2 gap-1 rounded-xl border border-line bg-surface p-1"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={applicationMode === "ausbildung"}
                  onClick={() => setApplicationMode?.("ausbildung")}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
                    applicationMode === "ausbildung"
                      ? "bg-accent text-white shadow-sm"
                      : "text-ink-soft hover:bg-surface-2 hover:text-ink"
                  }`}
                >
                  <GraduationCap size={14} />
                  <span>{t("autoBewerb.modeAusbildung")}</span>
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={applicationMode === "arbeit"}
                  onClick={() => setApplicationMode?.("arbeit")}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
                    applicationMode === "arbeit"
                      ? "bg-accent text-white shadow-sm"
                      : "text-ink-soft hover:bg-surface-2 hover:text-ink"
                  }`}
                >
                  <Briefcase size={14} />
                  <span>{t("autoBewerb.modeJob")}</span>
                </button>
              </div>
            </div>
            <p className="text-[11px] leading-4 text-muted">
              {applicationMode === "arbeit"
                ? t("autoBewerb.modeJobHint")
                : t("autoBewerb.modeAusbildungHint")}
            </p>
            {extracted && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface px-3 py-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink">
                  <UserCheck size={13} className="shrink-0 text-accent" />
                  {t("autoBewerb.gender")}
                </span>
                <div
                  role="radiogroup"
                  aria-label={t("autoBewerb.gender")}
                  className="inline-grid grid-cols-2 gap-1 rounded-lg border border-line bg-surface-2/60 p-0.5"
                >
                  {(["male", "female"] as const).map((g) => {
                    const active = extracted.candidate.gender === g;
                    return (
                      <button
                        key={g}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => {
                          if (active) return;
                          const updated = {
                            ...extracted,
                            candidate: { ...extracted.candidate, gender: g },
                          };
                          patchWs?.((prev) =>
                            prev.profile
                              ? { ...prev, profile: { ...prev.profile, extracted: updated } }
                              : prev,
                          );
                          void saveProfileExtractAction(updated).then((res) => {
                            if (res.ok) notify("success", t("autoBewerb.saved"));
                            else notify("error", t("autoBewerb.saveError"));
                          });
                        }}
                        className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-all ${
                          active
                            ? "bg-accent text-white shadow-sm"
                            : "text-ink-soft hover:bg-surface hover:text-ink"
                        }`}
                      >
                        {g === "male" ? t("autoBewerb.genderMale") : t("autoBewerb.genderFemale")}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-line bg-surface px-3 py-2 transition-colors hover:border-accent/40">
              <input
                type="checkbox"
                checked={applyingFromAbroad}
                onChange={(e) => setApplyingFromAbroad?.(e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-accent)]"
              />
              <span className="min-w-0">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                  <Globe size={13} className="shrink-0 text-accent" />
                  {t("autoBewerb.abroadToggleLabel")}
                </span>
                <span className="mt-0.5 block text-[11px] leading-4 text-muted">
                  {t("autoBewerb.abroadToggleHint")}
                </span>
              </span>
            </label>
          </div>

          {/* Right: Attachment delivery format (Separate vs Merged Single PDF) */}
          <div className="space-y-3 rounded-xl border border-line/80 bg-surface-2/30 p-3.5">
            <p className="flex items-center gap-1.5 text-xs font-bold text-ink">
              <FileStack size={14} className="shrink-0 text-accent" />
              {t("autoBewerb.bundleModeTitle")}
            </p>
            <div
              role="radiogroup"
              aria-label={t("autoBewerb.bundleModeTitle")}
              className="inline-grid w-full grid-cols-2 gap-1 rounded-xl border border-line bg-surface p-1"
            >
              <button
                type="button"
                role="radio"
                aria-checked={attachmentBundleMode === "separate"}
                onClick={() => setAttachmentBundleMode?.("separate")}
                className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
                  attachmentBundleMode === "separate"
                    ? "bg-accent text-white shadow-sm"
                    : "text-ink-soft hover:bg-surface-2 hover:text-ink"
                }`}
              >
                <Files size={14} />
                <span>{t("autoBewerb.bundleModeSeparate")}</span>
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={attachmentBundleMode === "merged"}
                onClick={() => setAttachmentBundleMode?.("merged")}
                className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
                  attachmentBundleMode === "merged"
                    ? "bg-accent text-white shadow-sm"
                    : "text-ink-soft hover:bg-surface-2 hover:text-ink"
                }`}
              >
                <FileStack size={14} />
                <span>{t("autoBewerb.bundleModeMerged")}</span>
              </button>
            </div>
            <p className="text-[11px] leading-4 text-muted">
              {attachmentBundleMode === "merged"
                ? t("autoBewerb.bundleModeMergedHint")
                : t("autoBewerb.bundleModeSeparateHint")}
            </p>
          </div>
        </div>

        {/* ONLY shown when the user selects Unified Single PDF mode */}
        {attachmentBundleMode === "merged" && (
          <div className="mt-4 space-y-3 border-t border-line pt-4">
            {/* Visual German order strip */}
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
              <span className="text-muted">{t("autoBewerb.bundleOrderLabel")}:</span>
              {[
                `1. ${t("autoBewerb.bundleSecDeckblatt")}`,
                `2. ${t("autoBewerb.bundleSecCv")}`,
                `3. ${t("autoBewerb.bundleSecLetter")}`,
                `4. ${t("autoBewerb.bundleSecZeugnisse")}`,
                `5. ${t("autoBewerb.bundleSecSprach")}`,
              ].map((label) => (
                <span
                  key={label}
                  className="rounded-full border border-accent/25 bg-accent-soft/45 px-2.5 py-0.5 text-ink-soft"
                >
                  {label}
                </span>
              ))}
            </div>

            {/* Dedicated Deckblatt upload slot (exclusive to merged mode) */}
            <div className="rounded-xl border border-dashed border-accent/35 bg-accent-soft/15 p-3.5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 text-xs font-bold text-ink">
                    <FileText size={13} className="shrink-0 text-accent" />
                    {t("autoBewerb.deckblattUploadTitle")}
                  </p>
                  <p className="mt-0.5 text-[11px] leading-4 text-muted">
                    {t("autoBewerb.deckblattUploadHint")}
                  </p>
                </div>
                <Link
                  href="/dashboard/deckblatt"
                  className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-accent hover:underline"
                >
                  {t("autoBewerb.deckblattStudioLink")}
                  <ArrowUpRight size={12} />
                </Link>
              </div>

              {currentDeckblatt ? (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-success/30 bg-surface px-3 py-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <FileText size={15} className="shrink-0 text-success" />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-ink">
                        {currentDeckblatt.display_name}
                      </p>
                      <p className="text-[11px] text-muted">
                        {fmtSize(currentDeckblatt.size_bytes)} · {t("autoBewerb.deckblattReadyTag")}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={deckblattBusy}
                      onClick={() => deckblattInput.current?.click()}
                    >
                      <RefreshCw size={12} />
                      {t("autoBewerb.deckblattReplaceButton")}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={deckblattBusy}
                      onClick={() => void onDeckblattRemove()}
                      aria-label={t("autoBewerb.deckblattRemoveButton")}
                    >
                      <Trash2 size={13} />
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={deckblattBusy}
                    onClick={() => deckblattInput.current?.click()}
                  >
                    <FilePlus2 size={14} />
                    {deckblattBusy
                      ? t("autoBewerb.uploading")
                      : t("autoBewerb.deckblattUploadButton")}
                  </Button>
                  <span className="text-[11px] text-muted">
                    {t("autoBewerb.deckblattFormatHint")}
                  </span>
                </div>
              )}

              {deckblattError && (
                <p className="mt-2 text-xs font-semibold text-danger">{deckblattError}</p>
              )}
            </div>
          </div>
        )}
      </SectionCard>

      {/* 3 — Side-by-side Optional Media: Profile Photo + Handwritten Signature */}
      <div className="grid gap-4 lg:grid-cols-2">
        {/* Profile photo — optional, automatically used in every generated CV */}
        <SectionCard title={`${t("autoBewerb.photoTitle")} (${t("autoBewerb.photoOptional")})`} className="flex flex-col">
          {!ws.photoSupported ? (
            <Note kind="info">{t("autoBewerb.photoSetupPending")}</Note>
          ) : photo ? (
            <div className="flex flex-wrap items-center gap-4">
              {/* key = upload timestamp: a replace remounts (fresh cache-
                  buster + reset failure state); a remove unmounts it. */}
              <ProfilePhotoImage key={photo.uploadedAt} uploadedAt={photo.uploadedAt} alt={t("autoBewerb.photoTitle")} />
              <div className="min-w-0 flex-1">
                <p className="text-xs leading-5 text-muted">{t("autoBewerb.photoDesc")}</p>
                <p className="mt-1 text-[11px] text-faint">
                  {fmtSize(photo.sizeBytes)} · {t("autoBewerb.photoUploadedAt")}: {fmtDate(photo.uploadedAt, locale)}
                </p>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  <Button variant="secondary" size="sm" onClick={() => photoReplaceInput.current?.click()} disabled={photoBusy}>
                    <RefreshCw size={13} className={photoBusy ? "animate-spin" : undefined} />
                    {photoBusy ? t("autoBewerb.photoUploading") : t("autoBewerb.photoReplace")}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setConfirmPhotoRemove(true)} disabled={photoBusy || removingPhoto}>
                    <Trash2 size={13} />
                    {t("autoBewerb.photoRemove")}
                  </Button>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex flex-1 flex-col">
              <p className="mb-3 text-xs leading-5 text-muted">{t("autoBewerb.photoDesc")}</p>
              <button
                type="button"
                onClick={() => photoInput.current?.click()}
                disabled={photoBusy}
                className="flex w-full flex-1 flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-line-strong bg-surface-2/40 px-4 py-6 text-center transition-colors hover:border-accent hover:bg-accent-soft/25 disabled:opacity-60"
              >
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent-soft text-accent">
                  {photoBusy ? <RefreshCw size={18} className="animate-spin" /> : <ImageIcon size={18} strokeWidth={1.7} />}
                </span>
                <span className="text-xs font-bold text-ink">{photoBusy ? t("autoBewerb.photoUploading") : t("autoBewerb.photoUploadButton")}</span>
                <span className="text-[11px] text-muted">{t("autoBewerb.photoFormats")}</span>
              </button>
              {photoError && (
                <div className="mt-3">
                  <Note kind="error">{photoError}</Note>
                </div>
              )}
            </div>
          )}
        </SectionCard>

        {/* Signature — one global upload, applied to every cover letter */}
        <SignatureUpload />
      </div>

      <Modal open={confirmPhotoRemove} onClose={() => !removingPhoto && setConfirmPhotoRemove(false)} title={t("autoBewerb.photoRemoveTitle")}>
        <p className="text-sm leading-6 text-muted">{t("autoBewerb.photoRemoveBody")}</p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setConfirmPhotoRemove(false)} disabled={removingPhoto}>
            {t("common.cancel")}
          </Button>
          <Button variant="secondary" className="border-danger/40 text-danger hover:bg-danger-soft" onClick={() => void onPhotoRemove()} disabled={removingPhoto}>
            {t("autoBewerb.photoRemove")}
          </Button>
        </div>
      </Modal>
    </div>
  );
}

function MetaLine({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div className="min-w-0">
      <p className="text-[10px] font-semibold uppercase tracking-wide text-faint">{label}</p>
      <p className="truncate text-xs font-semibold text-ink sm:text-sm">{value || "—"}</p>
    </div>
  );
}

function ReadOnlyList({ label, items }: { label: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div>
      <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-faint">{label}</p>
      <div className="flex flex-wrap gap-1.5">
        {items.map((it, i) => (
          <span key={i} className="rounded-full bg-surface-2 px-2.5 py-0.5 text-xs font-medium text-ink-soft">
            {it}
          </span>
        ))}
      </div>
    </div>
  );
}
