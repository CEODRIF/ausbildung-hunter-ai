/**
 * Demo CVs for the TEMPLATE GALLERY ONLY.
 *
 * Each of the 6 templates receives its own distinct, realistic German/DACH
 * sample persona (unique name, profession, city, summary, work history,
 * education, skills, languages, and certificates) so the user never sees
 * 6 identical cloned cards when comparing designs. Photo-first templates also
 * receive distinct color-coordinated inline SVG portraits.
 *
 * HARD RULE: this data is ONLY for gallery thumbnails. It is never written to
 * the user's CvDocument, never persisted, and never used in the editor/PDF.
 */
import {
  cvEmpty,
  emptyCertificate,
  emptyEducation,
  emptyExperience,
  emptyLanguage,
  type CvDocument,
  type CvTemplateId,
} from "@/lib/templates/cv";

function makePortraitSvg(bgFrom: string, bgTo: string, suit: string, accent: string): string {
  return (
    "data:image/svg+xml;utf8," +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160">` +
        `<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">` +
        `<stop offset="0%" stop-color="${bgFrom}"/><stop offset="100%" stop-color="${bgTo}"/>` +
        `</linearGradient></defs>` +
        `<rect width="160" height="160" fill="url(#bg)"/>` +
        `<circle cx="80" cy="58" r="27" fill="${suit}"/>` +
        `<path d="M26 156c7-36 27-52 54-52s47 16 54 52z" fill="${suit}"/>` +
        `<path d="M64 106l16 19 16-19" fill="none" stroke="${accent}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>` +
        `</svg>`,
    )
  );
}

/** Default clean vector portrait placeholder for photo-first gallery previews. */
export const DEMO_PORTRAIT_DATA_URL = makePortraitSvg("#dbeafe", "#bfdbfe", "#1e3a5f", "#ffffff");

const TEMPLATE_PORTRAITS: Partial<Record<CvTemplateId, string>> = {
  "navy-photo": makePortraitSvg("#dbeafe", "#bfdbfe", "#1e3a5f", "#ffffff"),
  "band-photo": makePortraitSvg("#e2e8f0", "#cbd5e1", "#1e293b", "#f8fafc"),
  "mint-modern": makePortraitSvg("#d1fae5", "#a7f3d0", "#065f46", "#ecfdf5"),
};

interface DemoPersona {
  fullName: string;
  professionalTitle: string;
  email: string;
  phone: string;
  location: string;
  linkedin: string;
  summary: string;
  experience: Array<{
    jobTitle: string;
    company: string;
    location: string;
    start: string;
    end?: string;
    isCurrent?: boolean;
    responsibilities: string[];
  }>;
  education: Array<{
    degree: string;
    institution: string;
    location: string;
    start?: string;
    end: string;
  }>;
  skills: string[];
  languages: Array<{ language: string; level: string }>;
  certificates: string[];
}

const DEMO_PERSONAS: Record<CvTemplateId, DemoPersona> = {
  "classic-serif": {
    fullName: "Lukas Weber",
    professionalTitle: "Kaufmann für Büromanagement",
    email: "lukas.weber@beispiel.de",
    phone: "+49 69 555 0142",
    location: "Frankfurt am Main",
    linkedin: "linkedin.com/in/lukas-weber",
    summary:
      "Strukturierter Kaufmann für Büromanagement mit 5 Jahren Erfahrung in der Auftragsabwicklung, Rechnungsprüfung und Kundenbetreuung. Zuverlässige Arbeitsweise mit SAP, DATEV und MS Office.",
    experience: [
      {
        jobTitle: "Kaufmännischer Sachbearbeiter",
        company: "RheinMain Finanzservice GmbH",
        location: "Frankfurt am Main",
        start: "03/2022",
        isCurrent: true,
        responsibilities: [
          "Bearbeitung von Kundenverträgen, Rechnungen und Zahlungseingängen",
          "Koordination von Terminen, Angeboten und Lieferantenkorrespondenz",
          "Pflege der Stammdaten im ERP-System sowie Erstellung monatlicher Berichte",
        ],
      },
      {
        jobTitle: "Bürokaufmann (Ausbildung & Übernahme)",
        company: "Hessen Handelskontor AG",
        location: "Offenbach",
        start: "08/2019",
        end: "02/2022",
        responsibilities: [
          "Unterstützung der Buchhaltung bei Belegprüfung und Mahnwesen",
          "Empfang und telefonische Betreuung von Geschäftskunden",
        ],
      },
    ],
    education: [
      {
        degree: "Ausbildung Kaufmann für Büromanagement (IHK)",
        institution: "Ludwig-Erhard-Schule",
        location: "Frankfurt am Main",
        start: "2019",
        end: "2022",
      },
      {
        degree: "Fachhochschulreife Wirtschaft & Verwaltung",
        institution: "Bethmannschule",
        location: "Frankfurt am Main",
        start: "2017",
        end: "2019",
      },
    ],
    skills: [
      "SAP ERP",
      "DATEV",
      "MS Excel",
      "Auftragsabwicklung",
      "Buchhaltung",
      "Kundenservice",
    ],
    languages: [
      { language: "Deutsch", level: "Muttersprache" },
      { language: "Englisch", level: "Fließend (B2)" },
      { language: "Spanisch", level: "Grundkenntnisse (A2)" },
    ],
    certificates: [
      "IHK-Abschluss Kaufmann für Büromanagement",
      "ECDL / ICDL Office-Zertifikat",
    ],
  },

  "executive-slate": {
    fullName: "Miriam Schneider",
    professionalTitle: "Projektmanagerin IT & Digitalisierung",
    email: "m.schneider@beispiel.de",
    phone: "+49 89 555 0198",
    location: "München",
    linkedin: "linkedin.com/in/miriam-schneider",
    summary:
      "Erfahrene Projektmanagerin mit Schwerpunkt auf digitalen Transformationsprozessen, agiler Teamsteuerung und Stakeholder-Kommunikation im B2B-Umfeld. Nachweisliche Erfolge bei fristgerechten Rollouts.",
    experience: [
      {
        jobTitle: "IT-Projektmanagerin",
        company: "IsarCloud Systems GmbH",
        location: "München",
        start: "04/2022",
        isCurrent: true,
        responsibilities: [
          "Steuerung interdisziplinärer Projektteams mit bis zu 12 Mitarbeitenden",
          "Budgetverantwortung, Meilensteinplanung und Risikomanagement",
          "Einführung agiler Scrum-Prozesse zur Verkürzung der Lieferzyklen um 25 %",
        ],
      },
      {
        jobTitle: "Junior Projektkoordinatorin",
        company: "Bavaria Digital Consulting",
        location: "Augsburg",
        start: "07/2019",
        end: "03/2022",
        responsibilities: [
          "Erstellung von Projektstatusberichten für die Geschäftsführung",
          "Moderation von Kundenworkshops und Anforderungsanalysen",
        ],
      },
    ],
    education: [
      {
        degree: "B.Sc. Wirtschaftsinformatik",
        institution: "Hochschule München",
        location: "München",
        start: "2015",
        end: "2019",
      },
    ],
    skills: [
      "Projektplanung",
      "Scrum & Agile",
      "Jira & Confluence",
      "Budgetkontrolle",
      "Stakeholder-Management",
      "Prozessoptimierung",
    ],
    languages: [
      { language: "Deutsch", level: "Muttersprache" },
      { language: "Englisch", level: "Verhandlungssicher (C1)" },
      { language: "Französisch", level: "Gut (B1)" },
    ],
    certificates: [
      "Certified ScrumMaster (CSM)",
      "PRINCE2 Foundation Zertifizierung",
    ],
  },

  "band-serif": {
    fullName: "Youssef El Amrani",
    professionalTitle: "Ausbildung zum Pflegefachmann",
    email: "y.elamrani@beispiel.de",
    phone: "+49 221 555 0174",
    location: "Köln",
    linkedin: "linkedin.com/in/youssef-el-amrani",
    summary:
      "Engagierter und empathischer Bewerber für die Ausbildung zum Pflegefachmann mit praktischer Erfahrung in der Patientenbetreuung, Grundpflege und Hygiene. Ruhig, belastbar und teamorientiert im Schichtdienst.",
    experience: [
      {
        jobTitle: "Pflegehelfer im Praktikum",
        company: "Seniorenzentrum Rheinblick",
        location: "Köln",
        start: "05/2024",
        isCurrent: true,
        responsibilities: [
          "Unterstützung der Pflegefachkräfte bei der täglichen Grundpflege",
          "Begleitung von Bewohnerinnen und Bewohnern bei Mobilisation und Mahlzeiten",
          "Sorgfältige Pflegedokumentation sowie Einhaltung aller Hygienestandards",
        ],
      },
      {
        jobTitle: "Freiwilliges Soziales Jahr (FSJ)",
        company: "St. Marien Klinikum",
        location: "Bonn",
        start: "09/2023",
        end: "04/2024",
        responsibilities: [
          "Mithilfe auf der Station für Innere Medizin und Patientenbegleitdienst",
          "Unterstützung bei der Vorbereitung von Untersuchungsräumen",
        ],
      },
    ],
    education: [
      {
        degree: "Abitur (Naturwissenschaften)",
        institution: "Lycée Al Khawarizmi (anerkannt in DE)",
        location: "Rabat / Köln",
        start: "2020",
        end: "2023",
      },
    ],
    skills: [
      "Grundpflege",
      "Patientenbetreuung",
      "Hygienestandards",
      "Pflegedokumentation",
      "Erste Hilfe",
      "Teamfähigkeit",
    ],
    languages: [
      { language: "Deutsch", level: "Gut (B2)" },
      { language: "Arabisch", level: "Muttersprache" },
      { language: "Französisch", level: "Fließend (C1)" },
    ],
    certificates: [
      "Goethe-Zertifikat Deutsch B2",
      "Erste-Hilfe-Kurs (DRK, 9 UE)",
    ],
  },

  "navy-photo": {
    fullName: "Sofia Lindner",
    professionalTitle: "Hotelfachfrau & Gästebetreuung",
    email: "sofia.lindner@beispiel.de",
    phone: "+49 40 555 0163",
    location: "Hamburg",
    linkedin: "linkedin.com/in/sofia-lindner",
    summary:
      "Serviceorientierte Hotelfachfrau mit Erfahrung an der Rezeption, in der Gästebetreuung und im Bankettbereich. Ausgeprägte Kommunikationsstärke in drei Sprachen und sicherer Umgang mit Hotelsoftware.",
    experience: [
      {
        jobTitle: "Rezeptionistin & Front Office",
        company: "Alster Grand Hotel",
        location: "Hamburg",
        start: "02/2023",
        isCurrent: true,
        responsibilities: [
          "Check-in, Check-out und persönliche Betreuung internationaler Gäste",
          "Verwaltung von Zimmerreservierungen und Gruppenbuchungen in Opera PMS",
          "Bearbeitung von Gästewünschen sowie Koordination mit Housekeeping",
        ],
      },
      {
        jobTitle: "Auszubildende Hotelfachfrau",
        company: "Hafenblick Boutique Hotel",
        location: "Lübeck",
        start: "08/2020",
        end: "01/2023",
        responsibilities: [
          "Service im Restaurant- und Frühstücksbereich sowie Veranstaltungsplanung",
          "Erstellung von Rechnungen und Kassenabrechnung im Schichtwechsel",
        ],
      },
    ],
    education: [
      {
        degree: "Ausbildung zur Hotelfachfrau (IHK)",
        institution: "Berufliche Schule für Gastronomie",
        location: "Hamburg",
        start: "2020",
        end: "2023",
      },
    ],
    skills: [
      "Front Office",
      "Opera PMS",
      "Gästebetreuung",
      "Eventplanung",
      "Kassenabrechnung",
      "Beschwerdemanagement",
    ],
    languages: [
      { language: "Deutsch", level: "Muttersprache" },
      { language: "Englisch", level: "Fließend (C1)" },
      { language: "Spanisch", level: "Gut (B1)" },
    ],
    certificates: [
      "IHK-Abschluss Hotelfachfrau",
      "Hygieneschulung nach § 43 IfSG",
    ],
  },

  "band-photo": {
    fullName: "Karim Benali",
    professionalTitle: "Fachinformatiker Anwendungsentwicklung",
    email: "karim.benali@beispiel.de",
    phone: "+49 30 555 0189",
    location: "Berlin",
    linkedin: "linkedin.com/in/karim-benali",
    summary:
      "Lösungsorientierter Entwickler mit Schwerpunkt auf modernen Webanwendungen, sauberen APIs und relationalen Datenbanken. Begeistert von strukturiertem Code, automatisierten Tests und agiler Teamarbeit.",
    experience: [
      {
        jobTitle: "Junior Webentwickler",
        company: "SpreeTech Digital GmbH",
        location: "Berlin",
        start: "06/2023",
        isCurrent: true,
        responsibilities: [
          "Entwicklung responsiver Oberflächen mit TypeScript, React und Next.js",
          "Anbindung von REST-APIs und Optimierung von PostgreSQL-Abfragen",
          "Durchführung von Code-Reviews und automatisierten Komponententests",
        ],
      },
      {
        jobTitle: "Werkstudent IT-Support & Web",
        company: "Nordic Cloud Partner",
        location: "Potsdam",
        start: "10/2021",
        end: "05/2023",
        responsibilities: [
          "Wartung interner Webtools und Fehleranalyse im Ticketsystem",
          "Erstellung technischer Dokumentationen für neue Teammitglieder",
        ],
      },
    ],
    education: [
      {
        degree: "Ausbildung Fachinformatiker Anwendungsentwicklung",
        institution: "OSZ Informations- und Medizintechnik",
        location: "Berlin",
        start: "2020",
        end: "2023",
      },
    ],
    skills: [
      "TypeScript",
      "React & Next.js",
      "Node.js",
      "SQL & PostgreSQL",
      "Git & CI/CD",
      "Linux Grundlagen",
    ],
    languages: [
      { language: "Deutsch", level: "Fließend (B2/C1)" },
      { language: "Englisch", level: "Fließend (C1)" },
      { language: "Französisch", level: "Fließend (B2)" },
    ],
    certificates: [
      "IHK Fachinformatiker Anwendungsentwicklung",
      "telc Deutsch B2 Zertifikat",
    ],
  },

  "mint-modern": {
    fullName: "Hannah Becker",
    professionalTitle: "Industriemechanikerin & Mechatronik",
    email: "hannah.becker@beispiel.de",
    phone: "+49 711 555 0156",
    location: "Stuttgart",
    linkedin: "linkedin.com/in/hannah-becker",
    summary:
      "Präzise Industriemechanikerin mit fundierter Erfahrung in der Wartung, Instandhaltung und Qualitätsprüfung von CNC-Produktionsanlagen. Hohes Sicherheitsbewusstsein und starkes technisches Verständnis.",
    experience: [
      {
        jobTitle: "Industriemechanikerin Instandhaltung",
        company: "Neckar Präzisionstechnik GmbH",
        location: "Stuttgart",
        start: "01/2023",
        isCurrent: true,
        responsibilities: [
          "Wartung, Fehlersuche und Reparatur automatisierter Fertigungsanlagen",
          "Einrichtung von CNC-Fräs- und Drehmaschinen nach technischer Zeichnung",
          "Dokumentation von Prüfprotokollen und Umsetzung von Sicherheitsstandards",
        ],
      },
      {
        jobTitle: "Auszubildende Industriemechanikerin",
        company: "Südwest Maschinenbau AG",
        location: "Esslingen",
        start: "09/2019",
        end: "12/2022",
        responsibilities: [
          "Montage mechanischer Baugruppen und pneumatischer Steuerungen",
          "Qualitätskontrolle von Werkstücken mit digitalen Messmitteln",
        ],
      },
    ],
    education: [
      {
        degree: "Ausbildung zur Industriemechanikerin (IHK)",
        institution: "Werner-Siemens-Schule",
        location: "Stuttgart",
        start: "2019",
        end: "2022",
      },
    ],
    skills: [
      "CNC-Technik",
      "Wartung & Reparatur",
      "Hydraulik & Pneumatik",
      "CAD-Zeichnungen",
      "Qualitätsprüfung",
      "Arbeitssicherheit",
    ],
    languages: [
      { language: "Deutsch", level: "Muttersprache" },
      { language: "Englisch", level: "Gut (B2)" },
    ],
    certificates: [
      "IHK-Facharbeiterbrief Industriemechanikerin",
      "Gabelstapler- und Kranführerschein",
    ],
  },
};

function buildDocumentFromPersona(
  persona: DemoPersona,
  templateId: CvTemplateId,
  withPhoto: boolean,
): CvDocument {
  const cv = cvEmpty();
  cv.templateId = templateId;

  cv.personal.fullName = persona.fullName;
  cv.personal.professionalTitle = persona.professionalTitle;
  cv.personal.email = persona.email;
  cv.personal.phone = persona.phone;
  cv.personal.location = persona.location;
  cv.personal.linkedin = persona.linkedin;
  if (withPhoto) {
    cv.personal.photo = TEMPLATE_PORTRAITS[templateId] ?? DEMO_PORTRAIT_DATA_URL;
  }

  cv.summary = persona.summary;

  cv.experience = persona.experience.map((exp) => {
    const item = emptyExperience();
    item.jobTitle = exp.jobTitle;
    item.company = exp.company;
    item.location = exp.location;
    item.start = exp.start;
    item.end = exp.end ?? "";
    item.isCurrent = Boolean(exp.isCurrent);
    item.responsibilities = [...exp.responsibilities];
    return item;
  });

  cv.education = persona.education.map((edu) => {
    const item = emptyEducation();
    item.degree = edu.degree;
    item.institution = edu.institution;
    item.location = edu.location;
    item.start = edu.start ?? "";
    item.end = edu.end;
    return item;
  });

  cv.skills = [...persona.skills];

  cv.languages = persona.languages.map((lang) => {
    const item = emptyLanguage();
    item.language = lang.language;
    item.level = lang.level;
    return item;
  });

  cv.certificates = persona.certificates.map((name) => {
    const item = emptyCertificate();
    item.name = name;
    return item;
  });

  return cv;
}

/** Build a unique, template-specific German sample CV for the gallery card. */
export function buildDemoCvForTemplate(
  templateId: CvTemplateId,
  options?: { withPhoto?: boolean },
): CvDocument {
  const persona = DEMO_PERSONAS[templateId] ?? DEMO_PERSONAS["classic-serif"];
  const withPhoto = options?.withPhoto ?? Boolean(TEMPLATE_PORTRAITS[templateId]);
  return buildDocumentFromPersona(persona, templateId, withPhoto);
}

/** Default sample CV (kept for backward compatibility with existing callers/tests). */
export function buildDemoCv(options?: {
  withPhoto?: boolean;
  templateId?: CvTemplateId;
}): CvDocument {
  const id = options?.templateId ?? "classic-serif";
  return buildDemoCvForTemplate(id, { withPhoto: options?.withPhoto ?? false });
}
