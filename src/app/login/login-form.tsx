"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
} from "lucide-react";
import { AuthFeedback } from "@/components/auth-feedback";
import { Button } from "@/components/ui";
import { login, requestPasswordReset } from "@/app/login/actions";
import { useI18n } from "@/lib/i18n";
import type { Language } from "@/lib/i18n/dictionaries";

const RESET_COPY: Record<
  Language,
  {
    title: string;
    subtitle: string;
    submit: string;
    sending: string;
    backToLogin: string;
  }
> = {
  de: {
    title: "Passwort zurücksetzen",
    subtitle:
      "Geben Sie Ihre Konto-E-Mail ein. Wir senden Ihnen einen sicheren Link zum Festlegen eines neuen Passworts.",
    submit: "Link zum Zurücksetzen senden",
    sending: "Wird gesendet …",
    backToLogin: "Zurück zur Anmeldung",
  },
  en: {
    title: "Reset your password",
    subtitle:
      "Enter your account email and we will send you a secure link to choose a new password.",
    submit: "Send reset link",
    sending: "Sending…",
    backToLogin: "Back to sign in",
  },
  fr: {
    title: "Réinitialiser le mot de passe",
    subtitle:
      "Saisissez l'adresse e-mail de votre compte pour recevoir un lien sécurisé de réinitialisation.",
    submit: "Envoyer le lien",
    sending: "Envoi en cours…",
    backToLogin: "Retour à la connexion",
  },
  ar: {
    title: "إعادة تعيين كلمة المرور",
    subtitle:
      "أدخل البريد الإلكتروني لحسابك وسنرسل لك رابطاً آمناً لاختيار كلمة مرور جديدة.",
    submit: "إرسال رابط إعادة التعيين",
    sending: "جارٍ الإرسال…",
    backToLogin: "العودة لتسجيل الدخول",
  },
};

/**
 * Redesigned LoginForm:
 *  - Controlled email state (never lost on failed attempt)
 *  - Leading field icons & pixel-aligned Eye/EyeOff password toggle (LTR + RTL)
 *  - Working inline "Forgot password?" reset mode backed by requestPasswordReset
 *  - Dead disabled Google button removed
 *  - Carries validated `returnTo` hidden field to the login server action
 */
export function LoginForm({
  initialError,
  returnTo,
}: {
  initialError?: string;
  returnTo?: string | null;
}) {
  const { t, lang } = useI18n();
  const [state, formAction, pending] = useActionState(login, {
    error: initialError ?? "",
  });
  const [resetState, resetAction, resetPending] = useActionState(
    requestPasswordReset,
    {} as { error?: string; success?: string },
  );

  const [email, setEmail] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [forgotMode, setForgotMode] = useState(false);

  const resetCopy = RESET_COPY[lang];

  if (forgotMode) {
    return (
      <div className="space-y-5">
        <div className="flex items-start gap-3 rounded-2xl border border-line bg-surface-2/60 p-4">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
            <KeyRound className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <p className="text-sm font-bold text-ink">{resetCopy.title}</p>
            <p className="mt-1 text-xs leading-5 text-muted">
              {resetCopy.subtitle}
            </p>
          </div>
        </div>

        <form action={resetAction} className="space-y-4">
          <div>
            <label
              htmlFor="reset-email"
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
                id="reset-email"
                name="email"
                type="email"
                dir="ltr"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
                required
                className="h-11 w-full rounded-2xl border border-line-strong bg-surface pe-3.5 ps-10 text-sm text-ink shadow-[var(--shadow-card)] outline-none transition placeholder:text-faint focus:border-accent focus:ring-4 focus:ring-accent/10"
              />
            </div>
          </div>

          <AuthFeedback state={resetState} />

          <Button type="submit" size="lg" className="w-full" disabled={resetPending}>
            {resetPending ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>{resetCopy.sending}</span>
              </>
            ) : (
              <span>{resetCopy.submit}</span>
            )}
          </Button>
        </form>

        <button
          type="button"
          onClick={() => setForgotMode(false)}
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl py-2 text-sm font-semibold text-muted transition-colors hover:text-accent"
        >
          <ArrowLeft className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
          <span>{resetCopy.backToLogin}</span>
        </button>
      </div>
    );
  }

  return (
    <>
      <form action={formAction} className="space-y-4">
        {returnTo && <input type="hidden" name="returnTo" value={returnTo} />}

        {/* Email field */}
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
              placeholder="you@example.com"
              autoComplete="email"
              required
              className="h-11 w-full rounded-2xl border border-line-strong bg-surface pe-3.5 ps-10 text-sm text-ink shadow-[var(--shadow-card)] outline-none transition placeholder:text-faint focus:border-accent focus:ring-4 focus:ring-accent/10"
            />
          </div>
        </div>

        {/* Password field */}
        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <label
              htmlFor="password"
              className="text-sm font-semibold text-ink-soft"
            >
              {t("auth.form.password")}
            </label>
            <button
              type="button"
              onClick={() => setForgotMode(true)}
              className="text-xs font-semibold text-accent transition-colors hover:text-accent-deep hover:underline focus:outline-none focus-visible:ring-4 focus-visible:ring-accent/15"
            >
              {t("auth.form.forgotPassword")}
            </button>
          </div>
          <div className="relative">
            <Lock
              className="pointer-events-none absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-faint"
              aria-hidden="true"
            />
            <input
              id="password"
              name="password"
              type={showPassword ? "text" : "password"}
              placeholder={t("auth.form.passwordPlaceholder")}
              autoComplete="current-password"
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
        </div>

        <AuthFeedback state={state} />

        {state.needsVerification && (
          <div className="rounded-2xl border border-accent/25 bg-accent-soft/50 px-3.5 py-2.5 text-center text-xs font-medium text-ink-soft">
            <Link
              href="/verify"
              className="font-bold text-accent underline-offset-2 hover:underline"
            >
              {t("auth.form.checkEmailLink")}
            </Link>
          </div>
        )}

        <Button
          type="submit"
          size="lg"
          className="mt-1 w-full"
          disabled={pending}
        >
          {pending ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              <span>{t("auth.form.signingIn")}</span>
            </>
          ) : (
            <>
              <span>{t("auth.form.signIn")}</span>
              <ArrowRight className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
            </>
          )}
        </Button>
      </form>

      <p className="mt-6 text-center text-sm text-muted">
        {t("auth.form.newHere")}{" "}
        <Link
          href="/register"
          className="font-bold text-accent underline-offset-2 hover:underline"
        >
          {t("auth.form.createAccount")}
        </Link>
      </p>

      <p className="mt-4 text-center text-[11px] leading-5 text-faint">
        {t("auth.form.termsPrefix")}{" "}
        <Link href="/terms" className="underline hover:text-accent">
          {t("auth.form.termsOfService")}
        </Link>{" "}
        {t("auth.form.termsAnd")}{" "}
        <Link href="/privacy" className="underline hover:text-accent">
          {t("auth.form.privacyPolicy")}
        </Link>
        {t("auth.form.termsSuffix")}
      </p>
    </>
  );
}
