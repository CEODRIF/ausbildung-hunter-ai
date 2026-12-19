/**
 * AUTO BEWERB — Step 6: Curated high-acceptance German application e-mail &
 * subject templates for BOTH Ausbildung and Arbeit (regular employment).
 *
 * Every template:
 * - Uses ONLY the 5 engine-supported {{tokens}} (`{{greeting}}`,
 *   `{{company_name}}`, `{{position}}`, `{{contact_person}}`,
 *   `{{candidate_name}}`) so the dispatch pipeline personalizes every company
 *   accurately at send time.
 * - Uses modern, crisp, respectful German (zero outdated clichés like
 *   "bewerbe mich hiermit", zero on-site trial-day assumptions) sized to
 *   ~70–95 words — the sweet spot German HR recruiters actually read in full.
 */

export type ApplicationMode = "ausbildung" | "arbeit";

export interface EmailTemplatePreset {
  id: string;
  mode: ApplicationMode;
  labels: Record<"de" | "en" | "fr" | "ar", string>;
  subject: string;
  body: string;
}

export const AUTO_BEWERB_EMAIL_TEMPLATES: EmailTemplatePreset[] = [
  // =========================================================================
  // AUSBILDUNG — 4 high-converting German e-mail + subject templates
  // =========================================================================
  {
    id: "email-ausb-modern",
    mode: "ausbildung",
    labels: {
      de: "Modern & direkt",
      en: "Modern & direct",
      fr: "Moderne et direct",
      ar: "حديث ومباشر",
    },
    subject: "Bewerbung um einen Ausbildungsplatz als {{position}} – {{candidate_name}}",
    body: `{{greeting}}

Ihre Ausschreibung für den Ausbildungsplatz als {{position}} bei {{company_name}} hat mein großes Interesse geweckt. Gerne möchte ich mein Engagement, meine Zuverlässigkeit und meine hohe Lernbereitschaft in Ihrem Team einbringen.

Im Anhang sende ich Ihnen meinen Lebenslauf, mein Anschreiben sowie meine weiteren Bewerbungsunterlagen im PDF-Format.

Über eine Einladung zu einem persönlichen Gespräch freue ich mich sehr. Für Rückfragen stehe ich Ihnen jederzeit gerne zur Verfügung.

Mit freundlichen Grüßen
{{candidate_name}}`,
  },
  {
    id: "email-ausb-praxis",
    mode: "ausbildung",
    labels: {
      de: "Praxis & Motivation",
      en: "Practice & motivation",
      fr: "Pratique et motivation",
      ar: "عملي وتحفيزي",
    },
    subject: "Ausbildung als {{position}} bei {{company_name}} – Bewerbungsunterlagen {{candidate_name}}",
    body: `{{greeting}}

mit großer Motivation bewerbe ich mich um einen Ausbildungsplatz als {{position}} bei {{company_name}}. Besonders reizt mich die Möglichkeit, fundierte Fachkenntnisse praxisnah in Ihrem Betrieb zu erlernen und langfristig Verantwortung zu übernehmen.

Alle vollständigen Bewerbungsunterlagen (Lebenslauf, Anschreiben und Nachweise) finden Sie übersichtlich im Anhang dieser E-Mail.

Gerne überzeuge ich Sie in einem persönlichen Gespräch von meiner Einsatzbereitschaft und freue mich auf Ihre Rückmeldung.

Mit freundlichen Grüßen
{{candidate_name}}`,
  },
  {
    id: "email-ausb-klassisch",
    mode: "ausbildung",
    labels: {
      de: "Klassisch & seriös",
      en: "Classic & formal",
      fr: "Classique et sérieux",
      ar: "كلاسيكي ورسمي",
    },
    subject: "Bewerbung um eine Ausbildungsstelle als {{position}} bei {{company_name}}",
    body: `{{greeting}}

vielen Dank für die Möglichkeit, mich bei {{company_name}} um einen Ausbildungsplatz als {{position}} zu bewerben. Eine sorgfältige Arbeitsweise, Teamgeist und echte Begeisterung für das Berufsfeld sind mir besonders wichtig.

Meine vollständigen Bewerbungsunterlagen habe ich Ihnen als PDF-Dateien beigefügt.

Über die Gelegenheit zu einem persönlichen Kennenlernen freue ich mich sehr und verbleibe bis dahin

mit freundlichen Grüßen
{{candidate_name}}`,
  },
  {
    id: "email-ausb-kurz",
    mode: "ausbildung",
    labels: {
      de: "Kurz & prägnant",
      en: "Short & concise",
      fr: "Court et percutant",
      ar: "مختصر واحترافي",
    },
    subject: "Bewerbung Ausbildung {{position}} | {{company_name}} – {{candidate_name}}",
    body: `{{greeting}}

gerne bewerbe ich mich um die ausgeschriebene Ausbildungsstelle als {{position}} bei {{company_name}}.

Im Anhang finden Sie meinen Lebenslauf, mein individuelles Anschreiben sowie alle relevanten Nachweise. Ich bringe hohe Lernbereitschaft, Pünktlichkeit und Freude an verlässlicher Teamarbeit mit.

Ich freue mich auf Ihre Rückmeldung und auf ein persönliches Gespräch.

Mit freundlichen Grüßen
{{candidate_name}}`,
  },
  {
    id: "email-ausb-team",
    mode: "ausbildung",
    labels: {
      de: "Team & Perspektive",
      en: "Team & perspective",
      fr: "Équipe et perspective",
      ar: "العمل الجماعي والطموح",
    },
    subject: "Ihre Stellenanzeige: Ausbildung {{position}} – {{candidate_name}}",
    body: `{{greeting}}

mit großem Interesse habe ich Ihre Ausbildungsstelle als {{position}} bei {{company_name}} gesehen. Ich möchte den Beruf von Grund auf fundiert erlernen und Ihr Team von Anfang an engagiert und verlässlich unterstützen.

Meinen Lebenslauf, mein Anschreiben sowie alle Nachweise habe ich Ihnen übersichtlich im Anhang beigefügt.

Über eine Rückmeldung und die Chance auf ein persönliches Kennenlernen freue ich mich sehr.

Mit freundlichen Grüßen
{{candidate_name}}`,
  },
  {
    id: "email-ausb-engagiert",
    mode: "ausbildung",
    labels: {
      de: "Engagiert & klar",
      en: "Engaged & clear",
      fr: "Engagé et clair",
      ar: "جدي وواضح",
    },
    subject: "Bewerbungsunterlagen: Ausbildungsplatz {{position}} bei {{company_name}}",
    body: `{{greeting}}

sehr gerne möchte ich meine Ausbildung als {{position}} bei {{company_name}} absolvieren. Zuverlässigkeit, Sorgfalt und echtes Interesse an praktischer Arbeit zeichnen mich besonders aus.

Im Anhang dieser E-Mail erhalten Sie meine vollständigen Bewerbungsunterlagen im PDF-Format.

Für Rückfragen stehe ich Ihnen jederzeit gerne zur Verfügung und freue mich auf ein persönliches Gespräch.

Mit freundlichen Grüßen
{{candidate_name}}`,
  },

  // =========================================================================
  // ARBEIT / FESTANSTELLUNG — 6 high-converting German e-mail + subject templates
  // =========================================================================
  {
    id: "email-job-modern",
    mode: "arbeit",
    labels: {
      de: "Modern & professionell",
      en: "Modern & professional",
      fr: "Moderne et professionnel",
      ar: "حديث واحترافي",
    },
    subject: "Bewerbung als {{position}} bei {{company_name}} – {{candidate_name}}",
    body: `{{greeting}}

Ihre Stellenausschreibung als {{position}} bei {{company_name}} passt hervorragend zu meinen fachlichen Stärken und beruflichen Zielen. Gerne möchte ich Ihr Team mit meiner zuverlässigen, strukturierten Arbeitsweise tatkräftig unterstützen.

Im Anhang sende ich Ihnen meinen aktuellen Lebenslauf, mein Anschreiben sowie meine weiteren Unterlagen als PDF.

Über eine Einladung zu einem persönlichen Gespräch freue ich mich sehr.

Mit freundlichen Grüßen
{{candidate_name}}`,
  },
  {
    id: "email-job-erfahrung",
    mode: "arbeit",
    labels: {
      de: "Fokus Praxiserfahrung",
      en: "Experience focus",
      fr: "Accent expérience",
      ar: "تركيز على الخبرة",
    },
    subject: "Ihre Stelle als {{position}} – Bewerbung von {{candidate_name}}",
    body: `{{greeting}}

mit großem Interesse bewerbe ich mich um die Position als {{position}} bei {{company_name}}. Durch meine bisherige Praxis, eine saubere und eigenständige Arbeitsweise sowie hohe Belastbarkeit möchte ich schnell einen spürbaren Beitrag in Ihrem Team leisten.

Meine vollständigen Bewerbungsunterlagen (Lebenslauf, Anschreiben und Nachweise) finden Sie im Anhang.

Gerne bespreche ich in einem persönlichen Gespräch, wie ich Ihr Unternehmen bestmöglich verstärken kann.

Mit freundlichen Grüßen
{{candidate_name}}`,
  },
  {
    id: "email-job-klassisch",
    mode: "arbeit",
    labels: {
      de: "Klassisch & verbindlich",
      en: "Classic & formal",
      fr: "Classique et formel",
      ar: "كلاسيكي ورسمي",
    },
    subject: "Bewerbung um die Position als {{position}} bei {{company_name}}",
    body: `{{greeting}}

vielen Dank für die Gelegenheit, mich bei {{company_name}} auf die ausgeschriebene Stelle als {{position}} zu bewerben. Verlässlichkeit, Qualitätsbewusstsein und ein respektvolles Miteinander im Team prägen meine tägliche Arbeit.

Anbei erhalten Sie meine vollständigen Bewerbungsunterlagen im PDF-Format.

Ich freue mich auf Ihre Rückmeldung und auf ein persönliches Kennenlernen.

Mit freundlichen Grüßen
{{candidate_name}}`,
  },
  {
    id: "email-job-kurz",
    mode: "arbeit",
    labels: {
      de: "Kurz & direkt",
      en: "Short & direct",
      fr: "Court et direct",
      ar: "مختصر ومباشر",
    },
    subject: "Bewerbung {{position}} | {{company_name}} – {{candidate_name}}",
    body: `{{greeting}}

gerne bewerbe ich mich um die ausgeschriebene Position als {{position}} bei {{company_name}}.

Im Anhang finden Sie meinen Lebenslauf, mein Anschreiben sowie alle weiteren Nachweise. Ich stehe zuverlässig und motiviert für einen zeitnahen Einstieg bereit.

Über eine Einladung zu einem persönlichen Gespräch freue ich mich sehr.

Mit freundlichen Grüßen
{{candidate_name}}`,
  },
  {
    id: "email-job-kompetenz",
    mode: "arbeit",
    labels: {
      de: "Fachkompetenz & Wirkung",
      en: "Expertise & impact",
      fr: "Compétence et impact",
      ar: "الكفاءة والأثر المباشر",
    },
    subject: "Bewerbungsunterlagen für die Stelle als {{position}} ({{company_name}})",
    body: `{{greeting}}

mit großer Überzeugung bewerbe ich mich auf die Stelle als {{position}} bei {{company_name}}. Eine strukturierte Arbeitsweise, Verantwortungsbewusstsein und Teamorientierung sind für mich selbstverständlich.

Im Anhang dieser E-Mail übermittle ich Ihnen meinen Lebenslauf, mein Anschreiben sowie alle relevanten Zeugnisse im PDF-Format.

Auf eine Rückmeldung und ein persönliches Gespräch freue ich mich sehr.

Mit freundlichen Grüßen
{{candidate_name}}`,
  },
  {
    id: "email-job-engagiert",
    mode: "arbeit",
    labels: {
      de: "Engagiert & klar",
      en: "Engaged & clear",
      fr: "Engagé et clair",
      ar: "جدي وواضح",
    },
    subject: "Ihre Ausschreibung: {{position}} bei {{company_name}} – {{candidate_name}}",
    body: `{{greeting}}

Ihre vakante Position als {{position}} bei {{company_name}} spricht mich sehr an. Gerne bringe ich meine Einsatzbereitschaft, Sorgfalt und praktische Erfahrung gezielt in Ihren Arbeitsalltag ein.

Alle vollständigen Bewerbungsunterlagen finden Sie übersichtlich als PDF im Anhang.

Für Rückfragen stehe ich Ihnen jederzeit gerne zur Verfügung und freue mich über die Möglichkeit eines persönlichen Kennenlernens.

Mit freundlichen Grüßen
{{candidate_name}}`,
  },
];

export function getEmailTemplatesForMode(mode: ApplicationMode): EmailTemplatePreset[] {
  return AUTO_BEWERB_EMAIL_TEMPLATES.filter((t) => t.mode === mode);
}

export function normalizeApplicationMode(value: unknown, fallback: ApplicationMode = "ausbildung"): ApplicationMode {
  if (value === "arbeit" || value === "job") return "arbeit";
  if (value === "ausbildung") return "ausbildung";
  return fallback;
}

const stripHtmlForMatch = (s: string): string =>
  s
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

import { AUTO_BEWERB_EMAIL_DEFAULT_BODY, AUTO_BEWERB_EMAIL_DEFAULT_SUBJECT } from "./schema";

const DEFAULT_BODY_NORMALIZED = stripHtmlForMatch(AUTO_BEWERB_EMAIL_DEFAULT_BODY);
const DEFAULT_SUBJECT_NORMALIZED = AUTO_BEWERB_EMAIL_DEFAULT_SUBJECT.trim().toLowerCase();

const BUILTIN_NORMALIZED_BODIES = new Set<string>([
  ...AUTO_BEWERB_EMAIL_TEMPLATES.map((t) => stripHtmlForMatch(t.body)),
  DEFAULT_BODY_NORMALIZED,
  stripHtmlForMatch(
    "{{greeting}}\n\nanbei sende ich Ihnen meine Bewerbungsunterlagen für die Stelle als {{position}} bei {{company_name}}.\n\nÜber eine Einladung zu einem persönlichen Gespräch freue ich mich sehr.\n\nMit freundlichen Grüßen\n{{candidate_name}}",
  ),
]);

/** True when the saved template is either the platform default or one of the
 *  built-in curated presets (eligible for automatic multi-template rotation
 *  across companies without overriding custom user-authored emails). */
export function isBuiltInAutoEmailTemplate(body: string): boolean {
  const norm = stripHtmlForMatch(body);
  if (!norm) return true;
  return BUILTIN_NORMALIZED_BODIES.has(norm);
}

const AUSBILDUNG_SIGNAL_RE = /\b(?:ausbildung\w*|azubi|auszubildend\w*|lehrstelle)\b/i;
const ARBEIT_TEMPLATE_SIGNAL_RE =
  /\b(?:festanstellung|arbeitsstelle|position\s+als|stelle\s+als|vakante\s+position|praxiserfahrung|einstieg)\b/i;
const ARBEIT_AD_SIGNAL_RE =
  /\b(?:festanstellung|vollzeit|teilzeit|unbefristet|fachkraft|arbeitsstelle|mitarbeiter\w*|geselle\w*|berufserfahrung)\b/i;

/** Detect whether an email template / job ad targets Ausbildung or Arbeit (Job). */
export function detectEmailApplicationMode(input: {
  explicitMode?: ApplicationMode | null;
  subject?: string | null;
  body?: string | null;
  adText?: string | null;
}): ApplicationMode {
  if (input.explicitMode === "ausbildung" || input.explicitMode === "arbeit") {
    return input.explicitMode;
  }

  const normBody = stripHtmlForMatch(input.body ?? "");
  const normSubj = (input.subject ?? "").trim().toLowerCase();
  const isUntouchedDefault =
    (!normBody || normBody === DEFAULT_BODY_NORMALIZED) &&
    (!normSubj || normSubj === DEFAULT_SUBJECT_NORMALIZED);

  // If the user has not customized Step 6 (automatic mode), let the company's
  // job ad determine Ausbildung vs Arbeit per company automatically!
  if (isUntouchedDefault && input.adText) {
    if (AUSBILDUNG_SIGNAL_RE.test(input.adText)) return "ausbildung";
    if (ARBEIT_AD_SIGNAL_RE.test(input.adText)) return "arbeit";
  }

  const combined = `${input.subject ?? ""} ${input.body ?? ""}`.toLowerCase();
  if (AUSBILDUNG_SIGNAL_RE.test(combined)) return "ausbildung";
  if (ARBEIT_TEMPLATE_SIGNAL_RE.test(combined)) return "arbeit";
  if (input.adText) {
    if (AUSBILDUNG_SIGNAL_RE.test(input.adText)) return "ausbildung";
    if (ARBEIT_AD_SIGNAL_RE.test(input.adText)) return "arbeit";
  }
  return "ausbildung";
}
