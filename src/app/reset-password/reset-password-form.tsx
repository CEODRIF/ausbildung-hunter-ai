"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { ArrowRight, Check, Eye, EyeOff, Loader2, Lock } from "lucide-react";
import { AuthFeedback } from "@/components/auth-feedback";
import { Button } from "@/components/ui";
import { updatePassword } from "@/app/reset-password/actions";
import { useI18n } from "@/lib/i18n";
import type { Language } from "@/lib/i18n/dictionaries";

const COPY: Record<
  Language,
  {
    newPassword: string;
    confirmPassword: string;
    confirmPlaceholder: string;
    submit: string;
    saving: string;
    backToSignIn: string;
  }
> = {
  de: {
    newPassword: "Neues Passwort",
    confirmPassword: "Passwort bestätigen",
    confirmPlaceholder: "Passwort erneut eingeben",
    submit: "Passwort speichern",
    saving: "Wird gespeichert …",
    backToSignIn: "Zur Anmeldung",
  },
  en: {
    newPassword: "New password",
    confirmPassword: "Confirm password",
    confirmPlaceholder: "Re-enter your password",
    submit: "Save new password",
    saving: "Saving…",
    backToSignIn: "Go to sign in",
  },
  fr: {
    newPassword: "Nouveau mot de passe",
    confirmPassword: "Confirmer le mot de passe",
    confirmPlaceholder: "Saisissez à nouveau le mot de passe",
    submit: "Enregistrer le mot de passe",
    saving: "Enregistrement…",
    backToSignIn: "Aller à la connexion",
  },
  ar: {
    newPassword: "كلمة المرور الجديدة",
    confirmPassword: "تأكيد كلمة المرور",
    confirmPlaceholder: "أعد إدخال كلمة المرور",
    submit: "حفظ كلمة المرور الجديدة",
    saving: "جارٍ الحفظ…",
    backToSignIn: "العودة لتسجيل الدخول",
  },
};

export function ResetPasswordForm() {
  const { t, lang } = useI18n();
  const copy = COPY[lang];
  const [state, formAction, pending] = useActionState(updatePassword, {
    error: "",
  });

  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  return (
    <form action={formAction} className="space-y-4">
      <div>
        <label
          htmlFor="new-password"
          className="mb-1.5 block text-sm font-semibold text-ink-soft"
        >
          {copy.newPassword}
        </label>
        <div className="relative">
          <Lock
            className="pointer-events-none absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-faint"
            aria-hidden="true"
          />
          <input
            id="new-password"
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
            className="absolute end-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-xl text-muted transition-colors hover:bg-surface-2 hover:text-ink"
          >
            {showPassword ? (
              <EyeOff className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Eye className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>
        <p
          className={`mt-2 flex items-center gap-1.5 text-xs ${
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

      <div>
        <label
          htmlFor="confirm-password"
          className="mb-1.5 block text-sm font-semibold text-ink-soft"
        >
          {copy.confirmPassword}
        </label>
        <div className="relative">
          <Lock
            className="pointer-events-none absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-faint"
            aria-hidden="true"
          />
          <input
            id="confirm-password"
            name="confirmPassword"
            type={showPassword ? "text" : "password"}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder={copy.confirmPlaceholder}
            autoComplete="new-password"
            minLength={8}
            required
            className="h-11 w-full rounded-2xl border border-line-strong bg-surface pe-3.5 ps-10 text-sm text-ink shadow-[var(--shadow-card)] outline-none transition placeholder:text-faint focus:border-accent focus:ring-4 focus:ring-accent/10"
          />
        </div>
      </div>

      <AuthFeedback state={state} />

      <Button type="submit" size="lg" className="mt-1 w-full" disabled={pending}>
        {pending ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            <span>{copy.saving}</span>
          </>
        ) : (
          <>
            <span>{copy.submit}</span>
            <ArrowRight className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
          </>
        )}
      </Button>

      <p className="pt-2 text-center text-sm text-muted">
        <Link
          href="/login"
          className="font-semibold text-accent underline-offset-2 hover:underline"
        >
          {copy.backToSignIn}
        </Link>
      </p>
    </form>
  );
}
