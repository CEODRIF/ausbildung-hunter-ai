export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

/**
 * Returns the canonical URL that Supabase password-recovery emails redirect to.
 * Points to `/reset-password` so cross-device implicit recovery tokens
 * (`#access_token=...&refresh_token=...&type=recovery`) work on every browser
 * and mobile in-app WebView (Gmail, Outlook, Safari, Chrome), while query-based
 * `?code=` / `?token_hash=` links are transparently forwarded to
 * `/api/auth/recovery`.
 */
export function getPasswordResetCallbackUrl(): string {
  const appUrl = (
    process.env.APP_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    "https://ausbildungsweg.net"
  )
    .trim()
    .replace(/\/+$/, "");
  return `${appUrl}/reset-password`;
}

export interface PasswordStrength {
  /** 0 = empty, 1 = weak, 2 = fair, 3 = good, 4 = strong */
  score: 0 | 1 | 2 | 3 | 4;
  hasMinLength: boolean;
  hasLetter: boolean;
  hasNumber: boolean;
  hasMixedOrSymbol: boolean;
}

/**
 * Evaluates password strength on a deterministic 0–4 scale shared between
 * `/reset-password` and `/settings/profile`.
 */
export function scorePasswordStrength(password: string): PasswordStrength {
  const hasMinLength = password.length >= PASSWORD_MIN_LENGTH;
  const hasLetter = /[A-Za-z]/.test(password);
  const hasNumber = /\d/.test(password);
  const hasMixedOrSymbol =
    (/[a-z]/.test(password) && /[A-Z]/.test(password)) ||
    /[^A-Za-z0-9]/.test(password);

  if (!password) {
    return {
      score: 0,
      hasMinLength: false,
      hasLetter: false,
      hasNumber: false,
      hasMixedOrSymbol: false,
    };
  }

  let points = 0;
  if (hasMinLength) points += 1;
  if (hasLetter && hasNumber) points += 1;
  if (hasMixedOrSymbol) points += 1;
  if (password.length >= 12) points += 1;

  const score = Math.max(1, Math.min(4, points)) as 1 | 2 | 3 | 4;
  return {
    score,
    hasMinLength,
    hasLetter,
    hasNumber,
    hasMixedOrSymbol,
  };
}
