import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth-shell";
import { ResetPasswordForm } from "@/app/reset-password/reset-password-form";
import { getRequestLang } from "@/lib/i18n/server";
import type { Language } from "@/lib/i18n/dictionaries";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

type ResetSearchParams = {
  expired?: string;
  ready?: string;
  code?: string;
  sb_flow_id?: string;
  token_hash?: string;
  type?: string;
  error?: string;
  error_code?: string;
};

const SET_PASSWORD_HEADINGS: Record<
  Language,
  { title: string; subtitle: string }
> = {
  de: {
    title: "Neues Passwort festlegen",
    subtitle: "Wählen Sie ein sicheres neues Passwort für Ihr Konto.",
  },
  en: {
    title: "Choose a new password",
    subtitle: "Set a strong new password to regain access to your account.",
  },
  fr: {
    title: "Choisir un nouveau mot de passe",
    subtitle: "Définissez un nouveau mot de passe sécurisé pour votre compte.",
  },
  ar: {
    title: "تعيين كلمة مرور جديدة",
    subtitle: "اختر كلمة مرور جديدة وقوية لاستعادة الوصول إلى حسابك.",
  },
};

const REQUEST_LINK_HEADINGS: Record<
  Language,
  { title: string; subtitle: string }
> = {
  de: {
    title: "Passwort vergessen?",
    subtitle:
      "Geben Sie Ihre E-Mail-Adresse ein — wir senden Ihnen einen sicheren Link zum Zurücksetzen.",
  },
  en: {
    title: "Reset your password",
    subtitle:
      "Enter your account email and we will send you a secure link to choose a new password.",
  },
  fr: {
    title: "Mot de passe oublié ?",
    subtitle:
      "Saisissez votre adresse e-mail pour recevoir un lien sécurisé de réinitialisation.",
  },
  ar: {
    title: "نسيت كلمة المرور؟",
    subtitle:
      "أدخل بريدك الإلكتروني المسجّل وسنرسل لك رابطاً آمناً لتعيين كلمة مرور جديدة.",
  },
};

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams?: Promise<ResetSearchParams>;
}) {
  const params = await (searchParams ?? Promise.resolve({} as ResetSearchParams));

  // If a query-based recovery link (`?code=` or `?token_hash=&type=recovery`)
  // lands directly on `/reset-password`, forward it immediately to the Route
  // Handler so HTTP-only Supabase cookies are attached on redirect.
  const code = params.code?.trim();
  const tokenHash = params.token_hash?.trim();
  const otpType = params.type?.trim();
  if (code || (tokenHash && otpType === "recovery")) {
    const forward = new URLSearchParams();
    if (code) forward.set("code", code);
    if (params.sb_flow_id?.trim())
      forward.set("sb_flow_id", params.sb_flow_id.trim());
    if (tokenHash) forward.set("token_hash", tokenHash);
    if (otpType) forward.set("type", otpType);
    redirect(`/api/auth/recovery?${forward.toString()}`);
  }

  const [lang, supabase] = await Promise.all([
    getRequestLang(),
    createClient(),
  ]);

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const hasSession = Boolean(user);
  const linkExpired =
    !hasSession &&
    (params.expired === "1" ||
      Boolean(params.error) ||
      Boolean(params.error_code));
  const heading = hasSession
    ? SET_PASSWORD_HEADINGS[lang]
    : REQUEST_LINK_HEADINGS[lang];

  return (
    <AuthShell title={heading.title} subtitle={heading.subtitle}>
      <ResetPasswordForm
        hasSession={hasSession}
        accountEmail={user?.email ?? ""}
        linkExpired={linkExpired}
      />
    </AuthShell>
  );
}
