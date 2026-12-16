import type { LegalDoc } from "./types";

/**
 * Contact page content & support address.
 * CONTACT_EMAIL is the dedicated support address shown on /contact.
 */
export const CONTACT_EMAIL = "drif@berlin.com";

export const contactDoc: LegalDoc = {
  slug: "contact",
  eyebrow: {
    de: "Support & Hilfe",
    en: "Support & Help",
    fr: "Assistance & Contact",
    ar: "الدعم والتواصل",
  },
  title: {
    de: "Kontakt",
    en: "Contact Us",
    fr: "Contactez-nous",
    ar: "تواصل معنا",
  },
  intro: {
    de: "Haben Sie eine Frage zu Ihrem Konto, ein technisches Anliegen oder Feedback? Wählen Sie unten Ihr Thema und schreiben Sie uns direkt per E-Mail – wir helfen Ihnen gerne weiter.",
    en: "Have a question about your account, a technical issue, or feedback? Pick a topic below and write to us directly by email — we are happy to help.",
    fr: "Une question sur votre compte, un souci technique ou une remarque ? Choisissez un sujet ci-dessous et écrivez-nous directement par e-mail — nous vous répondrons avec plaisir.",
    ar: "هل لديك سؤال حول حسابك أو مشكلة تقنية أو اقتراح؟ اختر موضوع رسالتك أدناه وتواصل معنا مباشرة عبر البريد الإلكتروني وسنكون سعداء بمساعدتك.",
  },
  highlights: [
    {
      de: "Direkter E-Mail-Support",
      en: "Direct email support",
      fr: "Support direct par e-mail",
      ar: "دعم مباشر عبر البريد",
    },
    {
      de: "Schnelle Themenauswahl",
      en: "Quick topic routing",
      fr: "Sélection rapide du sujet",
      ar: "توجيه سريع حسب الموضوع",
    },
    {
      de: "DE · EN · FR · AR",
      en: "DE · EN · FR · AR",
      fr: "DE · EN · FR · AR",
      ar: "العربية · DE · EN · FR",
    },
  ],
  contactEmail: CONTACT_EMAIL,
  sections: [
    {
      id: "topics",
      title: {
        de: "Wobei wir helfen",
        en: "How We Can Help",
        fr: "Comment nous pouvons vous aider",
        ar: "كيف يمكننا مساعدتك",
      },
      li: [
        {
          de: "Allgemeiner Support: Fragen zur Nutzung der Plattform und Ihren Bewerbungen.",
          en: "General Support: questions about using the platform and your applications.",
          fr: "Assistance générale : questions sur l'utilisation de la plateforme et vos candidatures.",
          ar: "الدعم العام: أسئلة حول استخدام المنصّة وطلبات التقديم.",
        },
        {
          de: "Technisches Problem: Fehlermeldungen oder unerwartetes Verhalten auf Handy oder Computer.",
          en: "Technical Issue: error messages or unexpected behavior on mobile or desktop.",
          fr: "Problème technique : messages d'erreur ou comportement inhabituel sur mobile ou ordinateur.",
          ar: "مشكلة تقنية: أخطاء أو سلوك غير متوقع على الهاتف أو الحاسوب.",
        },
        {
          de: "Konto & Plan: Anmeldung, E-Mail-Bestätigung, Profil oder Abonnement.",
          en: "Account & Plan: sign-in, email verification, profile, or subscription.",
          fr: "Compte et forfait : connexion, vérification d'e-mail, profil ou abonnement.",
          ar: "الحساب والاشتراك: تسجيل الدخول، تأكيد البريد، الملف الشخصي أو الباقة.",
        },
        {
          de: "Datenschutz & Löschung: Fragen zu Ihren Daten oder Unterstützung bei der Kontolöschung.",
          en: "Privacy & Deletion: questions about your data or help deleting your account.",
          fr: "Confidentialité et suppression : questions sur vos données ou aide à la suppression du compte.",
          ar: "الخصوصية وحذف البيانات: استفسارات الخصوصية أو المساعدة في حذف الحساب.",
        },
        {
          de: "Missbrauch melden: Meldung von Spam oder unangemessener Nutzung.",
          en: "Abuse Report: report spam or inappropriate usage.",
          fr: "Signaler un abus : signaler du spam ou un usage inapproprié.",
          ar: "الإبلاغ عن إساءة: الإبلاغ عن رسائل مزعجة أو استخدام غير مشروع.",
        },
      ],
    },
    {
      id: "how",
      title: {
        de: "Direkter Kontaktkanal",
        en: "Direct Contact Channel",
        fr: "Canal de contact direct",
        ar: "قناة التواصل المباشرة",
      },
      p: [
        {
          de: "E-Mail ist unser zentraler Support-Kanal. Viele Aktionen – wie den Export Ihrer Daten oder das Löschen Ihres Kontos – können Sie außerdem direkt in Ihren Kontoeinstellungen erledigen.",
          en: "Email is our dedicated support channel. Many actions — such as exporting your data or deleting your account — can also be completed directly inside your account settings.",
          fr: "L'e-mail est notre canal d'assistance dédié. De nombreuses actions, comme l'export de vos données ou la suppression du compte, sont également disponibles directement dans vos réglages.",
          ar: "البريد الإلكتروني هو قناتنا الرسمية والمباشرة للدعم. كما يمكنك تنفيذ العديد من الإجراءات مباشرة من إعدادات حسابك مثل تنزيل بياناتك أو حذف الحساب.",
        },
      ],
    },
    {
      id: "tips",
      title: {
        de: "Tipps für eine schnelle Antwort",
        en: "Tips for a Faster Reply",
        fr: "Conseils pour une réponse rapide",
        ar: "نصائح للحصول على رد أسرع",
      },
      li: [
        {
          de: "Nennen Sie die E-Mail-Adresse Ihres Kontos, damit wir Ihr Anliegen direkt zuordnen können.",
          en: "Include your account email address so we can locate your account quickly.",
          fr: "Indiquez l'adresse e-mail de votre compte afin que nous puissions identifier votre demande.",
          ar: "اذكر البريد الإلكتروني المسجّل في حسابك لنساعدك بسرعة.",
        },
        {
          de: "Beschreiben Sie Ihr Anliegen kurz und nennen Sie bei technischen Problemen die betroffene Seite.",
          en: "Briefly describe your request and mention the affected page if reporting an issue.",
          fr: "Décrivez brièvement votre demande et mentionnez la page concernée en cas de souci technique.",
          ar: "اشرح طلبك بإيجاز واذكر اسم الصفحة في حال وجود مشكلة تقنية.",
        },
        {
          de: "Senden Sie niemals Ihr Passwort oder vertrauliche Zugangsdaten per E-Mail.",
          en: "Never share your password or confidential login credentials by email.",
          fr: "Ne partagez jamais votre mot de passe ni vos identifiants par e-mail.",
          ar: "لا ترسل كلمة المرور أو أي بيانات دخول سرية عبر البريد الإلكتروني أبداً.",
        },
      ],
    },
    {
      id: "note",
      title: {
        de: "Antwortzeit & Hinweis",
        en: "Response Time & Note",
        fr: "Délai de réponse et remarque",
        ar: "وقت الرد وملاحظة",
      },
      p: [
        {
          de: "Wir lesen jede Nachricht sorgfältig und antworten so schnell wie möglich. Bitte beachten Sie, dass unser Support keine Rechts- oder Visumsberatung leistet.",
          en: "We read every message carefully and respond as quickly as possible. Please note that our support team does not provide legal or visa advice.",
          fr: "Nous lisons chaque message avec attention et répondons aussi vite que possible. Veuillez noter que notre support ne fournit pas de conseil juridique ni sur les visas.",
          ar: "نقرأ كل رسالة بعناية ونرد في أقرب وقت ممكن. يُرجى ملاحظة أن فريق الدعم لا يقدم استشارات قانونية أو استشارات تأشيرات.",
        },
      ],
    },
  ],
};
