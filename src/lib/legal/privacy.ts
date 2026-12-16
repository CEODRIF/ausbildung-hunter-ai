import type { LegalDoc } from "./types";

/**
 * Privacy Policy — clear, user-first overview of data collection, usage,
 * safeguards, and user rights without leaking internal tech stack or
 * unreplaced bracket placeholders.
 */
export const privacyDoc: LegalDoc = {
  slug: "privacy",
  eyebrow: {
    de: "Rechtliches",
    en: "Legal",
    fr: "Mentions légales",
    ar: "قانوني",
  },
  title: {
    de: "Datenschutzerklärung",
    en: "Privacy Policy",
    fr: "Politique de confidentialité",
    ar: "سياسة الخصوصية",
  },
  intro: {
    de: "Der Schutz Ihrer persönlichen Daten ist uns wichtig. Diese Übersicht erklärt klar und verständlich, welche Angaben auf AusbildungsWeg verarbeitet werden, wofür wir sie nutzen und welche Rechte Sie haben.",
    en: "Protecting your personal data matters to us. This overview explains clearly what information is processed on AusbildungsWeg, how it is used, and the rights you have.",
    fr: "La protection de vos données personnelles est essentielle pour nous. Cette page explique clairement quelles informations sont traitées sur AusbildungsWeg, comment elles sont utilisées et quels sont vos droits.",
    ar: "حماية بياناتك الشخصية أولوية لدينا. توضح هذه الصفحة ببساطة وشفافية ما هي المعلومات التي نجمعها في AusbildungsWeg، وكيف نستخدمها، وما هي حقوقك.",
  },
  highlights: [
    {
      de: "Kein Verkauf Ihrer Daten",
      en: "We never sell your data",
      fr: "Aucune vente de données",
      ar: "لا نبيع بياناتك أبداً",
    },
    {
      de: "Verschlüsselte Übertragung",
      en: "Encrypted connections",
      fr: "Connexions chiffrées",
      ar: "اتصال مشفّر وآمن",
    },
    {
      de: "Jederzeit exportier- & löschbar",
      en: "Export or delete anytime",
      fr: "Exportable et supprimable",
      ar: "تصدير وحذف في أي وقت",
    },
  ],
  sections: [
    {
      id: "overview",
      title: {
        de: "Verantwortlicher & Kontakt",
        en: "Overview & Contact",
        fr: "Responsable et contact",
        ar: "الجهة المسؤولة والتواصل",
      },
      p: [
        {
          de: "Verantwortlich für die Datenverarbeitung im Rahmen dieser Plattform ist AusbildungsWeg. Bei Fragen zum Datenschutz oder zur Ausübung Ihrer Rechte erreichen Sie uns jederzeit über unsere Kontaktseite.",
          en: "AusbildungsWeg is responsible for data processing on this platform. For privacy questions or to exercise your rights, you can reach us anytime via our Contact page.",
          fr: "AusbildungsWeg est responsable du traitement des données sur cette plateforme. Pour toute question relative à la confidentialité ou à vos droits, contactez-nous via notre page Contact.",
          ar: "تتولى منصّة AusbildungsWeg مسؤولية معالجة البيانات على هذه المنصّة. لأي استفسار يتعلق بالخصوصية أو بممارسة حقوقك، يمكنك التواصل معنا في أي وقت عبر صفحة اتصل بنا.",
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
    {
      id: "collect",
      title: {
        de: "Welche Daten wir verarbeiten",
        en: "Information You Provide",
        fr: "Données que nous traitons",
        ar: "المعلومات التي نجمعها",
      },
      p: [
        {
          de: "Wir verarbeiten nur die Daten, die Sie selbst angeben oder die für die von Ihnen genutzten Funktionen erforderlich sind:",
          en: "We only process the information you provide or that is needed for the features you choose to use:",
          fr: "Nous ne traitons que les informations que vous fournissez ou qui sont nécessaires aux fonctionnalités que vous utilisez :",
          ar: "نعالج فقط المعلومات التي تقدمها بنفسك أو اللازمة لتشغيل الميزات التي تختار استخدامها:",
        },
      ],
      li: [
        {
          de: "Kontodaten: Name, E-Mail-Adresse, Kontostatus und Ihr gewähltes Ziel (Ausbildung oder Arbeit).",
          en: "Account details: your name, email address, account status, and career goal (apprenticeship or job).",
          fr: "Données de compte : nom, adresse e-mail, statut du compte et objectif (alternance ou emploi).",
          ar: "بيانات الحساب: الاسم، البريد الإلكتروني، حالة الحساب، والهدف المختار (تدريب مهني أو عمل).",
        },
        {
          de: "Bewerbungsdaten & Dokumente: Lebenslaufangaben, Anschreiben, Zertifikate und Dateien, die Sie hochladen oder erstellen.",
          en: "Application details & documents: CV details, cover letters, certificates, and files you create or upload.",
          fr: "Données de candidature et documents : informations de CV, lettres de motivation, certificats et fichiers téléversés.",
          ar: "بيانات التقديم والمستندات: معلومات السيرة الذاتية، الرسائل التحفيزية، الشهادات، والملفات التي تنشئها أو ترفعها.",
        },
        {
          de: "Gespeicherte Angebote & Verlauf: Ihre gespeicherten Stellen sowie der Status Ihrer erstellten und versendeten Bewerbungen.",
          en: "Saved opportunities & history: your bookmarked listings and the status of applications you prepare or send.",
          fr: "Offres enregistrées et historique : vos offres favorites ainsi que le suivi de vos candidatures.",
          ar: "الفرص المحفوظة وسجل التقديم: العروض التي تحفظها وحالة الطلبات التي تجهزها أو ترسلها.",
        },
        {
          de: "Optionale E-Mail-Verknüpfung: Wenn Sie Ihr eigenes Gmail- oder Outlook-Konto verbinden, nutzen wir diese Verbindung ausschließlich zum Versand Ihrer Bewerbungen. Ihr E-Mail-Passwort wird niemals gespeichert.",
          en: "Optional email connection: if you connect your own Gmail or Outlook account, we use that connection solely to send your applications on your behalf. We never store your email password.",
          fr: "Connexion e-mail optionnelle : si vous connectez votre compte Gmail ou Outlook, cette connexion sert uniquement à envoyer vos candidatures. Votre mot de passe n'est jamais stocké.",
          ar: "ربط البريد الاختياري: عند ربط حساب Gmail أو Outlook الخاص بك، يُستخدم الربط حصرياً لإرسال طلباتك نيابة عنك، ولا نقوم بحفظ كلمة مرور بريدك أبداً.",
        },
      ],
    },
    {
      id: "use",
      title: {
        de: "Wofür wir Ihre Daten nutzen",
        en: "How We Use Your Information",
        fr: "Comment nous utilisons vos données",
        ar: "كيف نستخدم بياناتك",
      },
      li: [
        {
          de: "Bereitstellung Ihres persönlichen Arbeitsbereichs für Jobsuche, Lebenslauf, Anschreiben und Bewerbungen.",
          en: "Providing your personal workspace for job search, CV creation, cover letters, and applications.",
          fr: "Fournir votre espace personnel pour la recherche d'offres, les CV, les lettres et les candidatures.",
          ar: "توفير مساحة عملك الشخصية للبحث عن الفرص وإنشاء السير الذاتية والرسائل التحفيزية وإرسال الطلبات.",
        },
        {
          de: "Verwaltung Ihres Kontos, Ihrer Nutzungs- und Plan-Limits sowie Bearbeitung Ihrer Support-Anfragen.",
          en: "Managing your account, plan limits, and responding to your support requests.",
          fr: "Gérer votre compte, vos limites d'utilisation et répondre à vos demandes d'assistance.",
          ar: "إدارة حسابك وحدود خطتك والرد على طلبات الدعم الخاصة بك.",
        },
        {
          de: "Keine Weitergabe an Werbenetzwerke und kein Verkauf personenbezogener Daten an Dritte.",
          en: "We never sell your personal information or share it with advertising networks.",
          fr: "Nous ne vendons jamais vos données personnelles et ne les partageons pas avec des réseaux publicitaires.",
          ar: "لا نبيع بياناتك الشخصية أبداً ولا نشاركها مع أي شبكات إعلانية.",
        },
      ],
      to: "/ai-usage",
      toLabel: {
        de: "Hinweise zur KI-Nutzung",
        en: "Read AI Usage",
        fr: "Voir l'utilisation de l'IA",
        ar: "اطلع على استخدام الذكاء الاصطناعي",
      },
    },
    {
      id: "security",
      title: {
        de: "Sicherheit & Aufbewahrung",
        en: "Security & Retention",
        fr: "Sécurité et conservation",
        ar: "الأمان والاحتفاظ بالبيانات",
      },
      p: [
        {
          de: "Die Übertragung zwischen Ihrem Gerät und AusbildungsWeg erfolgt verschlüsselt (HTTPS). Ihre Dokumente und Kontodaten liegen in geschützten, nutzergetrennten Bereichen und werden nicht öffentlich verlinkt.",
          en: "Connections between your device and AusbildungsWeg are encrypted (HTTPS). Your documents and account data are stored in private, account-isolated areas and are never publicly exposed.",
          fr: "Les échanges entre votre appareil et AusbildungsWeg sont chiffrés (HTTPS). Vos documents et données sont isolés par compte et ne sont jamais rendus publics.",
          ar: "تتم جميع الاتصالات بين جهازك وAusbildungsWeg عبر اتصال مشفّر (HTTPS)، وتُحفظ ملفاتك وبياناتك في مساحات خاصة معزولة لكل حساب دون أي وصول عام.",
        },
        {
          de: "Wir speichern Ihre Daten nur so lange, wie Ihr Konto besteht. Technische Sicherheitsmaßnahmen senken Risiken erheblich, können jedoch im Internet niemals eine absolute Garantie bieten.",
          en: "We keep your data only for as long as your account remains active. Protective safeguards reduce risks significantly, though no online service can promise absolute risk elimination.",
          fr: "Nous conservons vos données uniquement tant que votre compte existe. Nos mesures réduisent les risques, sans qu'aucun service en ligne ne puisse offrir de garantie absolue.",
          ar: "نحتفظ ببياناتك فقط طوال فترة وجود حسابك. وتساعد إجراءات الحماية على تقليل المخاطر بشكل كبير، مع العلم أن لا خدمة على الإنترنت تمنح ضماناً مطلقاً.",
        },
      ],
    },
    {
      id: "rights",
      title: {
        de: "Ihre Rechte",
        en: "Your Rights",
        fr: "Vos droits",
        ar: "حقوقك",
      },
      li: [
        {
          de: "Auskunft & Export: Laden Sie Ihre Kontodaten jederzeit direkt in den Kontoeinstellungen herunter.",
          en: "Access & export: download a copy of your account data anytime from your account settings.",
          fr: "Accès et export : téléchargez une copie de vos données à tout moment depuis les réglages.",
          ar: "الاطلاع والتصدير: يمكنك تنزيل نسخة من بيانات حسابك في أي وقت من إعدادات الحساب.",
        },
        {
          de: "Berichtigung: Aktualisieren Sie Ihre Angaben in Ihrem Profil oder kontaktieren Sie uns bei Korrekturwünschen.",
          en: "Correction: update your details in your profile or contact us if anything needs correction.",
          fr: "Rectification : mettez à jour vos informations dans votre profil ou écrivez-nous en cas de besoin.",
          ar: "التصحيح: يمكنك تعديل معلوماتك من ملفك الشخصي أو التواصل معنا لتصحيح أي بيانات.",
        },
        {
          de: "Löschung: Löschen Sie Ihr Konto und alle zugehörigen Daten jederzeit selbst oder über unsere Kontaktseite.",
          en: "Deletion: permanently delete your account and associated data anytime from Settings or via Contact.",
          fr: "Suppression : supprimez définitivement votre compte et vos données à tout moment depuis les réglages ou via Contact.",
          ar: "الحذف: يمكنك حذف حسابك وجميع البيانات المرتبطة به نهائياً في أي وقت من الإعدادات أو عبر صفحة التواصل.",
        },
      ],
      to: "/data-deletion",
      toLabel: {
        de: "Zur Seite Datenlöschung",
        en: "Go to Data Deletion",
        fr: "Aller à Suppression des données",
        ar: "الانتقال إلى صفحة حذف البيانات",
      },
    },
    {
      id: "updates",
      title: {
        de: "Cookies & Änderungen",
        en: "Cookies & Updates",
        fr: "Cookies et mises à jour",
        ar: "ملفات الارتباط والتحديثات",
      },
      p: [
        {
          de: "Informationen zu den verwendeten notwendigen Cookies finden Sie in unserer Cookie-Richtlinie. Wenn wir diese Datenschutzerklärung aktualisieren, veröffentlichen wir die geänderte Fassung direkt auf dieser Seite.",
          en: "Details on essential browser cookies are available in our Cookie Policy. When we update this Privacy Policy, we publish the updated version directly on this page.",
          fr: "Les détails concernant les cookies essentiels figurent dans notre politique relative aux cookies. Toute mise à jour de la présente politique est publiée directement sur cette page.",
          ar: "تجد تفاصيل ملفات الارتباط الضرورية في صفحة سياسة ملفات الارتباط. وعند تحديث سياسة الخصوصية، ننشر النسخة المحدثة مباشرة على هذه الصفحة.",
        },
      ],
      to: "/cookies",
      toLabel: {
        de: "Zur Cookie-Richtlinie",
        en: "Read Cookie Policy",
        fr: "Voir la politique cookies",
        ar: "اطلع على سياسة ملفات الارتباط",
      },
    },
  ],
};
