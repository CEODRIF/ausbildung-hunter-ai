"use client";

import Link from "next/link";
import { useActionState, useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
} from "lucide-react";
import { AuthFeedback } from "@/components/auth-feedback";
import { Button } from "@/components/ui";
import { requestPasswordReset } from "@/app/login/actions";
import { updatePassword } from "@/app/reset-password/actions";
import { scorePasswordStrength } from "@/lib/auth-recovery";
import { useI18n } from "@/lib/i18n";
import type { Language } from "@/lib/i18n/dictionaries";

type CopyBundle = {
  // Request mode
  requestTitle: string;
  requestHint: string;
  expiredTitle: string;
  expiredBody: string;
  sendLink: string;
  sendingLink: string;
  resendIn: string;
  spamHint: string;
  // Set-password mode
  verifiedAccount: string;
  newPassword: string;
  confirmPassword: string;
  confirmPlaceholder: string;
  submit: string;
  saving: string;
  strengthLabel: string;
  strengthLevels: [string, string, string, string];
  reqMinLength: string;
  reqLetterAndNumber: string;
  reqMixedOrSymbol: string;
  passwordsMatch: string;
  passwordsMismatch: string;
  needNewLink: string;
  backToSignIn: string;
};

const COPY: Record<Language, CopyBundle> = {
  de: {
    requestTitle: "Link zum Zurücksetzen anfordern",
    requestHint:
      "Geben Sie die E-Mail-Adresse Ihres Kontos ein. Der Link ist aus Sicherheitsgründen nur begrenzt gültig.",
    expiredTitle: "Dieser Link ist abgelaufen oder wurde bereits verwendet",
    expiredBody:
      "Fordern Sie unten einfach einen neuen Link an und öffnen Sie ihn direkt.",
    sendLink: "Link zum Zurücksetzen senden",
    sendingLink: "Wird gesendet …",
    resendIn: "Erneut senden in",
    spamHint:
      "Tipp: Prüfen Sie auch Ihren Spam- oder Werbungsordner, falls die E-Mail nicht sofort eintrifft.",
    verifiedAccount: "Verifiziertes Konto",
    newPassword: "Neues Passwort",
    confirmPassword: "Passwort bestätigen",
    confirmPlaceholder: "Passwort erneut eingeben",
    submit: "Neues Passwort speichern",
    saving: "Wird gespeichert …",
    strengthLabel: "Passwortstärke",
    strengthLevels: ["Schwach", "Mittel", "Gut", "Sehr stark"],
    reqMinLength: "Mindestens 8 Zeichen",
    reqLetterAndNumber: "Buchstaben und Zahlen",
    reqMixedOrSymbol: "Groß-/Kleinschreibung oder Sonderzeichen",
    passwordsMatch: "Passwörter stimmen überein",
    passwordsMismatch: "Passwörter stimmen noch nicht überein",
    needNewLink: "Neuen Link per E-Mail anfordern",
    backToSignIn: "Zurück zur Anmeldung",
  },
  en: {
    requestTitle: "Request a reset link",
    requestHint:
      "Enter the email address for your account. For security, recovery links expire after a short time.",
    expiredTitle: "This reset link has expired or was already used",
    expiredBody:
      "Request a fresh reset link below and open it directly from your inbox.",
    sendLink: "Send reset link",
    sendingLink: "Sending…",
    resendIn: "Resend available in",
    spamHint:
      "Tip: Check your Spam or Promotions folder if the email does not arrive within a minute.",
    verifiedAccount: "Verified account",
    newPassword: "New password",
    confirmPassword: "Confirm password",
    confirmPlaceholder: "Re-enter your new password",
    submit: "Save new password",
    saving: "Saving…",
    strengthLabel: "Password strength",
    strengthLevels: ["Weak", "Fair", "Good", "Strong"],
    reqMinLength: "At least 8 characters",
    reqLetterAndNumber: "Letters and numbers",
    reqMixedOrSymbol: "Upper & lowercase or symbol",
    passwordsMatch: "Passwords match",
    passwordsMismatch: "Passwords do not match yet",
    needNewLink: "Request a new reset link instead",
    backToSignIn: "Back to sign in",
  },
  fr: {
    requestTitle: "Demander un lien de réinitialisation",
    requestHint:
      "Saisissez l'adresse e-mail de votre compte. Pour votre sécurité, le lien expire rapidement.",
    expiredTitle: "Ce lien a expiré ou a déjà été utilisé",
    expiredBody:
      "Demandez un nouveau lien ci-dessous et ouvrez-le directement depuis votre boîte de réception.",
    sendLink: "Envoyer le lien de réinitialisation",
    sendingLink: "Envoi en cours…",
    resendIn: "Nouvel envoi dans",
    spamHint:
      "Conseil : vérifiez aussi vos courriers indésirables (Spam) si l'e-mail tarde à arriver.",
    verifiedAccount: "Compte vérifié",
    newPassword: "Nouveau mot de passe",
    confirmPassword: "Confirmer le mot de passe",
    confirmPlaceholder: "Saisissez à nouveau le mot de passe",
    submit: "Enregistrer le mot de passe",
    saving: "Enregistrement…",
    strengthLabel: "Robustesse",
    strengthLevels: ["Faible", "Moyen", "Bon", "Très fort"],
    reqMinLength: "Au moins 8 caractères",
    reqLetterAndNumber: "Lettres et chiffres",
    reqMixedOrSymbol: "Majuscule/minuscule ou symbole",
    passwordsMatch: "Les mots de passe correspondent",
    passwordsMismatch: "Les mots de passe ne correspondent pas encore",
    needNewLink: "Demander un nouveau lien par e-mail",
    backToSignIn: "Retour à la connexion",
  },
  ar: {
    requestTitle: "طلب رابط إعادة تعيين كلمة المرور",
    requestHint:
      "أدخل البريد الإلكتروني لحسابك وسنرسل لك رابطاً آمناً. تنتهي صلاحية الرابط بعد مدة قصيرة لحماية حسابك.",
    expiredTitle: "انتهت صلاحية الرابط أو تم استخدامه مسبقاً",
    expiredBody:
      "يمكنك طلب رابط جديد من النموذج أدناه وفتحه مباشرة من بريدك الإلكتروني.",
    sendLink: "إرسال رابط إعادة التعيين",
    sendingLink: "جارٍ الإرسال…",
    resendIn: "يمكن إعادة الإرسال بعد",
    spamHint:
      "ملاحظة: تحقق أيضاً من مجلد الرسائل غير المرغوب فيها (Spam) إذا لم تصلك الرسالة خلال دقيقة.",
    verifiedAccount: "تم التحقق من الحساب",
    newPassword: "كلمة المرور الجديدة",
    confirmPassword: "تأكيد كلمة المرور الجديدة",
    confirmPlaceholder: "أعد إدخال كلمة المرور الجديدة",
    submit: "حفظ كلمة المرور الجديدة",
    saving: "جارٍ الحفظ…",
    strengthLabel: "قوة كلمة المرور",
    strengthLevels: ["ضعيفة", "متوسطة", "جيدة", "قوية جداً"],
    reqMinLength: "8 أحرف على الأقل",
    reqLetterAndNumber: "حروف وأرقام",
    reqMixedOrSymbol: "أحرف كبيرة وصغيرة أو رموز",
    passwordsMatch: "كلمتا المرور متطابقتان",
    passwordsMismatch: "كلمتا المرور غير متطابقتين بعد",
    needNewLink: "طلب رابط جديد عبر البريد الإلكتروني",
    backToSignIn: "العودة لتسجيل الدخول",
  },
};

const STRENGTH_BAR_COLORS: Record<1 | 2 | 3 | 4, string> = {
  1: "bg-danger",
  2: "bg-warning",
  3: "bg-accent",
  4: "bg-success",
};

const STRENGTH_TEXT_COLORS: Record<1 | 2 | 3 | 4, string> = {
  1: "text-danger",
  2: "text-warning",
  3: "text-accent",
  4: "text-success",
};

export function ResetPasswordForm({
  hasSession = false,
  accountEmail = "",
  linkExpired = false,
}: {
  hasSession?: boolean;
  accountEmail?: string;
  linkExpired?: boolean;
}) {
  const { t, lang } = useI18n();
  const copy = COPY[lang];

  const [sessionActive, setSessionActive] = useState(hasSession);
  const [activeEmail, setActiveEmail] = useState(accountEmail);
  const [forceRequestMode, setForceRequestMode] = useState(false);
  const [hashExpired, setHashExpired] = useState(false);

  const [updateState, updateAction, updatePending] = useActionState(
    updatePassword,
    { error: "" },
  );
  const [requestState, requestAction, requestPending] = useActionState(
    requestPasswordReset,
    {} as { error?: string; success?: string },
  );

  // Request-mode state
  const [email, setEmail] = useState(accountEmail);
  const [cooldown, setCooldown] = useState(0);

  // Set-password state
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  // Cross-device implicit recovery handler:
  // Supabase sends `#access_token=...&refresh_token=...&type=recovery` in the
  // URL hash (or `#error=...&error_code=otp_expired` when expired). We hand
  // the tokens to `POST /api/auth/recovery` so the server verifies them with
  // Supabase Auth and sets HTTP-only session cookies that work across every
  // browser and mobile in-app WebView (Gmail, Outlook, Safari, Chrome).
  useEffect(() => {
    if (sessionActive || typeof window === "undefined") return;
    const rawHash = window.location.hash.replace(/^#/, "");
    if (!rawHash) return;

    const hashParams = new URLSearchParams(rawHash);
    const hashError = hashParams.get("error") || hashParams.get("error_code");
    const accessToken = hashParams.get("access_token");
    const refreshToken = hashParams.get("refresh_token");
    const type = hashParams.get("type");

    let cancelled = false;

    if (hashError) {
      window.history.replaceState(null, "", "/reset-password?expired=1");
      void Promise.resolve().then(() => {
        if (!cancelled) setHashExpired(true);
      });
      return () => {
        cancelled = true;
      };
    }

    if (!accessToken || !refreshToken || (type && type !== "recovery")) return;

    void fetch("/api/auth/recovery", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ accessToken, refreshToken }),
    })
      .then(async (res) => {
        if (cancelled) return;
        if (!res.ok) {
          window.history.replaceState(null, "", "/reset-password?expired=1");
          setHashExpired(true);
          return;
        }
        const data = (await res.json()) as { ok?: boolean; email?: string };
        if (cancelled) return;
        if (data.ok) {
          window.history.replaceState(null, "", "/reset-password?ready=1");
          setActiveEmail(data.email ?? "");
          setSessionActive(true);
          setForceRequestMode(false);
          setHashExpired(false);
        } else {
          window.history.replaceState(null, "", "/reset-password?expired=1");
          setHashExpired(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          window.history.replaceState(null, "", "/reset-password?expired=1");
          setHashExpired(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [sessionActive]);

  // Countdown tick for resend cooldown after a successful request submission
  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  const showSetPasswordMode = sessionActive && !forceRequestMode;
  const showExpiredBanner = linkExpired || hashExpired;
  const strength = scorePasswordStrength(password);
  const activeScore = strength.score === 0 ? null : strength.score;
  const confirmTyped = confirmPassword.length > 0;
  const passwordsMatch = confirmTyped && password === confirmPassword;

  // ---------------------------------------------------------------------------
  // Mode 1: Request a password-reset link
  // ---------------------------------------------------------------------------
  if (!showSetPasswordMode) {
    return (
      <div className="space-y-4">
        {showExpiredBanner && !requestState.success && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-2xl border border-warning/35 bg-warning-soft px-3.5 py-3 text-xs leading-5 text-ink"
          >
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0 text-warning"
              aria-hidden="true"
            />
            <div>
              <p className="font-bold text-ink">{copy.expiredTitle}</p>
              <p className="mt-0.5 text-muted">{copy.expiredBody}</p>
            </div>
          </div>
        )}

        <div className="flex items-start gap-3 rounded-2xl border border-line bg-surface-2/60 p-4">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
            <KeyRound className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <p className="text-sm font-bold text-ink">{copy.requestTitle}</p>
            <p className="mt-1 text-xs leading-5 text-muted">
              {copy.requestHint}
            </p>
          </div>
        </div>

        <form
          action={requestAction}
          onSubmit={() => {
            if (email.trim().includes("@")) {
              setCooldown(60);
            }
          }}
          className="space-y-4"
        >
          <div>
            <label
              htmlFor="recovery-email"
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
                id="recovery-email"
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

          <AuthFeedback state={requestState} />

          {requestState.success && (
            <p className="rounded-xl border border-line bg-surface-2/50 px-3 py-2 text-xs leading-5 text-muted">
              {copy.spamHint}
            </p>
          )}

          <Button
            type="submit"
            size="lg"
            className="w-full"
            disabled={requestPending || cooldown > 0}
          >
            {requestPending ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>{copy.sendingLink}</span>
              </>
            ) : cooldown > 0 ? (
              <span>
                {copy.resendIn} {cooldown}s
              </span>
            ) : (
              <>
                <span>{copy.sendLink}</span>
                <ArrowRight
                  className="h-4 w-4 rtl:rotate-180"
                  aria-hidden="true"
                />
              </>
            )}
          </Button>
        </form>

        <p className="pt-2 text-center text-sm text-muted">
          <Link
            href="/login"
            className="inline-flex items-center gap-1.5 font-semibold text-accent underline-offset-2 hover:underline"
          >
            <ArrowLeft className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
            <span>{copy.backToSignIn}</span>
          </Link>
        </p>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // Mode 2: Set a new password (verified recovery session active)
  // ---------------------------------------------------------------------------
  return (
    <form action={updateAction} className="space-y-4">
      {activeEmail && (
        <div className="flex items-center gap-2.5 rounded-2xl border border-success/25 bg-success-soft/70 px-3.5 py-2.5 text-xs">
          <ShieldCheck
            className="h-4 w-4 shrink-0 text-success"
            aria-hidden="true"
          />
          <div className="min-w-0">
            <span className="font-semibold text-success">
              {copy.verifiedAccount}:{" "}
            </span>
            <span
              dir="ltr"
              className="inline-block truncate font-bold text-ink"
            >
              {activeEmail}
            </span>
          </div>
        </div>
      )}

      {/* New password */}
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
            maxLength={128}
            required
            className="h-11 w-full rounded-2xl border border-line-strong bg-surface pe-11 ps-10 text-sm text-ink shadow-[var(--shadow-card)] outline-none transition placeholder:text-faint focus:border-accent focus:ring-4 focus:ring-accent/10"
          />
          <button
            type="button"
            onClick={() => setShowPassword((value) => !value)}
            aria-label={
              showPassword ? t("auth.form.hide") : t("auth.form.show")
            }
            className="absolute end-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-xl text-muted transition-colors hover:bg-surface-2 hover:text-ink"
          >
            {showPassword ? (
              <EyeOff className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Eye className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>

        {/* 4-segment strength meter */}
        {activeScore !== null && (
          <div className="mt-2.5 space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-muted">{copy.strengthLabel}</span>
              <span
                className={`font-bold ${STRENGTH_TEXT_COLORS[activeScore]}`}
              >
                {copy.strengthLevels[activeScore - 1]}
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1.5" aria-hidden="true">
              {[1, 2, 3, 4].map((level) => (
                <span
                  key={level}
                  className={`h-1.5 rounded-full transition-colors ${
                    level <= activeScore
                      ? STRENGTH_BAR_COLORS[activeScore]
                      : "bg-line"
                  }`}
                />
              ))}
            </div>
          </div>
        )}

        {/* Live checklist */}
        <ul className="mt-2.5 space-y-1 text-xs">
          <li
            className={`flex items-center gap-1.5 ${
              strength.hasMinLength ? "font-medium text-success" : "text-muted"
            }`}
          >
            <Check
              className={`h-3.5 w-3.5 shrink-0 ${
                strength.hasMinLength ? "opacity-100" : "opacity-35"
              }`}
              aria-hidden="true"
            />
            <span>{copy.reqMinLength}</span>
          </li>
          <li
            className={`flex items-center gap-1.5 ${
              strength.hasLetter && strength.hasNumber
                ? "font-medium text-success"
                : "text-muted"
            }`}
          >
            <Check
              className={`h-3.5 w-3.5 shrink-0 ${
                strength.hasLetter && strength.hasNumber
                  ? "opacity-100"
                  : "opacity-35"
              }`}
              aria-hidden="true"
            />
            <span>{copy.reqLetterAndNumber}</span>
          </li>
          <li
            className={`flex items-center gap-1.5 ${
              strength.hasMixedOrSymbol
                ? "font-medium text-success"
                : "text-muted"
            }`}
          >
            <Check
              className={`h-3.5 w-3.5 shrink-0 ${
                strength.hasMixedOrSymbol ? "opacity-100" : "opacity-35"
              }`}
              aria-hidden="true"
            />
            <span>{copy.reqMixedOrSymbol}</span>
          </li>
        </ul>
      </div>

      {/* Confirm password */}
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
            type={showConfirm ? "text" : "password"}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder={copy.confirmPlaceholder}
            autoComplete="new-password"
            minLength={8}
            maxLength={128}
            required
            className="h-11 w-full rounded-2xl border border-line-strong bg-surface pe-11 ps-10 text-sm text-ink shadow-[var(--shadow-card)] outline-none transition placeholder:text-faint focus:border-accent focus:ring-4 focus:ring-accent/10"
          />
          <button
            type="button"
            onClick={() => setShowConfirm((value) => !value)}
            aria-label={showConfirm ? t("auth.form.hide") : t("auth.form.show")}
            className="absolute end-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-xl text-muted transition-colors hover:bg-surface-2 hover:text-ink"
          >
            {showConfirm ? (
              <EyeOff className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Eye className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>
        {confirmTyped && (
          <p
            className={`mt-1.5 flex items-center gap-1.5 text-xs font-medium ${
              passwordsMatch ? "text-success" : "text-danger"
            }`}
          >
            <Check
              className={`h-3.5 w-3.5 shrink-0 ${
                passwordsMatch ? "opacity-100" : "opacity-35"
              }`}
              aria-hidden="true"
            />
            <span>
              {passwordsMatch ? copy.passwordsMatch : copy.passwordsMismatch}
            </span>
          </p>
        )}
      </div>

      <AuthFeedback state={updateState} />

      <Button
        type="submit"
        size="lg"
        className="mt-1 w-full"
        disabled={
          updatePending ||
          !strength.hasMinLength ||
          (confirmTyped && !passwordsMatch)
        }
      >
        {updatePending ? (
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

      <div className="flex flex-col items-center gap-2 pt-2 text-center text-xs text-muted">
        <button
          type="button"
          onClick={() => setForceRequestMode(true)}
          className="font-medium text-muted underline-offset-2 transition-colors hover:text-accent hover:underline"
        >
          {copy.needNewLink}
        </button>
        <Link
          href="/login"
          className="text-sm font-semibold text-accent underline-offset-2 hover:underline"
        >
          {copy.backToSignIn}
        </Link>
      </div>
    </form>
  );
}
