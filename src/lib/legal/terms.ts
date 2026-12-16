import type { LegalDoc } from "./types";

/**
 * Terms of Service — concise, plain-language terms covering account use,
 * applications, ownership, and liability without internal architecture leaks
 * or unreplaced bracket placeholders.
 */
export const termsDoc: LegalDoc = {
  slug: "terms",
  eyebrow: {
    de: "Rechtliches",
    en: "Legal",
    fr: "Mentions légales",
    ar: "قانوني",
  },
  title: {
    de: "Nutzungsbedingungen",
    en: "Terms of Service",
    fr: "Conditions d'utilisation",
    ar: "شروط الخدمة",
  },
  intro: {
    de: "Diese Nutzungsbedingungen regeln die Verwendung von AusbildungsWeg. Mit der Registrierung oder Nutzung der Plattform stimmen Sie diesen Bedingungen zu.",
    en: "These Terms of Service govern your use of AusbildungsWeg. By creating an account or using the platform, you agree to these terms.",
    fr: "Les présentes conditions d'utilisation régissent votre utilisation d'AusbildungsWeg. En créant un compte ou en utilisant la plateforme, vous acceptez ces conditions.",
    ar: "تنظّم شروط الخدمة هذه استخدامك لمنصّة AusbildungsWeg. وبإنشاء حساب أو استخدام المنصّة، فإنك توافق على هذه الشروط.",
  },
  highlights: [
    {
      de: "Klar & verständlich",
      en: "Clear & straightforward",
      fr: "Claires et simples",
      ar: "شروط واضحة ومباشرة",
    },
    {
      de: "Ihre Dokumente gehören Ihnen",
      en: "You own your documents",
      fr: "Vos documents vous appartiennent",
      ar: "مستنداتك ملك لك",
    },
    {
      de: "Verantwortungsvolle Nutzung",
      en: "Responsible use",
      fr: "Utilisation responsable",
      ar: "استخدام مسؤول وآمن",
    },
  ],
  sections: [
    {
      id: "service",
      title: {
        de: "Umfang der Plattform",
        en: "About AusbildungsWeg",
        fr: "À propos du service",
        ar: "عن المنصّة",
      },
      p: [
        {
          de: "AusbildungsWeg bietet digitale Werkzeuge für Ihre Suche nach Ausbildungsplätzen und Arbeitsstellen in Deutschland – darunter Stellensuche, Lebenslauf- und Anschreiben-Erstellung sowie das Organisieren und Versenden eigener Bewerbungen.",
          en: "AusbildungsWeg provides digital tools to support your search for apprenticeships and jobs in Germany — including opportunity search, CV and cover letter creation, and organizing and sending your own applications.",
          fr: "AusbildungsWeg propose des outils numériques pour vous accompagner dans la recherche d'alternance et d'emploi en Allemagne : recherche d'offres, création de CV et lettres de motivation, et gestion de vos candidatures.",
          ar: "توفر منصّة AusbildungsWeg أدوات رقمية تساعدك في البحث عن فرص التدريب المهني والعمل في ألمانيا، بما في ذلك البحث عن الفرص، وإنشاء السير الذاتية والرسائل التحفيزية، وتنظيم وإرسال طلبات التقديم الخاصة بك.",
        },
      ],
    },
    {
      id: "account",
      title: {
        de: "Ihr Konto & zulässige Nutzung",
        en: "Your Account & Acceptable Use",
        fr: "Votre compte et utilisation autorisée",
        ar: "حسابك والاستخدام المقبول",
      },
      li: [
        {
          de: "Ihr Konto ist persönlich: Halten Sie Ihre Zugangsdaten geheim und geben Sie wahrheitsgemäße Angaben ein.",
          en: "Your account is personal: keep your login details confidential and provide accurate information.",
          fr: "Votre compte est personnel : protégez vos identifiants et fournissez des informations exactes.",
          ar: "حسابك شخصي: حافظ على سرية بيانات دخولك وأدخل معلومات صحيحة ودقيقة.",
        },
        {
          de: "Nutzen Sie die Plattform ausschließlich für rechtmäßige Bewerbungen. Spam, Phishing, Missbrauch des E-Mail-Versands oder das Umgehen von Nutzungsgrenzen sind untersagt.",
          en: "Use the platform solely for legitimate applications. Spam, phishing, email abuse, or bypassing usage limits is prohibited.",
          fr: "Utilisez la plateforme uniquement pour des candidatures légitimes. Le spam, le phishing, l'abus d'envoi d'e-mails ou le contournement des limites sont interdits.",
          ar: "استخدم المنصّة فقط لطلبات التقديم المشروعة. يُمنع تماماً الإرسال العشوائي (السبام) أو التصيّد أو إساءة استخدام الإرسال أو التحايل على الحدود.",
        },
        {
          de: "Jeglicher Versuch, auf fremde Daten zuzugreifen oder die Plattform zu stören, ist verboten.",
          en: "Any attempt to access other users' data or disrupt the platform is strictly prohibited.",
          fr: "Toute tentative d'accéder aux données d'autres utilisateurs ou de perturber la plateforme est interdite.",
          ar: "يُمنع أي محاولة للوصول إلى بيانات مستخدمين آخرين أو تعطيل عمل المنصّة.",
        },
      ],
    },
    {
      id: "applications",
      title: {
        de: "Stellenangebote & Bewerbungen",
        en: "Opportunities & Applications",
        fr: "Offres et candidatures",
        ar: "الفرص وطلبات التقديم",
      },
      li: [
        {
          de: "Stellenangebote stammen von externen Unternehmen und Quellen und können sich jederzeit ändern oder ablaufen. Prüfen Sie Fristen, Anforderungen und Kontaktdaten vor der Bewerbung selbst.",
          en: "Job and apprenticeship listings come from external employers and sources and may change or expire at any time. Always verify deadlines, requirements, and contact details before applying.",
          fr: "Les offres proviennent d'employeurs et de sources externes et peuvent changer ou expirer. Vérifiez toujours les détails et les délais avant de postuler.",
          ar: "تأتي العروض من شركات ومصادر خارجية وقد تتغير أو تنتهي صلاحيتها في أي وقت؛ يرجى التحقق من التفاصيل والمواعيد قبل التقديم.",
        },
        {
          de: "Wenn Sie Bewerbungen über Ihr verbundenes E-Mail-Konto versenden, bleiben Sie selbst für Inhalt, Anhänge und Empfänger verantwortlich.",
          en: "When sending applications through your connected email account, you remain responsible for the content, attachments, and recipients.",
          fr: "Lorsque vous envoyez des candidatures via votre compte e-mail connecté, vous restez responsable du contenu, des pièces jointes et des destinataires.",
          ar: "عند إرسال الطلبات عبر بريدك الإلكتروني المربوط، تبقى أنت المسؤول عن محتوى الرسائل والمرفقات والمستلمين.",
        },
        {
          de: "Keine Garantie: AusbildungsWeg ist kein Arbeitgeber und gibt keine Garantie für ein Vorstellungsgespräch, eine Ausbildung oder eine Arbeitsstelle.",
          en: "No guarantee: AusbildungsWeg is not an employer and makes no guarantee of obtaining an interview, apprenticeship, or job.",
          fr: "Aucune garantie : AusbildungsWeg n'est pas un employeur et ne garantit ni entretien, ni alternance, ni emploi.",
          ar: "لا ضمان للقبول: منصّة AusbildungsWeg ليست جهة توظيف ولا تقدم أي ضمان للحصول على مقابلة أو تدريب مهني أو وظيفة.",
        },
      ],
    },
    {
      id: "ownership",
      title: {
        de: "Ihre Inhalte & Plattformrechte",
        en: "Your Content & Platform Rights",
        fr: "Vos contenus et droits de la plateforme",
        ar: "محتواك وحقوق المنصّة",
      },
      p: [
        {
          de: "Sie behalten das vollständige Eigentum an Ihren erstellten und hochgeladenen Dokumenten (Lebensläufe, Anschreiben, Dateien). Wir verarbeiten diese Inhalte ausschließlich, um Ihnen die gewünschten Funktionen bereitzustellen.",
          en: "You retain full ownership of all documents you create or upload (CVs, cover letters, files). We process this content strictly to deliver the features you use.",
          fr: "Vous conservez l'entière propriété des documents que vous créez ou téléversez (CV, lettres, fichiers). Nous les traitons uniquement pour fournir le service.",
          ar: "تحتفظ بالملكية الكاملة لجميع المستندات التي تنشئها أو ترفعها (السير الذاتية، الرسائل التحفيزية، الملفات)، ولا نستخدمها إلا لتقديم الخدمة لك.",
        },
        {
          de: "Design, Marke, Texte und Vorlagen von AusbildungsWeg bleiben Eigentum der Plattform und dürfen ohne Zustimmung nicht kopiert oder kommerziell weiterverbreitet werden.",
          en: "The design, branding, copy, and templates of AusbildungsWeg remain the property of the platform and may not be copied or redistributed commercially without permission.",
          fr: "Le design, la marque, les textes et les modèles d'AusbildungsWeg restent la propriété de la plateforme et ne peuvent être copiés sans autorisation.",
          ar: "يبقى تصميم المنصّة وعلامتها التجارية ونصوصها وقوالبها ملكاً لـ AusbildungsWeg ولا يجوز نسخها أو إعادة توزيعها تجارياً دون إذن.",
        },
      ],
    },
    {
      id: "availability",
      title: {
        de: "Verfügbarkeit, Sperrung & Haftung",
        en: "Availability, Suspension & Liability",
        fr: "Disponibilité, suspension et responsabilité",
        ar: "توفر الخدمة والإيقاف والمسؤولية",
      },
      li: [
        {
          de: "Wir betreiben AusbildungsWeg mit großer Sorgfalt, können jedoch keine ununterbrochene oder fehlerfreie Verfügbarkeit garantieren und Funktionen bei Bedarf weiterentwickeln.",
          en: "We operate AusbildungsWeg with care, but cannot guarantee uninterrupted or error-free availability and may update features over time.",
          fr: "Nous exploitons AusbildungsWeg avec soin, sans pouvoir garantir une disponibilité ininterrompue, et pouvons faire évoluer les fonctionnalités.",
          ar: "نحرص على تشغيل المنصّة بأفضل شكل ممكن، لكننا لا نضمن توفراً دائماً دون انقطاع وقد نقوم بتحديث الميزات عند الحاجة.",
        },
        {
          de: "Bei Verstößen gegen diese Bedingungen können Konten vorübergehend gesperrt oder dauerhaft beendet werden. Sie selbst können Ihr Konto jederzeit löschen.",
          en: "Accounts that violate these terms may be temporarily suspended or permanently closed. You may delete your own account at any time.",
          fr: "En cas de violation de ces conditions, un compte peut être suspendu ou fermé. Vous pouvez supprimer votre compte à tout moment.",
          ar: "في حال مخالفة هذه الشروط، قد يتم إيقاف الحساب مؤقتاً أو إنهاؤه نهائياً. كما يمكنك حذف حسابك بنفسك في أي وقت.",
        },
        {
          de: "Die Plattform wird im Rahmen des gesetzlich Zulässigen ohne Gewähr für Bewerbungsergebnisse oder mittelbare Schäden bereitgestellt.",
          en: "Within the limits permitted by law, the platform is provided as is, without liability for application outcomes or indirect damages.",
          fr: "Dans les limites autorisées par la loi, la plateforme est fournie en l'état, sans responsabilité quant aux résultats des candidatures.",
          ar: "تُقدَّم المنصّة كما هي ضمن الحدود المسموح بها قانوناً، دون مسؤولية عن نتائج طلبات التقديم أو الأضرار غير المباشرة.",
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
      id: "contact",
      title: {
        de: "Änderungen & Kontakt",
        en: "Updates & Contact",
        fr: "Modifications et contact",
        ar: "التحديثات والتواصل",
      },
      p: [
        {
          de: "Wir können diese Bedingungen bei Bedarf anpassen. Bei Fragen zu diesen Nutzungsbedingungen schreiben Sie uns jederzeit über unsere Kontaktseite.",
          en: "We may update these terms when needed. If you have questions about these Terms of Service, write to us anytime via our Contact page.",
          fr: "Nous pouvons mettre à jour ces conditions si nécessaire. Pour toute question, contactez-nous via notre page Contact.",
          ar: "قد نقوم بتحديث هذه الشروط عند الحاجة. ولأي استفسار حول شروط الخدمة، يمكنك مراسلتنا عبر صفحة اتصل بنا.",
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
