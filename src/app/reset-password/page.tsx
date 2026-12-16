import { AuthShell } from "@/components/auth-shell";
import { ResetPasswordForm } from "@/app/reset-password/reset-password-form";
import { getRequestLang } from "@/lib/i18n/server";
import type { Language } from "@/lib/i18n/dictionaries";

const HEADINGS: Record<Language, { title: string; subtitle: string }> = {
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

export default async function ResetPasswordPage() {
  const lang = await getRequestLang();
  const heading = HEADINGS[lang];
  return (
    <AuthShell title={heading.title} subtitle={heading.subtitle}>
      <ResetPasswordForm />
    </AuthShell>
  );
}
