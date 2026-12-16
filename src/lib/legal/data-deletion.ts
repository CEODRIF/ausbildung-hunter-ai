import type { LegalDoc } from "./types";

/**
 * Data Deletion page — concise, clear guide to exporting and permanently
 * deleting an account without exposing internal backend implementation details.
 */
export const dataDeletionDoc: LegalDoc = {
  slug: "data-deletion",
  eyebrow: {
    de: "Kontokontrolle",
    en: "Account Control",
    fr: "Contrôle du compte",
    ar: "التحكم في حسابك",
  },
  title: {
    de: "Löschung von Daten",
    en: "Data Deletion",
    fr: "Suppression des données",
    ar: "حذف البيانات",
  },
  intro: {
    de: "Sie haben jederzeit volle Kontrolle über Ihr Konto. Auf dieser Seite erfahren Sie, wie Sie Ihr Konto und Ihre gespeicherten Daten direkt selbst entfernen oder eine Löschung anfragen können.",
    en: "You are always in full control of your account. This page explains how to permanently delete your account and stored data directly, or request deletion from our team.",
    fr: "Vous gardez à tout moment le contrôle total de votre compte. Cette page explique comment supprimer définitivement votre compte et vos données, ou en faire la demande.",
    ar: "لك التحكم الكامل في حسابك في أي وقت. تشرح هذه الصفحة كيفية حذف حسابك وبياناتك المحفوظة نهائياً بنفسك أو طلب الحذف عبر فريق الدعم.",
  },
  highlights: [
    {
      de: "Direkt in den Einstellungen",
      en: "Self-service in Settings",
      fr: "Directement dans les réglages",
      ar: "حذف مباشر من الإعدادات",
    },
    {
      de: "Datenexport vorab möglich",
      en: "Optional data export first",
      fr: "Export préalable possible",
      ar: "إمكانية تنزيل نسخة قبل الحذف",
    },
    {
      de: "Dauerhafte Entfernung",
      en: "Permanent removal",
      fr: "Suppression définitive",
      ar: "إزالة دائمة وفورية",
    },
  ],
  sections: [
    {
      id: "what-deleted",
      title: {
        de: "Welche Daten gelöscht werden",
        en: "What Gets Deleted",
        fr: "Données supprimées",
        ar: "البيانات التي يتم حذفها",
      },
      p: [
        {
          de: "Wenn Sie Ihr Konto löschen, werden alle damit verbundenen Daten auf AusbildungsWeg dauerhaft entfernt:",
          en: "When you delete your account, all associated data stored on AusbildungsWeg is permanently removed:",
          fr: "Lorsque vous supprimez votre compte, toutes les données qui y sont liées sur AusbildungsWeg sont définitivement supprimées :",
          ar: "عند حذف حسابك، تتم إزالة جميع البيانات المرتبطة به في AusbildungsWeg بشكل نهائي:",
        },
      ],
      li: [
        {
          de: "Ihr Konto, Ihr Profil und Ihre persönlichen Bewerbungsangaben.",
          en: "Your account, profile, and personal application details.",
          fr: "Votre compte, votre profil et vos informations de candidature.",
          ar: "حسابك وملفك الشخصي ومعلومات التقديم الخاصة بك.",
        },
        {
          de: "Gespeicherte Stellenangebote, Bewerbungsentwürfe und Ihr Bewerbungsverlauf.",
          en: "Saved opportunities, application drafts, and application history.",
          fr: "Offres enregistrées, brouillons et historique de candidatures.",
          ar: "الفرص المحفوظة ومسودات الطلبات وسجل التقديم.",
        },
        {
          de: "Hochgeladene Dokumente, Profilbilder sowie eine eventuell verknüpfte E-Mail-Verbindung.",
          en: "Uploaded documents, profile photos, and any connected email integration.",
          fr: "Documents téléversés, photos de profil et toute connexion e-mail associée.",
          ar: "المستندات والصور المرفوعة وأي ربط بحساب البريد الإلكتروني.",
        },
      ],
    },
    {
      id: "how-to-delete",
      title: {
        de: "So löschen Sie Ihr Konto selbst",
        en: "How to Delete Your Account",
        fr: "Comment supprimer votre compte",
        ar: "كيف تحذف حسابك بنفسك",
      },
      li: [
        {
          de: "Melden Sie sich an und öffnen Sie Einstellungen → Daten & Datenschutz.",
          en: "Sign in and go to Settings → Data & Privacy.",
          fr: "Connectez-vous et ouvrez Réglages → Données et confidentialité.",
          ar: "سجّل الدخول ثم افتح الإعدادات ← البيانات والخصوصية.",
        },
        {
          de: "Optional: Laden Sie vorab eine Kopie Ihrer Daten herunter, falls Sie diese behalten möchten.",
          en: "Optional: download a copy of your data first if you wish to keep a backup.",
          fr: "Optionnel : téléchargez d'abord une copie de vos données si vous souhaitez les conserver.",
          ar: "اختيارياً: يمكنك تنزيل نسخة من بياناتك قبل الحذف إذا أردت الاحتفاظ بها.",
        },
        {
          de: "Bestätigen Sie die Kontolöschung durch Eingabe Ihrer E-Mail-Adresse. Der Vorgang ist endgültig.",
          en: "Confirm account deletion by entering your account email address. This action is permanent.",
          fr: "Confirmez la suppression en saisissant l'adresse e-mail de votre compte. Cette action est définitive.",
          ar: "أكّد حذف الحساب بإدخال بريدك الإلكتروني. هذا الإجراء نهائي ولا يمكن التراجع عنه.",
        },
      ],
      to: "/settings/data",
      toLabel: {
        de: "Zu Einstellungen → Daten & Datenschutz",
        en: "Open Settings → Data & Privacy",
        fr: "Ouvrir Réglages → Données et confidentialité",
        ar: "افتح الإعدادات ← البيانات والخصوصية",
      },
    },
    {
      id: "not-affected",
      title: {
        de: "Was außerhalb der Plattform verbleibt",
        en: "What Stays Outside AusbildungsWeg",
        fr: "Ce qui reste en dehors de la plateforme",
        ar: "ما لا يتأثر بحذف الحساب",
      },
      li: [
        {
          de: "Bereits über Ihr eigenes Gmail- oder Outlook-Konto gesendete Bewerbungen bleiben in Ihrem E-Mail-Postfach.",
          en: "Applications already sent from your own Gmail or Outlook account remain in your email mailbox.",
          fr: "Les candidatures déjà envoyées via votre propre compte Gmail ou Outlook restent dans votre boîte mail.",
          ar: "الرسائل التي أُرسلت بالفعل عبر حساب Gmail أو Outlook الخاص بك تبقى في صندوق بريدك.",
        },
        {
          de: "Lokal im Browser gespeicherte Entwürfe oder Einstellungen bleiben auf Ihrem Gerät, bis Sie Ihren Browser-Speicher leeren.",
          en: "Drafts or display preferences stored locally in your browser remain on your device until you clear browser data.",
          fr: "Les brouillons ou préférences enregistrés localement dans votre navigateur restent sur votre appareil jusqu'à leur suppression.",
          ar: "المسودات أو الإعدادات المحفوظة محلياً في متصفحك تبقى على جهازك حتى تقوم بمسح بيانات المتصفح.",
        },
      ],
    },
    {
      id: "request",
      title: {
        de: "Kein Zugriff mehr auf Ihr Konto?",
        en: "Cannot Access Your Account?",
        fr: "Vous n'avez plus accès à votre compte ?",
        ar: "لا تستطيع الوصول إلى حسابك؟",
      },
      p: [
        {
          de: "Falls Sie sich nicht mehr anmelden können, senden Sie uns einfach eine Anfrage über die Kontaktseite und nennen Sie die E-Mail-Adresse Ihres Kontos.",
          en: "If you can no longer sign in, send us a request via the Contact page and include the email address registered to your account.",
          fr: "Si vous ne pouvez plus vous connecter, envoyez-nous une demande via la page Contact en indiquant l'adresse e-mail de votre compte.",
          ar: "إذا تعذر عليك تسجيل الدخول، أرسل لنا طلباً عبر صفحة اتصل بنا مع ذكر البريد الإلكتروني المسجّل في حسابك وسنتولى الأمر.",
        },
      ],
      to: "/contact",
      toLabel: {
        de: "Zur Kontaktseite",
        en: "Go to Contact",
        fr: "Aller à la page Contact",
        ar: "الانتقال إلى صفحة التواصل",
      },
    },
  ],
};
