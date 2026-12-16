import type { Language } from "@/lib/i18n/dictionaries";

/**
 * Per-page walkthrough content ("how do I use this page?").
 *
 * Every user-facing page shows its guide paragraph by paragraph on entry
 * (light animation, one paragraph at a time). Each paragraph offers exactly
 * two choices:
 *  - "فهمت" (Got it) → advances/closes for THIS session only — the next
 *    login shows the guide again (a fresh login = a fresh hand-holding);
 *  - "عدم الإظهار مرة أخرى" (Don't show again) → permanently dismissed
 *    (persisted per page in localStorage).
 *
 * Content is data, not UI: the PageGuide component only renders these steps.
 * Keep bodies to 1-2 short sentences — the guide must inform, not lecture.
 */
export const GUIDE_PAGES = [
  "dashboard",
  "opportunities",
  "opportunityDetails",
  "saved",
  "autoBewerb",
  "bibliothek",
  "ai",
  "scanner",
  "wohnen",
  "settings",
] as const;
export type GuidePageKey = (typeof GUIDE_PAGES)[number];

export interface GuideContent {
  /** Short page label shown above the steps. */
  heading: string;
  steps: { title: string; body: string }[];
}

type GuideLocales = Record<Language, GuideContent>;

export const GUIDE_CONTENT: Record<GuidePageKey, GuideLocales> = {
  dashboard: {
    de: {
      heading: "Dein Dashboard",
      steps: [
        { title: "Dein Profil", body: "Oben siehst du, wie vollständig dein Profil ist. Je vollständiger, desto bessere Match-Empfehlungen." },
        { title: "Empfehlungen & Gespeicherte", body: "Hier landen passende Angebote und deine gespeicherten Favoriten — inkl. Angabe, ob ein Snapshot veraltet ist." },
        { title: "Nächster Schritt", body: "Die Plattform nennt dir immer deine nächste sinnvolle Aktion — z. B. Profil ergänzen oder eine Bewerbung starten." },
      ],
    },
    en: {
      heading: "Your dashboard",
      steps: [
        { title: "Your profile", body: "At the top you see how complete your profile is. The more complete, the better your match recommendations." },
        { title: "Recommendations & saved", body: "Suitable offers and your saved favourites land here — including whether a snapshot has gone stale." },
        { title: "Next step", body: "The platform always names your most useful next action — e.g. complete your profile or start an application." },
      ],
    },
    fr: {
      heading: "Ton tableau de bord",
      steps: [
        { title: "Ton profil", body: "En haut, tu vois le degré de complétude de ton profil. Plus il est complet, meilleures sont tes recommandations." },
        { title: "Recommandations & favoris", body: "Les offres adaptées et tes favoris s'affichent ici — avec l'indication si un instantané est périmé." },
        { title: "Prochaine étape", body: "La plateforme t'indique toujours ton action la plus utile — ex. compléter ton profil ou lancer une candidature." },
      ],
    },
    ar: {
      heading: "لوحة التحكم",
      steps: [
        { title: "ملفك", body: "تظهر لك في الأعلى نسبة اكتمال ملفك. كلما اكتمل أكثر، جاءت توصيات التطابق أدق." },
        { title: "التوصيات والمحفوظة", body: "هنا تجد العروض المناسبة وعروضك المفضلة — مع بيان هل لقطة العرض ما زالت حديثة أم قديمة." },
        { title: "الخطوة التالية", body: "تخبرك المنصة دائمًا بخطوتك التالية الأنسب — مثل استكمال الملف أو بدء طلب توظيف." },
      ],
    },
  },

  opportunities: {
    de: {
      heading: "Verfügbare Stellen",
      steps: [
        { title: "Suchen", body: "Gib oben Stichwort, Beruf oder Firma ein und wähle oben, ob du eine Ausbildung oder einen Job suchst." },
        { title: "Filtern", body: "Im Panel links/right filterst du nach Ort, Veröffentlichungsdatum, Start, Gehalt — und mit dem grünen Button nur noch Angebote MIT E-Mail-Bewerbung." },
        { title: "Karten-Aktionen", body: "Lesezeichen speichern, „Zur Bewerbungszentrale“ (nur bei E-Mail-Angeboten), „Bewerben“ öffnet die offizielle Anzeige." },
        { title: "Zurück zu deiner Stelle", body: "Von einer Detailseite kommst du genau an dieselbe Stelle in der Liste zurück — nicht nach oben." },
      ],
    },
    en: {
      heading: "Available jobs",
      steps: [
        { title: "Search", body: "Type a keyword, profession or company above and choose whether you look for training (Ausbildung) or a job." },
        { title: "Filter", body: "In the filter panel refine by location, publish date, start date and salary — and with the green toggle show only offers WITH an email application." },
        { title: "Card actions", body: "Bookmark to save, “Add to application center” (email offers only), and “Apply” opens the official listing." },
        { title: "Back to your place", body: "From a detail page you return to the exact spot in the list you were reading — not to the top." },
      ],
    },
    fr: {
      heading: "Offres disponibles",
      steps: [
        { title: "Rechercher", body: "Saisis un mot-clé, un métier ou une entreprise ci-dessus et choisis entre formation (Ausbildung) et emploi." },
        { title: "Filtrer", body: "Dans le panneau de filtres : lieu, date de publication, début, salaire — et le bouton vert n'affiche que les offres AVEC candidature par e-mail." },
        { title: "Actions sur les cartes", body: "Signet pour conserver, « Ajouter au centre de candidature » (offres avec e-mail uniquement), « Postuler » ouvre l'annonce officielle." },
        { title: "Retour à votre place", body: "Depuis une fiche détaillée, vous revenez exactement à votre place dans la liste — pas en haut." },
      ],
    },
    ar: {
      heading: "الوظائف المتاحة",
      steps: [
        { title: "البحث", body: "اكتب في الأعلى كلمة مفتاحية أو مهنة أو شركة، واختر هل تبحث عن تدريب مهني أم وظيفة." },
        { title: "التصفية", body: "من لوحة الفلاتر حدّد الموقع وتاريخ النشر والبدء والأجر — والزر الأخضر يعرض فقط العروض التي يقبل التقديم بالبريد." },
        { title: "أزرار البطاقة", body: "علامة للحفظ، «إضافة إلى التقديم» (للعروض التي فيها بريد فقط)، و«قدم» تفتح الإعلان الرسمي." },
        { title: "العودة إلى مكانك", body: "من صفحة التفاصيل تعود إلى مكانك بالضبط في القائمة — لا إلى أولها." },
      ],
    },
  },

  opportunityDetails: {
    de: {
      heading: "Angebotsdetails",
      steps: [
        { title: "Alles an einem Ort", body: "Hier siehst du die vollständige offizielle Anzeige: Aufgaben, Anforderungen, Start und Bewerbungsfrist." },
        { title: "Aktionen", body: "Speichern, „Zur Bewerbungszentrale“ (nur wenn die Anzeige eine E-Mail-Bewerbung dokumentiert) oder direkt „Bewerben“." },
        { title: "Zurück zur Liste", body: "Der Zurück-Button bringt dich genau an deine Stelle in der Liste zurück — dein Platz wird gemerkt." },
      ],
    },
    en: {
      heading: "Offer details",
      steps: [
        { title: "Everything in one place", body: "The complete official listing: tasks, requirements, start date and application deadline." },
        { title: "Actions", body: "Save, “Add to application center” (only when the offer documents an email application) or “Apply” directly." },
        { title: "Back to the list", body: "The back button returns you to your exact spot in the list — your place is remembered." },
      ],
    },
    fr: {
      heading: "Détails de l'offre",
      steps: [
        { title: "Tout au même endroit", body: "L'annonce officielle complète : missions, exigences, date de début et délai de candidature." },
        { title: "Actions", body: "Conserver, « Ajouter au centre de candidature » (uniquement si l'offre documente un e-mail) ou « Postuler » directement." },
        { title: "Retour à la liste", body: "Le bouton retour vous ramène exactement à votre place dans la liste — votre place est mémorisée." },
      ],
    },
    ar: {
      heading: "تفاصيل العرض",
      steps: [
        { title: "كل شيء في مكان واحد", body: "تجد هنا الإعلان الرسمي كاملاً: المهام، المتطلبات، تاريخ البدء وآخر أجل للتقديم." },
        { title: "الإجراءات", body: "حفظ، أو «إضافة إلى التقديم» (إذا وثّق العرض بريداً للتقديم)، أو «قدم» مباشرة." },
        { title: "العودة إلى القائمة", body: "زر العودة يعيدك إلى مكانك بالضبط في القائمة — مكانك محفوظ." },
      ],
    },
  },

  saved: {
    de: {
      heading: "Gespeicherte Angebote",
      steps: [
        { title: "Deine Favoriten", body: "Alle mit Lesezeichen markierten Angebote — jederzeit wieder auffindbar, auch offline-logisch gespeichert." },
        { title: "Aktualität", body: "Ein Snapshot kann veralten (Profil oder Matcher geändert). Das Badge sagt dir ehrlich, ob eine Bewertung noch gilt." },
        { title: "Weitermachen", body: "Öffne eine Karte für Details oder entferne das Lesezeichen, wenn du dich entschieden hast." },
      ],
    },
    en: {
      heading: "Saved offers",
      steps: [
        { title: "Your favourites", body: "Every offer you bookmarked — findable here whenever you return." },
        { title: "Freshness", body: "A saved snapshot can go stale (profile or matcher changed). The badge honestly tells you whether a rating still holds." },
        { title: "Continue", body: "Open a card for details, or remove the bookmark once you have decided." },
      ],
    },
    fr: {
      heading: "Offres conservées",
      steps: [
        { title: "Vos favoris", body: "Toutes les offres signalées — retrouvez-les ici à tout moment." },
        { title: "Fraîcheur", body: "Un instantané peut devenir périmé (profil ou matcheur modifié). Le badge indique honnêtement si une évaluation tient toujours." },
        { title: "Continuer", body: "Ouvrez une carte pour le détail, ou retirez le signet une fois votre décision prise." },
      ],
    },
    ar: {
      heading: "العروض المحفوظة",
      steps: [
        { title: "مفضلاتك", body: "كل العروض الموضوعة عليها علامة — تجدها هنا في أي وقت تعودت فيه." },
        { title: "الحداثة", body: "قد تعتري اللقطة قِدَمة (تغيّر الملف أو المطابق). الشارة تبيّن لك بصدق هل التقييم ما زال سارياً." },
        { title: "المتابعة", body: "افتح البطاقة للتفاصيل، أو أزل العلامة إذا قررت التقديم." },
      ],
    },
  },

  autoBewerb: {
    de: {
      heading: "Bewerbungszentrale",
      steps: [
        { title: "Dein Bewerbungsort", body: "Hier betreust du alle Bewerbungen: Profil, Unternehmen, Dokumente und Versand — Schritt für Schritt." },
        { title: "Unternehmen anlegen", body: "Per „Analyze“ liest die KI eine Stellenausschreibung aus — oder übernimm Angebote direkt aus der Stellensuche (alle Daten automatisch übertragen)." },
        { title: "Dokumente", body: "Lebenslauf und Anschreiben werden personalisiert generiert und vor dem Versand von dir geprüft und freigeben." },
        { title: "Sendefenster", body: "Der automatische Versand läuft täglich 07:30–10:30 (Europa/Berlin) — außerhalb wird nichts verschickt." },
      ],
    },
    en: {
      heading: "Application center",
      steps: [
        { title: "Your application hub", body: "Manage every application here: profile, companies, documents and sending — step by step." },
        { title: "Add companies", body: "“Analyze” lets the AI read a job ad — or take offers straight from the job search (all data transferred automatically)." },
        { title: "Documents", body: "CV and cover letter are generated personalised, then reviewed and released by you before anything is sent." },
        { title: "Sending window", body: "Automatic sending runs daily 07:30–10:30 (Europe/Berlin) — nothing is sent outside it." },
      ],
    },
    fr: {
      heading: "Centre de candidature",
      steps: [
        { title: "Votre centre de candidature", body: "Gérez toutes vos candidatures ici : profil, entreprises, documents et envoi — étape par étape." },
        { title: "Ajouter des entreprises", body: "« Analyser » laisse l'IA lire une offre — ou prenez les offres directement depuis la recherche (toutes les données sont transférées automatiquement)." },
        { title: "Documents", body: "Le CV et la lettre sont générés de façon personnalisée, puis vérifiés et approuvés par vous avant tout envoi." },
        { title: "Fenêtre d'envoi", body: "L'envoi automatique a lieu chaque jour de 07h30 à 10h30 (Europe/Berlin) — rien n'est envoyé en dehors." },
      ],
    },
    ar: {
      heading: "مركز الطلبات",
      steps: [
        { title: "مركز طلباتك", body: "تدير هنا كل طلباتك: الملف والشركات والمستندات والإرسال — خطوة بخطوة." },
        { title: "إضافة الشركات", body: "بزر «تحليل» تقرأ الذكاء الاصطناعي إعلان الوظائف — أو انقل العروض مباشرة من البحث (تنتقل كل البيانات تلقائيًا)." },
        { title: "المستندات", body: "يُنشأ السير الذاتية ورسالة التغطية مخصصة، ثم تراجعها وتوافق عليها أنت قبل أي إرسال." },
        { title: "نافذة الإرسال", body: "الإرسال التلقائي يتم يوميًا من 07:30 إلى 10:30 (أوروبا/برلين) — ولا يُرسَل شيء خارجها." },
      ],
    },
  },

  bibliothek: {
    de: {
      heading: "Bibliothek",
      steps: [
        { title: "Bücher durchsuchen", body: "Die öffentliche Bibliothek: stöbere, suche und filtere nach Titel, Autor oder Sprache." },
        { title: "Lesen & laden", body: "Jedes Buch lässt sich direkt im Browser lesen oder herunterladen — öffentlich, ohne Anmeldung." },
      ],
    },
    en: {
      heading: "Library",
      steps: [
        { title: "Browse books", body: "The public library: browse, search and filter by title, author or language." },
        { title: "Read & download", body: "Every book can be read right in the browser or downloaded — public, no sign-in needed." },
      ],
    },
    fr: {
      heading: "Bibliothèque",
      steps: [
        { title: "Parcourir les livres", body: "La bibliothèque publique : parcourez, recherchez et filtrez par titre, auteur ou langue." },
        { title: "Lire & télécharger", body: "Chaque livre se lit directement dans le navigateur ou se télécharge — public, sans connexion." },
      ],
    },
    ar: {
      heading: "المكتبة",
      steps: [
        { title: "تصفح الكتب", body: "مكتبة عامة: تصفح وابحث وفلتر حسب العنوان أو المؤلف أو اللغة." },
        { title: "قراءة وتحميل", body: "كل كتاب يمكن قراءته مباشرة في المتصفح أو تحميله — علنيًا وبدون تسجيل دخول." },
      ],
    },
  },

  ai: {
    de: {
      heading: "KI-Assistent",
      steps: [
        { title: "Dein Berater", body: "Stelle Fragen zu Ausbildung, Jobs, Bewerbungen oder Deutschland — der Assistent antwortet auf deiner Sprache." },
        { title: "Quota", body: "Oben siehst du deinen täglichen Kontingent-Verbrauch — es wird täglich (UTC) frisch." },
        { title: "Dateien", body: "Du kannst Dokumente hochladen, damit der Assistent auf deine Unterlagen Bezug nehmen kann." },
      ],
    },
    en: {
      heading: "AI assistant",
      steps: [
        { title: "Your advisor", body: "Ask about training, jobs, applications or Germany — the assistant answers in your language." },
        { title: "Quota", body: "At the top you see your daily quota usage — it refreshes daily (UTC)." },
        { title: "Files", body: "You can upload documents so the assistant can refer to your own papers." },
      ],
    },
    fr: {
      heading: "Assistant IA",
      steps: [
        { title: "Votre conseiller", body: "Pose des questions sur la formation, l'emploi, les candidatures ou l'Allemagne — l'assistant répond dans ta langue." },
        { title: "Quota", body: "En haut, tu vois ta consommation de quota journalier — il se renouvelle chaque jour (UTC)." },
        { title: "Fichiers", body: "Tu peux téléverser des documents pour que l'assistant se réfère à tes propres papiers." },
      ],
    },
    ar: {
      heading: "المساعد الذكي",
      steps: [
        { title: "مستشارك", body: "اسأل عن التدريب أو الوظائف أو الطلبات أو ألمانيا — يجيبك المساعد بلغتك." },
        { title: "الحصة", body: "تظهر لك في الأعلى كمية حصتك اليومية — وتتجدد كل يوم (بتوقيت UTC)." },
        { title: "الملفات", body: "يمكنك رفع مستندات ليسترشد المساعد بورقك أنت." },
      ],
    },
  },

  scanner: {
    de: {
      heading: "Bewerbungs-Scanner",
      steps: [
        { title: "Daten manuell eintragen", body: "Fülle alle Abschnitte deines Profils aus — der Scanner prüft deine Angaben und zeigt dir passende Berufe, Stärken und Lücken." },
        { title: "Gespeichert & startklar", body: "Deine bereits gespeicherten Daten werden automatisch vorausgefüllt und dein Kontingent-Stand bleibt links immer sichtbar." },
      ],
    },
    en: {
      heading: "Application scanner",
      steps: [
        { title: "Fill in your profile manually", body: "Complete all sections of your profile — the scanner analyzes your details and highlights matching roles, strengths, and gaps." },
        { title: "Saved & ready", body: "Your previously saved profile details are pre-filled automatically, and your live scan quota stays visible on the side." },
      ],
    },
    fr: {
      heading: "Scanneur de candidature",
      steps: [
        { title: "Remplir tes données manuellement", body: "Complète toutes les rubriques de ton profil — le scanneur analyse tes informations et t'indique les postes adaptés, points forts et lacunes." },
        { title: "Enregistré et prêt", body: "Tes données déjà enregistrées sont pré-remplies automatiquement et ton quota de scans reste visible sur le côté." },
      ],
    },
    ar: {
      heading: "ماسح الطلبات",
      steps: [
        { title: "املأ بياناتك يدويًا", body: "أكمل جميع أقسام ملفك الشخصي — يفحص الماسح بياناتك ويعرض لك التخصصات المناسبة ونقاط القوة وما يحتاج إلى تحسين." },
        { title: "بياناتك محفوظة وجاهزة", body: "تُعبَّأ بياناتك المحفوظة مسبقًا تلقائيًا لتوفير وقتك، مع إظهار رصيدك المتبقي من الفحوصات بوضوح." },
      ],
    },
  },

  wohnen: {
    de: {
      heading: "Ratgeber & Rechner",
      steps: [
        { title: "Rechner", body: "Der Gehaltsrechner zeigt dir, wie viel von deinem Bruttogehalt netto übrig bleibt — inklusive Sozialabgaben und Steuer." },
        { title: "Für wen", body: "Besonders hilfreich vor der Unterschrift: Du weißt genau, was monatlich bei dir ankommt." },
      ],
    },
    en: {
      heading: "Guides & calculators",
      steps: [
        { title: "Calculator", body: "The salary calculator shows how much of your gross pay remains net — including social contributions and tax." },
        { title: "For whom", body: "Especially helpful before you sign: you know exactly what lands with you each month." },
      ],
    },
    fr: {
      heading: "Conseils & calculateurs",
      steps: [
        { title: "Calculatrice", body: "La calculatrice de salaire montre ce qui reste de ton salaire brut en net — cotisations sociales et impôt inclus." },
        { title: "Pour qui", body: "Particulièrement utile avant de signer : tu sais exactement ce qui t'arrive chaque mois." },
      ],
    },
    ar: {
      heading: "الدليل والحاسبات",
      steps: [
        { title: "الحاسبة", body: "تُريك حاسبة الراتب كم يبقى من راتبك الإجمالي صافيًا — مع الاستحواذات الاجتماعية والضريبة." },
        { title: "لمن", body: "مفيدة جدًا قبل التوقيع: تعرف بالضبط ما يصلك كل شهر." },
      ],
    },
  },

  settings: {
    de: {
      heading: "Einstellungen",
      steps: [
        { title: "Profil & Sprache", body: "Pflege deine Daten und wähle die Sprache der gesamten Plattform (Deutsch, English, Français, العربية)." },
        { title: "E-Mail-Konten", body: "Verbinde dein E-Mail-Konto, wenn du Bewerbungen später automatisch verschicken möchtest." },
        { title: "Abo & Daten", body: "Verwalte deinen Plan, exportiere deine Daten oder lösche dein Konto — du bestimmst." },
      ],
    },
    en: {
      heading: "Settings",
      steps: [
        { title: "Profile & language", body: "Maintain your details and choose the platform language (Deutsch, English, Français, العربية)." },
        { title: "Email accounts", body: "Connect your email account if you want applications sent automatically later." },
        { title: "Plan & data", body: "Manage your plan, export your data or delete your account — you are in control." },
      ],
    },
    fr: {
      heading: "Paramètres",
      steps: [
        { title: "Profil & langue", body: "Gérez tes informations et choisis la langue de la plateforme (Deutsch, English, Français, العربية)." },
        { title: "Comptes e-mail", body: "Connecte ton compte e-mail si tu veux que les candidatures soient envoyées automatiquement plus tard." },
        { title: "Abonnement & données", body: "Gère ton plan, exporte tes données ou supprime ton compte — tu restes maître." },
      ],
    },
    ar: {
      heading: "الإعدادات",
      steps: [
        { title: "الملف واللغة", body: "حدّث بياناتك واختر لغة المنصة كلها (Deutsch, English, Français, العربية)." },
        { title: "حسابات البريد", body: "اربط حساب بريدك إذا أردت أن تُرسل طلباتك تلقائيًا لاحقًا." },
        { title: "الخطة والبيانات", body: "إدارتك خطتك، وتصدير بياناتك، أو حذف حسابك — الأمر بيدك." },
      ],
    },
  },
};
