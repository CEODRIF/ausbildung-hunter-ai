"use client";

import { useRef, useState } from "react";
import {
  AlertTriangle,
  Briefcase,
  CheckCircle2,
  ClipboardEdit,
  FileText,
  Globe,
  GraduationCap,
  Image as ImageIcon,
  Pencil,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { Button, Input, Modal, Textarea } from "@/components/ui";
import { EmptyState } from "@/components/ui/feedback";
import { useI18n } from "@/lib/i18n";
import type { CandidateProfile } from "@/lib/bewerbung-schema";
import {
  createEmptyManualProfile,
  validateManualProfile,
  type ManualProfileMissingField,
} from "@/lib/auto-bewerb/manual-profile";
import {
  deleteProfileAction,
  saveProfileExtractAction,
} from "@/app/auto-bewerb/actions";
import { SignatureUpload } from "./signature-upload";
import { Note, SectionCard, useAutoBewerb, useSaveFlash } from "./shared";

const PHOTO_ACCEPT = ".jpg,.jpeg,.png,.webp";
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

const MISSING_LABEL_KEY: Record<ManualProfileMissingField, string> = {
  full_name: "autoBewerb.fullName",
  professional_title: "autoBewerb.manualProfessionalTitle",
  gender: "autoBewerb.gender",
  email: "autoBewerb.email",
  phone: "autoBewerb.phone",
  location: "autoBewerb.currentLocation",
  nationality: "autoBewerb.nationality",
  date_of_birth: "autoBewerb.dateOfBirth",
  driving_license: "autoBewerb.drivingLicense",
  summary: "autoBewerb.summarySection",
  experience: "autoBewerb.experienceSection",
  education: "autoBewerb.educationSection",
  skills: "autoBewerb.skillsSection",
  languages: "autoBewerb.languagesSection",
};

/**
 * Step 1 — Manual CV profile entry + verification + review (plus optional
 * profile photo and signature).
 *
 * Replaces automatic CV upload/AI parsing with a mandatory, structured manual
 * form matching the standard German CV layout so every downstream tailored CV
 * (Step 4) and cover letter (Step 5) uses 100% accurate, user-verified facts.
 */
export function Step1Cv() {
  const {
    ws,
    refresh,
    notify,
    goToStep,
    patchWs,
    applicationMode = "ausbildung",
    setApplicationMode,
    applyingFromAbroad = false,
    setApplyingFromAbroad,
  } = useAutoBewerb();
  const { t, lang } = useI18n();
  const locale = { de: "de-DE", en: "en-GB", fr: "fr-FR", ar: "ar-EG" }[lang] ?? "de-DE";
  const photoInput = useRef<HTMLInputElement>(null);
  const photoReplaceInput = useRef<HTMLInputElement>(null);

  const [draft, setDraft] = useState<CandidateProfile | null>(null);
  const [missingFields, setMissingFields] = useState<ManualProfileMissingField[]>([]);
  const [saving, setSaving] = useState(false);
  const [saved, flashSaved] = useSaveFlash();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [confirmPhotoRemove, setConfirmPhotoRemove] = useState(false);
  const [removingPhoto, setRemovingPhoto] = useState(false);

  const profile = ws.profile;
  const extracted = profile?.extracted ?? null;

  const startManualFill = () => {
    setMissingFields([]);
    if (extracted) {
      const cloned = structuredClone(extracted);
      if (cloned.experience.length === 0) {
        cloned.experience = createEmptyManualProfile().experience;
      }
      if (cloned.education.length === 0) {
        cloned.education = createEmptyManualProfile().education;
      }
      if (cloned.languages.length === 0) {
        cloned.languages = createEmptyManualProfile().languages;
      }
      setDraft(cloned);
    } else {
      setDraft(createEmptyManualProfile());
    }
  };

  const normalizeDraft = (raw: CandidateProfile): CandidateProfile => {
    const normalized: CandidateProfile = structuredClone(raw);
    normalized.candidate.location = normalized.candidate.current_location ?? normalized.candidate.location ?? null;
    normalized.experience = normalized.experience
      .map((ex) => ({
        ...ex,
        responsibilities: ex.responsibilities.map((r) => r.trim()).filter(Boolean),
      }))
      .filter((ex) => ex.job_title.trim().length > 0 || (ex.company ?? "").trim().length > 0);
    normalized.education = normalized.education.filter(
      (ed) =>
        (ed.degree ?? "").trim().length > 0 ||
        (ed.school ?? ed.university ?? "").trim().length > 0,
    );
    normalized.skills = {
      technical: normalized.skills.technical.map((x) => x.trim()).filter(Boolean),
      software_tools: normalized.skills.software_tools.map((x) => x.trim()).filter(Boolean),
      marketing: normalized.skills.marketing.map((x) => x.trim()).filter(Boolean),
      it: normalized.skills.it.map((x) => x.trim()).filter(Boolean),
      soft: normalized.skills.soft.map((x) => x.trim()).filter(Boolean),
    };
    normalized.languages = normalized.languages.filter((l) => l.language.trim().length > 0);
    normalized.target_roles = (normalized.target_roles ?? []).filter((r) => r.role.trim().length > 0);
    for (const ed of normalized.education) {
      if (typeof ed.graduation_year === "string" && /^\d{4}$/.test(ed.graduation_year.trim())) {
        ed.graduation_year = Number(ed.graduation_year.trim());
      }
    }
    normalized.preferences = {
      ...normalized.preferences,
      target: applicationMode,
    };
    return normalized;
  };

  const saveDraft = async () => {
    if (!draft) return;
    const normalized = normalizeDraft(draft);
    const check = validateManualProfile(normalized);
    if (!check.valid) {
      setMissingFields(check.missing);
      notify("error", t("autoBewerb.manualRequiredNote"));
      return;
    }
    setMissingFields([]);
    setSaving(true);
    const res = await saveProfileExtractAction(normalized);
    setSaving(false);
    if (res.ok) {
      setDraft(null);
      await refresh();
      flashSaved();
      notify("success", t("autoBewerb.saved"));
    } else {
      notify("error", t("autoBewerb.saveError"));
    }
  };

  const onDelete = async () => {
    // INSTANT feedback: close the dialog and clear the profile card at once;
    // a server failure re-reads the workspace so the truth is restored.
    setConfirmDelete(false);
    setDraft(null);
    setMissingFields([]);
    patchWs?.((prev) => ({ ...prev, profile: null }));
    setDeleting(true);
    const res = await deleteProfileAction();
    setDeleting(false);
    if (res.ok) {
      notify("success", t("autoBewerb.saved"));
      void refresh(true);
    } else {
      notify("error", t("autoBewerb.saveError"));
      void refresh(true);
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

  const editing = draft !== null;
  const d = draft;
  const liveValidation = d ? validateManualProfile(d) : null;
  const missingSet = new Set(missingFields);
  const errRing = (field: ManualProfileMissingField) =>
    missingSet.has(field) ? "border-danger ring-1 ring-danger/40" : undefined;

  const setProfessionalTitle = (value: string) => {
    if (!d) return;
    const trimmed = value;
    const rest = (d.target_roles ?? []).slice(1);
    setDraft({
      ...d,
      target_roles: trimmed
        ? [{ role: trimmed, reason: "user_provided", source: "user_provided" }, ...rest]
        : rest,
    });
  };

  return (
    <div className="space-y-5">
      <input ref={photoInput} type="file" accept={PHOTO_ACCEPT} className="hidden" onChange={(e) => void onPhotoFile(e.target.files?.[0])} />
      <input ref={photoReplaceInput} type="file" accept={PHOTO_ACCEPT} className="hidden" onChange={(e) => void onPhotoFile(e.target.files?.[0])} />

      {/* Application target switcher: Ausbildung vs. regular Job (Arbeit) */}
      <SectionCard
        title={t("autoBewerb.modeSelectorTitle")}
        icon="spark"
        className="bg-gradient-to-br from-accent-soft/35 via-surface to-surface"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="max-w-xl text-xs leading-5 text-muted">
            {applicationMode === "arbeit"
              ? t("autoBewerb.modeJobHint")
              : t("autoBewerb.modeAusbildungHint")}
          </p>
          <div
            role="radiogroup"
            aria-label={t("autoBewerb.modeSelectorTitle")}
            className="inline-grid w-full shrink-0 grid-cols-2 gap-1.5 rounded-2xl border border-line bg-surface-2 p-1 sm:w-auto"
          >
            <button
              type="button"
              role="radio"
              aria-checked={applicationMode === "ausbildung"}
              onClick={() => setApplicationMode?.("ausbildung")}
              className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-all ${
                applicationMode === "ausbildung"
                  ? "bg-accent text-white shadow-sm"
                  : "text-ink-soft hover:bg-surface hover:text-ink"
              }`}
            >
              <GraduationCap size={15} />
              <span>{t("autoBewerb.modeAusbildung")}</span>
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={applicationMode === "arbeit"}
              onClick={() => setApplicationMode?.("arbeit")}
              className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-all ${
                applicationMode === "arbeit"
                  ? "bg-accent text-white shadow-sm"
                  : "text-ink-soft hover:bg-surface hover:text-ink"
              }`}
            >
              <Briefcase size={15} />
              <span>{t("autoBewerb.modeJob")}</span>
            </button>
          </div>
        </div>

        {/* Optional: applying from outside Germany (adds dignified relocation readiness) */}
        <label className="mt-3.5 flex cursor-pointer items-start gap-2.5 rounded-2xl border border-line bg-surface/80 px-3.5 py-2.5 transition-colors hover:border-accent/40">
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
      </SectionCard>

      {/* Top card: Manual CV entry CTA or verified status summary */}
      <SectionCard
        title={t("autoBewerb.manualFillTitle")}
        icon="user"
        aside={
          profile && !editing ? (
            <div className="flex items-center gap-2">
              <Button variant="secondary" size="sm" onClick={startManualFill}>
                <Pencil size={14} />
                {t("autoBewerb.manualEditButton")}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(true)}>
                <Trash2 size={14} />
                {t("autoBewerb.cvDeleteButton")}
              </Button>
            </div>
          ) : undefined
        }
      >
        {!profile && !editing ? (
          <div className="flex flex-col items-center gap-4 rounded-3xl border-2 border-dashed border-line-strong bg-surface-2/50 px-6 py-10 text-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-accent-soft text-accent">
              <ClipboardEdit size={26} strokeWidth={1.7} />
            </span>
            <p className="max-w-xl text-sm leading-6 text-muted">{t("autoBewerb.manualFillDesc")}</p>
            <Button variant="primary" size="md" onClick={startManualFill}>
              <ClipboardEdit size={16} />
              {t("autoBewerb.manualFillButton")}
            </Button>
          </div>
        ) : profile && !editing ? (
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
            <span className="inline-flex items-center gap-2 rounded-full bg-success-soft px-3 py-1 text-xs font-semibold text-success">
              <CheckCircle2 size={14} />
              {t("autoBewerb.manualVerifiedBadge")}
            </span>
            {extracted?.candidate.full_name && (
              <span className="font-semibold text-ink">{extracted.candidate.full_name}</span>
            )}
            <span className="text-muted">
              {t("autoBewerb.manualUpdatedAt")}: {fmtDate(profile.analyzedAt, locale)}
            </span>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
            <p className="text-muted">{t("autoBewerb.manualFillDesc")}</p>
            {liveValidation && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface-2 px-3 py-1 text-xs font-semibold text-ink-soft">
                {t("autoBewerb.manualProgressLabel")}:{" "}
                <strong className={liveValidation.valid ? "text-success" : "text-accent"}>
                  {liveValidation.completedSections} / {liveValidation.totalSections}
                </strong>
              </span>
            )}
          </div>
        )}
      </SectionCard>

      {/* Manual entry / edit form */}
      {editing && d && (
        <SectionCard
          title={t("autoBewerb.manualFillTitle")}
          aside={
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setDraft(null);
                  setMissingFields([]);
                }}
              >
                {t("common.cancel")}
              </Button>
              <Button variant="primary" size="sm" onClick={() => void saveDraft()} disabled={saving}>
                {saving ? t("autoBewerb.saving") : saved ? t("autoBewerb.saved") : t("autoBewerb.manualSaveVerifyButton")}
              </Button>
            </div>
          }
        >
          {missingFields.length > 0 && (
            <div className="mb-5">
              <Note kind="error">
                <span className="font-semibold">{t("autoBewerb.manualRequiredNote")}</span>{" "}
                {missingFields.map((f) => t(MISSING_LABEL_KEY[f])).join(" · ")}
              </Note>
            </div>
          )}

          <div className="space-y-6">
            {/* 1. Personal & Contact */}
            <div className="space-y-3">
              <h3 className="text-sm font-bold text-ink">{t("autoBewerb.personalSection")}</h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <Input
                  label={`${t("autoBewerb.fullName")} *`}
                  value={d.candidate.full_name ?? ""}
                  className={errRing("full_name")}
                  onChange={(e) => setDraft({ ...d, candidate: { ...d.candidate, full_name: e.target.value || null } })}
                />
                <Input
                  label={t("autoBewerb.manualProfessionalTitle")}
                  placeholder={t("autoBewerb.professionalTitlePlaceholder")}
                  value={d.target_roles?.[0]?.role ?? ""}
                  className={errRing("professional_title")}
                  onChange={(e) => setProfessionalTitle(e.target.value)}
                />
                <label className="block text-sm">
                  <span className="mb-1.5 block font-medium">{t("autoBewerb.gender")} *</span>
                  <div
                    className={`flex gap-2 rounded-xl ${missingSet.has("gender") ? "p-1 ring-1 ring-danger" : ""}`}
                    role="radiogroup"
                    aria-label={t("autoBewerb.gender")}
                  >
                    {(
                      [
                        ["male", "autoBewerb.genderMale"],
                        ["female", "autoBewerb.genderFemale"],
                      ] as const
                    ).map(([val, key]) => (
                      <button
                        key={val}
                        type="button"
                        role="radio"
                        aria-checked={(d.candidate.gender ?? null) === val}
                        onClick={() => setDraft({ ...d, candidate: { ...d.candidate, gender: val } })}
                        className={`rounded-lg border px-4 py-2 text-sm transition ${
                          (d.candidate.gender ?? null) === val
                            ? "border-accent bg-accent-soft font-semibold text-accent"
                            : "border-line bg-surface text-muted hover:border-line-strong"
                        }`}
                      >
                        {t(key)}
                      </button>
                    ))}
                  </div>
                </label>
                <Input
                  label={`${t("autoBewerb.email")} *`}
                  type="email"
                  value={d.candidate.contact.email ?? ""}
                  className={errRing("email")}
                  onChange={(e) =>
                    setDraft({ ...d, candidate: { ...d.candidate, contact: { ...d.candidate.contact, email: e.target.value || null } } })
                  }
                />
                <Input
                  label={`${t("autoBewerb.phone")} *`}
                  value={d.candidate.contact.phone ?? ""}
                  className={errRing("phone")}
                  onChange={(e) =>
                    setDraft({ ...d, candidate: { ...d.candidate, contact: { ...d.candidate.contact, phone: e.target.value || null } } })
                  }
                />
                <Input
                  label={`${t("autoBewerb.currentLocation")} *`}
                  value={d.candidate.current_location ?? d.candidate.location ?? ""}
                  className={errRing("location")}
                  onChange={(e) =>
                    setDraft({
                      ...d,
                      candidate: { ...d.candidate, current_location: e.target.value || null, location: e.target.value || null },
                    })
                  }
                />
                <Input
                  label={t("autoBewerb.nationality")}
                  placeholder={t("autoBewerb.nationalityPlaceholder")}
                  value={d.candidate.nationality ?? ""}
                  className={errRing("nationality")}
                  onChange={(e) => setDraft({ ...d, candidate: { ...d.candidate, nationality: e.target.value || null } })}
                />
                <Input
                  label={t("autoBewerb.dateOfBirth")}
                  placeholder={t("autoBewerb.dateOfBirthPlaceholder")}
                  value={d.candidate.date_of_birth ?? ""}
                  className={errRing("date_of_birth")}
                  onChange={(e) => setDraft({ ...d, candidate: { ...d.candidate, date_of_birth: e.target.value || null } })}
                />
                <Input
                  label={t("autoBewerb.drivingLicense")}
                  placeholder={t("autoBewerb.drivingLicensePlaceholder")}
                  value={d.candidate.driving_license ?? ""}
                  className={errRing("driving_license")}
                  onChange={(e) => setDraft({ ...d, candidate: { ...d.candidate, driving_license: e.target.value || null } })}
                />
                <Input
                  label={`LinkedIn (${t("autoBewerb.optionalLabel")})`}
                  value={d.candidate.contact.linkedin ?? ""}
                  onChange={(e) =>
                    setDraft({ ...d, candidate: { ...d.candidate, contact: { ...d.candidate.contact, linkedin: e.target.value || null } } })
                  }
                />
              </div>
            </div>

            {/* 2. Profil / Summary */}
            <div className="space-y-2">
              <h3 className="text-sm font-bold text-ink">{t("autoBewerb.summarySection")}</h3>
              <Textarea
                rows={4}
                placeholder={t("autoBewerb.summaryPlaceholder")}
                value={d.summary ?? ""}
                className={errRing("summary")}
                onChange={(e) => setDraft({ ...d, summary: e.target.value || null })}
              />
            </div>

            {/* 3. Berufserfahrung / Experience */}
            <div>
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-sm font-bold text-ink">{t("autoBewerb.experienceSectionTitle")}</h3>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    setDraft({
                      ...d,
                      experience: [
                        ...d.experience,
                        {
                          job_title: "",
                          company: null,
                          location: null,
                          responsibilities: [],
                          start_date: null,
                          end_date: null,
                          type: "employment",
                          source: "user_provided",
                        },
                      ],
                    })
                  }
                >
                  {t("autoBewerb.addEntry")}
                </Button>
              </div>
              <div className={`space-y-3 rounded-2xl ${missingSet.has("experience") ? "p-2 ring-1 ring-danger" : ""}`}>
                {d.experience.map((ex, i) => (
                  <div key={i} className="rounded-2xl border border-line bg-surface-2/40 p-3">
                    <div className="grid gap-2 sm:grid-cols-2">
                      <Input
                        label={`${t("autoBewerb.jobTitleField")} *`}
                        value={ex.job_title}
                        onChange={(e) =>
                          setDraft({ ...d, experience: d.experience.map((x, j) => (j === i ? { ...x, job_title: e.target.value } : x)) })
                        }
                      />
                      <Input
                        label={`${t("autoBewerb.companyField")} *`}
                        value={ex.company ?? ""}
                        onChange={(e) =>
                          setDraft({ ...d, experience: d.experience.map((x, j) => (j === i ? { ...x, company: e.target.value || null } : x)) })
                        }
                      />
                      <Input
                        label={t("autoBewerb.experienceLocation")}
                        value={ex.location ?? ""}
                        onChange={(e) =>
                          setDraft({ ...d, experience: d.experience.map((x, j) => (j === i ? { ...x, location: e.target.value || null } : x)) })
                        }
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <Input
                          label={`${t("autoBewerb.from")} *`}
                          placeholder="07/2025"
                          value={ex.start_date ?? ""}
                          onChange={(e) =>
                            setDraft({ ...d, experience: d.experience.map((x, j) => (j === i ? { ...x, start_date: e.target.value || null } : x)) })
                          }
                        />
                        <Input
                          label={t("autoBewerb.to")}
                          placeholder="10/2025"
                          value={ex.end_date ?? ""}
                          onChange={(e) =>
                            setDraft({ ...d, experience: d.experience.map((x, j) => (j === i ? { ...x, end_date: e.target.value || null } : x)) })
                          }
                        />
                      </div>
                    </div>
                    <div className="mt-2">
                      <Textarea
                        label={`${t("autoBewerb.responsibilities")} *`}
                        hint={t("autoBewerb.newlineHint")}
                        rows={3}
                        value={ex.responsibilities.join("\n")}
                        onChange={(e) =>
                          setDraft({
                            ...d,
                            experience: d.experience.map((x, j) =>
                              j === i
                                ? {
                                    ...x,
                                    responsibilities: e.target.value.split("\n"),
                                  }
                                : x,
                            ),
                          })
                        }
                      />
                    </div>
                    {d.experience.length > 1 && (
                      <div className="mt-2 flex justify-end">
                        <button
                          type="button"
                          onClick={() => setDraft({ ...d, experience: d.experience.filter((_, j) => j !== i) })}
                          className="rounded-lg px-2 py-1 text-xs font-semibold text-danger hover:bg-danger-soft"
                        >
                          {t("autoBewerb.removeEntry")}
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* 4. Ausbildung & Studium / Education */}
            <div>
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-sm font-bold text-ink">{t("autoBewerb.educationSectionTitle")}</h3>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    setDraft({
                      ...d,
                      education: [
                        ...d.education,
                        {
                          school: null,
                          university: null,
                          degree: null,
                          field_of_study: null,
                          location: null,
                          start_date: null,
                          graduation_year: null,
                          description: null,
                          education_level: null,
                          source: "user_provided",
                        },
                      ],
                    })
                  }
                >
                  {t("autoBewerb.addEntry")}
                </Button>
              </div>
              <div className={`space-y-3 rounded-2xl ${missingSet.has("education") ? "p-2 ring-1 ring-danger" : ""}`}>
                {d.education.map((ed, i) => (
                  <div key={i} className="rounded-2xl border border-line bg-surface-2/40 p-3">
                    <div className="grid gap-2 sm:grid-cols-2">
                      <Input
                        label={`${t("autoBewerb.degree")} *`}
                        value={ed.degree ?? ""}
                        onChange={(e) =>
                          setDraft({ ...d, education: d.education.map((x, j) => (j === i ? { ...x, degree: e.target.value || null } : x)) })
                        }
                      />
                      <Input
                        label={`${t("autoBewerb.institution")} *`}
                        value={ed.school ?? ed.university ?? ""}
                        onChange={(e) =>
                          setDraft({
                            ...d,
                            education: d.education.map((x, j) =>
                              j === i ? { ...x, school: e.target.value || null, university: e.target.value || null } : x,
                            ),
                          })
                        }
                      />
                      <Input
                        label={`${t("autoBewerb.fieldOfStudy")} (${t("autoBewerb.optionalLabel")})`}
                        value={ed.field_of_study ?? ""}
                        onChange={(e) =>
                          setDraft({ ...d, education: d.education.map((x, j) => (j === i ? { ...x, field_of_study: e.target.value || null } : x)) })
                        }
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <Input
                          label={t("autoBewerb.educationStart")}
                          placeholder="2021"
                          value={ed.start_date ?? ""}
                          onChange={(e) =>
                            setDraft({ ...d, education: d.education.map((x, j) => (j === i ? { ...x, start_date: e.target.value || null } : x)) })
                          }
                        />
                        <Input
                          label={t("autoBewerb.educationEnd")}
                          placeholder="2022"
                          value={String(ed.graduation_year ?? "")}
                          onChange={(e) =>
                            setDraft({ ...d, education: d.education.map((x, j) => (j === i ? { ...x, graduation_year: e.target.value || null } : x)) })
                          }
                        />
                      </div>
                    </div>
                    <div className="mt-2">
                      <Textarea
                        label={t("autoBewerb.educationDescription")}
                        placeholder={t("autoBewerb.educationDescriptionPlaceholder")}
                        rows={2}
                        value={ed.description ?? ""}
                        onChange={(e) =>
                          setDraft({ ...d, education: d.education.map((x, j) => (j === i ? { ...x, description: e.target.value || null } : x)) })
                        }
                      />
                    </div>
                    {d.education.length > 1 && (
                      <div className="mt-2 flex justify-end">
                        <button
                          type="button"
                          onClick={() => setDraft({ ...d, education: d.education.filter((_, j) => j !== i) })}
                          className="rounded-lg px-2 py-1 text-xs font-semibold text-danger hover:bg-danger-soft"
                        >
                          {t("autoBewerb.removeEntry")}
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* 5. Kenntnisse / Skills */}
            <div>
              <h3 className="mb-2 text-sm font-bold text-ink">{t("autoBewerb.skillsSectionTitle")}</h3>
              <div className={`grid gap-3 rounded-2xl sm:grid-cols-2 ${missingSet.has("skills") ? "p-2 ring-1 ring-danger" : ""}`}>
                <Input
                  label={t("autoBewerb.skillsTechnical")}
                  hint={t("autoBewerb.commaHint")}
                  value={d.skills.technical.join(",")}
                  onChange={(e) => setDraft({ ...d, skills: { ...d.skills, technical: e.target.value.split(",") } })}
                />
                <Input
                  label={t("autoBewerb.skillsSoft")}
                  hint={t("autoBewerb.commaHint")}
                  value={d.skills.soft.join(",")}
                  onChange={(e) => setDraft({ ...d, skills: { ...d.skills, soft: e.target.value.split(",") } })}
                />
                <Input
                  label={t("autoBewerb.skillsTools")}
                  hint={t("autoBewerb.commaHint")}
                  value={d.skills.software_tools.join(",")}
                  onChange={(e) => setDraft({ ...d, skills: { ...d.skills, software_tools: e.target.value.split(",") } })}
                />
                <Input
                  label={t("autoBewerb.skillsIt")}
                  hint={t("autoBewerb.commaHint")}
                  value={d.skills.it.join(",")}
                  onChange={(e) => setDraft({ ...d, skills: { ...d.skills, it: e.target.value.split(",") } })}
                />
              </div>
            </div>

            {/* 6. Sprachen / Languages */}
            <div>
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-sm font-bold text-ink">{t("autoBewerb.languagesSectionTitle")}</h3>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    setDraft({
                      ...d,
                      languages: [...d.languages, { language: "", level: null, level_is_inferred: false, source: "user_provided" }],
                    })
                  }
                >
                  {t("autoBewerb.addEntry")}
                </Button>
              </div>
              <div className={`space-y-2.5 rounded-2xl ${missingSet.has("languages") ? "p-2 ring-1 ring-danger" : ""}`}>
                {d.languages.map((l, i) => (
                  <div key={i} className="grid grid-cols-1 gap-2 sm:flex sm:items-center">
                    <div className="min-w-0 sm:flex-1">
                      <Input
                        value={l.language}
                        placeholder={t("autoBewerb.language")}
                        onChange={(e) =>
                          setDraft({ ...d, languages: d.languages.map((x, j) => (j === i ? { ...x, language: e.target.value } : x)) })
                        }
                      />
                    </div>
                    <div className="flex items-center gap-2 sm:w-auto">
                      <div className="min-w-0 flex-1 sm:w-40 sm:flex-none">
                        <Input
                          value={l.level ?? ""}
                          placeholder={t("autoBewerb.level")}
                          onChange={(e) =>
                            setDraft({ ...d, languages: d.languages.map((x, j) => (j === i ? { ...x, level: e.target.value || null } : x)) })
                          }
                        />
                      </div>
                      {d.languages.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setDraft({ ...d, languages: d.languages.filter((_, j) => j !== i) })}
                          className="shrink-0 rounded-lg px-2.5 py-2 text-xs font-semibold text-danger hover:bg-danger-soft"
                        >
                          {t("autoBewerb.removeEntry")}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Bottom save bar */}
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line pt-4">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setDraft(null);
                  setMissingFields([]);
                }}
              >
                {t("common.cancel")}
              </Button>
              <Button variant="primary" size="md" onClick={() => void saveDraft()} disabled={saving}>
                <CheckCircle2 size={16} />
                {saving ? t("autoBewerb.saving") : saved ? t("autoBewerb.saved") : t("autoBewerb.manualSaveVerifyButton")}
              </Button>
            </div>
          </div>
        </SectionCard>
      )}

      {/* Read-only verified review (when profile is saved and not editing) */}
      {extracted && !editing && (
        <SectionCard
          title={t("autoBewerb.cvReviewTitle")}
          aside={
            <Button variant="secondary" size="sm" onClick={startManualFill}>
              {t("autoBewerb.editButton")}
            </Button>
          }
        >
          <div className="space-y-4 text-sm">
            <div className="grid gap-3 sm:grid-cols-2">
              <MetaLine label={t("autoBewerb.fullName")} value={extracted.candidate.full_name} />
              <MetaLine label={t("autoBewerb.manualProfessionalTitle").replace(" *", "")} value={extracted.target_roles?.[0]?.role} />
              <MetaLine
                label={t("autoBewerb.gender")}
                value={
                  extracted.candidate.gender === "male"
                    ? t("autoBewerb.genderMale")
                    : extracted.candidate.gender === "female"
                      ? t("autoBewerb.genderFemale")
                      : null
                }
              />
              <MetaLine label={t("autoBewerb.email")} value={extracted.candidate.contact.email} />
              <MetaLine label={t("autoBewerb.phone")} value={extracted.candidate.contact.phone} />
              <MetaLine label={t("autoBewerb.currentLocation")} value={extracted.candidate.current_location ?? extracted.candidate.location} />
              <MetaLine label={t("autoBewerb.nationality").replace(" *", "")} value={extracted.candidate.nationality} />
              <MetaLine label={t("autoBewerb.dateOfBirth").replace(" *", "")} value={extracted.candidate.date_of_birth} />
              <MetaLine label={t("autoBewerb.drivingLicense").replace(" *", "")} value={extracted.candidate.driving_license} />
            </div>
            {extracted.summary && (
              <div>
                <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-faint">
                  {t("autoBewerb.summarySection").replace(" *", "")}
                </p>
                <p className="whitespace-pre-line text-sm leading-6 text-ink-soft">{extracted.summary}</p>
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
            <div className="flex justify-end pt-2">
              <Button variant="primary" size="sm" onClick={() => goToStep(2)}>
                {t("common.continue")}
              </Button>
            </div>
          </div>
        </SectionCard>
      )}

      {/* Profile photo — optional, automatically used in every generated CV */}
      <SectionCard title={`${t("autoBewerb.photoTitle")} (${t("autoBewerb.photoOptional")})`}>
        {!ws.photoSupported ? (
          <Note kind="info">{t("autoBewerb.photoSetupPending")}</Note>
        ) : photo ? (
          <div className="flex flex-wrap items-start gap-5">
            {/* key = upload timestamp: a replace remounts (fresh cache-
                buster + reset failure state); a remove unmounts it. */}
            <ProfilePhotoImage key={photo.uploadedAt} uploadedAt={photo.uploadedAt} alt={t("autoBewerb.photoTitle")} />
            <div className="min-w-0 flex-1">
              <p className="text-sm leading-6 text-muted">{t("autoBewerb.photoDesc")}</p>
              <p className="mt-1 text-xs text-faint">
                {fmtSize(photo.sizeBytes)} · {t("autoBewerb.photoUploadedAt")}: {fmtDate(photo.uploadedAt, locale)}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button variant="secondary" size="sm" onClick={() => photoReplaceInput.current?.click()} disabled={photoBusy}>
                  <RefreshCw size={14} className={photoBusy ? "animate-spin" : undefined} />
                  {photoBusy ? t("autoBewerb.photoUploading") : t("autoBewerb.photoReplace")}
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setConfirmPhotoRemove(true)} disabled={photoBusy || removingPhoto}>
                  <Trash2 size={14} />
                  {t("autoBewerb.photoRemove")}
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <div>
            <p className="mb-4 text-sm leading-6 text-muted">{t("autoBewerb.photoDesc")}</p>
            <button
              type="button"
              onClick={() => photoInput.current?.click()}
              disabled={photoBusy}
              className="flex w-full flex-col items-center gap-3 rounded-3xl border-2 border-dashed border-line-strong bg-surface-2/50 px-6 py-10 text-center transition-colors hover:border-accent hover:bg-accent-soft/30 disabled:opacity-60"
            >
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft text-accent">
                {photoBusy ? <RefreshCw size={22} className="animate-spin" /> : <ImageIcon size={22} strokeWidth={1.6} />}
              </span>
              <span className="text-sm font-bold text-ink">{photoBusy ? t("autoBewerb.photoUploading") : t("autoBewerb.photoUploadButton")}</span>
              <span className="text-xs text-muted">{t("autoBewerb.photoFormats")}</span>
            </button>
            {photoError && (
              <div className="mt-4">
                <Note kind="error">{photoError}</Note>
              </div>
            )}
          </div>
        )}
      </SectionCard>

      {/* Signature — one global upload, applied to every cover letter */}
      <SignatureUpload />

      {/* Empty state: nothing filled yet */}
      {!profile && !editing && (
        <EmptyState
          title={t("autoBewerb.cvEmptyTitle")}
          body={t("autoBewerb.cvEmptyBody")}
          illustration={<FileText size={34} strokeWidth={1.6} />}
        />
      )}

      <Modal open={confirmDelete} onClose={() => !deleting && setConfirmDelete(false)} title={t("autoBewerb.cvDeleteTitle")}>
        <p className="text-sm leading-6 text-muted">{t("autoBewerb.cvDeleteBody")}</p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setConfirmDelete(false)} disabled={deleting}>
            {t("common.cancel")}
          </Button>
          <Button variant="secondary" className="border-danger/40 text-danger hover:bg-danger-soft" onClick={() => void onDelete()} disabled={deleting}>
            {t("autoBewerb.deleteButton")}
          </Button>
        </div>
      </Modal>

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
      <p className="text-[11px] font-semibold uppercase tracking-wide text-faint">{label}</p>
      <p className="truncate text-sm font-medium text-ink">{value || "—"}</p>
    </div>
  );
}

function ReadOnlyList({ label, items }: { label: string; items: string[] }) {
  return (
    <div>
      <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-faint">{label}</p>
      {items.length === 0 ? (
        <p className="text-sm text-muted">—</p>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {items.map((it, i) => (
            <span key={i} className="rounded-full bg-surface-2 px-2.5 py-1 text-xs font-medium text-ink-soft">
              {it}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
