"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, ClipboardEdit, Sparkles } from "lucide-react";
import type { Profile } from "@/lib/auth";
import type { ScanGoal } from "@/lib/bewerbung-scan-request";
import type { CandidateProfile } from "@/lib/bewerbung-schema";
import {
  createEmptyManualProfile,
  normalizeManualProfile,
  validateManualProfile,
  type ManualProfileMissingField,
} from "@/lib/auto-bewerb/manual-profile";
import { Button, Input, Textarea } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import {
  QuotaIndicator,
  makeQuotaLabels,
  quotaDataFromEntitlement,
} from "@/components/quota-indicator";
import type { FeatureEntitlement } from "@/lib/billing/entitlement-service";

type Goal = ScanGoal;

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

function buildInitialDraft(
  saved: CandidateProfile | null | undefined,
  profile: Profile,
  initialGoal: Goal,
): CandidateProfile {
  const empty = createEmptyManualProfile();
  if (saved) {
    const cloned = structuredClone(saved);
    cloned.goal = initialGoal;
    if (!cloned.experience || cloned.experience.length === 0) {
      cloned.experience = empty.experience;
    }
    if (!cloned.education || cloned.education.length === 0) {
      cloned.education = empty.education;
    }
    if (!cloned.languages || cloned.languages.length === 0) {
      cloned.languages = empty.languages;
    }
    return cloned;
  }
  empty.goal = initialGoal;
  empty.candidate.full_name = profile.full_name?.trim() || null;
  empty.candidate.contact.email = profile.email?.trim() || null;
  empty.candidate.contact.phone = profile.phone?.trim() || null;
  const loc = [profile.city, profile.country]
    .map((x) => (x ?? "").trim())
    .filter(Boolean)
    .join(", ");
  if (loc) {
    empty.candidate.current_location = loc;
    empty.candidate.location = loc;
  }
  return empty;
}

export function BewerbungScannerUpload({
  profile,
  scannerEntitlement,
  initialProfile,
}: {
  profile: Profile;
  /** Kept optional for call-site compatibility. */
  fileLimitMb?: number;
  /**
   * Canonical scanner entitlement (server-derived; a failed read arrives
   * as `lookup_error` → the indicator's honest unknown state).
   */
  scannerEntitlement?: FeatureEntitlement | null;
  /** Latest saved manual profile (from Auto-Bewerb or prior scan), if any. */
  initialProfile?: CandidateProfile | null;
}) {
  const router = useRouter();
  const { t } = useI18n();
  const initialGoal: Goal =
    initialProfile?.goal ?? profile.selected_goal ?? "ausbildung";
  const [goal, setGoal] = useState<Goal>(initialGoal);
  const [draft, setDraft] = useState<CandidateProfile>(() =>
    buildInitialDraft(initialProfile, profile, initialGoal),
  );
  const [missingFields, setMissingFields] = useState<
    ManualProfileMissingField[]
  >([]);
  const [status, setStatus] = useState<"idle" | "analyzing" | "error">("idle");
  const [error, setError] = useState("");
  const alertRef = useRef<HTMLDivElement>(null);

  const friendlyScanError = (raw: string) =>
    raw === "PDF_PARSE_FAILED"
      ? t("account.scanPdfFailed")
      : raw === "SCAN_UNEXPECTED_FAILED"
        ? t("account.scanUnexpectedFailed")
        : raw === "SCAN_PROFILE_INCOMPLETE"
          ? t("autoBewerb.manualRequiredNote")
          : raw || t("account.scannerScanFailed");

  const liveValidation = validateManualProfile(
    normalizeManualProfile({ ...draft, goal }),
  );
  const missingSet = new Set(missingFields);
  const errRing = (field: ManualProfileMissingField) =>
    missingSet.has(field) ? "border-danger ring-1 ring-danger/40" : undefined;

  const setProfessionalTitle = (value: string) => {
    const rest = (draft.target_roles ?? []).slice(1);
    setDraft({
      ...draft,
      target_roles: value
        ? [
            { role: value, reason: "user_provided", source: "user_provided" },
            ...rest,
          ]
        : rest,
    });
  };

  const scan = async () => {
    const normalized = normalizeManualProfile({ ...draft, goal });
    const check = validateManualProfile(normalized);
    if (!check.valid) {
      setMissingFields(check.missing);
      setError(t("autoBewerb.manualRequiredNote"));
      setStatus("error");
      alertRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }

    setMissingFields([]);
    setError("");
    setStatus("analyzing");
    try {
      const response = await fetch("/api/bewerbung-scanner/scan", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ goal, profile: normalized }),
      });
      const result = (await response.json().catch(() => ({}))) as {
        scanId?: string;
        error?: string;
      };
      if (!response.ok || !result.scanId) {
        throw new Error(
          friendlyScanError(
            typeof result.error === "string" ? result.error : "",
          ),
        );
      }
      router.push(`/bewerbung-scanner/${result.scanId}`);
    } catch (scanError) {
      setError(
        scanError instanceof Error && scanError.message
          ? friendlyScanError(scanError.message)
          : t("account.scannerScanFailed"),
      );
      setStatus("error");
    }
  };

  const d = draft;

  return (
    <div className="px-4 py-6 sm:px-6 lg:px-10">
      <div className="mx-auto max-w-6xl">
        <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">
          {t("account.scannerManualIntro")}
        </p>

        <div className="mt-6 grid gap-5 lg:grid-cols-[0.62fr_1.38fr]">
          {/* Goal selection + quota + progress sidebar */}
          <section className="rounded-2xl border border-line bg-surface p-5 sm:p-6 lg:sticky lg:top-6 lg:self-start">
            <p className="text-xs font-bold uppercase tracking-[0.12em] text-faint">
              {t("account.scannerGoalQuestion")}
            </p>
            <div className="mt-4 grid gap-3">
              <button
                type="button"
                onClick={() => setGoal("ausbildung")}
                className={`rounded-2xl border p-4 text-start transition ${
                  goal === "ausbildung"
                    ? "border-accent bg-accent-soft"
                    : "border-line hover:border-line-strong"
                }`}
              >
                <p className="font-bold text-ink-soft">
                  {t("dash.goalAusbildung")}
                </p>
                <p className="mt-1 text-xs text-muted">
                  {t("account.scannerGoalAusbildungBody")}
                </p>
              </button>
              <button
                type="button"
                onClick={() => setGoal("arbeit")}
                className={`rounded-2xl border p-4 text-start transition ${
                  goal === "arbeit"
                    ? "border-accent bg-accent-soft"
                    : "border-line hover:border-line-strong"
                }`}
              >
                <p className="font-bold text-ink-soft">
                  {t("dash.goalArbeit")}
                </p>
                <p className="mt-1 text-xs text-muted">
                  {t("account.scannerGoalArbeitBody")}
                </p>
              </button>
            </div>

            <div className="mt-5 rounded-xl bg-surface-2 p-4 text-xs leading-5 text-muted">
              {t("account.scannerGoalNote")}
            </div>

            {scannerEntitlement ? (
              <div className="mt-4">
                <QuotaIndicator
                  data={quotaDataFromEntitlement(scannerEntitlement)}
                  unit={t("quota.unitScans")}
                  resetLabel={t("quota.resetsOnExpiry")}
                  labels={makeQuotaLabels(t)}
                  upgradeHint={t("quota.upgrade")}
                />
              </div>
            ) : null}

            <div className="mt-4 flex items-center justify-between rounded-xl border border-line bg-surface-2/60 px-3.5 py-2.5 text-xs">
              <span className="font-medium text-muted">
                {t("autoBewerb.manualProgressLabel")}
              </span>
              <strong
                className={
                  liveValidation.valid ? "text-success" : "text-accent"
                }
              >
                {liveValidation.completedSections} /{" "}
                {liveValidation.totalSections}
              </strong>
            </div>

            <button
              type="button"
              onClick={() => void scan()}
              disabled={status === "analyzing"}
              className="mt-5 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-accent text-sm font-semibold text-white shadow-[0_8px_18px_rgba(var(--glow-accent-rgb),0.22)] transition hover:bg-accent-deep disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Sparkles size={16} />
              {status === "analyzing"
                ? t("account.scannerAnalyzing")
                : t("account.scannerStart")}
            </button>
          </section>

          {/* Main 6-section mandatory manual profile form (same fields as Step 1) */}
          <section className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
              <div className="flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
                  <ClipboardEdit size={20} />
                </span>
                <div>
                  <h2 className="text-base font-bold text-ink">
                    {t("autoBewerb.manualFillTitle")}
                  </h2>
                  <p className="mt-0.5 text-xs leading-5 text-muted">
                    {t("autoBewerb.manualFillDesc")}
                  </p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface-2 px-3 py-1 text-xs font-semibold text-ink-soft">
                {t("autoBewerb.manualProgressLabel")}:{" "}
                <strong
                  className={
                    liveValidation.valid ? "text-success" : "text-accent"
                  }
                >
                  {liveValidation.completedSections} /{" "}
                  {liveValidation.totalSections}
                </strong>
              </span>
            </div>

            {initialProfile && (
              <div className="mt-4 flex items-center gap-2 rounded-xl border border-success/25 bg-success-soft px-3.5 py-2.5 text-xs font-medium text-success">
                <CheckCircle2 size={15} className="shrink-0" />
                <span>{t("account.scannerPrefilledNote")}</span>
              </div>
            )}

            <div ref={alertRef}>
              {missingFields.length > 0 && (
                <div className="mt-4 rounded-xl border border-danger/25 bg-danger-soft px-3.5 py-3 text-sm text-danger">
                  <span className="font-semibold">
                    {t("autoBewerb.manualRequiredNote")}
                  </span>{" "}
                  {missingFields
                    .map((f) => t(MISSING_LABEL_KEY[f]))
                    .join(" · ")}
                </div>
              )}

              {error && missingFields.length === 0 && (
                <p className="mt-4 rounded-xl border border-danger/25 bg-danger-soft px-3.5 py-3 text-sm text-danger">
                  {error}
                </p>
              )}
            </div>

            <div className="mt-6 space-y-6">
              {/* 1. Personal & Contact */}
              <div className="space-y-3">
                <h3 className="text-sm font-bold text-ink">
                  {t("autoBewerb.personalSection")}
                </h3>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Input
                    label={`${t("autoBewerb.fullName")} *`}
                    value={d.candidate.full_name ?? ""}
                    className={errRing("full_name")}
                    onChange={(e) =>
                      setDraft({
                        ...d,
                        candidate: {
                          ...d.candidate,
                          full_name: e.target.value || null,
                        },
                      })
                    }
                  />
                  <Input
                    label={t("autoBewerb.manualProfessionalTitle")}
                    placeholder={t("autoBewerb.professionalTitlePlaceholder")}
                    value={d.target_roles?.[0]?.role ?? ""}
                    className={errRing("professional_title")}
                    onChange={(e) => setProfessionalTitle(e.target.value)}
                  />
                  <label className="block text-sm">
                    <span className="mb-1.5 block font-medium">
                      {t("autoBewerb.gender")} *
                    </span>
                    <div
                      className={`flex gap-2 rounded-xl ${
                        missingSet.has("gender")
                          ? "p-1 ring-1 ring-danger"
                          : ""
                      }`}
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
                          onClick={() =>
                            setDraft({
                              ...d,
                              candidate: { ...d.candidate, gender: val },
                            })
                          }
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
                      setDraft({
                        ...d,
                        candidate: {
                          ...d.candidate,
                          contact: {
                            ...d.candidate.contact,
                            email: e.target.value || null,
                          },
                        },
                      })
                    }
                  />
                  <Input
                    label={`${t("autoBewerb.phone")} *`}
                    value={d.candidate.contact.phone ?? ""}
                    className={errRing("phone")}
                    onChange={(e) =>
                      setDraft({
                        ...d,
                        candidate: {
                          ...d.candidate,
                          contact: {
                            ...d.candidate.contact,
                            phone: e.target.value || null,
                          },
                        },
                      })
                    }
                  />
                  <Input
                    label={`${t("autoBewerb.currentLocation")} *`}
                    value={
                      d.candidate.current_location ?? d.candidate.location ?? ""
                    }
                    className={errRing("location")}
                    onChange={(e) =>
                      setDraft({
                        ...d,
                        candidate: {
                          ...d.candidate,
                          current_location: e.target.value || null,
                          location: e.target.value || null,
                        },
                      })
                    }
                  />
                  <Input
                    label={t("autoBewerb.nationality")}
                    placeholder={t("autoBewerb.nationalityPlaceholder")}
                    value={d.candidate.nationality ?? ""}
                    className={errRing("nationality")}
                    onChange={(e) =>
                      setDraft({
                        ...d,
                        candidate: {
                          ...d.candidate,
                          nationality: e.target.value || null,
                        },
                      })
                    }
                  />
                  <Input
                    label={t("autoBewerb.dateOfBirth")}
                    placeholder={t("autoBewerb.dateOfBirthPlaceholder")}
                    value={d.candidate.date_of_birth ?? ""}
                    className={errRing("date_of_birth")}
                    onChange={(e) =>
                      setDraft({
                        ...d,
                        candidate: {
                          ...d.candidate,
                          date_of_birth: e.target.value || null,
                        },
                      })
                    }
                  />
                  <Input
                    label={t("autoBewerb.drivingLicense")}
                    placeholder={t("autoBewerb.drivingLicensePlaceholder")}
                    value={d.candidate.driving_license ?? ""}
                    className={errRing("driving_license")}
                    onChange={(e) =>
                      setDraft({
                        ...d,
                        candidate: {
                          ...d.candidate,
                          driving_license: e.target.value || null,
                        },
                      })
                    }
                  />
                  <Input
                    label={`LinkedIn (${t("autoBewerb.optionalLabel")})`}
                    value={d.candidate.contact.linkedin ?? ""}
                    onChange={(e) =>
                      setDraft({
                        ...d,
                        candidate: {
                          ...d.candidate,
                          contact: {
                            ...d.candidate.contact,
                            linkedin: e.target.value || null,
                          },
                        },
                      })
                    }
                  />
                </div>
              </div>

              {/* 2. Profil / Summary */}
              <div className="space-y-2">
                <h3 className="text-sm font-bold text-ink">
                  {t("autoBewerb.summarySection")}
                </h3>
                <Textarea
                  rows={4}
                  placeholder={t("autoBewerb.summaryPlaceholder")}
                  value={d.summary ?? ""}
                  className={errRing("summary")}
                  onChange={(e) =>
                    setDraft({ ...d, summary: e.target.value || null })
                  }
                />
              </div>

              {/* 3. Berufserfahrung / Experience */}
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="text-sm font-bold text-ink">
                    {t("autoBewerb.experienceSectionTitle")}
                  </h3>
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
                <div
                  className={`space-y-3 rounded-2xl ${
                    missingSet.has("experience") ? "p-2 ring-1 ring-danger" : ""
                  }`}
                >
                  {d.experience.map((ex, i) => (
                    <div
                      key={i}
                      className="rounded-2xl border border-line bg-surface-2/40 p-3"
                    >
                      <div className="grid gap-2 sm:grid-cols-2">
                        <Input
                          label={`${t("autoBewerb.jobTitleField")} *`}
                          value={ex.job_title}
                          onChange={(e) =>
                            setDraft({
                              ...d,
                              experience: d.experience.map((x, j) =>
                                j === i
                                  ? { ...x, job_title: e.target.value }
                                  : x,
                              ),
                            })
                          }
                        />
                        <Input
                          label={`${t("autoBewerb.companyField")} *`}
                          value={ex.company ?? ""}
                          onChange={(e) =>
                            setDraft({
                              ...d,
                              experience: d.experience.map((x, j) =>
                                j === i
                                  ? { ...x, company: e.target.value || null }
                                  : x,
                              ),
                            })
                          }
                        />
                        <Input
                          label={t("autoBewerb.experienceLocation")}
                          value={ex.location ?? ""}
                          onChange={(e) =>
                            setDraft({
                              ...d,
                              experience: d.experience.map((x, j) =>
                                j === i
                                  ? { ...x, location: e.target.value || null }
                                  : x,
                              ),
                            })
                          }
                        />
                        <div className="grid grid-cols-2 gap-2">
                          <Input
                            label={`${t("autoBewerb.from")} *`}
                            placeholder="07/2025"
                            value={ex.start_date ?? ""}
                            onChange={(e) =>
                              setDraft({
                                ...d,
                                experience: d.experience.map((x, j) =>
                                  j === i
                                    ? {
                                        ...x,
                                        start_date: e.target.value || null,
                                      }
                                    : x,
                                ),
                              })
                            }
                          />
                          <Input
                            label={t("autoBewerb.to")}
                            placeholder="10/2025"
                            value={ex.end_date ?? ""}
                            onChange={(e) =>
                              setDraft({
                                ...d,
                                experience: d.experience.map((x, j) =>
                                  j === i
                                    ? { ...x, end_date: e.target.value || null }
                                    : x,
                                ),
                              })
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
                                      responsibilities:
                                        e.target.value.split("\n"),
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
                            onClick={() =>
                              setDraft({
                                ...d,
                                experience: d.experience.filter(
                                  (_, j) => j !== i,
                                ),
                              })
                            }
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
                  <h3 className="text-sm font-bold text-ink">
                    {t("autoBewerb.educationSectionTitle")}
                  </h3>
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
                <div
                  className={`space-y-3 rounded-2xl ${
                    missingSet.has("education") ? "p-2 ring-1 ring-danger" : ""
                  }`}
                >
                  {d.education.map((ed, i) => (
                    <div
                      key={i}
                      className="rounded-2xl border border-line bg-surface-2/40 p-3"
                    >
                      <div className="grid gap-2 sm:grid-cols-2">
                        <Input
                          label={`${t("autoBewerb.degree")} *`}
                          value={ed.degree ?? ""}
                          onChange={(e) =>
                            setDraft({
                              ...d,
                              education: d.education.map((x, j) =>
                                j === i
                                  ? { ...x, degree: e.target.value || null }
                                  : x,
                              ),
                            })
                          }
                        />
                        <Input
                          label={`${t("autoBewerb.institution")} *`}
                          value={ed.school ?? ed.university ?? ""}
                          onChange={(e) =>
                            setDraft({
                              ...d,
                              education: d.education.map((x, j) =>
                                j === i
                                  ? {
                                      ...x,
                                      school: e.target.value || null,
                                      university: e.target.value || null,
                                    }
                                  : x,
                              ),
                            })
                          }
                        />
                        <Input
                          label={`${t("autoBewerb.fieldOfStudy")} (${t("autoBewerb.optionalLabel")})`}
                          value={ed.field_of_study ?? ""}
                          onChange={(e) =>
                            setDraft({
                              ...d,
                              education: d.education.map((x, j) =>
                                j === i
                                  ? {
                                      ...x,
                                      field_of_study: e.target.value || null,
                                    }
                                  : x,
                              ),
                            })
                          }
                        />
                        <div className="grid grid-cols-2 gap-2">
                          <Input
                            label={t("autoBewerb.educationStart")}
                            placeholder="2021"
                            value={ed.start_date ?? ""}
                            onChange={(e) =>
                              setDraft({
                                ...d,
                                education: d.education.map((x, j) =>
                                  j === i
                                    ? {
                                        ...x,
                                        start_date: e.target.value || null,
                                      }
                                    : x,
                                ),
                              })
                            }
                          />
                          <Input
                            label={t("autoBewerb.educationEnd")}
                            placeholder="2022"
                            value={String(ed.graduation_year ?? "")}
                            onChange={(e) =>
                              setDraft({
                                ...d,
                                education: d.education.map((x, j) =>
                                  j === i
                                    ? {
                                        ...x,
                                        graduation_year: e.target.value || null,
                                      }
                                    : x,
                                ),
                              })
                            }
                          />
                        </div>
                      </div>
                      <div className="mt-2">
                        <Textarea
                          label={t("autoBewerb.educationDescription")}
                          placeholder={t(
                            "autoBewerb.educationDescriptionPlaceholder",
                          )}
                          rows={2}
                          value={ed.description ?? ""}
                          onChange={(e) =>
                            setDraft({
                              ...d,
                              education: d.education.map((x, j) =>
                                j === i
                                  ? {
                                      ...x,
                                      description: e.target.value || null,
                                    }
                                  : x,
                              ),
                            })
                          }
                        />
                      </div>
                      {d.education.length > 1 && (
                        <div className="mt-2 flex justify-end">
                          <button
                            type="button"
                            onClick={() =>
                              setDraft({
                                ...d,
                                education: d.education.filter(
                                  (_, j) => j !== i,
                                ),
                              })
                            }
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
                <h3 className="mb-2 text-sm font-bold text-ink">
                  {t("autoBewerb.skillsSectionTitle")}
                </h3>
                <div
                  className={`grid gap-3 rounded-2xl sm:grid-cols-2 ${
                    missingSet.has("skills") ? "p-2 ring-1 ring-danger" : ""
                  }`}
                >
                  <Input
                    label={t("autoBewerb.skillsTechnical")}
                    hint={t("autoBewerb.commaHint")}
                    value={d.skills.technical.join(",")}
                    onChange={(e) =>
                      setDraft({
                        ...d,
                        skills: {
                          ...d.skills,
                          technical: e.target.value.split(","),
                        },
                      })
                    }
                  />
                  <Input
                    label={t("autoBewerb.skillsSoft")}
                    hint={t("autoBewerb.commaHint")}
                    value={d.skills.soft.join(",")}
                    onChange={(e) =>
                      setDraft({
                        ...d,
                        skills: {
                          ...d.skills,
                          soft: e.target.value.split(","),
                        },
                      })
                    }
                  />
                  <Input
                    label={t("autoBewerb.skillsTools")}
                    hint={t("autoBewerb.commaHint")}
                    value={d.skills.software_tools.join(",")}
                    onChange={(e) =>
                      setDraft({
                        ...d,
                        skills: {
                          ...d.skills,
                          software_tools: e.target.value.split(","),
                        },
                      })
                    }
                  />
                  <Input
                    label={t("autoBewerb.skillsIt")}
                    hint={t("autoBewerb.commaHint")}
                    value={d.skills.it.join(",")}
                    onChange={(e) =>
                      setDraft({
                        ...d,
                        skills: { ...d.skills, it: e.target.value.split(",") },
                      })
                    }
                  />
                </div>
              </div>

              {/* 6. Sprachen / Languages */}
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="text-sm font-bold text-ink">
                    {t("autoBewerb.languagesSectionTitle")}
                  </h3>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      setDraft({
                        ...d,
                        languages: [
                          ...d.languages,
                          {
                            language: "",
                            level: null,
                            level_is_inferred: false,
                            source: "user_provided",
                          },
                        ],
                      })
                    }
                  >
                    {t("autoBewerb.addEntry")}
                  </Button>
                </div>
                <div
                  className={`space-y-2.5 rounded-2xl ${
                    missingSet.has("languages") ? "p-2 ring-1 ring-danger" : ""
                  }`}
                >
                  {d.languages.map((l, i) => (
                    <div
                      key={i}
                      className="grid grid-cols-1 gap-2 sm:flex sm:items-center"
                    >
                      <div className="min-w-0 sm:flex-1">
                        <Input
                          value={l.language}
                          placeholder={t("autoBewerb.language")}
                          onChange={(e) =>
                            setDraft({
                              ...d,
                              languages: d.languages.map((x, j) =>
                                j === i
                                  ? { ...x, language: e.target.value }
                                  : x,
                              ),
                            })
                          }
                        />
                      </div>
                      <div className="flex items-center gap-2 sm:w-auto">
                        <div className="min-w-0 flex-1 sm:w-40 sm:flex-none">
                          <Input
                            value={l.level ?? ""}
                            placeholder={t("autoBewerb.level")}
                            onChange={(e) =>
                              setDraft({
                                ...d,
                                languages: d.languages.map((x, j) =>
                                  j === i
                                    ? { ...x, level: e.target.value || null }
                                    : x,
                                ),
                              })
                            }
                          />
                        </div>
                        {d.languages.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setDraft({
                                ...d,
                                languages: d.languages.filter(
                                  (_, j) => j !== i,
                                ),
                              })
                            }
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

              {/* Bottom submit bar */}
              <div className="border-t border-line pt-4">
                <button
                  type="button"
                  onClick={() => void scan()}
                  disabled={status === "analyzing"}
                  className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-accent text-sm font-semibold text-white shadow-[0_8px_18px_rgba(var(--glow-accent-rgb),0.22)] transition hover:bg-accent-deep disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Sparkles size={16} />
                  {status === "analyzing"
                    ? t("account.scannerAnalyzing")
                    : t("account.scannerStart")}
                </button>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
