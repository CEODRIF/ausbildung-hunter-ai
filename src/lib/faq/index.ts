import type { Language } from "@/lib/i18n";

export interface FaqItem {
  id: string;
  question: Record<Language, string>;
  answer: Record<Language, string>;
}

/**
 * Landing-page FAQ items (single source of truth in all four languages).
 * Trimmed to the active featured items shown on the landing page.
 */
export const ALL_ITEMS: FaqItem[] = [
  {
    id: "general-what-is",
    question: {
      de: "Was ist AusbildungsWeg?",
      en: "What is AusbildungsWeg?",
      fr: "Qu'est-ce qu'AusbildungsWeg ?",
      ar: "ما هي AusbildungsWeg؟",
    },
    answer: {
      de: "AusbildungsWeg ist eine Plattform, die Ihnen hilft, Ausbildungs- und Arbeitsmöglichkeiten in Deutschland zu finden, zu bewerben und zu verwalten – mit Suche, KI-Hilfe und Bewerbungstools.",
      en: "AusbildungsWeg is a platform that helps you find, apply to and manage apprenticeship and job opportunities in Germany – with search, AI help and application tools.",
      fr: "AusbildungsWeg est une plateforme qui vous aide à trouver, candidater et gérer des formations et des offres d'emploi en Allemagne – avec recherche, aide IA et outils de candidature.",
      ar: "AusbildungsWeg هي منصّة تساعدك على إيجاد فرص التدريب المهني والعمل في ألمانيا، والتقديم إليها وإدارتها — مع أدوات للبحث والمساعدة بالذكاء الاصطناعي وتقديم الطلبات.",
    },
  },
  {
    id: "search-sources",
    question: {
      de: "Woher kommen die Suchergebnisse?",
      en: "Where do the search results come from?",
      fr: "D'où proviennent les résultats de recherche ?",
      ar: "من أين تأتي نتائج البحث؟",
    },
    answer: {
      de: "Die klassische Suche nutzt eine einzige Quelle: die Jobbörse der Bundesagentur für Arbeit. Für breitere Ergebnisse steht die KI-Suche zur Verfügung, die zusätzlich Webquellen auswertet.",
      en: "The classic search uses a single source: the Federal Employment Agency's (Bundesagentur für Arbeit) Jobbörse. For broader results, the AI Search additionally evaluates web sources.",
      fr: "La recherche classique utilise une seule source : la Jobbörse de l'Agence fédérale pour l'emploi (Bundesagentur für Arbeit). Pour plus de résultats, la Recherche IA évalue en plus des sources web.",
      ar: "يعتمد البحث العادي على مصدر واحد: لوحة وظائف وكالة العمل الاتحادية (Bundesagentur für Arbeit). وللحصول على نتائج أوسع، يبحث البحث بالذكاء الاصطناعي أيضًا في مصادر الويب.",
    },
  },
  {
    id: "bl-free",
    question: {
      de: "Ist die Plattform kostenlos?",
      en: "Is the platform free?",
      fr: "La plateforme est-elle gratuite ?",
      ar: "هل المنصّة مجانية؟",
    },
    answer: {
      de: "Ja, es gibt einen kostenlosen Plan, mit dem Sie die Kernfunktionen nutzen können. Darüber hinaus stehen Pläne zur Verfügung, die vom Plattform-Betreiber zugewiesen werden.",
      en: "Yes, there is a free plan with which you can use the core features. Beyond that, plans are available that are assigned by the platform owner.",
      fr: "Oui, il existe un plan gratuit avec lequel vous pouvez utiliser les fonctions de base. Au-delà, des plans sont disponibles, attribués par le propriétaire de la plateforme.",
      ar: "نعم، يوجد خطة مجانية تتيح لك استخدام الوظائف الأساسية. وإلى جانبها توجد خطط يسندها مالك المنصّة.",
    },
  },
  {
    id: "general-only-ausbildung",
    question: {
      de: "Ist die Plattform nur für die Ausbildung?",
      en: "Is the platform only for apprenticeships?",
      fr: "La plateforme est-elle uniquement pour l'alternance ?",
      ar: "هل المنصّة مخصّصة للتدريب المهني فقط؟",
    },
    answer: {
      de: "Nein. Beim Start wählen Sie Ihr Ziel: Ausbildung oder Arbeit. Beide Ziele werden vollständig unterstützt.",
      en: "No. At the start you choose your goal: apprenticeship or job. Both goals are fully supported.",
      fr: "Non. Au départ vous choisissez votre objectif : alternance ou emploi. Les deux sont entièrement pris en charge.",
      ar: "لا. عند البدء تختار هدفك: التدريب المهني أو العمل. كلا الهدفين مدعومان بالكامل.",
    },
  },
];
