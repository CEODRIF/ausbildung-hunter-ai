import type { LegalDoc } from "./types";

/**
 * AI Usage page — concise, user-facing explanation of how AI assists users
 * on AusbildungsWeg without exposing internal vendors or architecture.
 */
export const aiUsageDoc: LegalDoc = {
  slug: "ai-usage",
  eyebrow: {
    de: "Transparenz",
    en: "Transparency",
    fr: "Transparence",
    ar: "الشفافية",
  },
  title: {
    de: "KI-Nutzung",
    en: "AI Usage",
    fr: "Utilisation de l'IA",
    ar: "استخدام الذكاء الاصطناعي",
  },
  intro: {
    de: "AusbildungsWeg setzt künstliche Intelligenz ein, um Sie bei der Vorbereitung Ihrer Bewerbungsunterlagen zu unterstützen. Hier erfahren Sie kurz und klar, wobei KI hilft und was Sie beachten sollten.",
    en: "AusbildungsWeg uses artificial intelligence to help you prepare your application materials. Here is a clear summary of where AI helps and what to keep in mind.",
    fr: "AusbildungsWeg utilise l'intelligence artificielle pour vous aider à préparer vos dossiers de candidature. Voici un résumé clair de son rôle et des points à retenir.",
    ar: "تستخدم منصّة AusbildungsWeg الذكاء الاصطناعي لمساعدتك في تجهيز ملفات التقديم الخاصة بك. إليك ملخصاً واضحاً لدوره وما ينبغي مراعاته.",
  },
  highlights: [
    {
      de: "Privat in Ihrem Konto",
      en: "Private to your account",
      fr: "Privé dans votre compte",
      ar: "خاص بحسابك فقط",
    },
    {
      de: "Kein Modelltraining durch uns",
      en: "No model training by us",
      fr: "Aucun entraînement par nos soins",
      ar: "لا يُستخدم لتدريب النماذج",
    },
    {
      de: "Immer selbst prüfen",
      en: "Always review drafts",
      fr: "Toujours relire avant envoi",
      ar: "راجع النتائج دائماً",
    },
  ],
  sections: [
    {
      id: "where-ai-helps",
      title: {
        de: "Wobei KI Sie unterstützt",
        en: "Where AI Helps You",
        fr: "Comment l'IA vous aide",
        ar: "كيف يساعدك الذكاء الاصطناعي",
      },
      p: [
        {
          de: "KI-Funktionen auf AusbildungsWeg sind darauf ausgelegt, Ihnen bei der Bewerbungsvorbereitung Zeit zu sparen:",
          en: "AI features on AusbildungsWeg are designed to save you time while preparing your applications:",
          fr: "Les fonctions d'IA sur AusbildungsWeg sont conçues pour vous faire gagner du temps lors de la préparation de vos candidatures :",
          ar: "صُممت ميزات الذكاء الاصطناعي في AusbildungsWeg لتوفير وقتك أثناء تجهيز طلبات التقديم:",
        },
      ],
      li: [
        {
          de: "Erstellung und Anpassung von Lebensläufen auf Basis Ihrer eigenen Angaben.",
          en: "Drafting and tailoring CVs based on the details you provide.",
          fr: "Rédaction et adaptation de CV à partir des informations que vous fournissez.",
          ar: "صياغة وتخصيص السير الذاتية بناءً على المعلومات التي تدخلها.",
        },
        {
          de: "Formulierung von Anschreiben und professionellen Bewerbungs-E-Mails.",
          en: "Writing cover letters and professional application emails.",
          fr: "Rédaction de lettres de motivation et d'e-mails de candidature professionnels.",
          ar: "كتابة الرسائل التحفيزية ورسائل البريد الإلكتروني الاحترافية للتقديم.",
        },
        {
          de: "Unterstützung bei der Strukturierung Ihrer Qualifikationen und Bewerbungsunterlagen.",
          en: "Helping organize your qualifications and application details.",
          fr: "Aide à l'organisation de vos qualifications et de vos informations de candidature.",
          ar: "المساعدة في تنظيم مؤهلاتك وبيانات ملفك الشخصي للتقديم.",
        },
      ],
    },
    {
      id: "privacy",
      title: {
        de: "Ihre Daten und Privatsphäre",
        en: "Your Data and Privacy",
        fr: "Vos données et votre vie privée",
        ar: "بياناتك وخصوصيتك",
      },
      li: [
        {
          de: "Es werden nur die Angaben verarbeitet, die für die von Ihnen gestartete Funktion nötig sind.",
          en: "Only the information needed for the action you trigger is processed.",
          fr: "Seules les informations nécessaires à l'action que vous lancez sont traitées.",
          ar: "تُعالَج فقط البيانات الضرورية للخطوة التي تطلبها بنفسك.",
        },
        {
          de: "Ihre Unterlagen bleiben privat in Ihrem Konto und werden nicht mit anderen Nutzern geteilt.",
          en: "Your documents stay private in your account and are never shared with other users.",
          fr: "Vos documents restent privés dans votre compte et ne sont jamais partagés avec d'autres utilisateurs.",
          ar: "تبقى مستنداتك خاصة داخل حسابك ولا تتم مشاركتها مع أي مستخدم آخر.",
        },
        {
          de: "AusbildungsWeg verwendet Ihre persönlichen Inhalte nicht zum Trainieren eigener KI-Modelle.",
          en: "AusbildungsWeg does not use your personal content to train AI models.",
          fr: "AusbildungsWeg n'utilise pas vos contenus personnels pour entraîner des modèles d'IA.",
          ar: "لا تستخدم AusbildungsWeg محتواك الشخصي لتدريب نماذج الذكاء الاصطناعي.",
        },
      ],
      to: "/privacy",
      toLabel: {
        de: "Zur Datenschutzerklärung",
        en: "Read Privacy Policy",
        fr: "Consulter la politique de confidentialité",
        ar: "اقرأ سياسة الخصوصية",
      },
    },
    {
      id: "limitations",
      title: {
        de: "Wichtige Hinweise zur Nutzung",
        en: "Important Things to Keep in Mind",
        fr: "Points importants à retenir",
        ar: "ملاحظات مهمة عند الاستخدام",
      },
      li: [
        {
          de: "KI erstellt Entwürfe, keine fertigen Enddokumente: Prüfen und korrigieren Sie alle Texte, Daten und Firmenangaben vor dem Versand.",
          en: "AI generates drafts, not final documents: review and verify all text, personal details, and company information before sending.",
          fr: "L'IA produit des brouillons, pas des documents définitifs : relisez et vérifiez tous les textes et informations avant l'envoi.",
          ar: "ينشئ الذكاء الاصطناعي مسودات أولية: راجع دائماً جميع النصوص والبيانات وتفاصيل الشركة قبل الإرسال.",
        },
        {
          de: "Kein Einstellungsversprechen: KI verbessert Ihre Vorbereitung, garantiert jedoch keine Zusage für eine Ausbildung oder Arbeitsstelle.",
          en: "No employment guarantee: AI supports your preparation, but cannot guarantee an apprenticeship, job, or interview.",
          fr: "Aucune garantie d'embauche : l'IA facilite votre préparation, mais ne garantit ni alternance ni emploi.",
          ar: "لا ضمان للتوظيف: يساعدك الذكاء الاصطناعي على التحضير، لكنه لا يضمن القبول في تدريب أو وظيفة.",
        },
        {
          de: "Keine Fachberatung: Generierte Texte ersetzen keine Rechts-, Visums-, Migrations- oder Finanzberatung.",
          en: "Not professional advice: generated content does not replace legal, visa, immigration, or financial advice.",
          fr: "Pas de conseil spécialisé : les contenus générés ne remplacent pas un avis juridique, migratoire ou financier.",
          ar: "ليس استشارة متخصصة: لا تغني النصوص المولّدة عن الاستشارة القانونية أو استشارات التأشيرات والهجرة أو المالية.",
        },
      ],
    },
    {
      id: "questions",
      title: {
        de: "Fragen zur KI-Nutzung",
        en: "Questions about AI Usage",
        fr: "Questions sur l'utilisation de l'IA",
        ar: "هل لديك سؤال؟",
      },
      p: [
        {
          de: "Wenn Sie Fragen zu den KI-Funktionen oder einen Hinweis haben, erreichen Sie uns jederzeit über unsere Kontaktseite.",
          en: "If you have questions or feedback about our AI features, you can reach us anytime through our Contact page.",
          fr: "Si vous avez des questions ou des remarques sur nos fonctionnalités d'IA, contactez-nous via notre page Contact.",
          ar: "إذا كانت لديك أي أسئلة أو ملاحظات حول ميزات الذكاء الاصطناعي، يمكنك التواصل معنا في أي وقت عبر صفحة اتصل بنا.",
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
