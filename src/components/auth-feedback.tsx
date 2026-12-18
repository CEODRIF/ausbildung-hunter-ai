"use client";

import { AlertCircle, CheckCircle2 } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import type { Language } from "@/lib/i18n/dictionaries";

/**
 * Localizes known server-action auth feedback strings into the active UI
 * language while keeping the backend action return messages deterministic
 * and backwards-compatible with server tests.
 */
const TRANSLATED_MESSAGES: Record<string, Partial<Record<Language, string>>> = {
  "Email or password is incorrect.": {
    de: "E-Mail-Adresse oder Passwort ist falsch.",
    fr: "L'adresse e-mail ou le mot de passe est incorrect.",
    ar: "البريد الإلكتروني أو كلمة المرور غير صحيحة.",
  },
  "Enter a valid email address.": {
    de: "Bitte geben Sie eine gültige E-Mail-Adresse ein.",
    fr: "Veuillez saisir une adresse e-mail valide.",
    ar: "يرجى إدخال عنوان بريد إلكتروني صحيح.",
  },
  "Enter your password.": {
    de: "Bitte geben Sie Ihr Passwort ein.",
    fr: "Veuillez saisir votre mot de passe.",
    ar: "يرجى إدخال كلمة المرور.",
  },
  "Enter your full name.": {
    de: "Bitte geben Sie Ihren vollständigen Namen ein.",
    fr: "Veuillez saisir votre nom complet.",
    ar: "يرجى إدخال اسمك الكامل.",
  },
  "Your name is too long.": {
    de: "Ihr Name ist zu lang.",
    fr: "Votre nom est trop long.",
    ar: "الاسم المدخل طويل جداً.",
  },
  "Use at least 8 characters.": {
    de: "Verwenden Sie mindestens 8 Zeichen.",
    fr: "Utilisez au moins 8 caractères.",
    ar: "استخدم 8 أحرف على الأقل.",
  },
  "Please accept the Terms of Service and Privacy Policy to continue.": {
    de: "Bitte akzeptieren Sie die Nutzungsbedingungen und die Datenschutzerklärung.",
    fr: "Veuillez accepter les conditions d'utilisation et la politique de confidentialité.",
    ar: "يرجى الموافقة على شروط الخدمة وسياسة الخصوصية للمتابعة.",
  },
  "An account with this email already exists.": {
    de: "Ein Konto mit dieser E-Mail-Adresse existiert bereits.",
    fr: "Un compte avec cette adresse e-mail existe déjà.",
    ar: "يوجد حساب مسجّل بهذا البريد الإلكتروني بالفعل.",
  },
  "Your email address is not confirmed yet. Click the verification link we sent you, or request a new one.": {
    de: "Ihre E-Mail-Adresse wurde noch nicht bestätigt. Klicken Sie auf den Bestätigungslink in Ihrer E-Mail oder fordern Sie einen neuen an.",
    fr: "Votre adresse e-mail n'est pas encore confirmée. Cliquez sur le lien reçu par e-mail ou demandez-en un nouveau.",
    ar: "لم يتم تأكيد بريدك الإلكتروني بعد. اضغط على رابط التفعيل المرسل إليك أو اطلب رابطاً جديداً.",
  },
  "Check your email and click the verification link to activate your account.": {
    de: "Prüfen Sie Ihr Postfach und klicken Sie auf den Bestätigungslink, um Ihr Konto zu aktivieren.",
    fr: "Vérifiez votre boîte de réception et cliquez sur le lien de vérification pour activer votre compte.",
    ar: "تحقق من بريدك الإلكتروني واضغط على رابط التفعيل لتنشيط حسابك.",
  },
  "Your account has been suspended. Please contact support if you believe this is a mistake.": {
    de: "Ihr Konto wurde gesperrt. Bitte kontaktieren Sie den Support, falls Sie dies für einen Fehler halten.",
    fr: "Votre compte a été suspendu. Veuillez contacter le support si vous pensez qu'il s'agit d'une erreur.",
    ar: "تم إيقاف حسابك. يرجى التواصل مع الدعم إذا كنت تعتقد أن هذا حدث عن طريق الخطأ.",
  },
  "Too many attempts from this device. Please wait a few minutes and try again.": {
    de: "Zu viele Versuche von diesem Gerät. Bitte warten Sie einige Minuten und versuchen Sie es erneut.",
    fr: "Trop de tentatives depuis cet appareil. Veuillez patienter quelques minutes avant de réessayer.",
    ar: "محاولات كثيرة جداً من هذا الجهاز. يرجى الانتظار بضع دقائق ثم المحاولة مجدداً.",
  },
  "Registration is temporarily unavailable. Please try again.": {
    de: "Die Registrierung ist vorübergehend nicht verfügbar. Bitte versuchen Sie es erneut.",
    fr: "L'inscription est temporairement indisponible. Veuillez réessayer.",
    ar: "التسجيل غير متاح مؤقتاً. يرجى المحاولة مرة أخرى.",
  },
  "Unable to create your account. Please try again.": {
    de: "Ihr Konto konnte nicht erstellt werden. Bitte versuchen Sie es erneut.",
    fr: "Impossible de créer votre compte. Veuillez réessayer.",
    ar: "تعذر إنشاء حسابك. يرجى المحاولة مرة أخرى.",
  },
  "If an account exists for that email, we sent a password reset link.": {
    de: "Falls ein Konto mit dieser E-Mail-Adresse existiert, haben wir einen Link zum Zurücksetzen des Passworts gesendet.",
    fr: "Si un compte correspond à cette adresse e-mail, nous avons envoyé un lien de réinitialisation.",
    ar: "إذا كان هناك حساب مسجّل بهذا البريد الإلكتروني، فقد أرسلنا لك رابط إعادة تعيين كلمة المرور.",
  },
  "Passwords do not match.": {
    de: "Die Passwörter stimmen nicht überein.",
    fr: "Les mots de passe ne correspondent pas.",
    ar: "كلمتا المرور غير متطابقتين.",
  },
  "Your password reset session has expired. Please request a new reset link.": {
    de: "Ihr Link zum Zurücksetzen ist abgelaufen. Bitte fordern Sie einen neuen Link an.",
    fr: "Votre lien de réinitialisation a expiré. Veuillez en demander un nouveau.",
    ar: "انتهت صلاحية رابط إعادة تعيين كلمة المرور. يرجى طلب رابط جديد.",
  },
  "Choose a new password that is different from your current password.": {
    de: "Bitte wählen Sie ein neues Passwort, das sich von Ihrem aktuellen Passwort unterscheidet.",
    fr: "Veuillez choisir un nouveau mot de passe différent de votre mot de passe actuel.",
    ar: "يرجى اختيار كلمة مرور جديدة مختلفة عن كلمة المرور الحالية.",
  },
  "Password must be 128 characters or fewer.": {
    de: "Das Passwort darf höchstens 128 Zeichen lang sein.",
    fr: "Le mot de passe doit contenir au maximum 128 caractères.",
    ar: "يجب ألا تتجاوز كلمة المرور 128 حرفاً.",
  },
  "Check your details and try again.": {
    de: "Bitte überprüfen Sie Ihre Eingaben und versuchen Sie es erneut.",
    fr: "Veuillez vérifier vos informations et réessayer.",
    ar: "يرجى التحقق من البيانات والمحاولة مرة أخرى.",
  },
  "Only Gmail and Microsoft (Outlook, Hotmail, Live, MSN) email addresses are allowed.": {
    de: "Für die Registrierung sind nur Gmail- und Microsoft-E-Mail-Adressen (Outlook, Hotmail, Live, MSN) zulässig.",
    fr: "Seules les adresses e-mail Gmail et Microsoft (Outlook, Hotmail, Live, MSN) sont acceptées pour l'inscription.",
    ar: "يُسمح بالتسجيل فقط باستخدام بريد Gmail أو بريد مايكروسوفت (Outlook، Hotmail، Live، MSN).",
  },
};

function localizeMessage(raw: string, lang: Language): string {
  return TRANSLATED_MESSAGES[raw]?.[lang] ?? raw;
}

export function AuthFeedback({
  state,
}: {
  state?: { error?: string; success?: string };
}) {
  const { lang } = useI18n();

  if (state?.error) {
    return (
      <div
        className="flex items-start gap-2.5 rounded-2xl border border-danger/30 bg-danger-soft px-3.5 py-3 text-sm font-medium leading-5 text-danger"
        role="alert"
      >
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <span>{localizeMessage(state.error, lang)}</span>
      </div>
    );
  }

  if (state?.success) {
    return (
      <div
        className="flex items-start gap-2.5 rounded-2xl border border-success/30 bg-success-soft px-3.5 py-3 text-sm font-medium leading-5 text-success"
        role="status"
      >
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <span>{localizeMessage(state.success, lang)}</span>
      </div>
    );
  }

  return null;
}
