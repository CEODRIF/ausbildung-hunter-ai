import type { LegalDoc } from "./types";

/**
 * Cookie Policy — clear, concise user-facing summary with zero internal
 * cookie/storage key names or technical stack leaks.
 */
export const cookiesDoc: LegalDoc = {
  slug: "cookies",
  eyebrow: {
    de: "Datenschutz",
    en: "Privacy",
    fr: "Confidentialité",
    ar: "الخصوصية",
  },
  title: {
    de: "Cookie-Richtlinie",
    en: "Cookie Policy",
    fr: "Politique relative aux cookies",
    ar: "سياسة ملفات الارتباط",
  },
  intro: {
    de: "AusbildungsWeg verwendet nur notwendige Cookies und lokalen Browserspeicher, damit Ihre Anmeldung funktioniert und Ihre Einstellungen erhalten bleiben. Wir setzen keine Werbe- oder Tracking-Cookies ein.",
    en: "AusbildungsWeg uses only essential cookies and local browser storage so your sign-in works reliably and your preferences are remembered. We do not use advertising or tracking cookies.",
    fr: "AusbildungsWeg utilise uniquement les cookies essentiels et le stockage local du navigateur pour assurer votre connexion et mémoriser vos préférences. Nous n'utilisons aucun cookie publicitaire ni de suivi.",
    ar: "تستخدم منصّة AusbildungsWeg ملفات الارتباط الضرورية والتخزين المحلي فقط للحفاظ على تسجيل دخولك وتفضيلاتك. نحن لا نستخدم أي ملفات إعلانية أو لتتبّع المستخدمين.",
  },
  highlights: [
    {
      de: "Nur notwendige Cookies",
      en: "Essential cookies only",
      fr: "Cookies essentiels uniquement",
      ar: "ملفات ضرورية فقط",
    },
    {
      de: "Kein Tracking & keine Werbung",
      en: "No ads or tracking",
      fr: "Sans publicité ni suivi",
      ar: "بدون تتبّع أو إعلانات",
    },
    {
      de: "Volle Browser-Kontrolle",
      en: "Full browser control",
      fr: "Contrôle total du navigateur",
      ar: "تحكم كامل من المتصفح",
    },
  ],
  sections: [
    {
      id: "essential",
      title: {
        de: "Wofür wir Cookies nutzen",
        en: "What We Use Cookies For",
        fr: "Pourquoi nous utilisons des cookies",
        ar: "لماذا نستخدم ملفات الارتباط",
      },
      p: [
        {
          de: "Cookies sind kleine Textdateien, die Ihr Browser speichert, damit eine Website zuverlässig funktioniert. Auf AusbildungsWeg dienen sie ausschließlich folgenden Zwecken:",
          en: "Cookies are small text files saved by your browser so a website works smoothly. On AusbildungsWeg they are used strictly for:",
          fr: "Les cookies sont de petits fichiers texte enregistrés par votre navigateur pour assurer le bon fonctionnement du site. Sur AusbildungsWeg, ils servent uniquement à :",
          ar: "ملفات الارتباط (الكوكيز) هي ملفات نصية صغيرة يحفظها المتصفح لضمان عمل الموقع بسلاسة. وتُستخدم في AusbildungsWeg فقط للأغراض التالية:",
        },
      ],
      li: [
        {
          de: "Anmeldung & Sicherheit: Hält Ihre aktive Sitzung aufrecht und schützt Ihr Konto.",
          en: "Sign-in & security: keeps your active session signed in and protects your account.",
          fr: "Connexion et sécurité : maintient votre session active et protège votre compte.",
          ar: "تسجيل الدخول والأمان: للحفاظ على جلستك النشطة وحماية حسابك.",
        },
        {
          de: "Sprache & Darstellung: Merkt sich Ihre gewählte Sprache sowie Hell- oder Dunkelmodus.",
          en: "Language & appearance: remembers your selected language and light/dark theme.",
          fr: "Langue et apparence : mémorise la langue choisie ainsi que le thème clair ou sombre.",
          ar: "اللغة والمظهر: لتذكّر اللغة التي اخترتها والوضع النهاري أو الليلي.",
        },
        {
          de: "Lokale Arbeitsentwürfe: Speichert laufende Entwürfe (z. B. Lebenslauf oder Anschreiben) lokal auf Ihrem Gerät, damit beim Neuladen nichts verloren geht.",
          en: "Local drafts: keeps work-in-progress drafts (such as CVs or cover letters) on your device so you do not lose work on reload.",
          fr: "Brouillons locaux : conserve vos brouillons en cours (CV ou lettre) sur votre appareil afin de ne rien perdre lors d'un rechargement.",
          ar: "المسودات المحلية: لحفظ مسودات العمل الجارية (مثل السيرة أو الرسالة التحفيزية) على جهازك حتى لا تفقد عملك عند تحديث الصفحة.",
        },
      ],
    },
    {
      id: "no-tracking",
      title: {
        de: "Keine Werbung und kein Tracking",
        en: "No Advertising or Tracking",
        fr: "Aucune publicité ni suivi",
        ar: "بدون إعلانات أو تتبّع",
      },
      p: [
        {
          de: "Wir binden keine Werbenetzwerke, keine Tracking-Pixel und keine Drittanbieter-Analyse-Cookies ein. Es werden keine Nutzungsprofile für Werbezwecke erstellt.",
          en: "We do not use ad networks, tracking pixels, or third-party marketing analytics cookies. We never build advertising profiles from your activity.",
          fr: "Nous n'utilisons aucun réseau publicitaire, pixel de suivi ni cookie marketing tiers. Aucun profil publicitaire n'est créé à partir de votre activité.",
          ar: "لا نستخدم أي شبكات إعلانية أو بكسلات تتبّع أو ملفات تحليل تسويقية. ولا يتم إنشاء أي ملفات تعريف لأغراض إعلانية.",
        },
      ],
    },
    {
      id: "control",
      title: {
        de: "Cookies verwalten oder löschen",
        en: "Managing or Clearing Cookies",
        fr: "Gérer ou supprimer les cookies",
        ar: "إدارة ملفات الارتباط أو حذفها",
      },
      p: [
        {
          de: "Sie können Cookies und lokalen Speicher jederzeit in den Einstellungen Ihres Browsers löschen oder einschränken. Bitte beachten Sie:",
          en: "You can clear or block cookies and browser storage anytime in your browser settings. Keep in mind:",
          fr: "Vous pouvez effacer ou bloquer les cookies et le stockage local à tout moment dans les réglages de votre navigateur. À noter :",
          ar: "يمكنك حذف أو تقييد ملفات الارتباط والتخزين المحلي في أي وقت من إعدادات متصفحك. يُرجى ملاحظة ما يلي:",
        },
      ],
      li: [
        {
          de: "Ohne notwendige Sitzungs-Cookies können Sie nicht angemeldet bleiben.",
          en: "Without essential session cookies, you will not be able to stay signed in.",
          fr: "Sans les cookies de session essentiels, vous ne pourrez pas rester connecté.",
          ar: "بدون ملفات الجلسة الضرورية لن تتمكن من البقاء مسجّل الدخول.",
        },
        {
          de: "Wenn Sie den lokalen Speicher löschen, werden gespeicherte Spracheinstellungen und lokale Entwürfe zurückgesetzt.",
          en: "Clearing local storage resets your saved display preferences and any unsaved local drafts.",
          fr: "Effacer le stockage local réinitialise vos préférences d'affichage ainsi que vos brouillons locaux.",
          ar: "حذف التخزين المحلي يعيد ضبط تفضيلات العرض ويزيل المسودات المحفوظة محلياً على جهازك.",
        },
      ],
    },
    {
      id: "contact",
      title: {
        de: "Fragen",
        en: "Questions",
        fr: "Questions",
        ar: "هل لديك سؤال؟",
      },
      p: [
        {
          de: "Bei Fragen zu dieser Cookie-Richtlinie kontaktieren Sie uns gerne über unsere Kontaktseite.",
          en: "If you have questions about this Cookie Policy, feel free to reach out via our Contact page.",
          fr: "Pour toute question sur cette politique relative aux cookies, écrivez-nous via la page Contact.",
          ar: "لأي استفسار حول سياسة ملفات الارتباط، يمكنك التواصل معنا عبر صفحة اتصل بنا.",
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
