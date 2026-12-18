"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  MailCheck,
  User,
} from "lucide-react";
import { AuthFeedback } from "@/components/auth-feedback";
import { Button } from "@/components/ui";
import { register } from "@/app/register/actions";
import { useI18n } from "@/lib/i18n";
import type { Language } from "@/lib/i18n/dictionaries";
import {
  extractEmailDomain,
  isAllowedRegistrationEmail,
} from "@/lib/registration-email";

const STRENGTH_LABELS: Record<
  Language,
  { weak: string; fair: string; strong: string }
> = {
  de: { weak: "Schwach", fair: "Mittel", strong: "Stark" },
  en: { weak: "Weak", fair: "Good", strong: "Strong" },
  fr: { weak: "Faible", fair: "Correct", strong: "Fort" },
  ar: { weak: "ضعيفة", fair: "جيدة", strong: "قوية" },
};

const EMAIL_POLICY_COPY: Record<
  Language,
  { hint: string; unsupported: string }
> = {
  de: {
    hint: "Erlaubt: Gmail, Outlook, Hotmail, Live & MSN",
    unsupported:
      "Bitte verwenden Sie eine Gmail- oder Microsoft-E-Mail-Adresse (Outlook, Hotmail, Live, MSN).",
  },
  en: {
    hint: "Accepted: Gmail, Outlook, Hotmail, Live & MSN",
    unsupported:
      "Only Gmail and Microsoft (Outlook, Hotmail, Live, MSN) email addresses are accepted.",
  },
  fr: {
    hint: "Acceptés : Gmail, Outlook, Hotmail, Live & MSN",
    unsupported:
      "Seules les adresses Gmail et Microsoft (Outlook, Hotmail, Live, MSN) sont acceptées.",
  },
  ar: {
    hint: "المقبول فقط: Gmail و Outlook و Hotmail و Live و MSN",
    unsupported:
      "يُسمح بالتسجيل فقط عبر بريد Gmail أو بريد مايكروسوفت (Outlook، Hotmail، Live، MSN).",
  },
};

function getPasswordStrength(value: string): 0 | 1 | 2 | 3 {
  if (!value) return 0;
  let score = 0;
  if (value.length >= 8) score += 1;
  if (/[A-Za-z]/.test(value) && /\d/.test(value)) score += 1;
  if (value.length >= 12 || /[^A-Za-z0-9]/.test(value)) score += 1;
  return Math.max(1, Math.min(3, score)) as 1 | 2 | 3;
}

export function RegisterForm() {
  const { t, lang } = useI18n();
  const [state, formAction, pending] = useActionState(
    register,
    {} as { error?: string; success?: string },
  );

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const emailPolicy = EMAIL_POLICY_COPY[lang];
  const parsedDomain = extractEmailDomain(email);
  const emailDomainRejected =
    parsedDomain !== null && !isAllowedRegistrationEmail(email);

  const strength = getPasswordStrength(password);
  const strengthLabels = STRENGTH_LABELS[lang];
  const strengthText =
    strength === 3
      ? strengthLabels.strong
      : strength === 2
        ? strengthLabels.fair
        : strengthLabels.weak;

  // After a successful sign-up, show a clear verification confirmation state.
  if (state.success) {
    return (
      <div className="space-y-5">
        <div className="flex flex-col items-center rounded-2xl border border-success/25 bg-success-soft/60 px-5 py-6 text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-success/15 text-success">
            <MailCheck className="h-6 w-6" aria-hidden="true" />
          </span>
          <div className="mt-4 w-full text-start">
            <AuthFeedback state={state} />
          </div>
          {email && (
            <p
              dir="ltr"
              className="mt-3 rounded-xl border border-line bg-surface px-3 py-1.5 text-xs font-bold text-ink"
            >
              {email}
            </p>
          )}
        </div>

        <p className="text-sm leading-6 text-muted">
          {t("auth.form.checkEmailBefore")}{" "}
          <Link
            href="/verify"
            className="font-semibold text-accent underline-offset-2 hover:underline"
          >
            {t("auth.form.checkEmailLink")}
          </Link>{" "}
          {t("auth.form.checkEmailAfter")}
        </p>

        <Link
          href="/login"
          className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-2xl border border-line-strong bg-surface-2/60 px-4 text-sm font-bold text-ink transition-colors hover:border-accent/40 hover:bg-accent-soft/50 hover:text-accent"
        >
          <span>{t("auth.form.goSignIn")}</span>
          <ArrowRight className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
        </Link>
      </div>
    );
  }

  return (
    <>
      <form action={formAction} className="space-y-4">
        {/* Full name */}
        <div>
          <label
            htmlFor="name"
            className="mb-1.5 block text-sm font-semibold text-ink-soft"
          >
            {t("auth.form.fullName")}
          </label>
          <div className="relative">
            <User
              className="pointer-events-none absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-faint"
              aria-hidden="true"
            />
            <input
              id="name"
              name="fullName"
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder={t("auth.form.fullNamePlaceholder")}
              autoComplete="name"
              minLength={2}
              maxLength={120}
              required
              className="h-11 w-full rounded-2xl border border-line-strong bg-surface pe-3.5 ps-10 text-sm text-ink shadow-[var(--shadow-card)] outline-none transition placeholder:text-faint focus:border-accent focus:ring-4 focus:ring-accent/10"
            />
          </div>
        </div>

        {/* Email */}
        <div>
          <label
            htmlFor="email"
            className="mb-1.5 block text-sm font-semibold text-ink-soft"
          >
            {t("auth.form.email")}
          </label>
          <div className="relative">
            <Mail
              className="pointer-events-none absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-faint"
              aria-hidden="true"
            />
            <input
              id="email"
              name="email"
              type="email"
              dir="ltr"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@gmail.com"
              autoComplete="email"
              aria-invalid={emailDomainRejected || undefined}
              required
              className={`h-11 w-full rounded-2xl border bg-surface pe-3.5 ps-10 text-sm text-ink shadow-[var(--shadow-card)] outline-none transition placeholder:text-faint focus:ring-4 ${
                emailDomainRejected
                  ? "border-danger focus:border-danger focus:ring-danger/15"
                  : "border-line-strong focus:border-accent focus:ring-accent/10"
              }`}
            />
          </div>
          {emailDomainRejected ? (
            <p
              role="alert"
              className="mt-2 flex items-start gap-1.5 text-xs font-medium text-danger"
            >
              <AlertCircle
                className="mt-0.5 h-3.5 w-3.5 shrink-0"
                aria-hidden="true"
              />
              <span>{emailPolicy.unsupported}</span>
            </p>
          ) : (
            <p
              className={`mt-2 flex items-center gap-1.5 text-xs transition-colors ${
                parsedDomain !== null
                  ? "font-medium text-success"
                  : "text-muted"
              }`}
            >
              <Check
                className={`h-3.5 w-3.5 shrink-0 ${
                  parsedDomain !== null ? "opacity-100" : "opacity-40"
                }`}
                aria-hidden="true"
              />
              <span>{emailPolicy.hint}</span>
            </p>
          )}
        </div>

        {/* Password with dedicated input wrapper so toggle is pixel-centered */}
        <div>
          <label
            htmlFor="password"
            className="mb-1.5 block text-sm font-semibold text-ink-soft"
          >
            {t("auth.form.password")}
          </label>
          <div className="relative">
            <Lock
              className="pointer-events-none absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-faint"
              aria-hidden="true"
            />
            <input
              id="password"
              name="password"
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={t("auth.form.createPassword")}
              autoComplete="new-password"
              minLength={8}
              required
              className="h-11 w-full rounded-2xl border border-line-strong bg-surface pe-11 ps-10 text-sm text-ink shadow-[var(--shadow-card)] outline-none transition placeholder:text-faint focus:border-accent focus:ring-4 focus:ring-accent/10"
            />
            <button
              type="button"
              onClick={() => setShowPassword((value) => !value)}
              aria-label={showPassword ? t("auth.form.hide") : t("auth.form.show")}
              className="absolute end-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-xl text-muted transition-colors hover:bg-surface-2 hover:text-ink focus:outline-none focus-visible:ring-4 focus-visible:ring-accent/15"
            >
              {showPassword ? (
                <EyeOff className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Eye className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>

          {/* Live requirement & strength bar */}
          <div className="mt-2 space-y-1.5">
            {password.length > 0 && (
              <div className="flex items-center gap-2">
                <div className="grid flex-1 grid-cols-3 gap-1.5">
                  {[1, 2, 3].map((segment) => (
                    <span
                      key={segment}
                      className={`h-1 rounded-full transition-colors ${
                        strength >= segment
                          ? strength === 3
                            ? "bg-success"
                            : strength === 2
                              ? "bg-amber-500"
                              : "bg-danger"
                          : "bg-line-strong"
                      }`}
                    />
                  ))}
                </div>
                <span
                  className={`text-[11px] font-bold ${
                    strength === 3
                      ? "text-success"
                      : strength === 2
                        ? "text-amber-500"
                        : "text-danger"
                  }`}
                >
                  {strengthText}
                </span>
              </div>
            )}
            <p
              className={`flex items-center gap-1.5 text-xs transition-colors ${
                password.length >= 8 ? "font-medium text-success" : "text-muted"
              }`}
            >
              <Check
                className={`h-3.5 w-3.5 shrink-0 ${
                  password.length >= 8 ? "opacity-100" : "opacity-40"
                }`}
                aria-hidden="true"
              />
              <span>{t("auth.form.passwordHint")}</span>
            </p>
          </div>
        </div>

        {/* Custom accessible checkbox styled cleanly in Light & Dark modes */}
        <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-line bg-surface-2/50 p-3 text-xs leading-5 text-muted transition-colors hover:border-line-strong">
          <span className="relative mt-0.5 flex h-4.5 w-4.5 shrink-0 items-center justify-center">
            <input
              name="terms"
              type="checkbox"
              checked={termsAccepted}
              onChange={(e) => setTermsAccepted(e.target.checked)}
              required
              className="peer sr-only"
            />
            <span
              aria-hidden="true"
              className="flex h-4.5 w-4.5 items-center justify-center rounded-md border border-line-strong bg-surface text-white transition-all peer-checked:border-accent peer-checked:bg-accent peer-focus-visible:ring-4 peer-focus-visible:ring-accent/20"
            >
              <Check
                className={`h-3 w-3 stroke-[3] transition-opacity ${
                  termsAccepted ? "opacity-100" : "opacity-0"
                }`}
              />
            </span>
          </span>
          <span>
            {t("auth.form.termsPrefix")}{" "}
            <Link
              href="/terms"
              className="font-semibold text-accent underline-offset-2 hover:underline focus:outline-none focus-visible:ring-4 focus-visible:ring-accent/15"
            >
              {t("auth.form.termsOfService")}
            </Link>{" "}
            {t("auth.form.termsAnd")}{" "}
            <Link
              href="/privacy"
              className="font-semibold text-accent underline-offset-2 hover:underline focus:outline-none focus-visible:ring-4 focus-visible:ring-accent/15"
            >
              {t("auth.form.privacyPolicy")}
            </Link>
            {t("auth.form.termsSuffix")}
          </span>
        </label>

        <AuthFeedback state={state} />

        <Button
          type="submit"
          size="lg"
          className="mt-1 w-full"
          disabled={pending || emailDomainRejected}
        >
          {pending ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              <span>{t("auth.form.creatingWorkspace")}</span>
            </>
          ) : (
            <>
              <span>{t("auth.form.createWorkspace")}</span>
              <ArrowRight className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
            </>
          )}
        </Button>
      </form>

      <p className="mt-6 text-center text-sm text-muted">
        {t("auth.form.haveAccount")}{" "}
        <Link
          href="/login"
          className="font-bold text-accent underline-offset-2 hover:underline"
        >
          {t("auth.form.signIn")}
        </Link>
      </p>
    </>
  );
}
