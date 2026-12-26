"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Briefcase,
  CheckCircle2,
  ChevronDown,
  GraduationCap,
  Mail,
  RefreshCw,
  ShieldCheck,
  UserCheck,
} from "lucide-react";
import { Button } from "@/components/ui";
import { EmptyState } from "@/components/ui/feedback";
import { useI18n } from "@/lib/i18n";
import {
  AUTO_BEWERB_EMAIL_DEFAULT_BODY,
  AUTO_BEWERB_EMAIL_DEFAULT_SUBJECT,
  buildAutoBewerbGreeting,
  resolveAutoBewerbRecipient,
  substituteEmailTokens,
} from "@/lib/auto-bewerb/schema";
import {
  getEmailTemplatesForMode,
  type ApplicationMode,
} from "@/lib/auto-bewerb/email-templates";
import {
  applyAntiFingerprintVariation,
  applySubjectAntiFingerprintVariation,
  cleanupEmptyPositionArtifacts,
  isBuiltInAutoEmailTemplate,
  selectAutoVariedTemplateForCompany,
} from "@/lib/auto-bewerb/deliverability";
import { cleanRoleTitle } from "@/lib/auto-bewerb/letter-fallback";
import { sanitizeEmailHtml } from "@/lib/email-sanitize";
import { saveEmailSettingsAction } from "@/app/auto-bewerb/actions";
import { AttachmentManifest } from "./attachment-manifest";
import { SendingAccountSelect } from "./sending-account-select";
import { Note, SectionCard, companyLabel, useAutoBewerb } from "./shared";

const looksLikeHtml = (s: string) => /<[a-z][\s\/>]/i.test(s);
function plainToHtmlSafe(s: string): string {
  if (!s || looksLikeHtml(s)) return s;
  const esc = (x: string) => x.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return s
    .split(/\n{2,}/)
    .map((p) => esc(p.trim()).replace(/\n/g, "<br>"))
    .filter(Boolean)
    .map((p) => `<p>${p}</p>`)
    .join("\n");
}

function escapePreviewHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function stripEmojis(value: string): string {
  return value
    .replace(/[\p{Extended_Pictographic}\u2600-\u27BF\uFE0F\u200D]/gu, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function stripHtmlPreviewSnippet(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

interface AiEmailVariant {
  subject: string;
  body: string;
}

const STEP6_UI_COPY = {
  ar: {
    genderFemale: "أنثى · صيغة مؤنثة تلقائياً (als …frau / …in)",
    genderMale: "ذكر · صيغة مذكرة تلقائياً (als …mann / …er)",
    genderMissing: "حدّد الجنس في الخطوة 1 لتخصيص صيغة المهنة",
    inboxTitle: "الرسائل الجاهزة تلقائياً (كل شركة برسالة وعنوان مختلفين)",
    uniqueTag: "رسالة وعنوان فريدان",
    primaryTag: "جاهز تلقائياً",
    continueReady: "الرسائل جاهزة ومضبوطة تلقائياً — متابعة إلى الإرسال",
    zeroCostNote: "تلقائي 100% · بدون كتابة يدوية · 0 ضغط على السيرفر",
    refreshVariants: "صيغة جديدة",
    refreshing: "جاري التحديث...",
    showEmail: "معاينة",
    hideEmail: "إخفاء",
  },
  de: {
    genderFemale: "Weiblich · automatisch angepasst (als …frau / …in)",
    genderMale: "Männlich · automatisch angepasst (als …mann / …er)",
    genderMissing: "Geschlecht in Schritt 1 wählen für perfekte Berufsform",
    inboxTitle: "Automatisch erstellte E-Mails (eigener Betreff & Text je Firma)",
    uniqueTag: "Einzigartig (Anti-Spam)",
    primaryTag: "Automatisch bereit",
    continueReady: "Alle E-Mails automatisch bereit — Weiter zum Versand",
    zeroCostNote: "100 % automatisch · kein manuelles Schreiben · ressourcenschonend",
    refreshVariants: "Neue Variante",
    refreshing: "Aktualisiere...",
    showEmail: "Ansehen",
    hideEmail: "Schließen",
  },
  en: {
    genderFemale: "Female · auto-gendered German roles (als …frau / …in)",
    genderMale: "Male · auto-gendered German roles (als …mann / …er)",
    genderMissing: "Set gender in Step 1 for exact German role wording",
    inboxTitle: "Auto-Generated Emails (unique subject & message per company)",
    uniqueTag: "Unique (Anti-Spam)",
    primaryTag: "Auto-ready",
    continueReady: "All emails auto-ready — Continue to Send",
    zeroCostNote: "100% automatic · no manual writing · lightweight",
    refreshVariants: "New style",
    refreshing: "Updating...",
    showEmail: "Preview",
    hideEmail: "Hide",
  },
  fr: {
    genderFemale: "Femme · intitulés adaptés automatiquement (als …frau / …in)",
    genderMale: "Homme · intitulés adaptés automatiquement (als …mann / …er)",
    genderMissing: "Définir le genre à l'étape 1 pour adapter les intitulés",
    inboxTitle: "E-mails générés automatiquement (objet et texte uniques par entreprise)",
    uniqueTag: "Unique (Anti-Spam)",
    primaryTag: "Prêt automatiquement",
    continueReady: "Tous les e-mails sont prêts automatiquement — Continuer",
    zeroCostNote: "100 % automatique · sans rédaction manuelle · léger",
    refreshVariants: "Nouveau style",
    refreshing: "Mise à jour...",
    showEmail: "Aperçu",
    hideEmail: "Masquer",
  },
} as const;

export function Step6Email() {
  const {
    ws,
    refresh,
    notify,
    goToStep,
    patchWs,
    applicationMode = "ausbildung",
    setApplicationMode,
    applyingFromAbroad = false,
  } = useAutoBewerb();
  const { t, lang } = useI18n();
  const ui = STEP6_UI_COPY[lang] ?? STEP6_UI_COPY.de;
  const supported = ws.emailSettingsSupported;
  const s = ws.emailSettings;

  const [bodyOverride, setBodyOverride] = useState<string | null>(null);
  const [subject, setSubject] = useState(
    supported && s ? s.subject || AUTO_BEWERB_EMAIL_DEFAULT_SUBJECT : AUTO_BEWERB_EMAIL_DEFAULT_SUBJECT,
  );
  const [accountId, setAccountId] = useState(s?.accountId ?? "");
  const [attachCv, setAttachCv] = useState(s?.attachCv ?? true);
  const [attachLetter, setAttachLetter] = useState(s?.attachLetter ?? true);
  const [saving, setSaving] = useState(false);
  const [savingAccount, setSavingAccount] = useState(false);
  const [refreshingStyle, setRefreshingStyle] = useState(false);
  const [presetMode, setPresetMode] = useState<ApplicationMode>(applicationMode);
  const [expandedCompanyId, setExpandedCompanyId] = useState<string>("");

  const fallbackAccountId =
    ws.emailAccounts.find((a) => a.is_active && !a.requires_reconnect && a.provider === "gmail")?.id ??
    ws.emailAccounts.find((a) => a.is_active && !a.requires_reconnect)?.id ??
    "";
  const effectiveAccountId =
    accountId && ws.emailAccounts.some((a) => a.id === accountId && a.is_active && !a.requires_reconnect)
      ? accountId
      : fallbackAccountId || accountId;

  const serverBody = ws.emailTemplate;
  const bodyDisplay = bodyOverride ?? plainToHtmlSafe(serverBody || AUTO_BEWERB_EMAIL_DEFAULT_BODY);
  const needsSync =
    bodyDisplay !== serverBody ||
    subject !== (s?.subject ?? "") ||
    effectiveAccountId !== (s?.accountId ?? "") ||
    attachCv !== (s?.attachCv ?? true) ||
    attachLetter !== (s?.attachLetter ?? true);

  const account = ws.emailAccounts.find((a) => a.id === effectiveAccountId) ?? null;
  const applicantGender = ws.profile?.extracted?.candidate?.gender ?? null;

  const persistGlobalSettings = async (
    next: {
      body: string;
      subject: string;
      accountId: string;
      attachCv: boolean;
      attachLetter: boolean;
    },
    opts?: { continueToStep7?: boolean; silentToast?: boolean },
  ) => {
    setSaving(true);
    const res = await saveEmailSettingsAction({
      body: next.body,
      recipient: s?.recipient ?? "",
      subject: next.subject,
      accountId: next.accountId,
      attachCv: next.attachCv,
      attachLetter: next.attachLetter,
    });
    setSaving(false);
    if (res.ok) {
      setBodyOverride(null);
      if (patchWs) {
        patchWs((prev) => ({
          ...prev,
          emailTemplate: next.body,
          emailSettings: prev.emailSettings
            ? {
                ...prev.emailSettings,
                body: next.body,
                subject: next.subject,
                accountId: next.accountId,
                attachCv: next.attachCv,
                attachLetter: next.attachLetter,
              }
            : prev.emailSettings,
        }));
      } else {
        await refresh();
      }
      if (!opts?.silentToast) notify("success", t("autoBewerb.saved"));
      if (opts?.continueToStep7) goToStep(7);
    } else {
      notify("error", t("autoBewerb.saveError"));
    }
  };

  const selectAccount = async (id: string) => {
    if (id === effectiveAccountId || !s) return;
    const previous = effectiveAccountId;
    setAccountId(id);
    setSavingAccount(true);
    const res = await saveEmailSettingsAction({
      body: s.body,
      recipient: s.recipient,
      subject: s.subject,
      accountId: id,
      attachCv: s.attachCv,
      attachLetter: s.attachLetter,
    });
    setSavingAccount(false);
    if (res.ok) {
      await refresh();
      notify("success", t("autoBewerb.saved"));
    } else {
      setAccountId(previous);
      notify("error", t("autoBewerb.saveError"));
    }
  };

  const toggleAttachment = async (which: "cv" | "letter", checked: boolean) => {
    const nextCv = which === "cv" ? checked : attachCv;
    const nextLetter = which === "letter" ? checked : attachLetter;
    setAttachCv(nextCv);
    setAttachLetter(nextLetter);
    if (supported) {
      await persistGlobalSettings(
        {
          body: bodyDisplay,
          subject,
          accountId: effectiveAccountId,
          attachCv: nextCv,
          attachLetter: nextLetter,
        },
        { silentToast: true },
      );
    }
  };

  // Compute every company's exact unique, gender-inflected German email in memory
  // (0 DB queries, 0 AI calls — matches Step 7 server dispatch 1:1).
  const fallbackProfileRole = String(
    ws.profile?.extracted?.preferences?.preferred_job_titles?.[0] ?? "",
  ).trim();
  const companyEmails = useMemo(() => {
    const isBuiltIn = isBuiltInAutoEmailTemplate(bodyDisplay);
    return ws.companies.map((entry, idx) => {
      const recipient = resolveAutoBewerbRecipient(
        "",
        entry.company.recipient_email,
        entry.company.ad_extracted,
      );
      const rawPos = String(
        entry.company.ad_extracted?.jobTitle ||
          entry.company.ad_extracted?.occupation ||
          entry.cv?.personal?.professionalTitle ||
          fallbackProfileRole ||
          "",
      ).trim();
      const position = rawPos ? cleanRoleTitle(rawPos, applicantGender) : "";
      const companyName = stripEmojis(
        String(entry.company.ad_extracted?.company || entry.company.company || ""),
      );
      const contactPerson = String(entry.company.ad_extracted?.contactPerson ?? "").trim();
      const greeting = buildAutoBewerbGreeting(contactPerson);

      const previewValues = {
        candidate_name: ws.candidateName,
        contact_person: contactPerson,
        company_name: companyName,
        greeting,
        position,
      };
      const escapedPreviewValues = {
        candidate_name: escapePreviewHtml(previewValues.candidate_name),
        contact_person: escapePreviewHtml(previewValues.contact_person),
        company_name: escapePreviewHtml(previewValues.company_name),
        greeting: escapePreviewHtml(previewValues.greeting),
        position: escapePreviewHtml(previewValues.position),
      };

      const useAutoPool = isBuiltIn || (ws.companies.length > 1 && idx > 0);
      const seed = `${entry.company.id}:${recipient || companyName}`;
      const slotIdx = Math.max(0, (entry.company.slot_no ?? idx + 1) - 1);
      const varied = selectAutoVariedTemplateForCompany({
        baseSubjectTemplate: subject,
        baseBodyTemplate: bodyDisplay,
        seed,
        mode: presetMode,
        enableVariation: useAutoPool,
        companyIndex: useAutoPool ? slotIdx : undefined,
      });

      const baseSubject = substituteEmailTokens(varied.subjectTemplate, previewValues).trim();
      const resolvedSubject = cleanupEmptyPositionArtifacts(
        useAutoPool
          ? applySubjectAntiFingerprintVariation(baseSubject, {
              seed,
              position,
              companyName,
              candidateName: ws.candidateName,
              mode: presetMode,
              companyIndex: slotIdx,
            })
          : baseSubject,
      );

      const rawHtml = useAutoPool
        ? substituteEmailTokens(varied.bodyTemplate, escapedPreviewValues)
        : substituteEmailTokens(bodyDisplay, escapedPreviewValues);
      const cleanedHtml = position ? rawHtml : cleanupEmptyPositionArtifacts(rawHtml);
      const safeHtml = sanitizeEmailHtml(
        useAutoPool && idx > 0 ? applyAntiFingerprintVariation(cleanedHtml, seed) : cleanedHtml,
      );

      return {
        id: entry.company.id,
        index: idx + 1,
        companyName: companyName || companyLabel(entry.company).name,
        position,
        recipient,
        isVaried: useAutoPool,
        subject: resolvedSubject,
        html: safeHtml,
        snippet: stripHtmlPreviewSnippet(safeHtml),
      };
    });
  }, [ws.companies, ws.candidateName, applicantGender, fallbackProfileRole, subject, bodyDisplay, presetMode]);

  if (ws.companies.length === 0) {
    return (
      <EmptyState
        title={t("autoBewerb.emailEmpty")}
        body={t("autoBewerb.emailEmptyBody")}
        illustration={<Mail size={34} strokeWidth={1.6} />}
        ctaIcon={
          <Button variant="primary" onClick={() => goToStep(2)}>
            {t("autoBewerb.goToCompanies")}
          </Button>
        }
      />
    );
  }

  const sharedDocNames = ws.attachments.map((a) => a.display_name);
  const activeExpandedId =
    expandedCompanyId && companyEmails.some((c) => c.id === expandedCompanyId)
      ? expandedCompanyId
      : companyEmails[0]?.id ?? "";

  const applyAndSave = async (nextSubject: string, nextBody: string) => {
    const htmlBody = plainToHtmlSafe(nextBody);
    setBodyOverride(htmlBody);
    if (supported) setSubject(nextSubject);
    if (supported && effectiveAccountId) {
      await persistGlobalSettings(
        {
          body: htmlBody,
          subject: nextSubject,
          accountId: effectiveAccountId,
          attachCv,
          attachLetter,
        },
        { silentToast: false },
      );
    }
  };

  const switchModeAndAutoApply = async (mode: ApplicationMode) => {
    setPresetMode(mode);
    setApplicationMode?.(mode);
    const first = getEmailTemplatesForMode(mode)[0];
    if (first) {
      await applyAndSave(first.subject, first.body);
    }
  };

  /** 1-click automatic refresh via idle Gemini keys (no modal, no manual editing). */
  const regenerateAutomatically = async () => {
    setRefreshingStyle(true);
    try {
      const res = await fetch("/api/auto-bewerb/generate-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          attachmentNames: sharedDocNames.slice(0, 10),
          applicationMode: presetMode,
          applyingFromAbroad,
          variantCount: 4,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        subject?: string;
        body?: string;
        variants?: AiEmailVariant[];
      };
      const firstVariant =
        Array.isArray(data.variants) && data.variants.length > 0
          ? data.variants[0]
          : data.subject && data.body
            ? { subject: data.subject, body: data.body }
            : null;
      if (!res.ok || !firstVariant) {
        notify("error", data.error ?? t("autoBewerb.generateError"));
      } else {
        await applyAndSave(firstVariant.subject, firstVariant.body);
      }
    } catch {
      notify("error", t("autoBewerb.generateError"));
    } finally {
      setRefreshingStyle(false);
    }
  };

  const issues: string[] = [];
  if (supported) {
    if (!effectiveAccountId) issues.push(t("autoBewerb.missingAccount"));
    const missingDest = ws.companies.filter(
      (c) => !resolveAutoBewerbRecipient("", c.company.recipient_email, c.company.ad_extracted),
    );
    if (missingDest.length > 0) issues.push(t("autoBewerb.missingRecipient"));
    const missingCv = ws.companies.filter((c) => attachCv && !c.cv);
    if (missingCv.length > 0) issues.push(t("autoBewerb.missingCv"));
    const missingLetter = ws.companies.filter((c) => attachLetter && !c.letter);
    if (missingLetter.length > 0) issues.push(t("autoBewerb.missingLetter"));
  }

  return (
    <div className="space-y-4">
      {!supported && <Note kind="error">{t("autoBewerb.emailSettingsMigrationPending")}</Note>}

      {/* 1 — 100% Automatic Per-Company Anti-Spam Emails (Zero Manual Editor) */}
      <SectionCard
        title={t("autoBewerb.templateTitle")}
        icon="mail"
        aside={
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl border border-line bg-surface p-0.5">
              <button
                type="button"
                onClick={() => void switchModeAndAutoApply("ausbildung")}
                disabled={saving || refreshingStyle}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                  presetMode === "ausbildung" ? "bg-accent text-white" : "text-muted hover:text-ink"
                }`}
              >
                <GraduationCap size={13} />
                {t("autoBewerb.modeAusbildung")}
              </button>
              <button
                type="button"
                onClick={() => void switchModeAndAutoApply("arbeit")}
                disabled={saving || refreshingStyle}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                  presetMode === "arbeit" ? "bg-accent text-white" : "text-muted hover:text-ink"
                }`}
              >
                <Briefcase size={13} />
                {t("autoBewerb.modeJob")}
              </button>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void regenerateAutomatically()}
              disabled={refreshingStyle || saving}
            >
              <RefreshCw size={13} className={refreshingStyle ? "animate-spin" : ""} />
              {refreshingStyle ? ui.refreshing : ui.refreshVariants}
            </Button>
          </div>
        }
      >
        {/* Automatic Status Strip: Anti-Spam + Step-1 Gender */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-success/25 bg-success-soft/25 px-3.5 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-ink sm:text-sm">
              <ShieldCheck size={15} className="text-success" />
              {t("autoBewerb.step6AutoTitle")}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-success/15 px-2 py-0.5 text-[10px] font-bold text-success">
              <CheckCircle2 size={10} />
              {t("autoBewerb.step6AutoBadge")}
            </span>
            {applicantGender ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/25 bg-accent-soft/50 px-2.5 py-0.5 text-[11px] font-semibold text-accent">
                <UserCheck size={12} />
                {applicantGender === "female" ? ui.genderFemale : ui.genderMale}
              </span>
            ) : (
              <button
                type="button"
                onClick={() => goToStep(1)}
                className="inline-flex items-center gap-1.5 rounded-full border border-warning/35 bg-warning-soft/60 px-2.5 py-0.5 text-[11px] font-semibold text-warning transition-opacity hover:opacity-90"
              >
                <AlertTriangle size={11} />
                {ui.genderMissing}
              </button>
            )}
          </div>
          <span className="text-[11px] text-muted">{ui.zeroCostNote}</span>
        </div>

        {/* Per-Company Auto-Generated Emails List */}
        <div className="mb-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-bold text-ink-soft sm:text-sm">{ui.inboxTitle}</p>
            <span className="rounded-full bg-surface-2 px-2.5 py-0.5 text-[11px] font-bold tabular-nums text-muted">
              {companyEmails.length}
            </span>
          </div>

          <div className="space-y-2">
            {companyEmails.map((item) => {
              const isOpen = item.id === activeExpandedId;
              return (
                <div
                  key={item.id}
                  className={`overflow-hidden rounded-2xl border transition-colors ${
                    isOpen ? "border-accent/45 bg-surface" : "border-line bg-surface-2/25 hover:border-line-strong"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setExpandedCompanyId(isOpen ? "__none__" : item.id)}
                    className="flex w-full items-start justify-between gap-3 px-3.5 py-3 text-start"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent-soft text-[11px] font-bold tabular-nums text-accent">
                          {item.index}
                        </span>
                        <span className="truncate text-xs font-bold text-ink sm:text-sm">
                          {item.companyName}
                        </span>
                        {item.position && (
                          <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-semibold text-ink-soft">
                            als {item.position}
                          </span>
                        )}
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            item.isVaried
                              ? "bg-success-soft text-success"
                              : "bg-accent-soft/60 text-accent"
                          }`}
                        >
                          {item.isVaried ? ui.uniqueTag : ui.primaryTag}
                        </span>
                      </div>
                      <p className="truncate text-xs font-medium text-ink-soft">
                        <span className="text-muted">{t("autoBewerb.previewSubject")}:</span>{" "}
                        <span>{item.subject || "—"}</span>
                      </p>
                      {!isOpen && (
                        <p className="line-clamp-1 text-[11px] text-muted">{item.snippet}</p>
                      )}
                    </div>
                    <span className="mt-1 inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-accent">
                      <span className="hidden sm:inline">{isOpen ? ui.hideEmail : ui.showEmail}</span>
                      <ChevronDown
                        size={14}
                        className={`transition-transform duration-150 ${isOpen ? "rotate-180" : ""}`}
                      />
                    </span>
                  </button>

                  {isOpen && (
                    <div className="border-t border-line bg-surface-2/20 px-4 py-3.5">
                      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2 text-xs text-muted">
                        <span dir="ltr" className="font-mono text-[11px] text-ink-soft">
                          {item.recipient ? `An: ${item.recipient}` : t("autoBewerb.missingRecipient")}
                        </span>
                        <span className="text-[11px]">
                          {t("autoBewerb.previewAccount")}:{" "}
                          <strong className="font-medium text-ink-soft">
                            {account ? account.email : t("autoBewerb.missingAccount")}
                          </strong>
                        </span>
                      </div>
                      <div
                        dir="ltr"
                        className="email-editor text-sm text-ink-soft"
                        dangerouslySetInnerHTML={{
                          __html: item.html || `<p>${t("autoBewerb.templateEmptyNote")}</p>`,
                        }}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Validation Checklist (only shown when something needs attention) */}
        {supported && issues.length > 0 && (
          <div className="mb-4 rounded-2xl border border-warning/30 bg-warning-soft/50 p-3">
            <p className="mb-1 flex items-center gap-1.5 text-xs font-bold text-warning">
              <AlertTriangle size={13} /> {t("autoBewerb.checkListTitle")}
            </p>
            <ul className="list-inside list-disc space-y-0.5 text-xs text-ink-soft">
              {issues.map((it, i) => (
                <li key={i}>{it}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Compact Attachment Toggles + 1-Click Continue to Step 7 */}
        {supported && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-accent/25 bg-accent-soft/20 px-4 py-3">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-ink-soft sm:text-sm">
                <input
                  type="checkbox"
                  checked={attachCv}
                  onChange={(e) => void toggleAttachment("cv", e.target.checked)}
                  disabled={saving}
                  className="h-4 w-4 accent-[var(--color-accent)]"
                />
                {t("autoBewerb.attachCvLabel")}
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-ink-soft sm:text-sm">
                <input
                  type="checkbox"
                  checked={attachLetter}
                  onChange={(e) => void toggleAttachment("letter", e.target.checked)}
                  disabled={saving}
                  className="h-4 w-4 accent-[var(--color-accent)]"
                />
                {t("autoBewerb.attachLetterLabel")}
              </label>
            </div>
            <Button
              variant="primary"
              size="sm"
              disabled={saving || refreshingStyle}
              onClick={() => {
                if (needsSync) {
                  void persistGlobalSettings(
                    {
                      body: bodyDisplay,
                      subject,
                      accountId: effectiveAccountId,
                      attachCv,
                      attachLetter,
                    },
                    { continueToStep7: true, silentToast: true },
                  );
                } else {
                  goToStep(7);
                }
              }}
            >
              <ArrowRight size={14} className="rtl:rotate-180" />
              {t("autoBewerb.step6AutoContinue")}
            </Button>
          </div>
        )}
      </SectionCard>

      {!supported && ws.emailAccounts.length === 0 && (
        <Note kind="error">
          {t("autoBewerb.emailAccountNoneBody")}{" "}
          <Link href="/settings/email" className="font-semibold text-accent underline underline-offset-2">
            {t("autoBewerb.emailAccountNoneCta")}
          </Link>
        </Note>
      )}

      {/* 2 — Companies and attachments + 3 — the ONE global sending account */}
      {supported ? (
        <AttachmentManifest
          footer={
            <SendingAccountSelect
              accountId={effectiveAccountId}
              onAccountChange={(id) => void selectAccount(id)}
              saving={savingAccount}
            />
          }
        />
      ) : (
        <LegacyCompanyList />
      )}
    </div>
  );
}

function LegacyCompanyList() {
  const { ws } = useAutoBewerb();
  const { t } = useI18n();
  return (
    <SectionCard title={t("autoBewerb.deliveryListTitle")}>
      <p className="mb-3 text-xs text-muted">{t("autoBewerb.emailSettingsMigrationPending")}</p>
      <ul className="divide-y divide-line">
        {ws.companies.map((c) => {
          const { name, job } = companyLabel(c.company);
          const r = c.company;
          const dest = resolveAutoBewerbRecipient("", r.recipient_email, r.ad_extracted);
          const issues: string[] = [];
          if (!dest) issues.push(t("autoBewerb.missingRecipient"));
          if (!r.email_subject) issues.push(t("autoBewerb.missingSubject"));
          if (!r.email_account_id) issues.push(t("autoBewerb.missingAccount"));
          return (
            <li key={c.company.id} className="py-2 text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
                <span className="font-semibold text-ink">
                  {name} {job ? <span className="font-normal text-ink-soft">— {job}</span> : null}
                </span>
                <span className={dest ? "font-mono text-xs text-ink-soft" : "text-xs font-semibold text-warning"}>
                  {dest || t("autoBewerb.deliveryNoDest")}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-muted">
                {t("autoBewerb.subjectLabel")}: {r.email_subject || "—"} ·{" "}
                {t("autoBewerb.emailAccountLabel")}: {r.email_account_id ? "✓" : "—"} ·{" "}
                {[r.email_attach_cv ? t("autoBewerb.attachCvPdf") : null, r.email_attach_letter ? t("autoBewerb.attachLetterPdf") : null]
                  .filter(Boolean)
                  .join(", ") || t("autoBewerb.noAttachments")}
                {issues.length > 0 && (
                  <span className="ms-2 font-semibold text-warning">· {issues.join(" · ")}</span>
                )}
              </p>
            </li>
          );
        })}
      </ul>
    </SectionCard>
  );
}
