"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Link2, Lock, ShieldCheck } from "lucide-react";
import { Button, Card, Input } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { approveMcpOAuthAction, signInForMcpOAuth } from "./actions";

type PermissionPreset = "full" | "prepare" | "readonly";

const COPY = {
  ar: {
    signInTitle: "سجّل الدخول لربط حسابك",
    signInSubtitle: "أدخل بيانات حسابك في AusbildungsWeg للسماح لـ {app} بالاتصال.",
    emailLabel: "البريد الإلكتروني",
    passwordLabel: "كلمة المرور",
    signInBtn: "تسجيل الدخول والمتابعة",
    signingIn: "جارٍ تسجيل الدخول...",
    consentTitle: "السماح لـ {app} بالاتصال بحسابك",
    consentSubtitle: "ستتمكن أداة الذكاء الاصطناعي من التحكم بحسابك في AusbildungsWeg حسب الصلاحية التي تختارها أدناه.",
    signedInAs: "الحساب المتصل",
    permLabel: "اختر مستوى الصلاحية",
    permFull: "تحكم كامل (بحث + تعديل الملف والشركات + إرسال الإيميلات بعد تأكيدك)",
    permPrepare: "تحضير فقط (بحث + تعديل الملف والشركات بدون إرسال إيميلات)",
    permReadonly: "قراءة فقط (بحث في العروض وعرض بياناتك فقط)",
    allowBtn: "السماح والربط الآن",
    allowing: "جارٍ الربط...",
    cancelBtn: "إلغاء",
    revokeNote: "يمكنك إلغاء هذا الربط في أي وقت من صفحة الإعدادات → ربط الذكاء الاصطناعي (MCP).",
  },
  de: {
    signInTitle: "Anmelden, um dein Konto zu verbinden",
    signInSubtitle: "Melde dich bei AusbildungsWeg an, um {app} mit deinem Konto zu verbinden.",
    emailLabel: "E-Mail-Adresse",
    passwordLabel: "Passwort",
    signInBtn: "Anmelden & fortfahren",
    signingIn: "Anmeldung läuft...",
    consentTitle: "{app} mit deinem Konto verbinden",
    consentSubtitle: "Die KI-App erhält Zugriff auf dein AusbildungsWeg-Konto gemäß der gewählten Berechtigung.",
    signedInAs: "Angemeldet als",
    permLabel: "Berechtigungsstufe wählen",
    permFull: "Volle Kontrolle (Suche + Bearbeiten + E-Mails senden nach Bestätigung)",
    permPrepare: "Nur Vorbereitung (Suche + Bearbeiten, kein E-Mail-Versand)",
    permReadonly: "Nur Lesen (Suche & Statusabfrage)",
    allowBtn: "Zustimmen & verbinden",
    allowing: "Verbinde...",
    cancelBtn: "Abbrechen",
    revokeNote: "Du kannst diese Verbindung jederzeit unter Einstellungen → KI-Verbindung (MCP) widerrufen.",
  },
  en: {
    signInTitle: "Sign in to connect your account",
    signInSubtitle: "Sign in to AusbildungsWeg to authorize {app} on your account.",
    emailLabel: "Email address",
    passwordLabel: "Password",
    signInBtn: "Sign in & continue",
    signingIn: "Signing in...",
    consentTitle: "Connect {app} to your account",
    consentSubtitle: "This AI app will control your personal AusbildungsWeg account with the permission level you choose below.",
    signedInAs: "Signed in as",
    permLabel: "Choose permission level",
    permFull: "Full Control (search + edit profile & companies + send emails with confirmation)",
    permPrepare: "Prepare Only (search + edit profile & companies, no sending)",
    permReadonly: "Read Only (search offers & inspect your account only)",
    allowBtn: "Allow & Connect",
    allowing: "Connecting...",
    cancelBtn: "Cancel",
    revokeNote: "You can revoke this connection anytime under Settings → AI Connect (MCP).",
  },
  fr: {
    signInTitle: "Connectez-vous pour lier votre compte",
    signInSubtitle: "Connectez-vous à AusbildungsWeg pour autoriser {app}.",
    emailLabel: "Adresse e-mail",
    passwordLabel: "Mot de passe",
    signInBtn: "Se connecter et continuer",
    signingIn: "Connexion...",
    consentTitle: "Connecter {app} à votre compte",
    consentSubtitle: "L'application IA accédera à votre compte AusbildungsWeg selon le niveau choisi.",
    signedInAs: "Connecté en tant que",
    permLabel: "Choisir le niveau d'autorisation",
    permFull: "Contrôle complet (recherche + édition + envoi après confirmation)",
    permPrepare: "Préparation seule (recherche + édition, sans envoi)",
    permReadonly: "Lecture seule (recherche et consultation)",
    allowBtn: "Autoriser et connecter",
    allowing: "Connexion...",
    cancelBtn: "Annuler",
    revokeNote: "Vous pouvez révoquer cette connexion à tout moment dans Réglages → Connexion IA (MCP).",
  },
} as const;

export function McpAuthorizeClient({
  signedInUser,
  clientId,
  clientName,
  redirectUri,
  codeChallenge,
  state,
}: {
  signedInUser: { email: string; fullName: string | null } | null;
  clientId: string;
  clientName: string;
  redirectUri: string;
  codeChallenge: string;
  state: string;
}) {
  const { lang } = useI18n();
  const router = useRouter();
  const c = COPY[lang] ?? COPY.en;

  const [permission, setPermission] = useState<PermissionPreset>("full");
  const [approving, setApproving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loginState, loginAction, loginPending] = useActionState(signInForMcpOAuth, {});

  useEffect(() => {
    if (loginState?.ok) {
      router.refresh();
    }
  }, [loginState?.ok, router]);

  const onApprove = async () => {
    setApproving(true);
    setError(null);
    const res = await approveMcpOAuthAction({
      clientId,
      redirectUri,
      codeChallenge,
      state,
      permission,
    });
    if (!res.ok) {
      setApproving(false);
      setError(res.error);
      return;
    }
    window.location.href = res.redirectUrl;
  };

  const onCancel = () => {
    const target = new URL(redirectUri);
    target.searchParams.set("error", "access_denied");
    if (state) target.searchParams.set("state", state);
    window.location.href = target.toString();
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-4 py-10">
      <Card className="w-full max-w-md p-6 shadow-lg sm:p-7">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-accent-soft text-accent">
            {signedInUser ? <Link2 size={20} /> : <Lock size={20} />}
          </span>
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-accent">
              AusbildungsWeg · MCP OAuth
            </p>
            <h1 className="text-lg font-bold text-ink">
              {(signedInUser ? c.consentTitle : c.signInTitle).replace("{app}", clientName)}
            </h1>
          </div>
        </div>

        <p className="mt-3 text-xs leading-5 text-muted sm:text-sm">
          {(signedInUser ? c.consentSubtitle : c.signInSubtitle).replace("{app}", clientName)}
        </p>

        {!signedInUser ? (
          <form action={loginAction} className="mt-5 space-y-3.5">
            <Input
              name="email"
              type="email"
              required
              autoComplete="email"
              label={c.emailLabel}
              placeholder="name@example.com"
            />
            <Input
              name="password"
              type="password"
              required
              autoComplete="current-password"
              label={c.passwordLabel}
            />
            {loginState?.error && (
              <p className="rounded-xl border border-danger/30 bg-danger-soft/50 px-3 py-2 text-xs font-semibold text-danger">
                {loginState.error}
              </p>
            )}
            <div className="flex flex-col gap-2 pt-1">
              <Button variant="primary" type="submit" disabled={loginPending} className="w-full">
                {loginPending ? c.signingIn : c.signInBtn}
              </Button>
              <Button variant="ghost" type="button" onClick={onCancel} className="w-full">
                {c.cancelBtn}
              </Button>
            </div>
          </form>
        ) : (
          <div className="mt-5 space-y-4">
            <div className="flex items-center gap-2.5 rounded-xl border border-line bg-surface-2/50 px-3.5 py-2.5 text-xs">
              <CheckCircle2 size={16} className="shrink-0 text-success" />
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase text-faint">{c.signedInAs}</p>
                <p className="truncate font-bold text-ink">
                  {signedInUser.fullName ? `${signedInUser.fullName} · ` : ""}
                  {signedInUser.email}
                </p>
              </div>
            </div>

            <div>
              <p className="mb-2 text-xs font-bold text-ink-soft">{c.permLabel}</p>
              <div className="space-y-2">
                {(
                  [
                    ["full", c.permFull],
                    ["prepare", c.permPrepare],
                    ["readonly", c.permReadonly],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setPermission(key)}
                    className={`flex w-full items-start gap-2.5 rounded-xl border px-3 py-2.5 text-start text-xs font-semibold transition-colors ${
                      permission === key
                        ? "border-accent bg-accent-soft/55 text-accent"
                        : "border-line bg-surface text-ink-soft hover:border-line-strong"
                    }`}
                  >
                    <ShieldCheck size={15} className="mt-0.5 shrink-0" />
                    <span>{label}</span>
                  </button>
                ))}
              </div>
            </div>

            {error && (
              <p className="rounded-xl border border-danger/30 bg-danger-soft/50 px-3 py-2 text-xs font-semibold text-danger">
                {error}
              </p>
            )}

            <div className="flex flex-col gap-2 pt-1">
              <Button
                variant="primary"
                type="button"
                disabled={approving}
                onClick={() => void onApprove()}
                className="w-full"
              >
                {approving ? c.allowing : c.allowBtn}
              </Button>
              <Button variant="ghost" type="button" disabled={approving} onClick={onCancel} className="w-full">
                {c.cancelBtn}
              </Button>
            </div>

            <p className="text-center text-[11px] leading-4 text-muted">{c.revokeNote}</p>
          </div>
        )}
      </Card>
    </div>
  );
}
