/**
 * Comprehensive German Ausbildung & Job field catalog for the Deckblatt Studio.
 * Covers 48 real German professions grouped across 10 major sectors, with
 * localized labels (AR / DE / EN / FR), German HR-ready default highlights,
 * recommended Deckblatt templates, and abstract visual cues for AI backdrops.
 */

export type DeckblattSectorId =
  | "health"
  | "hospitality"
  | "it"
  | "engineering"
  | "construction"
  | "business"
  | "logistics"
  | "education"
  | "beauty_service"
  | "custom";

export type DeckblattApplicationMode = "ausbildung" | "arbeit";

export interface DeckblattSector {
  id: DeckblattSectorId;
  labels: {
    de: string;
    en: string;
    fr: string;
    ar: string;
  };
  visualCue: string;
}

export interface DeckblattFieldOption {
  id: string;
  sectorId: DeckblattSectorId;
  germanTitle: string;
  labels: {
    de: string;
    en: string;
    fr: string;
    ar: string;
  };
  recommendedTemplates: readonly [string, string, string];
  defaultHighlights: readonly [string, string, string];
}

export const DECKBLATT_SECTORS: readonly DeckblattSector[] = [
  {
    id: "health",
    labels: {
      de: "Gesundheit & Pflege",
      en: "Healthcare & Nursing",
      fr: "Santé & Soins",
      ar: "الصحة والتمريض",
    },
    visualCue:
      "calm clinical serenity, soft teal and pearl abstract geometric waves, minimalist clean light",
  },
  {
    id: "hospitality",
    labels: {
      de: "Gastronomie & Hotellerie",
      en: "Hospitality & Gastronomy",
      fr: "Hôtellerie & Restauration",
      ar: "الفندقة والمطاعم والطبخ",
    },
    visualCue:
      "warm luxury hospitality atmosphere, subtle champagne gold and deep espresso architectural lines",
  },
  {
    id: "it",
    labels: {
      de: "IT, Informatik & Medien",
      en: "IT, Software & Media",
      fr: "Informatique & Médias",
      ar: "المعلوماتية والتكنولوجيا والإعلام",
    },
    visualCue:
      "sleek minimalist digital architecture, subtle midnight navy and electric blue geometric grid",
  },
  {
    id: "engineering",
    labels: {
      de: "Industrie, Technik & Elektro",
      en: "Engineering, Tech & Electrical",
      fr: "Industrie, Technique & Électricité",
      ar: "الهندسة والصناعة والكهرباء والميكانيك",
    },
    visualCue:
      "precision German industrial engineering aesthetic, subtle steel blue technical blueprint lines",
  },
  {
    id: "construction",
    labels: {
      de: "Bau & Handwerk",
      en: "Construction & Skilled Trades",
      fr: "Bâtiment & Artisanat",
      ar: "البناء والحرف اليدوية",
    },
    visualCue:
      "refined architectural craftsmanship, warm sandstone and slate minimalist geometric structure",
  },
  {
    id: "business",
    labels: {
      de: "Kaufmännisch, Handel & Büro",
      en: "Business, Retail & Office",
      fr: "Commerce, Gestion & Bureau",
      ar: "التجارة والإدارة والمكاتب والبنوك",
    },
    visualCue:
      "executive Frankfurt corporate minimalism, deep navy and silver subtle architectural glass",
  },
  {
    id: "logistics",
    labels: {
      de: "Logistik, Lager & Transport",
      en: "Logistics, Warehouse & Transport",
      fr: "Logistique & Transport",
      ar: "اللوجستيك والمستودعات والنقل",
    },
    visualCue:
      "structured modern supply-chain geometry, crisp cobalt blue and slate parallel accent lines",
  },
  {
    id: "education",
    labels: {
      de: "Soziales, Pädagogik & Bildung",
      en: "Social Care & Education",
      fr: "Social, Éducation & Petite Enfance",
      ar: "التربية والتعليم والعمل الاجتماعي",
    },
    visualCue:
      "warm welcoming organic editorial backdrop, soft sage emerald and ivory gentle curves",
  },
  {
    id: "beauty_service",
    labels: {
      de: "Kosmetik, Optik & Service",
      en: "Beauty, Optics & Services",
      fr: "Beauté, Optique & Services",
      ar: "التجميل والبصريات والخدمات",
    },
    visualCue:
      "refined modern studio elegance, soft warm sand and rose-gold minimalist editorial texture",
  },
  {
    id: "custom",
    labels: {
      de: "Anderes Fachgebiet (Eigene Eingabe)",
      en: "Other Field (Custom)",
      fr: "Autre domaine (Personnalisé)",
      ar: "مجال آخر (إدخال مخصص)",
    },
    visualCue:
      "timeless German editorial minimalist design, subtle deep blue and neutral paper texture",
  },
] as const;

export const DECKBLATT_FIELDS: readonly DeckblattFieldOption[] = [
  // 1. Health & Nursing
  {
    id: "pflegefachmann",
    sectorId: "health",
    germanTitle: "Pflegefachmann / Pflegefachfrau",
    labels: {
      de: "Pflegefachmann / Pflegefachfrau",
      en: "Registered Nurse (Pflegefachkraft)",
      fr: "Infirmier / Infirmière (Pflege)",
      ar: "التمريض العام (Pflegefachmann/-frau)",
    },
    recommendedTemplates: ["tpl-01", "tpl-02", "tpl-19"],
    defaultHighlights: [
      "Empathische Patientenbetreuung",
      "Zuverlässigkeit & Belastbarkeit",
      "Sorgfältige Pflegedokumentation",
    ],
  },
  {
    id: "altenpflegehelfer",
    sectorId: "health",
    germanTitle: "Pflegefachhelfer / Altenpflegehelfer",
    labels: {
      de: "Pflegefachhelfer / Altenpflegehelfer",
      en: "Nursing & Elderly Care Assistant",
      fr: "Aide-soignant / Soins aux aînés",
      ar: "مساعد تمريض ورعاية المسنين",
    },
    recommendedTemplates: ["tpl-01", "tpl-02", "tpl-19"],
    defaultHighlights: [
      "Einfühlsamer Umgang mit Senioren",
      "Teamfähigkeit im Schichtdienst",
      "Hohe Verantwortungsbereitschaft",
    ],
  },
  {
    id: "mfa",
    sectorId: "health",
    germanTitle: "Medizinische Fachangestellte (MFA)",
    labels: {
      de: "Medizinische Fachangestellte (MFA)",
      en: "Medical Assistant (MFA)",
      fr: "Assistant médical (MFA)",
      ar: "مساعد طبي في العيادات (MFA)",
    },
    recommendedTemplates: ["tpl-01", "tpl-02", "tpl-19"],
    defaultHighlights: [
      "Strukturierte Praxisorganisation",
      "Freundlicher Patientenempfang",
      "Präzise medizinische Assistenz",
    ],
  },
  {
    id: "zfa",
    sectorId: "health",
    germanTitle: "Zahnmedizinische Fachangestellte (ZFA)",
    labels: {
      de: "Zahnmedizinische Fachangestellte (ZFA)",
      en: "Dental Assistant (ZFA)",
      fr: "Assistant dentaire (ZFA)",
      ar: "مساعد طبيب أسنان (ZFA)",
    },
    recommendedTemplates: ["tpl-01", "tpl-02", "tpl-19"],
    defaultHighlights: [
      "Hygienebewusstsein & Sorgfalt",
      "Ruhige Patientenbegleitung",
      "Feinmotorische Assistenz",
    ],
  },
  {
    id: "physiotherapie",
    sectorId: "health",
    germanTitle: "Physiotherapeut / Physiotherapeutin",
    labels: {
      de: "Physiotherapeut / Physiotherapeutin",
      en: "Physiotherapist",
      fr: "Kinésithérapeute / Physiothérapeute",
      ar: "العلاج الطبيعي (Physiotherapie)",
    },
    recommendedTemplates: ["tpl-01", "tpl-02", "tpl-19"],
    defaultHighlights: [
      "Individuelle Therapiebegleitung",
      "Anatomisches Fachverständnis",
      "Motivierende Kommunikation",
    ],
  },
  {
    id: "ota",
    sectorId: "health",
    germanTitle: "Operationstechnische Assistenz (OTA)",
    labels: {
      de: "Operationstechnische Assistenz (OTA)",
      en: "Surgical Technologist (OTA)",
      fr: "Assistant de bloc opératoire (OTA)",
      ar: "مساعد تقني في غرف العمليات (OTA)",
    },
    recommendedTemplates: ["tpl-01", "tpl-02", "tpl-19"],
    defaultHighlights: [
      "Höchste Konzentrationsfähigkeit",
      "Strikte Sterilitätsstandards",
      "Ruhe in anspruchsvollen Situationen",
    ],
  },
  {
    id: "pka",
    sectorId: "health",
    germanTitle: "Pharmazeutisch-kaufmännische Angestellte (PKA)",
    labels: {
      de: "Pharmazeutisch-kaufmännische Angestellte (PKA)",
      en: "Pharmacy Commercial Assistant (PKA)",
      fr: "Assistant en pharmacie (PKA)",
      ar: "مساعد صيدلة وإدارة صيدلانية (PKA)",
    },
    recommendedTemplates: ["tpl-01", "tpl-02", "tpl-19"],
    defaultHighlights: [
      "Genauigkeit bei Warenwirtschaft",
      "Serviceorientierte Beratung",
      "Zuverlässige Bestellkoordination",
    ],
  },
  {
    id: "notfallsanitaeter",
    sectorId: "health",
    germanTitle: "Notfallsanitäter / Notfallsanitäterin",
    labels: {
      de: "Notfallsanitäter / Notfallsanitäterin",
      en: "Emergency Paramedic",
      fr: "Secouriste / Ambulancier d'urgence",
      ar: "مسعف طوارئ (Notfallsanitäter)",
    },
    recommendedTemplates: ["tpl-01", "tpl-02", "tpl-19"],
    defaultHighlights: [
      "Schnelle & sichere Entscheidungsfähigkeit",
      "Hohe physische & mentale Stärke",
      "Präzise Teamarbeit im Einsatz",
    ],
  },

  // 2. Hospitality & Gastronomy
  {
    id: "koch",
    sectorId: "hospitality",
    germanTitle: "Koch / Köchin",
    labels: {
      de: "Koch / Köchin",
      en: "Chef / Cook",
      fr: "Cuisinier / Chef cuisinier",
      ar: "الطبخ وفنون الطهي (Koch / Köchin)",
    },
    recommendedTemplates: ["tpl-03", "tpl-04", "tpl-19"],
    defaultHighlights: [
      "Kreativität & Qualitätsbewusstsein",
      "Strenge HACCP-Hygienestandards",
      "Belastbarkeit im Küchenbetrieb",
    ],
  },
  {
    id: "hotelfachmann",
    sectorId: "hospitality",
    germanTitle: "Hotelfachmann / Hotelfachfrau",
    labels: {
      de: "Hotelfachmann / Hotelfachfrau",
      en: "Hotel Management Specialist",
      fr: "Spécialiste en hôtellerie",
      ar: "الفندقة وإدارة الفنادق (Hotelfachmann/-frau)",
    },
    recommendedTemplates: ["tpl-03", "tpl-04", "tpl-19"],
    defaultHighlights: [
      "Herzliche Gastorientierung",
      "Mehrsprachige Kommunikation",
      "Gepflegtes & professionelles Auftreten",
    ],
  },
  {
    id: "restaurantfachmann",
    sectorId: "hospitality",
    germanTitle: "Fachkraft für Gastronomie / Restaurantfachmann",
    labels: {
      de: "Restaurantfachmann / Gastronomie",
      en: "Restaurant & Service Specialist",
      fr: "Spécialiste en restauration & service",
      ar: "خدمة المطاعم والضيافة (Restaurantfachmann)",
    },
    recommendedTemplates: ["tpl-03", "tpl-04", "tpl-19"],
    defaultHighlights: [
      "Aufmerksamer Gästeservice",
      "Organisationsgeschick im Service",
      "Freundlichkeit auch zu Stoßzeiten",
    ],
  },
  {
    id: "systemgastronomie",
    sectorId: "hospitality",
    germanTitle: "Fachmann für Systemgastronomie",
    labels: {
      de: "Fachmann für Systemgastronomie",
      en: "System Catering Specialist",
      fr: "Restauration commerciale structurée",
      ar: "إدارة سلاسل المطاعم (Systemgastronomie)",
    },
    recommendedTemplates: ["tpl-03", "tpl-04", "tpl-19"],
    defaultHighlights: [
      "Qualitäts- & Prozesssicherheit",
      "Kundenfreundlicher Schnellservice",
      "Kaufmännisches Verständnis",
    ],
  },
  {
    id: "baecker",
    sectorId: "hospitality",
    germanTitle: "Bäcker / Bäckerin",
    labels: {
      de: "Bäcker / Bäckerin",
      en: "Baker",
      fr: "Boulanger / Boulangère",
      ar: "المخبوزات والخبازة (Bäcker/-in)",
    },
    recommendedTemplates: ["tpl-03", "tpl-04", "tpl-19"],
    defaultHighlights: [
      "Handwerkliche Sorgfalt & Präzision",
      "Frühaufsteher & Zuverlässigkeit",
      "Leidenschaft für frische Backwaren",
    ],
  },
  {
    id: "konditor",
    sectorId: "hospitality",
    germanTitle: "Konditor / Konditorin",
    labels: {
      de: "Konditor / Konditorin",
      en: "Pastry Chef / Confectioner",
      fr: "Pâtissier / Pâtissière",
      ar: "صناعة الحلويات (Konditor/-in)",
    },
    recommendedTemplates: ["tpl-03", "tpl-04", "tpl-19"],
    defaultHighlights: [
      "Feinmotorisches Gestaltungsgeschick",
      "Sinn für Ästhetik & Geschmack",
      "Präzise Rezepturumsetzung",
    ],
  },
  {
    id: "hotelkaufmann",
    sectorId: "hospitality",
    germanTitle: "Hotelkaufmann / Hotelkauffrau",
    labels: {
      de: "Hotelkaufmann / Hotelkauffrau",
      en: "Hotel Business Administrator",
      fr: "Gestionnaire commercial hôtelier",
      ar: "الإدارة التجارية للفنادق (Hotelkaufmann)",
    },
    recommendedTemplates: ["tpl-03", "tpl-04", "tpl-19"],
    defaultHighlights: [
      "Kaufmännische Hotelorganisation",
      "Professionelle Gästekommunikation",
      "Sicherer Umgang mit Buchungssystemen",
    ],
  },

  // 3. IT & Digital
  {
    id: "fachinformatiker_ae",
    sectorId: "it",
    germanTitle: "Fachinformatiker für Anwendungsentwicklung",
    labels: {
      de: "Fachinformatiker Anwendungsentwicklung",
      en: "Software Developer (Fachinformatiker AE)",
      fr: "Développeur d'applications (IT)",
      ar: "تطوير البرمجيات والتطبيقات (Fachinformatiker AE)",
    },
    recommendedTemplates: ["tpl-05", "tpl-06", "tpl-20"],
    defaultHighlights: [
      "Analytisches & logisches Denken",
      "Saubere Softwareentwicklung",
      "Schnelle Einarbeitung in neue Tools",
    ],
  },
  {
    id: "fachinformatiker_si",
    sectorId: "it",
    germanTitle: "Fachinformatiker für Systemintegration",
    labels: {
      de: "Fachinformatiker Systemintegration",
      en: "IT Systems Integration Specialist",
      fr: "Intégrateur de systèmes IT",
      ar: "الشبكات والأنظمة المعلوماتية (Systemintegration)",
    },
    recommendedTemplates: ["tpl-05", "tpl-06", "tpl-20"],
    defaultHighlights: [
      "Netzwerk- & Systemverständnis",
      "Lösungsorientierter IT-Support",
      "Sicherheitsbewusstes Arbeiten",
    ],
  },
  {
    id: "it_systemelektroniker",
    sectorId: "it",
    germanTitle: "IT-Systemelektroniker / IT-Systemelektronikerin",
    labels: {
      de: "IT-Systemelektroniker/-in",
      en: "IT Systems Electronics Technician",
      fr: "Électronicien systèmes informatiques",
      ar: "إلكترونيات الأنظمة المعلوماتية",
    },
    recommendedTemplates: ["tpl-05", "tpl-06", "tpl-20"],
    defaultHighlights: [
      "Hardware- & Netzwerkmontage",
      "Systematische Fehleranalyse",
      "Technisches Verständnis",
    ],
  },
  {
    id: "it_systemmanagement",
    sectorId: "it",
    germanTitle: "Kaufmann für IT-System-Management",
    labels: {
      de: "Kaufmann für IT-System-Management",
      en: "IT Systems Management Specialist",
      fr: "Gestionnaire de systèmes IT",
      ar: "إدارة الأنظمة والمشاريع التقنية",
    },
    recommendedTemplates: ["tpl-05", "tpl-06", "tpl-20"],
    defaultHighlights: [
      "Verbindung von IT & Betriebswirtschaft",
      "Kundenorientierte Projektplanung",
      "Strukturierte Arbeitsweise",
    ],
  },
  {
    id: "mediengestalter",
    sectorId: "it",
    germanTitle: "Mediengestalter Digital und Print",
    labels: {
      de: "Mediengestalter Digital & Print",
      en: "Digital & Print Media Designer",
      fr: "Designer multimédia & print",
      ar: "تصميم الجرافيك والوسائط الرقمية",
    },
    recommendedTemplates: ["tpl-05", "tpl-06", "tpl-20"],
    defaultHighlights: [
      "Kreatives Gestaltungsgespür",
      "Sicherer Umgang mit Design-Tools",
      "Sorgfalt bei Typografie & Layout",
    ],
  },

  // 4. Engineering, Industry & Electrical
  {
    id: "elektroniker_energie",
    sectorId: "engineering",
    germanTitle: "Elektroniker für Energie- und Gebäudetechnik",
    labels: {
      de: "Elektroniker Energie- & Gebäudetechnik",
      en: "Electrical Technician (Energy & Buildings)",
      fr: "Électricien bâtiment & énergie",
      ar: "الكهرباء وتقنيات الطاقة والمباني (Elektroniker)",
    },
    recommendedTemplates: ["tpl-07", "tpl-08", "tpl-20"],
    defaultHighlights: [
      "Technisches & elektrotechnisches Geschick",
      "Höchstes Sicherheitsbewusstsein",
      "Sorgfältige Fehlerdiagnose",
    ],
  },
  {
    id: "elektroniker_betrieb",
    sectorId: "engineering",
    germanTitle: "Elektroniker für Betriebstechnik",
    labels: {
      de: "Elektroniker für Betriebstechnik",
      en: "Industrial Electrical Technician",
      fr: "Électricien industriel",
      ar: "الكهرباء الصناعية وتشغيل المصانع",
    },
    recommendedTemplates: ["tpl-07", "tpl-08", "tpl-20"],
    defaultHighlights: [
      "Wartung moderner Industrieanlagen",
      "Präzises Lesen von Schaltplänen",
      "Zuverlässige Schichtbereitschaft",
    ],
  },
  {
    id: "mechatroniker",
    sectorId: "engineering",
    germanTitle: "Mechatroniker / Mechatronikerin",
    labels: {
      de: "Mechatroniker / Mechatronikerin",
      en: "Mechatronics Technician",
      fr: "Technicien en mécatronique",
      ar: "الميكاترونيك والأتمتة (Mechatroniker)",
    },
    recommendedTemplates: ["tpl-07", "tpl-08", "tpl-20"],
    defaultHighlights: [
      "Mechanik, Elektronik & Steuerungstechnik",
      "Analytische Störungsbehebung",
      "Präzise Montage & Wartung",
    ],
  },
  {
    id: "industriemechaniker",
    sectorId: "engineering",
    germanTitle: "Industriemechaniker / Industriemechanikerin",
    labels: {
      de: "Industriemechaniker/-in",
      en: "Industrial Mechanic",
      fr: "Mécanicien industriel",
      ar: "الميكانيك الصناعي (Industriemechaniker)",
    },
    recommendedTemplates: ["tpl-07", "tpl-08", "tpl-20"],
    defaultHighlights: [
      "Handwerkliche & technische Präzision",
      "Instandhaltung von Produktionsanlagen",
      "Qualitäts- & Sicherheitsbewusstsein",
    ],
  },
  {
    id: "zerspanungsmechaniker",
    sectorId: "engineering",
    germanTitle: "Zerspanungsmechaniker / CNC-Fachkraft",
    labels: {
      de: "Zerspanungsmechaniker (CNC)",
      en: "CNC Cutting Machine Operator",
      fr: "Technicien d'usinage CNC",
      ar: "تشغيل آلات CNC والخراطة الدقيقة",
    },
    recommendedTemplates: ["tpl-07", "tpl-08", "tpl-20"],
    defaultHighlights: [
      "Millimetergenaue CNC-Fertigung",
      "Sicherer Umgang mit Messmitteln",
      "Hohes Qualitätsbewusstsein",
    ],
  },
  {
    id: "anlagenmechaniker_shk",
    sectorId: "engineering",
    germanTitle: "Anlagenmechaniker für Sanitär-, Heizungs- und Klimatechnik (SHK)",
    labels: {
      de: "Anlagenmechaniker SHK (Sanitär/Heizung/Klima)",
      en: "HVAC & Plumbing Technician (SHK)",
      fr: "Technicien sanitaire, chauffage & climatisation",
      ar: "السباكة والتدفئة والتكييف (Anlagenmechaniker SHK)",
    },
    recommendedTemplates: ["tpl-07", "tpl-08", "tpl-20"],
    defaultHighlights: [
      "Handwerkliches Geschick & Technik",
      "Moderne Energie- & Heizungssysteme",
      "Kundenfreundliches Auftreten vor Ort",
    ],
  },
  {
    id: "kfz_mechatroniker",
    sectorId: "engineering",
    germanTitle: "Kfz-Mechatroniker / Kfz-Mechatronikerin",
    labels: {
      de: "Kfz-Mechatroniker/-in",
      en: "Automotive Mechatronics Technician",
      fr: "Mécatronicien automobile",
      ar: "ميكانيك وكهرباء السيارات (Kfz-Mechatroniker)",
    },
    recommendedTemplates: ["tpl-07", "tpl-08", "tpl-20"],
    defaultHighlights: [
      "Fahrzeugdiagnose & Wartung",
      "Leidenschaft für moderne Fahrzeugtechnik",
      "Sorgfältige & sichere Werkstattausführung",
    ],
  },

  // 5. Construction & Trades
  {
    id: "maurer",
    sectorId: "construction",
    germanTitle: "Maurer / Maurerin",
    labels: {
      de: "Maurer / Maurerin",
      en: "Mason / Bricklayer",
      fr: "Maçon / Maçonne",
      ar: "البناء والأشغال الكبرى (Maurer)",
    },
    recommendedTemplates: ["tpl-09", "tpl-10", "tpl-19"],
    defaultHighlights: [
      "Körperliche Belastbarkeit & Ausdauer",
      "Sorgfältige Ausführung nach Bauplan",
      "Zuverlässige Teamarbeit auf der Baustelle",
    ],
  },
  {
    id: "tischler",
    sectorId: "construction",
    germanTitle: "Tischler / Schreiner",
    labels: {
      de: "Tischler / Schreiner",
      en: "Carpenter / Cabinetmaker",
      fr: "Menuisier / Ébéniste",
      ar: "النجارة وصناعة الأثاث (Tischler / Schreiner)",
    },
    recommendedTemplates: ["tpl-09", "tpl-10", "tpl-19"],
    defaultHighlights: [
      "Präzise Holzbearbeitung",
      "Räumliches Vorstellungsvermögen",
      "Liebe zum handwerklichen Detail",
    ],
  },
  {
    id: "maler_lackierer",
    sectorId: "construction",
    germanTitle: "Maler und Lackierer",
    labels: {
      de: "Maler und Lackierer",
      en: "Painter & Varnisher",
      fr: "Peintre en bâtiment",
      ar: "الصباغة والديكور (Maler und Lackierer)",
    },
    recommendedTemplates: ["tpl-09", "tpl-10", "tpl-19"],
    defaultHighlights: [
      "Saubere & präzise Oberflächenarbeit",
      "Gespür für Farben & Gestaltung",
      "Zuverlässigkeit beim Kunden",
    ],
  },
  {
    id: "dachdecker",
    sectorId: "construction",
    germanTitle: "Dachdecker / Dachdeckerin",
    labels: {
      de: "Dachdecker / Dachdeckerin",
      en: "Roofer",
      fr: "Couvreur",
      ar: "تغطية الأسطح والعزل (Dachdecker)",
    },
    recommendedTemplates: ["tpl-09", "tpl-10", "tpl-19"],
    defaultHighlights: [
      "Schwindelfreiheit & Sicherheitsfokus",
      "Wetterfeste & präzise Handwerksarbeit",
      "Starke Teamorientierung",
    ],
  },
  {
    id: "metallbauer",
    sectorId: "construction",
    germanTitle: "Metallbauer / Konstruktionstechnik",
    labels: {
      de: "Metallbauer / Metallbau",
      en: "Metalworker / Steel Construction",
      fr: "Métallier / Construction métallique",
      ar: "الحدادة والبناء المعدني (Metallbauer)",
    },
    recommendedTemplates: ["tpl-09", "tpl-10", "tpl-19"],
    defaultHighlights: [
      "Schweiß- & Metallverarbeitungstechnik",
      "Genaues Arbeiten nach Zeichnung",
      "Hohe Qualitäts- & Arbeitssicherheit",
    ],
  },
  {
    id: "strassenbauer",
    sectorId: "construction",
    germanTitle: "Straßenbauer / Tiefbaufacharbeiter",
    labels: {
      de: "Straßenbauer / Tiefbau",
      en: "Road & Civil Construction Worker",
      fr: "Constructeur de routes / Génie civil",
      ar: "بناء الطرق والأشغال العمومية (Straßenbauer)",
    },
    recommendedTemplates: ["tpl-09", "tpl-10", "tpl-19"],
    defaultHighlights: [
      "Verlässlichkeit im Außeneinsatz",
      "Technisches Verständnis für Baumaschinen",
      "Präzise Teamarbeit",
    ],
  },

  // 6. Business, Retail & Office
  {
    id: "bueromanagement",
    sectorId: "business",
    germanTitle: "Kaufmann für Büromanagement",
    labels: {
      de: "Kaufmann für Büromanagement",
      en: "Office Management Specialist",
      fr: "Gestionnaire administratif de bureau",
      ar: "إدارة المكاتب والسكرتارية (Büromanagement)",
    },
    recommendedTemplates: ["tpl-11", "tpl-12", "tpl-19"],
    defaultHighlights: [
      "Strukturierte Büroorganisation",
      "Sicherer Umgang mit MS Office",
      "Professionelle Kundenkorrespondenz",
    ],
  },
  {
    id: "industriekaufmann",
    sectorId: "business",
    germanTitle: "Industriekaufmann / Industriekauffrau",
    labels: {
      de: "Industriekaufmann/-frau",
      en: "Industrial Business Manager",
      fr: "Gestionnaire commercial industriel",
      ar: "التسيير التجاري الصناعي (Industriekaufmann)",
    },
    recommendedTemplates: ["tpl-11", "tpl-12", "tpl-19"],
    defaultHighlights: [
      "Kaufmännisches & analytisches Denken",
      "Einkauf, Vertrieb & Controlling",
      "Kommunikationsstärke im Team",
    ],
  },
  {
    id: "einzelhandel",
    sectorId: "business",
    germanTitle: "Kaufmann im Einzelhandel",
    labels: {
      de: "Kaufmann im Einzelhandel",
      en: "Retail Sales Specialist",
      fr: "Commerçant de détail",
      ar: "تجارة التجزئة والمبيعات (Einzelhandel)",
    },
    recommendedTemplates: ["tpl-11", "tpl-12", "tpl-19"],
    defaultHighlights: [
      "Freundliche & kompetente Kundenberatung",
      "Sorgfältige Warenpräsentation",
      "Zuverlässigkeit an Kasse & Lager",
    ],
  },
  {
    id: "verkaeufer",
    sectorId: "business",
    germanTitle: "Verkäufer / Verkäuferin",
    labels: {
      de: "Verkäufer / Verkäuferin",
      en: "Sales Associate",
      fr: "Vendeur / Vendeuse",
      ar: "بائع ومستشار مبيعات (Verkäufer/-in)",
    },
    recommendedTemplates: ["tpl-11", "tpl-12", "tpl-19"],
    defaultHighlights: [
      "Serviceorientiertes Auftreten",
      "Teamgeist & Flexibilität",
      "Offene & höfliche Kommunikation",
    ],
  },
  {
    id: "gross_aussenhandel",
    sectorId: "business",
    germanTitle: "Kaufmann für Groß- und Außenhandelsmanagement",
    labels: {
      de: "Groß- und Außenhandelsmanagement",
      en: "Wholesale & Foreign Trade Manager",
      fr: "Commerce de gros et international",
      ar: "التجارة الدولية وتجارة الجملة",
    },
    recommendedTemplates: ["tpl-11", "tpl-12", "tpl-19"],
    defaultHighlights: [
      "Internationale Kommunikation & Sprachen",
      "Verhandlungs- & Organisationsgeschick",
      "Wirtschaftliches Verständnis",
    ],
  },
  {
    id: "bankkaufmann",
    sectorId: "business",
    germanTitle: "Bankkaufmann / Bankkauffrau",
    labels: {
      de: "Bankkaufmann / Bankkauffrau",
      en: "Banking Specialist",
      fr: "Conseiller bancaire",
      ar: "البنوك والمالية (Bankkaufmann)",
    },
    recommendedTemplates: ["tpl-11", "tpl-12", "tpl-19"],
    defaultHighlights: [
      "Seriöse & vertrauensvolle Beratung",
      "Zahlenaffinität & Diskretion",
      "Gepflegtes professionelles Auftreten",
    ],
  },
  {
    id: "steuerfachangestellte",
    sectorId: "business",
    germanTitle: "Steuerfachangestellter / Steuerfachangestellte",
    labels: {
      de: "Steuerfachangestellte/-r",
      en: "Tax Clerk / Accounting Specialist",
      fr: "Assistant fiscal et comptable",
      ar: "المحاسبة والضرائب (Steuerfachangestellte)",
    },
    recommendedTemplates: ["tpl-11", "tpl-12", "tpl-19"],
    defaultHighlights: [
      "Hohe Genauigkeit & Sorgfalt",
      "Strukturierte Buchführung",
      "Zuverlässigkeit bei Fristen",
    ],
  },

  // 7. Logistics & Transport
  {
    id: "lagerlogistik",
    sectorId: "logistics",
    germanTitle: "Fachkraft für Lagerlogistik",
    labels: {
      de: "Fachkraft für Lagerlogistik",
      en: "Warehouse Logistics Specialist",
      fr: "Spécialiste logistique & entrepôt",
      ar: "اللوجستيك وإدارة المستودعات (Lagerlogistik)",
    },
    recommendedTemplates: ["tpl-13", "tpl-14", "tpl-20"],
    defaultHighlights: [
      "Effiziente Waren- & Lagerorganisation",
      "Sicherheitsbewusstes Arbeiten",
      "Zuverlässigkeit & Pünktlichkeit",
    ],
  },
  {
    id: "fachlagerist",
    sectorId: "logistics",
    germanTitle: "Fachlagerist / Fachlageristin",
    labels: {
      de: "Fachlagerist / Fachlageristin",
      en: "Warehouse Clerk",
      fr: "Magasinier / Préparateur de commandes",
      ar: "أمين مستودع وتخزين (Fachlagerist)",
    },
    recommendedTemplates: ["tpl-13", "tpl-14", "tpl-20"],
    defaultHighlights: [
      "Sorgfältige Wareneingangskontrolle",
      "Ordnung & Struktur im Lager",
      "Hohe Einsatzbereitschaft",
    ],
  },
  {
    id: "berufskraftfahrer",
    sectorId: "logistics",
    germanTitle: "Berufskraftfahrer / Berufskraftfahrerin",
    labels: {
      de: "Berufskraftfahrer/-in",
      en: "Professional Driver",
      fr: "Chauffeur professionnel",
      ar: "سائق مهني ونقل البضائع (Berufskraftfahrer)",
    },
    recommendedTemplates: ["tpl-13", "tpl-14", "tpl-20"],
    defaultHighlights: [
      "Verantwortungsbewusste Fahrweise",
      "Termintreue & Zuverlässigkeit",
      "Technisches Fahrzeugverständnis",
    ],
  },
  {
    id: "spedition",
    sectorId: "logistics",
    germanTitle: "Kaufmann für Spedition und Logistikdienstleistung",
    labels: {
      de: "Spedition & Logistikdienstleistung",
      en: "Freight Forwarding & Logistics Manager",
      fr: "Transport international & transit",
      ar: "الشحن الدولي والتخليص اللوجستي (Spedition)",
    },
    recommendedTemplates: ["tpl-13", "tpl-14", "tpl-20"],
    defaultHighlights: [
      "Internationale Transportkoordination",
      "Kommunikationsstärke & Organisation",
      "Lösungsorientiertes Planen",
    ],
  },

  // 8. Social & Education
  {
    id: "erzieher",
    sectorId: "education",
    germanTitle: "Erzieher / Erzieherin",
    labels: {
      de: "Erzieher / Erzieherin",
      en: "Early Childhood Educator",
      fr: "Éducateur / Éducatrice",
      ar: "التربية ورياض الأطفال (Erzieher/-in)",
    },
    recommendedTemplates: ["tpl-15", "tpl-16", "tpl-19"],
    defaultHighlights: [
      "Liebevolle & geduldige Begleitung",
      "Kreativität in der Pädagogik",
      "Verantwortungsbewusste Teamarbeit",
    ],
  },
  {
    id: "sozialassistent",
    sectorId: "education",
    germanTitle: "Sozialassistent / Kinderpfleger",
    labels: {
      de: "Sozialassistent / Kinderpfleger",
      en: "Social & Childcare Assistant",
      fr: "Assistant social / Petite enfance",
      ar: "مساعد اجتماعي ورعاية الأطفال",
    },
    recommendedTemplates: ["tpl-15", "tpl-16", "tpl-19"],
    defaultHighlights: [
      "Empathie & soziale Kompetenz",
      "Verlässliche Unterstützung im Alltag",
      "Freude an der Arbeit mit Menschen",
    ],
  },
  {
    id: "heilerziehungspfleger",
    sectorId: "education",
    germanTitle: "Heilerziehungspfleger / Heilerziehungspflegerin",
    labels: {
      de: "Heilerziehungspfleger/-in",
      en: "Special Needs Care Educator",
      fr: "Éducateur spécialisé",
      ar: "التربية الخاصة والرعاية التأهيلية",
    },
    recommendedTemplates: ["tpl-15", "tpl-16", "tpl-19"],
    defaultHighlights: [
      "Wertschätzende Alltagsbegleitung",
      "Geduld & pädagogisches Feingefühl",
      "Hohe Zuverlässigkeit",
    ],
  },

  // 9. Beauty, Optics & Services
  {
    id: "friseur",
    sectorId: "beauty_service",
    germanTitle: "Friseur / Friseurin",
    labels: {
      de: "Friseur / Friseurin",
      en: "Hairdresser / Stylist",
      fr: "Coiffeur / Coiffeuse",
      ar: "الحلاقة وتصفيف الشعر (Friseur/-in)",
    },
    recommendedTemplates: ["tpl-17", "tpl-18", "tpl-20"],
    defaultHighlights: [
      "Stilgefühl & kreative Beratung",
      "Freundliche Kundenbetreuung",
      "Sorgfältige Handwerkstechnik",
    ],
  },
  {
    id: "kosmetiker",
    sectorId: "beauty_service",
    germanTitle: "Kosmetiker / Kosmetikerin",
    labels: {
      de: "Kosmetiker / Kosmetikerin",
      en: "Esthetician / Beautician",
      fr: "Esthéticienne / Cosméticienne",
      ar: "التجميل والعناية بالبشرة (Kosmetik)",
    },
    recommendedTemplates: ["tpl-17", "tpl-18", "tpl-20"],
    defaultHighlights: [
      "Gepflegtes & herzliches Auftreten",
      "Hygienebewusste Behandlungen",
      "Individuelle Kundenberatung",
    ],
  },
  {
    id: "augenoptiker",
    sectorId: "beauty_service",
    germanTitle: "Augenoptiker / Augenoptikerin",
    labels: {
      de: "Augenoptiker / Augenoptikerin",
      en: "Optician",
      fr: "Opticien / Opticienne",
      ar: "البصريات وصناعة النظارات (Augenoptiker)",
    },
    recommendedTemplates: ["tpl-17", "tpl-18", "tpl-20"],
    defaultHighlights: [
      "Feinmechanische Präzision",
      "Kompetente & freundliche Beratung",
      "Qualitäts- & Stilbewusstsein",
    ],
  },
  {
    id: "gebaeudereiniger",
    sectorId: "beauty_service",
    germanTitle: "Gebäudereiniger / Facility-Fachkraft",
    labels: {
      de: "Gebäudereiniger / Facility-Service",
      en: "Building Maintenance & Cleaning Specialist",
      fr: "Technicien propreté & services",
      ar: "صيانة ونظافة المباني (Gebäudereiniger)",
    },
    recommendedTemplates: ["tpl-17", "tpl-18", "tpl-20"],
    defaultHighlights: [
      "Gründlichkeit & Hygienestandards",
      "Selbstständige & verlässliche Arbeit",
      "Pünktlichkeit & Flexibilität",
    ],
  },

  // 10. Custom Field
  {
    id: "custom",
    sectorId: "custom",
    germanTitle: "",
    labels: {
      de: "Eigenen Beruf eingeben...",
      en: "Enter custom profession...",
      fr: "Saisir un métier personnalisé...",
      ar: "كتابة تخصص أو مهنة أخرى...",
    },
    recommendedTemplates: ["tpl-19", "tpl-20", "tpl-12"],
    defaultHighlights: [
      "Hohe Lernbereitschaft & Motivation",
      "Zuverlässigkeit & Teamfähigkeit",
      "Strukturierte & sorgfältige Arbeitsweise",
    ],
  },
] as const;

export function getDeckblattField(fieldId: string): DeckblattFieldOption {
  return (
    DECKBLATT_FIELDS.find((f) => f.id === fieldId) ?? DECKBLATT_FIELDS[0]
  );
}

export function getDeckblattSector(sectorId: DeckblattSectorId): DeckblattSector {
  return (
    DECKBLATT_SECTORS.find((s) => s.id === sectorId) ?? DECKBLATT_SECTORS[0]
  );
}

export function buildDefaultHeadline(
  profession: string,
  mode: DeckblattApplicationMode,
): string {
  const clean = profession.trim();
  if (!clean) {
    return mode === "ausbildung"
      ? "Bewerbung um einen Ausbildungsplatz"
      : "Bewerbung";
  }
  return mode === "ausbildung"
    ? `Bewerbung um einen Ausbildungsplatz als ${clean}`
    : `Bewerbung als ${clean}`;
}

export function defaultAnlagenList(mode: DeckblattApplicationMode): string[] {
  return mode === "ausbildung"
    ? [
        "Anschreiben",
        "Tabellarischer Lebenslauf",
        "Zeugnisse & Sprachzertifikat",
      ]
    : [
        "Anschreiben",
        "Lebenslauf",
        "Arbeitszeugnisse & Qualifikationen",
      ];
}
