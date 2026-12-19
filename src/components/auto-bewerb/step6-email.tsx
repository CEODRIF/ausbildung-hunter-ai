"use client";

import { useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Briefcase,
  CheckCircle2,
  Eye,
  GraduationCap,
  Mail,
  Save,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { Button, Input } from "@/components/ui";
import { EmptyState } from "@/components/ui/feedback";
import { useI18n } from "@/lib/i18n";
import {
  AUTO_BEWERB_EMAIL_TEMPLATE_MAX,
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
  selectAutoVariedTemplateForCompany,
} from "@/lib/auto-bewerb/deliverability";
import { sanitizeEmailHtml } from "@/lib/email-sanitize";
import { saveEmailSettingsAction, saveEmailTemplateAction } from "@/app/auto-bewerb/actions";
import { EmailRichEditor } from "./email-rich-editor";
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

interface AiEmailVariant {
  subject: string;
  body: string;
}

export function Step6Email() {
  const {
    ws,
    refresh,
    notify,
    goToStep,
    patchWs,
    applicationMode = "ausbildung",
    applyingFromAbroad = false,
  } = useAutoBewerb();
  const { t, lang } = useI18n();
  const supported = ws.emailSettingsSupported;
  const s = ws.emailSettings;

  const [templateDraft, setTemplateDraft] = useState<string | null>(null);
  const [subject, setSubject] = useState(supported && s ? s.subject || AUTO_BEWERB_EMAIL_DEFAULT_SUBJECT : "");
  const [accountId, setAccountId] = useState(s?.accountId ?? "");
  const [attachCv, setAttachCv] = useState(s?.attachCv ?? true);
  const [attachLetter, setAttachLetter] = useState(s?.attachLetter ?? true);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savingAccount, setSavingAccount] = useState(false);
  const [draftingMode, setDraftingMode] = useState<ApplicationMode | null>(null);
  const [presetMode, setPresetMode] = useState<ApplicationMode>(applicationMode);
  const [activePresetId, setActivePresetId] = useState<string | null>(null);
  const [draftVariants, setDraftVariants] = useState<AiEmailVariant[]>([]);
  const [selectedVariantIdx, setSelectedVariantIdx] = useState(0);
  const [previewCompanyId, setPreviewCompanyId] = useState<string>("");

  const fallbackAccountId =
    ws.emailAccounts.find((a) => a.is_active && !a.requires_reconnect && a.provider === "gmail")?.id ??
    ws.emailAccounts.find((a) => a.is_active && !a.requires_reconnect)?.id ??
    "";
  const effectiveAccountId =
    accountId && ws.emailAccounts.some((a) => a.id === accountId && a.is_active && !a.requires_reconnect)
      ? accountId
      : fallbackAccountId || accountId;

  const serverBody = ws.emailTemplate;
  const bodyDisplay = templateDraft ?? plainToHtmlSafe(serverBody || AUTO_BEWERB_EMAIL_DEFAULT_BODY);
  const bodyDirty = bodyDisplay !== serverBody;
  const templateTooLong = bodyDisplay.length > AUTO_BEWERB_EMAIL_TEMPLATE_MAX;
  const globalDirty =
    bodyDirty ||
    subject !== (s?.subject ?? "") ||
    effectiveAccountId !== (s?.accountId ?? "") ||
    attachCv !== (s?.attachCv ?? true) ||
    attachLetter !== (s?.attachLetter ?? true);

  const account = ws.emailAccounts.find((a) => a.id === effectiveAccountId) ?? null;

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
      setTemplateDraft(null);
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

  const saveTemplate = async () => {
    setSavingTemplate(true);
    const res = await saveEmailTemplateAction(bodyDisplay);
    setSavingTemplate(false);
    if (res.ok) {
      setTemplateDraft(null);
      await refresh();
      notify("success", t("autoBewerb.saved"));
    } else notify("error", t("autoBewerb.saveError"));
  };

  const saveSettings = async (continueToStep7 = false) => {
    await persistGlobalSettings(
      {
        body: bodyDisplay,
        subject,
        accountId: effectiveAccountId,
        attachCv,
        attachLetter,
      },
      { continueToStep7 },
    );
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
  const drafting = draftingMode !== null;

  /** One lightweight AI call generates 4 distinct anti-spam German subjects + bodies. */
  const generateDraft = async (mode: ApplicationMode) => {
    setDraftingMode(mode);
    setPresetMode(mode);
    setDraftVariants([]);
    setSelectedVariantIdx(0);
    try {
      const res = await fetch("/api/auto-bewerb/generate-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          attachmentNames: sharedDocNames.slice(0, 10),
          applicationMode: mode,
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
      if (!res.ok || (!data.subject && (!data.variants || data.variants.length === 0))) {
        notify("error", data.error ?? t("autoBewerb.generateError"));
      } else {
        const list =
          Array.isArray(data.variants) && data.variants.length > 0
            ? data.variants
            : data.subject && data.body
              ? [{ subject: data.subject, body: data.body }]
              : [];
        setDraftVariants(list);
        setSelectedVariantIdx(0);
      }
    } catch {
      notify("error", t("autoBewerb.generateError"));
    } finally {
      setDraftingMode(null);
    }
  };

  const applyDraft = async (d: { subject: string; body: string }, presetId?: string, autoSave = false) => {
    const htmlBody = plainToHtmlSafe(d.body);
    setTemplateDraft(htmlBody);
    if (supported) setSubject(d.subject);
    setActivePresetId(presetId ?? null);
    if (autoSave && supported && effectiveAccountId) {
      await persistGlobalSettings(
        {
          body: htmlBody,
          subject: d.subject,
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
    const modePresets = getEmailTemplatesForMode(mode);
    const first = modePresets[0];
    if (first) {
      await applyDraft({ subject: first.subject, body: first.body }, first.id, true);
    }
  };

  const curatedPresets = getEmailTemplatesForMode(presetMode);
  const activeDraftVariant = draftVariants[selectedVariantIdx] ?? null;

  // Live per-company preview: Company #1 shows the primary template; Companies
  // #2..N preview the exact anti-spam rotated subject & varied German body so
  // the user sees real per-company uniqueness before Step 7.
  const previewIndex = Math.max(
    0,
    previewCompanyId ? ws.companies.findIndex((c) => c.company.id === previewCompanyId) : 0,
  );
  const previewCompany = ws.companies[previewIndex] ?? ws.companies[0];
  const previewRecipient = resolveAutoBewerbRecipient(
    "",
    previewCompany?.company.recipient_email,
    previewCompany?.company.ad_extracted,
  );
  const previewValues = {
    candidate_name: ws.candidateName,
    contact_person: String(previewCompany?.company.ad_extracted?.contactPerson ?? "").trim(),
    company_name: String(previewCompany?.company.ad_extracted?.company || previewCompany?.company.company || "").trim(),
    greeting: buildAutoBewerbGreeting(previewCompany?.company.ad_extracted?.contactPerson),
    position: String(previewCompany?.company.ad_extracted?.jobTitle || previewCompany?.company.ad_extracted?.occupation || "").trim(),
  };
  const escapePreviewHtml = (value: string) =>
    value
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  const escapedPreviewValues = {
    candidate_name: escapePreviewHtml(previewValues.candidate_name),
    contact_person: escapePreviewHtml(previewValues.contact_person),
    company_name: escapePreviewHtml(previewValues.company_name),
    greeting: escapePreviewHtml(previewValues.greeting),
    position: escapePreviewHtml(previewValues.position),
  };

  const showVariedPreview = ws.companies.length > 1 && previewIndex > 0 && Boolean(previewCompany);
  const previewSeed = `${previewCompany?.company.id ?? "c"}:${previewRecipient || previewValues.company_name}`;
  const previewVaried = selectAutoVariedTemplateForCompany({
    baseSubjectTemplate: subject,
    baseBodyTemplate: bodyDisplay,
    seed: previewSeed,
    mode: presetMode,
    enableVariation: showVariedPreview,
  });
  const basePreviewSubject = substituteEmailTokens(previewVaried.subjectTemplate, previewValues).trim();
  const previewSubject = showVariedPreview
    ? applySubjectAntiFingerprintVariation(basePreviewSubject, {
        seed: previewSeed,
        position: previewValues.position,
        companyName: previewValues.company_name,
        candidateName: previewValues.candidate_name,
        mode: presetMode,
      })
    : basePreviewSubject;
  const rawPreviewHtml = showVariedPreview
    ? substituteEmailTokens(previewVaried.bodyTemplate, escapedPreviewValues)
    : substituteEmailTokens(bodyDisplay, escapedPreviewValues);
  const previewHtml = sanitizeEmailHtml(
    showVariedPreview ? applyAntiFingerprintVariation(rawPreviewHtml, previewSeed) : rawPreviewHtml,
  );

  const issues: string[] = [];
  if (supported) {
    if (!bodyDisplay.trim()) issues.push(t("autoBewerb.templateEmptyNote"));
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
    <div className="space-y-5">
      {!supported && <Note kind="error">{t("autoBewerb.emailSettingsMigrationPending")}</Note>}

      {/* 1 — Automatic Anti-Spam Email Center (Ausbildung & Arbeit) */}
      <SectionCard
        title={t("autoBewerb.templateTitle")}
        icon="mail"
        aside={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" onClick={() => void generateDraft("ausbildung")} disabled={drafting}>
              <Sparkles size={14} />
              {draftingMode === "ausbildung" ? t("autoBewerb.generatingButton") : t("autoBewerb.emailDraftAusbildungButton")}
            </Button>
            <Button variant="secondary" size="sm" onClick={() => void generateDraft("arbeit")} disabled={drafting}>
              <Sparkles size={14} />
              {draftingMode === "arbeit" ? t("autoBewerb.generatingButton") : t("autoBewerb.emailDraftJobButton")}
            </Button>
            {supported ? (
              globalDirty && (
                <Button variant="primary" size="sm" onClick={() => void saveSettings(false)} disabled={saving || templateTooLong}>
                  <Save size={14} />
                  {t("autoBewerb.globalSaveButton")}
                </Button>
              )
            ) : (
              <Button variant="primary" size="sm" onClick={() => void saveTemplate()} disabled={savingTemplate || !bodyDirty || templateTooLong}>
                <Save size={14} />
                {t("autoBewerb.templateSaveButton")}
              </Button>
            )}
          </div>
        }
      >
        {/* Automatic Anti-Spam Status & Mode Switcher Bar */}
        <div className="mb-4 flex flex-col gap-3 rounded-2xl border border-success/30 bg-success-soft/35 p-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5">
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-success/15 text-success">
              <ShieldCheck size={17} />
            </span>
            <div className="space-y-0.5">
              <p className="flex flex-wrap items-center gap-2 text-xs font-bold text-ink">
                <span>{t("autoBewerb.step6AutoTitle")}</span>
                <span className="inline-flex items-center gap-1 rounded-full bg-success/15 px-2 py-0.5 text-[10px] font-bold text-success">
                  <CheckCircle2 size={11} />
                  {t("autoBewerb.step6AutoBadge")}
                </span>
              </p>
              <p className="text-xs leading-5 text-muted">{t("autoBewerb.step6AutoBody")}</p>
            </div>
          </div>

          {supported && (
            <Button
              variant="primary"
              size="sm"
              className="shrink-0"
              disabled={saving || templateTooLong}
              onClick={() => (globalDirty ? void saveSettings(true) : goToStep(7))}
            >
              {globalDirty ? t("autoBewerb.saveAndContinueStep7") : t("autoBewerb.step6AutoContinue")}
              <ArrowRight size={14} />
            </Button>
          )}
        </div>

        {/* 1-Click Automatic Mode + 6 Curated German Templates (Ausbildung & Arbeit) */}
        <div className="mb-4 rounded-2xl border border-line bg-surface-2/40 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-ink-soft">
              {t("autoBewerb.emailPresetsTitle")}
            </span>
            <div className="inline-flex rounded-xl border border-line bg-surface p-0.5">
              <button
                type="button"
                onClick={() => void switchModeAndAutoApply("ausbildung")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                  presetMode === "ausbildung"
                    ? "bg-accent text-white"
                    : "text-muted hover:text-ink"
                }`}
              >
                <GraduationCap size={12} />
                {t("autoBewerb.modeAusbildung")}
              </button>
              <button
                type="button"
                onClick={() => void switchModeAndAutoApply("arbeit")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                  presetMode === "arbeit"
                    ? "bg-accent text-white"
                    : "text-muted hover:text-ink"
                }`}
              >
                <Briefcase size={12} />
                {t("autoBewerb.modeJob")}
              </button>
            </div>
          </div>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {curatedPresets.map((preset) => {
              const selected = activePresetId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => void applyDraft({ subject: preset.subject, body: preset.body }, preset.id, true)}
                  className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition-all ${
                    selected
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line bg-surface text-ink-soft hover:border-accent/50 hover:text-ink"
                  }`}
                >
                  {preset.labels[lang] ?? preset.labels.de}
                </button>
              );
            })}
          </div>
        </div>

        {/* 1-Call AI Multi-Variant Pack (4 distinct variations generated at once) */}
        {activeDraftVariant && (
          <div className="mb-4 rounded-2xl border border-accent/30 bg-accent-soft/30 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold text-ink">{t("autoBewerb.emailDraftTitle")}</p>
              {draftVariants.length > 1 && (
                <div className="flex flex-wrap gap-1.5">
                  {draftVariants.map((_, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setSelectedVariantIdx(idx)}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                        selectedVariantIdx === idx
                          ? "bg-accent text-white"
                          : "border border-line bg-surface text-ink-soft hover:border-accent/50"
                      }`}
                    >
                      {t("autoBewerb.step6AiVariantLabel", { n: idx + 1 })}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <p className="mt-2 text-xs font-semibold text-ink-soft">
              {t("autoBewerb.subjectLabel")}: {activeDraftVariant.subject}
            </p>
            <p className="mt-0.5 text-[11px] text-muted">{t("autoBewerb.emailDraftSubjectHint")}</p>
            <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap rounded-xl bg-surface p-3 text-xs leading-5 text-ink-soft">
              {activeDraftVariant.body}
            </pre>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  void applyDraft(activeDraftVariant, undefined, true);
                  setDraftVariants([]);
                }}
              >
                {t("autoBewerb.applyDraftToTemplate")}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setDraftVariants([])}>
                {t("common.close")}
              </Button>
            </div>
          </div>
        )}

        {/* Live per-company preview (shows automatic unique subject & body per company) */}
        <div className="mb-4">
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
            <span className="flex flex-wrap items-center gap-2 text-sm font-semibold text-ink-soft">
              <Eye size={14} />
              <span>{t("autoBewerb.previewTitle")}</span>
              {showVariedPreview && (
                <span className="rounded-full bg-success-soft px-2 py-0.5 text-[10px] font-bold text-success">
                  {t("autoBewerb.step6UniquePreviewBadge")}
                </span>
              )}
            </span>
            {ws.companies.length > 1 && (
              <label className="flex items-center gap-2 text-xs text-muted">
                <span>{t("autoBewerb.previewCompanyLabel")}:</span>
                <select
                  value={previewCompany?.company.id ?? ""}
                  onChange={(e) => setPreviewCompanyId(e.target.value)}
                  className="max-w-[240px] rounded-xl border border-line bg-surface px-2.5 py-1 text-xs font-medium text-ink outline-none focus:border-accent"
                >
                  {ws.companies.map((c, idx) => {
                    const lbl = companyLabel(c.company);
                    return (
                      <option key={c.company.id} value={c.company.id}>
                        {`${idx + 1}. ${lbl.name}`}
                      </option>
                    );
                  })}
                </select>
              </label>
            )}
          </div>
          <div className="rounded-2xl border border-line bg-surface-2/30 p-4">
            <div className="space-y-1 border-b border-line pb-2 text-xs text-muted">
              <p>
                <span className="font-semibold text-ink-soft">{t("autoBewerb.previewSubject")}:</span>{" "}
                <span className="text-ink-soft">{previewSubject || "—"}</span>
              </p>
              <p>
                <span className="font-semibold text-ink-soft">{t("autoBewerb.previewAccount")}:</span>{" "}
                {account ? account.email : t("autoBewerb.missingAccount")}
              </p>
            </div>
            <div
              className="email-editor mt-3 text-sm text-ink-soft"
              dangerouslySetInnerHTML={{
                __html: previewHtml || `<p>${t("autoBewerb.templateEmptyNote")}</p>`,
              }}
            />
          </div>
          <p className="mt-2 text-xs text-muted">
            {ws.companies.length > 1
              ? t("autoBewerb.step6VariedCount", { count: ws.companies.length })
              : t("autoBewerb.previewCount", { count: ws.companies.length })}
          </p>
        </div>

        {/* Optional manual customization (Subject + Rich Editor + Attach Flags) */}
        <div className="rounded-2xl border border-line bg-surface-2/20 p-4">
          <p className="mb-3 text-xs font-semibold text-ink-soft">{t("autoBewerb.step6CustomizeTitle")}</p>
          <div className="grid gap-4 lg:grid-cols-3">
            {supported && (
              <div>
                <Input
                  label={t("autoBewerb.globalSubjectLabel")}
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  hint={t("autoBewerb.subjectTokenHint")}
                />
              </div>
            )}
            <div className={supported ? "lg:col-span-2" : ""}>
              <span className="mb-1.5 block text-sm font-semibold text-ink-soft">{t("autoBewerb.templateLabel")}</span>
              <EmailRichEditor
                value={bodyDisplay}
                onChange={(html) => setTemplateDraft(html)}
                placeholder={t("autoBewerb.templateEmptyNote")}
              />
              <p className="mt-1.5 text-right text-xs text-faint">
                {bodyDisplay.length} / {AUTO_BEWERB_EMAIL_TEMPLATE_MAX}
              </p>
              {templateTooLong && (
                <div className="mt-2">
                  <Note kind="error">{t("autoBewerb.templateTooLong")}</Note>
                </div>
              )}
              <p className="mt-2 text-xs leading-5 text-muted">{t("autoBewerb.templateHint")}</p>
            </div>
          </div>

          {supported && (
            <>
              <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
                <label className="flex items-center gap-2 text-sm font-medium text-ink-soft">
                  <input
                    type="checkbox"
                    checked={attachCv}
                    onChange={(e) => setAttachCv(e.target.checked)}
                    className="h-4 w-4 accent-[var(--color-accent)]"
                  />
                  {t("autoBewerb.attachCvLabel")}
                </label>
                <label className="flex items-center gap-2 text-sm font-medium text-ink-soft">
                  <input
                    type="checkbox"
                    checked={attachLetter}
                    onChange={(e) => setAttachLetter(e.target.checked)}
                    className="h-4 w-4 accent-[var(--color-accent)]"
                  />
                  {t("autoBewerb.attachLetterLabel")}
                </label>
              </div>

              {globalDirty && !templateTooLong && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-accent/30 bg-accent-soft/30 px-3.5 py-2.5">
                  <span className="text-xs font-medium text-ink-soft">
                    {t("autoBewerb.unsavedEmailReminder")}
                  </span>
                  <Button variant="primary" size="sm" onClick={() => void saveSettings(true)} disabled={saving}>
                    <Save size={14} />
                    {t("autoBewerb.saveAndContinueStep7")}
                  </Button>
                </div>
              )}

              {issues.length > 0 && (
                <div className="mt-3 rounded-2xl border border-warning/30 bg-warning-soft/50 p-3">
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
            </>
          )}
        </div>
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

// ---------------------------------------------------------------------------
// Legacy mode (email-settings migration not applied) — the stored
// per-company values are displayed READ-ONLY (the send engine still honors
// them on such databases); editing them is intentionally impossible so the
// migration unlocks exactly ONE global configuration.
// ---------------------------------------------------------------------------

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
              </p>
              {issues.length > 0 && <p className="mt-0.5 text-xs font-semibold text-warning">{issues.join(" · ")}</p>}
            </li>
          );
        })}
      </ul>
    </SectionCard>
  );
}
