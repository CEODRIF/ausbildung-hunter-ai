"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Cookie,
  Copy,
  Flag,
  HelpCircle,
  Lock,
  Mail,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
  Wrench,
} from "lucide-react";
import { CopyEmailButton } from "@/components/copy-email";
import type { Language, LegalDoc } from "@/lib/legal";

type TopicId = "support" | "technical" | "account" | "privacy" | "abuse";

interface TopicItem {
  id: TopicId;
  icon: typeof HelpCircle;
  label: Record<Language, string>;
  subjectPrefix: Record<Language, string>;
}

const TOPICS: TopicItem[] = [
  {
    id: "support",
    icon: HelpCircle,
    label: {
      de: "Allgemeiner Support",
      en: "General Support",
      fr: "Assistance générale",
      ar: "الدعم العام",
    },
    subjectPrefix: {
      de: "[Support]",
      en: "[Support]",
      fr: "[Support]",
      ar: "[الدعم العام]",
    },
  },
  {
    id: "technical",
    icon: Wrench,
    label: {
      de: "Technisches Problem",
      en: "Technical Issue",
      fr: "Problème technique",
      ar: "مشكلة تقنية",
    },
    subjectPrefix: {
      de: "[Technik]",
      en: "[Technical]",
      fr: "[Technique]",
      ar: "[مشكلة تقنية]",
    },
  },
  {
    id: "account",
    icon: UserCheck,
    label: {
      de: "Konto & Plan",
      en: "Account & Plan",
      fr: "Compte & Forfait",
      ar: "الحساب والاشتراك",
    },
    subjectPrefix: {
      de: "[Konto]",
      en: "[Account]",
      fr: "[Compte]",
      ar: "[الحساب]",
    },
  },
  {
    id: "privacy",
    icon: ShieldAlert,
    label: {
      de: "Datenschutz & Löschung",
      en: "Privacy & Deletion",
      fr: "Confidentialité",
      ar: "الخصوصية والحذف",
    },
    subjectPrefix: {
      de: "[Datenschutz]",
      en: "[Privacy]",
      fr: "[Confidentialité]",
      ar: "[الخصوصية]",
    },
  },
  {
    id: "abuse",
    icon: Flag,
    label: {
      de: "Missbrauch melden",
      en: "Report Abuse",
      fr: "Signaler un abus",
      ar: "إبلاغ عن إساءة",
    },
    subjectPrefix: {
      de: "[Meldung]",
      en: "[Abuse Report]",
      fr: "[Signalement]",
      ar: "[إبلاغ]",
    },
  },
];

const UI_COPY: Record<
  Language,
  {
    composerTitle: string;
    composerSubtitle: string;
    topicLabel: string;
    nameLabel: string;
    namePlaceholder: string;
    emailLabel: string;
    emailPlaceholder: string;
    subjectLabel: string;
    subjectPlaceholder: string;
    messageLabel: string;
    messagePlaceholder: string;
    openEmailApp: string;
    copyMessage: string;
    copiedMessage: string;
    privacyTip: string;
    directCardTitle: string;
    directCardNote: string;
    shortcutsTitle: string;
    shortcuts: {
      deleteData: string;
      privacy: string;
      aiUsage: string;
      cookies: string;
    };
    tipsTitle: string;
    bodyTopic: string;
    bodyName: string;
    bodyAccountEmail: string;
    bodyMessage: string;
    recipientLine: string;
    subjectLine: string;
  }
> = {
  de: {
    composerTitle: "Nachricht vorbereiten & senden",
    composerSubtitle:
      "Wählen Sie ein Thema und schreiben Sie Ihre Nachricht. Mit einem Klick öffnet sich Ihre E-Mail-App fertig ausgefüllt – oder Sie kopieren die Nachricht direkt.",
    topicLabel: "Thema wählen",
    nameLabel: "Ihr Name (optional)",
    namePlaceholder: "z. B. Max Mustermann",
    emailLabel: "E-Mail Ihres Kontos (optional)",
    emailPlaceholder: "name@beispiel.de",
    subjectLabel: "Betreff",
    subjectPlaceholder: "Kurze Zusammenfassung Ihres Anliegens",
    messageLabel: "Ihre Nachricht",
    messagePlaceholder:
      "Beschreiben Sie kurz Ihr Anliegen, damit wir Ihnen schnell helfen können...",
    openEmailApp: "In E-Mail-App öffnen",
    copyMessage: "Nachricht kopieren",
    copiedMessage: "Nachricht kopiert",
    privacyTip: "Bitte senden Sie niemals Ihr Passwort oder sensible Zugangsdaten.",
    directCardTitle: "Direkte Support-Adresse",
    directCardNote:
      "Wir lesen jede Nachricht sorgfältig und antworten so schnell wie möglich.",
    shortcutsTitle: "Direkte Selbsthilfe",
    shortcuts: {
      deleteData: "Daten exportieren oder Konto löschen",
      privacy: "Datenschutzerklärung",
      aiUsage: "KI-Nutzung",
      cookies: "Cookie-Richtlinie",
    },
    tipsTitle: "Für eine schnelle Antwort",
    bodyTopic: "Thema",
    bodyName: "Name",
    bodyAccountEmail: "Konto-E-Mail",
    bodyMessage: "Nachricht",
    recipientLine: "An",
    subjectLine: "Betreff",
  },
  en: {
    composerTitle: "Write & send your message",
    composerSubtitle:
      "Pick a topic and write your message below. Open it pre-filled in your email app in one click, or copy the full message to paste into webmail.",
    topicLabel: "Choose a topic",
    nameLabel: "Your name (optional)",
    namePlaceholder: "e.g. Alex Meyer",
    emailLabel: "Account email (optional)",
    emailPlaceholder: "you@example.com",
    subjectLabel: "Subject",
    subjectPlaceholder: "Short summary of your request",
    messageLabel: "Message",
    messagePlaceholder:
      "Briefly describe how we can help so we can get back to you faster...",
    openEmailApp: "Open in Email App",
    copyMessage: "Copy message",
    copiedMessage: "Message copied",
    privacyTip: "Never share your password or confidential login credentials.",
    directCardTitle: "Direct support email",
    directCardNote:
      "We read every message carefully and respond as quickly as possible.",
    shortcutsTitle: "Quick self-service",
    shortcuts: {
      deleteData: "Export data or delete account",
      privacy: "Privacy Policy",
      aiUsage: "AI Usage",
      cookies: "Cookie Policy",
    },
    tipsTitle: "Tips for a faster reply",
    bodyTopic: "Topic",
    bodyName: "Name",
    bodyAccountEmail: "Account email",
    bodyMessage: "Message",
    recipientLine: "To",
    subjectLine: "Subject",
  },
  fr: {
    composerTitle: "Rédiger et envoyer votre message",
    composerSubtitle:
      "Choisissez un sujet ci-dessous. Ouvrez votre messagerie pré-remplie en un clic ou copiez le message complet pour l'envoyer depuis votre webmail.",
    topicLabel: "Choisir un sujet",
    nameLabel: "Votre nom (optionnel)",
    namePlaceholder: "ex. Camille Laurent",
    emailLabel: "E-mail du compte (optionnel)",
    emailPlaceholder: "vous@exemple.fr",
    subjectLabel: "Objet",
    subjectPlaceholder: "Résumé court de votre demande",
    messageLabel: "Votre message",
    messagePlaceholder:
      "Décrivez brièvement votre demande afin que nous puissions vous aider rapidement...",
    openEmailApp: "Ouvrir l'application e-mail",
    copyMessage: "Copier le message",
    copiedMessage: "Message copié",
    privacyTip: "Ne partagez jamais votre mot de passe ni vos identifiants.",
    directCardTitle: "Adresse e-mail directe",
    directCardNote:
      "Nous lisons chaque message avec attention et répondons aussi vite que possible.",
    shortcutsTitle: "Accès rapides",
    shortcuts: {
      deleteData: "Exporter ou supprimer mon compte",
      privacy: "Politique de confidentialité",
      aiUsage: "Utilisation de l'IA",
      cookies: "Politique relative aux cookies",
    },
    tipsTitle: "Pour une réponse plus rapide",
    bodyTopic: "Sujet",
    bodyName: "Nom",
    bodyAccountEmail: "E-mail du compte",
    bodyMessage: "Message",
    recipientLine: "À",
    subjectLine: "Objet",
  },
  ar: {
    composerTitle: "اكتب رسالتك وأرسلها بسهولة",
    composerSubtitle:
      "اختر موضوع رسالتك واكتب تفاصيل طلبك. يمكنك فتح تطبيق البريد جاهزاً بضغطة واحدة، أو نسخ الرسالة كاملة وإرسالها من بريدك مباشرة.",
    topicLabel: "اختر الموضوع",
    nameLabel: "الاسم (اختياري)",
    namePlaceholder: "مثال: أحمد المنصوري",
    emailLabel: "بريد حسابك في المنصّة (اختياري)",
    emailPlaceholder: "name@example.com",
    subjectLabel: "عنوان الرسالة",
    subjectPlaceholder: "ملخص قصير لطلبك أو استفسارك",
    messageLabel: "تفاصيل الرسالة",
    messagePlaceholder:
      "اشرح طلبك أو المشكلة باختصار حتى نتمكن من مساعدتك بأسرع وقت...",
    openEmailApp: "فتح في تطبيق البريد",
    copyMessage: "نسخ الرسالة كاملة",
    copiedMessage: "تم نسخ الرسالة",
    privacyTip: "يرجى عدم إرسال كلمة المرور أو أي بيانات دخول سرية أبداً.",
    directCardTitle: "البريد الإلكتروني المباشر للدعم",
    directCardNote: "نقرأ كل رسالة بعناية ونرد عليك في أقرب وقت ممكن.",
    shortcutsTitle: "روابط سريعة",
    shortcuts: {
      deleteData: "تصدير البيانات أو حذف الحساب",
      privacy: "سياسة الخصوصية",
      aiUsage: "استخدام الذكاء الاصطناعي",
      cookies: "سياسة ملفات الارتباط",
    },
    tipsTitle: "نصائح للحصول على رد أسرع",
    bodyTopic: "الموضوع",
    bodyName: "الاسم",
    bodyAccountEmail: "بريد الحساب",
    bodyMessage: "الرسالة",
    recipientLine: "إلى",
    subjectLine: "العنوان",
  },
};

export function ContactHub({
  doc,
  lang,
  email,
}: {
  doc: LegalDoc;
  lang: Language;
  email: string;
}) {
  const copy = UI_COPY[lang];
  const [selectedTopic, setSelectedTopic] = useState<TopicId>("support");
  const [name, setName] = useState("");
  const [accountEmail, setAccountEmail] = useState("");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [copiedAll, setCopiedAll] = useState(false);

  const activeTopic = useMemo(
    () => TOPICS.find((item) => item.id === selectedTopic) ?? TOPICS[0],
    [selectedTopic],
  );

  const fullSubject = useMemo(() => {
    const trimmed = subject.trim();
    const prefix = activeTopic.subjectPrefix[lang];
    return trimmed ? `${prefix} ${trimmed}` : `${prefix} ${activeTopic.label[lang]}`;
  }, [activeTopic, lang, subject]);

  const fullBody = useMemo(() => {
    const lines: string[] = [
      `${copy.bodyTopic}: ${activeTopic.label[lang]}`,
    ];
    if (name.trim()) lines.push(`${copy.bodyName}: ${name.trim()}`);
    if (accountEmail.trim()) {
      lines.push(`${copy.bodyAccountEmail}: ${accountEmail.trim()}`);
    }
    lines.push("", `${copy.bodyMessage}:`, message.trim() || "—");
    return lines.join("\n");
  }, [accountEmail, activeTopic, copy, lang, message, name]);

  const mailtoHref = useMemo(() => {
    const params = new URLSearchParams({
      subject: fullSubject,
      body: fullBody,
    });
    return `mailto:${email}?${params.toString().replace(/\+/g, "%20")}`;
  }, [email, fullBody, fullSubject]);

  const handleCopyFullMessage = async () => {
    const formatted = `${copy.recipientLine}: ${email}\n${copy.subjectLine}: ${fullSubject}\n\n${fullBody}`;
    let ok = false;
    try {
      await navigator.clipboard.writeText(formatted);
      ok = true;
    } catch {
      try {
        const el = document.createElement("textarea");
        el.value = formatted;
        el.setAttribute("readonly", "");
        el.style.position = "fixed";
        el.style.opacity = "0";
        document.body.appendChild(el);
        el.select();
        ok = document.execCommand("copy");
        document.body.removeChild(el);
      } catch {
        ok = false;
      }
    }
    if (ok) {
      setCopiedAll(true);
      setTimeout(() => setCopiedAll(false), 2200);
    }
  };

  const tipsSection = doc.sections.find((s) => s.id === "tips");

  const shortcuts = [
    { href: "/settings/data", label: copy.shortcuts.deleteData, icon: Trash2 },
    { href: "/privacy", label: copy.shortcuts.privacy, icon: ShieldCheck },
    { href: "/ai-usage", label: copy.shortcuts.aiUsage, icon: Sparkles },
    { href: "/cookies", label: copy.shortcuts.cookies, icon: Cookie },
  ];

  return (
    <div className="space-y-8">
      {/* Hero Banner */}
      <section className="relative overflow-hidden rounded-3xl border border-line bg-surface p-6 card-shadow sm:p-8 lg:p-10">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -end-20 -top-20 h-64 w-64 rounded-full bg-accent/10 blur-3xl"
        />
        <div className="relative">
          <div className="flex flex-wrap items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-accent-soft text-accent ring-1 ring-accent/20">
              <Mail className="h-5 w-5" aria-hidden="true" />
            </span>
            {doc.eyebrow && (
              <span className="inline-flex items-center rounded-full border border-accent/20 bg-accent-soft/70 px-3 py-1 text-xs font-bold tracking-wide text-accent">
                {doc.eyebrow[lang]}
              </span>
            )}
          </div>

          <h1 className="mt-5 text-2xl font-extrabold tracking-[-0.03em] text-ink sm:text-4xl">
            {doc.title[lang]}
          </h1>
          <p className="mt-3 max-w-2xl text-[15px] leading-7 text-muted sm:text-base">
            {doc.intro[lang]}
          </p>

          {doc.highlights && doc.highlights.length > 0 && (
            <div className="mt-6 flex flex-wrap gap-2">
              {doc.highlights.map((item, idx) => (
                <span
                  key={idx}
                  className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface-2/80 px-3 py-1.5 text-xs font-semibold text-ink-soft"
                >
                  <CheckCircle2
                    className="h-3.5 w-3.5 shrink-0 text-accent"
                    aria-hidden="true"
                  />
                  <span>{item[lang]}</span>
                </span>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Main Two-Column Grid */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] lg:items-start">
        {/* Interactive Smart Message Composer */}
        <section className="rounded-3xl border border-line bg-surface p-6 card-shadow sm:p-8">
          <h2 className="text-xl font-bold tracking-[-0.02em] text-ink">
            {copy.composerTitle}
          </h2>
          <p className="mt-1.5 text-sm leading-6 text-muted">
            {copy.composerSubtitle}
          </p>

          {/* Topic selector chips */}
          <div className="mt-6">
            <p className="text-xs font-bold uppercase tracking-wider text-faint">
              {copy.topicLabel}
            </p>
            <div
              role="radiogroup"
              aria-label={copy.topicLabel}
              className="mt-2.5 flex flex-wrap gap-2"
            >
              {TOPICS.map((topic) => {
                const Icon = topic.icon;
                const active = topic.id === selectedTopic;
                return (
                  <button
                    key={topic.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setSelectedTopic(topic.id)}
                    className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-all focus:outline-none focus-visible:ring-4 focus-visible:ring-accent/15 sm:text-sm ${
                      active
                        ? "border-accent bg-accent text-white shadow-sm"
                        : "border-line bg-surface-2/60 text-ink-soft hover:border-accent/40 hover:bg-surface-2 hover:text-ink"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{topic.label[lang]}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Fields */}
          <div className="mt-6 space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="contact-name"
                  className="mb-1.5 block text-xs font-semibold text-ink-soft"
                >
                  {copy.nameLabel}
                </label>
                <input
                  id="contact-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={copy.namePlaceholder}
                  className="h-11 w-full rounded-xl border border-line-strong bg-surface px-3.5 text-sm text-ink placeholder:text-faint transition-colors focus:border-accent focus:outline-none focus:ring-4 focus:ring-accent/15"
                />
              </div>

              <div>
                <label
                  htmlFor="contact-email"
                  className="mb-1.5 block text-xs font-semibold text-ink-soft"
                >
                  {copy.emailLabel}
                </label>
                <input
                  id="contact-email"
                  type="email"
                  dir="ltr"
                  value={accountEmail}
                  onChange={(e) => setAccountEmail(e.target.value)}
                  placeholder={copy.emailPlaceholder}
                  className="h-11 w-full rounded-xl border border-line-strong bg-surface px-3.5 text-sm text-ink placeholder:text-faint transition-colors focus:border-accent focus:outline-none focus:ring-4 focus:ring-accent/15"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="contact-subject"
                className="mb-1.5 block text-xs font-semibold text-ink-soft"
              >
                {copy.subjectLabel}
              </label>
              <input
                id="contact-subject"
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder={copy.subjectPlaceholder}
                className="h-11 w-full rounded-xl border border-line-strong bg-surface px-3.5 text-sm text-ink placeholder:text-faint transition-colors focus:border-accent focus:outline-none focus:ring-4 focus:ring-accent/15"
              />
            </div>

            <div>
              <label
                htmlFor="contact-message"
                className="mb-1.5 block text-xs font-semibold text-ink-soft"
              >
                {copy.messageLabel}
              </label>
              <textarea
                id="contact-message"
                rows={5}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder={copy.messagePlaceholder}
                className="w-full resize-y rounded-xl border border-line-strong bg-surface p-3.5 text-sm leading-6 text-ink placeholder:text-faint transition-colors focus:border-accent focus:outline-none focus:ring-4 focus:ring-accent/15"
              />
            </div>

            {/* Action buttons */}
            <div className="flex flex-col gap-2.5 pt-2 sm:flex-row sm:items-center">
              <a
                href={mailtoHref}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-accent px-5 text-sm font-bold text-white shadow-sm transition-all hover:opacity-95 focus:outline-none focus-visible:ring-4 focus-visible:ring-accent/25"
              >
                <Send className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{copy.openEmailApp}</span>
              </a>

              <button
                type="button"
                onClick={() => void handleCopyFullMessage()}
                className={`inline-flex h-11 items-center justify-center gap-2 rounded-xl border px-4 text-sm font-semibold transition-all focus:outline-none focus-visible:ring-4 focus-visible:ring-accent/15 ${
                  copiedAll
                    ? "border-success/30 bg-success-soft text-success"
                    : "border-line-strong bg-surface-2/60 text-ink hover:bg-surface-2"
                }`}
              >
                {copiedAll ? (
                  <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
                ) : (
                  <Copy className="h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                <span>{copiedAll ? copy.copiedMessage : copy.copyMessage}</span>
              </button>
            </div>

            <p className="flex items-center gap-2 pt-1 text-xs text-muted">
              <Lock className="h-3.5 w-3.5 shrink-0 text-faint" aria-hidden="true" />
              <span>{copy.privacyTip}</span>
            </p>
          </div>
        </section>

        {/* Right Column: Direct Email + Self-Service + Tips */}
        <aside className="space-y-5">
          {/* Direct Email Card */}
          <div className="rounded-3xl border border-accent/25 bg-gradient-to-br from-accent-soft/65 via-surface to-surface p-6 card-shadow">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent text-white shadow-sm">
                <Mail className="h-4 w-4" aria-hidden="true" />
              </span>
              <p className="text-xs font-bold uppercase tracking-wider text-accent">
                {copy.directCardTitle}
              </p>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-surface px-4 py-3">
              <a
                href={`mailto:${email}`}
                dir="ltr"
                className="break-all text-base font-bold text-ink underline-offset-4 hover:text-accent hover:underline"
              >
                {email}
              </a>
              <CopyEmailButton email={email} />
            </div>

            <p className="mt-3.5 text-xs leading-5 text-muted">
              {copy.directCardNote}
            </p>
          </div>

          {/* Quick Self-Service Shortcuts */}
          <div className="rounded-3xl border border-line bg-surface p-6 card-shadow">
            <h2 className="text-sm font-bold uppercase tracking-wider text-faint">
              {copy.shortcutsTitle}
            </h2>
            <ul className="mt-3.5 space-y-2">
              {shortcuts.map((item) => {
                const Icon = item.icon;
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      className="group flex items-center justify-between gap-3 rounded-xl border border-line bg-surface-2/45 px-3.5 py-2.5 text-sm font-semibold text-ink-soft transition-colors hover:border-accent/35 hover:bg-accent-soft/40 hover:text-accent"
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon
                          className="h-4 w-4 shrink-0 text-muted group-hover:text-accent"
                          aria-hidden="true"
                        />
                        <span>{item.label}</span>
                      </span>
                      <ArrowRight
                        className="h-4 w-4 shrink-0 text-faint transition-transform group-hover:translate-x-0.5 group-hover:text-accent rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
                        aria-hidden="true"
                      />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* Tips Card */}
          {tipsSection?.li && (
            <div className="rounded-3xl border border-line bg-surface p-6 card-shadow">
              <h2 className="text-sm font-bold uppercase tracking-wider text-faint">
                {copy.tipsTitle}
              </h2>
              <ul className="mt-3.5 space-y-2.5">
                {tipsSection.li.map((tip, idx) => (
                  <li
                    key={idx}
                    className="flex items-start gap-2.5 text-[13.5px] leading-6 text-ink-soft"
                  >
                    <CheckCircle2
                      className="mt-1 h-4 w-4 shrink-0 text-accent"
                      aria-hidden="true"
                    />
                    <span>{tip[lang]}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
