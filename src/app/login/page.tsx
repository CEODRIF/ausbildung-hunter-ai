import { AuthShell } from "@/components/auth-shell";
import { LoginForm } from "@/app/login/login-form";
import { getServerT } from "@/lib/i18n/server";
import { safeReturnTo } from "@/lib/return-to";

/**
 * Sign-in page.
 *
 * `?error=suspended` is the bounce target of the protected layouts
 * (dashboard / onboarding) for accounts whose profile is suspended.
 */
const NOTICES: Record<string, string> = {
  suspended:
    "Your account has been suspended. Please contact support if you believe this is a mistake.",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [params, t] = await Promise.all([searchParams, getServerT()]);
  const raw = params.error;
  const code = Array.isArray(raw) ? raw[0] : raw;
  const notice = code ? NOTICES[code] : undefined;

  const rawReturnTo = params.returnTo;
  const returnTo = safeReturnTo(
    Array.isArray(rawReturnTo) ? rawReturnTo[0] : rawReturnTo,
  );

  return (
    <AuthShell
      mode="login"
      title={t("auth.loginTitle")}
      subtitle={t("auth.loginSubtitle")}
    >
      <LoginForm initialError={notice} returnTo={returnTo} />
    </AuthShell>
  );
}
