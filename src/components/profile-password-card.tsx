"use client";

import { useEffect, useState, useTransition } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
} from "lucide-react";
import { Button } from "@/components/ui";
import {
  changeAccountPassword,
  sendProfilePasswordResetEmail,
  type PasswordChangeResult,
  type ProfilePasswordResetResult,
} from "@/app/settings/profile/actions";
import { scorePasswordStrength } from "@/lib/auth-recovery";
import { useI18n } from "@/lib/i18n";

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

const STRENGTH_KEYS: Record<1 | 2 | 3 | 4, string> = {
  1: "profile.page.security.strengthWeak",
  2: "profile.page.security.strengthFair",
  3: "profile.page.security.strengthGood",
  4: "profile.page.security.strengthStrong",
};

export function ProfilePasswordCard({ userEmail }: { userEmail: string }) {
  const { t } = useI18n();

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const [changeFeedback, setChangeFeedback] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);
  const [resetFeedback, setResetFeedback] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);
  const [resetCooldown, setResetCooldown] = useState(0);

  const [isChanging, startChangeTransition] = useTransition();
  const [isSendingReset, startResetTransition] = useTransition();

  useEffect(() => {
    if (resetCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResetCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resetCooldown]);

  const strength = scorePasswordStrength(newPassword);
  const activeScore = strength.score === 0 ? null : strength.score;
  const confirmTyped = confirmPassword.length > 0;
  const passwordsMatch = confirmTyped && newPassword === confirmPassword;

  function mapChangeError(
    error: Extract<PasswordChangeResult, { ok: false }>["error"],
  ): string {
    switch (error) {
      case "invalid_current":
        return t("profile.page.security.errInvalidCurrent");
      case "too_short":
        return t("profile.page.security.errTooShort");
      case "too_long":
        return t("profile.page.security.errTooLong");
      case "mismatch":
        return t("profile.page.security.errMismatch");
      case "same_password":
        return t("profile.page.security.errSamePassword");
      case "rate_limited":
        return t("profile.page.security.errRateLimited");
      default:
        return t("profile.page.security.errFailed");
    }
  }

  function mapResetError(
    error: Extract<ProfilePasswordResetResult, { ok: false }>["error"],
  ): string {
    if (error === "rate_limited") {
      return t("profile.page.security.errRateLimited");
    }
    return t("profile.page.security.errFailed");
  }

  function handleChangeSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setChangeFeedback(null);

    const fd = new FormData();
    fd.set("currentPassword", currentPassword);
    fd.set("newPassword", newPassword);
    fd.set("confirmPassword", confirmPassword);

    startChangeTransition(async () => {
      const result = await changeAccountPassword(fd);
      if (result.ok) {
        setCurrentPassword("");
        setNewPassword("");
        setConfirmPassword("");
        setChangeFeedback({
          tone: "success",
          text: t("profile.page.security.saved"),
        });
      } else {
        setChangeFeedback({
          tone: "error",
          text: mapChangeError(result.error),
        });
      }
    });
  }

  function handleSendResetLink() {
    setResetFeedback(null);
    startResetTransition(async () => {
      const result = await sendProfilePasswordResetEmail();
      if (result.ok) {
        setResetCooldown(60);
        setResetFeedback({
          tone: "success",
          text: t("profile.page.security.resetSent"),
        });
      } else {
        setResetFeedback({
          tone: "error",
          text: mapResetError(result.error),
        });
      }
    });
  }

  const inputClass =
    "h-11 w-full rounded-2xl border border-line-strong bg-surface pe-11 ps-10 text-sm text-ink shadow-[var(--shadow-card)] outline-none transition placeholder:text-faint focus:border-accent focus:ring-4 focus:ring-accent/10";

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Left: Change password directly */}
      <form
        onSubmit={handleChangeSubmit}
        className="space-y-4 lg:col-span-7"
        noValidate
      >
        {/* Current password */}
        <div>
          <label
            htmlFor="profile-current-password"
            className="mb-1.5 block text-xs font-semibold text-ink-soft"
          >
            {t("profile.page.security.currentPassword")}
          </label>
          <div className="relative">
            <Lock
              className="pointer-events-none absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-faint"
              aria-hidden="true"
            />
            <input
              id="profile-current-password"
              name="currentPassword"
              type={showCurrent ? "text" : "password"}
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder={t("profile.page.security.currentPlaceholder")}
              autoComplete="current-password"
              required
              className={inputClass}
            />
            <button
              type="button"
              onClick={() => setShowCurrent((v) => !v)}
              aria-label={showCurrent ? t("auth.form.hide") : t("auth.form.show")}
              className="absolute end-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-xl text-muted transition-colors hover:bg-surface-2 hover:text-ink"
            >
              {showCurrent ? (
                <EyeOff className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Eye className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {/* New + Confirm side-by-side on sm+ */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="profile-new-password"
              className="mb-1.5 block text-xs font-semibold text-ink-soft"
            >
              {t("profile.page.security.newPassword")}
            </label>
            <div className="relative">
              <Lock
                className="pointer-events-none absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-faint"
                aria-hidden="true"
              />
              <input
                id="profile-new-password"
                name="newPassword"
                type={showNew ? "text" : "password"}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder={t("profile.page.security.newPlaceholder")}
                autoComplete="new-password"
                minLength={8}
                maxLength={128}
                required
                className={inputClass}
              />
              <button
                type="button"
                onClick={() => setShowNew((v) => !v)}
                aria-label={showNew ? t("auth.form.hide") : t("auth.form.show")}
                className="absolute end-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-xl text-muted transition-colors hover:bg-surface-2 hover:text-ink"
              >
                {showNew ? (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor="profile-confirm-password"
              className="mb-1.5 block text-xs font-semibold text-ink-soft"
            >
              {t("profile.page.security.confirmPassword")}
            </label>
            <div className="relative">
              <Lock
                className="pointer-events-none absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-faint"
                aria-hidden="true"
              />
              <input
                id="profile-confirm-password"
                name="confirmPassword"
                type={showConfirm ? "text" : "password"}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder={t("profile.page.security.confirmPlaceholder")}
                autoComplete="new-password"
                minLength={8}
                maxLength={128}
                required
                className={inputClass}
              />
              <button
                type="button"
                onClick={() => setShowConfirm((v) => !v)}
                aria-label={
                  showConfirm ? t("auth.form.hide") : t("auth.form.show")
                }
                className="absolute end-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-xl text-muted transition-colors hover:bg-surface-2 hover:text-ink"
              >
                {showConfirm ? (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Live strength meter + match feedback */}
        {(activeScore !== null || confirmTyped) && (
          <div className="space-y-2 rounded-2xl border border-line bg-surface-2/50 p-3">
            {activeScore !== null && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-muted">
                    {t("profile.page.security.strengthLabel")}
                  </span>
                  <span
                    className={`font-bold ${STRENGTH_TEXT_COLORS[activeScore]}`}
                  >
                    {t(STRENGTH_KEYS[activeScore])}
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

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
              <span
                className={`inline-flex items-center gap-1 ${
                  strength.hasMinLength
                    ? "font-medium text-success"
                    : "text-muted"
                }`}
              >
                <Check
                  className={`h-3.5 w-3.5 ${
                    strength.hasMinLength ? "opacity-100" : "opacity-35"
                  }`}
                  aria-hidden="true"
                />
                {t("profile.page.security.reqMinLength")}
              </span>
              {confirmTyped && (
                <span
                  className={`inline-flex items-center gap-1 font-medium ${
                    passwordsMatch ? "text-success" : "text-danger"
                  }`}
                >
                  <Check
                    className={`h-3.5 w-3.5 ${
                      passwordsMatch ? "opacity-100" : "opacity-35"
                    }`}
                    aria-hidden="true"
                  />
                  {passwordsMatch
                    ? t("profile.page.security.passwordsMatch")
                    : t("profile.page.security.passwordsMismatch")}
                </span>
              )}
            </div>
          </div>
        )}

        {changeFeedback && (
          <div
            role={changeFeedback.tone === "error" ? "alert" : "status"}
            className={`flex items-start gap-2.5 rounded-2xl border px-3.5 py-3 text-xs font-medium leading-5 ${
              changeFeedback.tone === "success"
                ? "border-success/30 bg-success-soft text-success"
                : "border-danger/30 bg-danger-soft text-danger"
            }`}
          >
            {changeFeedback.tone === "success" ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            )}
            <span>{changeFeedback.text}</span>
          </div>
        )}

        <div className="flex justify-end pt-1">
          <Button
            type="submit"
            disabled={
              isChanging ||
              !currentPassword ||
              !strength.hasMinLength ||
              !passwordsMatch
            }
          >
            {isChanging ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>{t("profile.page.security.saving")}</span>
              </>
            ) : (
              <span>{t("profile.page.security.submit")}</span>
            )}
          </Button>
        </div>
      </form>

      {/* Right: Forgot current password → 1-click recovery email */}
      <div className="flex flex-col justify-between rounded-2xl border border-line bg-surface-2/50 p-4 sm:p-5 lg:col-span-5">
        <div className="space-y-3">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-accent-soft text-accent">
              <KeyRound className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-ink">
                {t("profile.page.security.forgotTitle")}
              </h3>
              <p className="mt-1 text-xs leading-5 text-muted">
                {t("profile.page.security.forgotHint")}
              </p>
            </div>
          </div>

          {userEmail && (
            <div className="flex items-center gap-2 rounded-xl border border-line bg-surface px-3 py-2 text-xs">
              <Mail
                className="h-3.5 w-3.5 shrink-0 text-muted"
                aria-hidden="true"
              />
              <span dir="ltr" className="truncate font-semibold text-ink-soft">
                {userEmail}
              </span>
            </div>
          )}

          {resetFeedback && (
            <div
              role={resetFeedback.tone === "error" ? "alert" : "status"}
              className={`flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs font-medium leading-5 ${
                resetFeedback.tone === "success"
                  ? "border-success/30 bg-success-soft text-success"
                  : "border-danger/30 bg-danger-soft text-danger"
              }`}
            >
              {resetFeedback.tone === "success" ? (
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              ) : (
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              )}
              <span>{resetFeedback.text}</span>
            </div>
          )}
        </div>

        <div className="mt-4 pt-2">
          <Button
            type="button"
            variant="secondary"
            className="w-full"
            onClick={handleSendResetLink}
            disabled={isSendingReset || resetCooldown > 0 || !userEmail}
          >
            {isSendingReset ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>{t("profile.page.security.sendingReset")}</span>
              </>
            ) : resetCooldown > 0 ? (
              <span>
                {t("profile.page.security.resendIn")} {resetCooldown}s
              </span>
            ) : (
              <span>{t("profile.page.security.sendResetButton")}</span>
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}
