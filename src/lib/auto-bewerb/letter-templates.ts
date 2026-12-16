/**
 * AUTO BEWERB — Step 5: 20 modern, recruiter-grade German cover-letter templates.
 *
 * Designed for high employer acceptance across ALL German Ausbildung and career
 * fields (16 Ausbildung + 4 Berufserfahrung):
 * - Modern DIN-5008 German (natural, active, respectful — zero outdated clichés
 *   such as "bewerbe mich hiermit", "Schon als Kind…", or "Ich bin X Jahre alt").
 * - Built-in company-reference slots (`{{company_reference}}` / `{{company_reputation}}`)
 *   so every letter connects the candidate's genuine motivation to what THAT
 *   specific employer offers in its job advertisement.
 * - Compact 7-paragraph structure (~170–210 words) that always renders cleanly
 *   on ONE A4 page in the DIN-5008 PDF folio renderer.
 * - `raw` matches the canonical source file in
 *   `src/data/auto-bewerb/cover-letter-templates.raw.txt` 1:1; `text` replaces
 *   only the bracketed placeholders with structured `{{variables}}`.
 */

export type LetterContext = "ausbildung" | "erfahrung";
export type SalutationStyle = "neutral" | "named";

export interface CoverLetterTemplate {
  /** Stable id (number + profession/field slug). */
  id: string;
  /** Template index (1..20, unique, maps 1:1 to canonical source file). */
  page: number;
  title: string;
  /** Primary profession the template is written for. */
  profession: string;
  /** Occupational field keywords (used by the deterministic matcher). */
  field: string;
  /** ausbildung (1–16): Ausbildung/Berufseinstieg · erfahrung (17–20): Berufserfahrung. */
  context: LetterContext;
  salutationStyle: SalutationStyle;
  introStyle: string;
  motivationStyle: string;
  strengthStyle: string;
  closingStyle: string;
  /** The template includes a verified internship paragraph ([Name des Betriebs]). */
  hasInternship: boolean;
  /** Closing paragraph mentions the attached documents. */
  hasDocumentsLine: boolean;
  /** Closing paragraph offers a personal interview / availability. */
  hasAvailabilityLine: boolean;
  /** VERBATIM canonical template text (incl. [placeholders]). */
  raw: string;
  /** Application-ready template with bracketed placeholders → {{variables}}. */
  text: string;
}

const PLACEHOLDER_MAP: ReadonlyArray<readonly [string, string]> = [
  ["[Nachname]", "{{contact_person}}"],
  ["[Name der Schule]", "{{school_name}}"],
  ["[Ort]", "{{city}}"],
  ["[Jahr]", "{{graduation_year}}"],
  ["[Schulabschluss]", "{{school_degree}}"],
  ["[Name des Betriebs]", "{{internship_company}}"],
  ["[frühere Tätigkeit]", "{{previous_occupation}}"],
  ["[Berufserfahrung bzw. Qualifikation]", "{{relevant_experience}}"],
  ["[Qualität oder Leistungsspektrum]", "{{company_reputation}}"],
  ["[konkrete Leistung oder Projekt]", "{{company_reference}}"],
  ["[frühestmöglichen Termin]", "{{earliest_start_date}}"],
];

function toTemplateText(raw: string): string {
  let out = raw;
  for (const [ph, variable] of PLACEHOLDER_MAP) {
    out = out.split(ph).join(variable);
  }
  return out;
}

type RawTemplateSeed = Omit<CoverLetterTemplate, "text">;

const SEEDS: RawTemplateSeed[] = [
  // =========================================================================
  // 1–16: AUSBILDUNG (alle Kernbranchen + Universal-Vorlage)
  // =========================================================================
  {
    id: "tpl-01-pflegefachmann",
    page: 1,
    title: "Bewerbung um einen Ausbildungsplatz als Pflegefachmann / Pflegefachfrau – Pflege und Gesundheit",
    profession: "Pflegefachmann",
    field: "Pflege Gesundheit Medizin Krankenhaus Altenpflege Klinik Therapie",
    context: "ausbildung",
    salutationStyle: "neutral",
    introStyle: "empathie_verantwortung",
    motivationStyle: "menschen_begleiten",
    strengthStyle: "ruhe_zuverlaessigkeit",
    closingStyle: "gespraech_verfuegbar",
    hasInternship: false,
    hasDocumentsLine: false,
    hasAvailabilityLine: true,
    raw: `Sehr geehrte Damen und Herren,

Menschen im Alltag professionell zu begleiten und dabei fachliche Sorgfalt mit echter Empathie zu verbinden, motiviert mich für die Ausbildung als Pflegefachmann. Ihre Ausschreibung und insbesondere Ihr Schwerpunkt auf [konkrete Leistung oder Projekt] haben mein Interesse sofort geweckt.

Meinen Abschluss ([Schulabschluss]) habe ich im Jahr [Jahr] an der [Name der Schule] in [Ort] erworben. Seitdem verfolge ich das Ziel, eine praxisnahe Ausbildung im Gesundheitswesen zu beginnen und Schritt für Schritt Verantwortung im Team zu übernehmen.

An Ihrer Einrichtung überzeugt mich vor allem [Qualität oder Leistungsspektrum]. Genau in einem solchen strukturierten und wertschätzenden Umfeld möchte ich pflegerische Grundlagen, sichere Dokumentation und einen respektvollen Umgang mit Patientinnen und Patienten von Grund auf erlernen.

Im Alltag zeichnen mich Ruhe, Belastbarkeit und ein aufmerksamer Blick für mein Gegenüber aus. Ich arbeite gewissenhaft nach Vorgaben, stelle bei Unklarheiten gezielt Rückfragen und unterstütze mein Team zuverlässig – auch wenn es einmal hektisch wird.

Gerne überzeuge ich Sie in einem persönlichen Gespräch von meiner Motivation. Ein Ausbildungsbeginn ist mir ab [frühestmöglichen Termin] möglich.

Mit freundlichen Grüßen`,
  },
  {
    id: "tpl-02-medizinische-fachangestellte",
    page: 2,
    title: "Bewerbung um einen Ausbildungsplatz als Medizinische Fachangestellte – Medizin und Praxisorganisation",
    profession: "Medizinische Fachangestellte",
    field: "Medizin Arztpraxis Gesundheit Pflege Pharmazie Zahnmedizin Klinik",
    context: "ausbildung",
    salutationStyle: "named",
    introStyle: "praxis_organisation",
    motivationStyle: "patienten_und_struktur",
    strengthStyle: "freundlich_diskret",
    closingStyle: "gespraech_unterlagen",
    hasInternship: true,
    hasDocumentsLine: true,
    hasAvailabilityLine: true,
    raw: `Sehr geehrte Frau [Nachname],

eine Ausbildung, die medizinische Assistenz mit strukturierter Organisation und direktem Patientenkontakt verbindet, entspricht genau meinen Stärken. Besonders angesprochen hat mich in Ihrer Ausschreibung Ihr Fokus auf [konkrete Leistung oder Projekt].

Im Jahr [Jahr] habe ich meinen [Schulabschluss] an der [Name der Schule] in [Ort] erfolgreich abgeschlossen. Während meines Praktikums bei [Name des Betriebs] habe ich erlebt, wie wichtig ein freundliches Auftreten, klare Abläufe und gegenseitige Unterstützung im täglichen Miteinander sind.

Diese Mischung aus medizinischem Fachwissen und verlässlicher Praxisorganisation möchte ich in Ihrem Team gezielt ausbauen. Ihre Ausrichtung auf [Qualität oder Leistungsspektrum] bietet mir dafür ideale Lernbedingungen.

Ich arbeite sorgfältig, halte Vertraulichkeit selbstverständlich ein und bewahre auch bei hohem Patientenaufkommen einen ruhigen, höflichen Ton. Neue Aufgaben und Abläufe eigne ich mir zügig und strukturiert an.

Meine vollständigen Bewerbungsunterlagen liegen dieser Nachricht bei. Über eine Einladung zu einem persönlichen Gespräch freue ich mich sehr; ein Einstieg ist ab [frühestmöglichen Termin] möglich.

Mit freundlichen Grüßen`,
  },
  {
    id: "tpl-03-fachinformatiker-anwendungsentwicklung",
    page: 3,
    title: "Bewerbung um einen Ausbildungsplatz als Fachinformatiker für Anwendungsentwicklung – IT und Software",
    profession: "Fachinformatiker für Anwendungsentwicklung",
    field: "Informationstechnik Softwareentwicklung IT Informatik Programmierung Cloud Digitalisierung",
    context: "ausbildung",
    salutationStyle: "neutral",
    introStyle: "technik_loesung",
    motivationStyle: "logik_und_praxis",
    strengthStyle: "analytisch_strukturiert",
    closingStyle: "gespraech_verfuegbar",
    hasInternship: false,
    hasDocumentsLine: false,
    hasAvailabilityLine: true,
    raw: `Sehr geehrte Damen und Herren,

komplexe Aufgaben Schritt für Schritt in saubere, funktionierende Lösungen zu übersetzen, fasziniert mich an der Softwareentwicklung. Ihre Stellenausschreibung als Fachinformatiker für Anwendungsentwicklung – insbesondere im Bereich [konkrete Leistung oder Projekt] – passt ideal zu meinem beruflichen Ziel.

Meine schulische Grundlage bildet der [Schulabschluss], den ich im Jahr [Jahr] an der [Name der Schule] in [Ort] abgeschlossen habe. Analytisches Denken, konzentriertes Arbeiten und das eigenständige Einarbeiten in neue technische Themen bereiten mir besondere Freude.

An Ihrem Unternehmen reizt mich die Kombination aus praxisnahen Projekten und einem klaren Ausbildungsrahmen rund um [Qualität oder Leistungsspektrum]. Ich möchte professionelle Entwicklungsprozesse von Anfang an sauber erlernen und mich langfristig als zuverlässiges Teammitglied einbringen.

Im Arbeitsalltag überzeuge ich durch Genauigkeit, Ausdauer bei der Fehlersuche und eine offene Kommunikation im Team. Feedback nutze ich gezielt, um meine Ergebnisse kontinuierlich zu verbessern.

Ab [frühestmöglichen Termin] stehe ich für den Ausbildungsstart bereit und freue mich darauf, Sie in einem persönlichen Gespräch von meiner Lernbereitschaft zu überzeugen.

Mit freundlichen Grüßen`,
  },
  {
    id: "tpl-04-fachinformatiker-systemintegration",
    page: 4,
    title: "Bewerbung um einen Ausbildungsplatz als Fachinformatiker für Systemintegration – IT-Infrastruktur",
    profession: "Fachinformatiker für Systemintegration",
    field: "Informationstechnik Systemintegration IT Netzwerk Administration Support Technik",
    context: "ausbildung",
    salutationStyle: "named",
    introStyle: "infrastruktur_zuverlaessig",
    motivationStyle: "systeme_verstehen",
    strengthStyle: "ruhig_loesungsorientiert",
    closingStyle: "gespraech_verfuegbar",
    hasInternship: true,
    hasDocumentsLine: false,
    hasAvailabilityLine: true,
    raw: `Sehr geehrter Herr [Nachname],

stabile IT-Systeme sind heute das Rückgrat jedes modernen Unternehmens – genau an dieser Schnittstelle zwischen Technik und Support möchte ich meine Ausbildung zum Fachinformatiker für Systemintegration absolvieren. Ihr Schwerpunkt auf [konkrete Leistung oder Projekt] hat mein Interesse direkt geweckt.

Im Jahr [Jahr] habe ich meinen [Schulabschluss] an der [Name der Schule] in [Ort] erworben. Durch mein Praktikum bei [Name des Betriebs] konnte ich bereits erste praktische Einblicke in strukturierte Betriebsabläufe gewinnen und erleben, wie viel Freude mir das systematische Lösen technischer Fragen bereitet.

Besonders überzeugt mich an Ihrem Unternehmen [Qualität oder Leistungsspektrum]. In diesem professionellen Umfeld möchte ich den sicheren Aufbau, die Wartung und die Betreuung von Netzwerken und Arbeitsplätzen fundiert erlernen.

Zu meinen Stärken zählen ein kühler Kopf bei Störungen, sorgfältiges Dokumentieren und ein hilfsbereiter, verständlicher Umgang mit Anwenderinnen und Anwendern. Neue Systeme erfasse ich schnell und arbeite zuverlässig im Team.

Gerne stelle ich mich Ihnen persönlich vor und stehe für ein Gespräch sowie einen möglichen Ausbildungsstart ab [frühestmöglichen Termin] jederzeit zur Verfügung.

Mit freundlichen Grüßen`,
  },
  {
    id: "tpl-05-elektroniker-betriebstechnik",
    page: 5,
    title: "Bewerbung um einen Ausbildungsplatz als Elektroniker für Betriebstechnik – Elektrotechnik",
    profession: "Elektroniker für Betriebstechnik",
    field: "Elektrotechnik Elektronik Automatisierung Energie Gebäudetechnik Schaltanlagen",
    context: "ausbildung",
    salutationStyle: "neutral",
    introStyle: "praezision_technik",
    motivationStyle: "fachwissen_praxis",
    strengthStyle: "sicherheitsbewusst_genau",
    closingStyle: "gespraech_verfuegbar",
    hasInternship: false,
    hasDocumentsLine: false,
    hasAvailabilityLine: true,
    raw: `Sehr geehrte Damen und Herren,

technische Zusammenhänge bis ins Detail zu verstehen und präzise in die Praxis umzusetzen, macht für mich den Reiz der Ausbildung zum Elektroniker für Betriebstechnik aus. Ihre Ausschreibung und Ihre Arbeit im Bereich [konkrete Leistung oder Projekt] haben mich unmittelbar überzeugt.

Meinen [Schulabschluss] habe ich im Jahr [Jahr] an der [Name der Schule] in [Ort] erreicht. Dabei habe ich gelernt, strukturiert vorzugehen, technische Aufgaben konzentriert zu bearbeiten und mich verlässlich an klare Vorgaben zu halten.

Bei Ihrem Unternehmen spricht mich insbesondere [Qualität oder Leistungsspektrum] an. Ich suche einen Ausbildungsbetrieb, in dem Sicherheit, Qualität und praxisnahe Anleitung Hand in Hand gehen, damit ich mir ein solides fachliches Fundament aufbauen kann.

Ich arbeite sorgfältig, handwerklich geschickt und zuverlässig. Sicherheitsregeln haben für mich höchste Priorität, und ich übernehme sowohl Routineaufgaben als auch neue Herausforderungen mit voller Einsatzbereitschaft.

Über eine Einladung zu einem persönlichen Gespräch freue ich mich sehr. Ein Start ist mir ab [frühestmöglichen Termin] möglich.

Mit freundlichen Grüßen`,
  },
  {
    id: "tpl-06-anlagenmechaniker-shk",
    page: 6,
    title: "Bewerbung um einen Ausbildungsplatz als Anlagenmechaniker SHK / Kältetechnik – Haus- und Klimatechnik",
    profession: "Anlagenmechaniker für Sanitär-, Heizungs- und Klimatechnik",
    field: "Haustechnik Kältetechnik Klimatechnik Heizung Sanitär Anlagenmechaniker SHK Wärmepumpen",
    context: "ausbildung",
    salutationStyle: "named",
    introStyle: "handwerk_zukunft",
    motivationStyle: "moderne_anlagen",
    strengthStyle: "zupackend_sorgfaeltig",
    closingStyle: "gespraech_verfuegbar",
    hasInternship: true,
    hasDocumentsLine: false,
    hasAvailabilityLine: true,
    raw: `Sehr geehrte Frau [Nachname],

moderne Energie-, Heizungs- und Klimatechnik verbindet echtes Handwerk mit einer starken Zukunftsperspektive. Ihre Ausbildungsstelle als Anlagenmechaniker für Sanitär-, Heizungs- und Klimatechnik – besonders mit Blick auf [konkrete Leistung oder Projekt] – passt genau zu dem Beruf, den ich von Grund auf erlernen möchte.

Im Jahr [Jahr] habe ich meinen [Schulabschluss] an der [Name der Schule] in [Ort] abgeschlossen. Während meines Praktikums bei [Name des Betriebs] habe ich bereits im praktischen Alltag mitgearbeitet und festgestellt, wie sehr mir präzise Montage, Technikverständnis und verlässliche Teamarbeit liegen.

An Ihrem Betrieb schätze ich besonders [Qualität oder Leistungsspektrum]. Ich möchte in einem erfahrenen Team lernen, Anlagen fachgerecht zu installieren, sauber zu warten und Kundinnen und Kunden durch ordentliche Arbeit zu überzeugen.

Pünktlichkeit, Ausdauer und ein respektvoller Umgang auf der Baustelle wie im Betrieb sind für mich selbstverständlich. Ich packe aktiv mit an, arbeite genau und nehme fachliche Hinweise sofort in meine Arbeitsweise auf.

Gerne überzeuge ich Sie in einem persönlichen Gespräch von meiner Einsatzbereitschaft. Ab [frühestmöglichen Termin] kann ich meine Ausbildung bei Ihnen beginnen.

Mit freundlichen Grüßen`,
  },
  {
    id: "tpl-07-industriemechaniker-mechatronik",
    page: 7,
    title: "Bewerbung um einen Ausbildungsplatz als Industriemechaniker / Mechatroniker – Metall- und Maschinentechnik",
    profession: "Industriemechaniker",
    field: "Metalltechnik Maschinenbau Mechatronik Produktion Fertigung Anlagenbau Werkzeugbau",
    context: "ausbildung",
    salutationStyle: "neutral",
    introStyle: "mechanik_qualitaet",
    motivationStyle: "anlagen_verstehen",
    strengthStyle: "genau_ausdauernd",
    closingStyle: "gespraech_verfuegbar",
    hasInternship: false,
    hasDocumentsLine: false,
    hasAvailabilityLine: true,
    raw: `Sehr geehrte Damen und Herren,

wo Präzision, technisches Verständnis und handwerkliches Geschick gefragt sind, fühle ich mich in meinem Element. Deshalb bewerbe ich mich um einen Ausbildungsplatz als Industriemechaniker in Ihrem Unternehmen – insbesondere die Aufgaben rund um [konkrete Leistung oder Projekt] sprechen mich sehr an.

Meine schulische Laufbahn habe ich im Jahr [Jahr] mit dem [Schulabschluss] an der [Name der Schule] in [Ort] abgeschlossen. Durch mein starkes Interesse an Technik und sauberer Arbeitsweise bringe ich beste Voraussetzungen für eine anspruchsvolle gewerblich-technische Ausbildung mit.

Ihr Unternehmen überzeugt mich durch [Qualität oder Leistungsspektrum]. In einem professionellen Produktions- und Werkstattumfeld möchte ich das präzise Fertigen, Montieren und Instandhalten moderner Maschinen und Anlagen zuverlässig erlernen.

Ich arbeite konzentriert, gewissenhaft und halte Qualitätsvorgaben konsequent ein. Gleichzeitig bringe ich Teamgeist, körperliche Belastbarkeit und eine hohe Lernbereitschaft mit, um mich zügig in neue Abläufe einzufinden.

Ab [frühestmöglichen Termin] stehe ich für den Ausbildungsbeginn zur Verfügung und freue mich auf ein persönliches Kennenlernen.

Mit freundlichen Grüßen`,
  },
  {
    id: "tpl-08-kfz-mechatroniker",
    page: 8,
    title: "Bewerbung um einen Ausbildungsplatz als Kfz-Mechatroniker – Fahrzeugtechnik",
    profession: "Kfz-Mechatroniker",
    field: "Fahrzeugtechnik Kfz Werkstatt Mobilität Nutzfahrzeuge Landmaschinen Mechanik",
    context: "ausbildung",
    salutationStyle: "named",
    introStyle: "diagnose_handwerk",
    motivationStyle: "fahrzeug_elektronik",
    strengthStyle: "sorgfaeltig_teamfaehig",
    closingStyle: "gespraech_verfuegbar",
    hasInternship: true,
    hasDocumentsLine: false,
    hasAvailabilityLine: true,
    raw: `Sehr geehrter Herr [Nachname],

moderne Fahrzeuge vereinen klassische Mechanik mit anspruchsvoller Elektronik und präziser Fehlerdiagnose – genau diese Vielfalt begeistert mich an der Ausbildung zum Kfz-Mechatroniker. Ihre Werkstatt und Ihr Schwerpunkt auf [konkrete Leistung oder Projekt] haben mein Interesse sofort geweckt.

Im Jahr [Jahr] habe ich meinen [Schulabschluss] an der [Name der Schule] in [Ort] erworben. In meinem Praktikum bei [Name des Betriebs] konnte ich bereits erleben, wie viel Freude mir praktische Werkstattarbeit, saubere Abläufe und die Zusammenarbeit in einem eingespielten Team bereiten.

Besonders überzeugt mich an Ihrem Betrieb [Qualität oder Leistungsspektrum]. Ich möchte Wartungs-, Diagnose- und Reparaturarbeiten nach höchsten Qualitäts- und Sicherheitsstandards erlernen und mich zuverlässig im Werkstattalltag einbringen.

Mich zeichnen handwerkliches Geschick, Pünktlichkeit und eine gründliche Arbeitsweise aus. Ich halte meinen Arbeitsplatz ordentlich, lerne zügig aus Rückmeldungen und bleibe auch bei Termindruck ruhig und sorgfältig.

Über die Gelegenheit zu einem persönlichen Gespräch freue ich mich sehr. Ein Einstieg ist ab [frühestmöglichen Termin] möglich.

Mit freundlichen Grüßen`,
  },
  {
    id: "tpl-09-handwerk-bau-holz",
    page: 9,
    title: "Bewerbung um einen Ausbildungsplatz im Bau-, Holz- oder Ausbauhandwerk – Handwerk",
    profession: "Tischler",
    field: "Handwerk Bauwesen Holzverarbeitung Oberflächentechnik Maler Lackierer Garten Landschaftsbau Zimmerer Maurer",
    context: "ausbildung",
    salutationStyle: "neutral",
    introStyle: "sichtbares_ergebnis",
    motivationStyle: "handwerk_stolz",
    strengthStyle: "ausdauer_praezision",
    closingStyle: "gespraech_verfuegbar",
    hasInternship: false,
    hasDocumentsLine: false,
    hasAvailabilityLine: true,
    raw: `Sehr geehrte Damen und Herren,

am Ende eines Arbeitstages ein sichtbares, sauberes Ergebnis in den Händen zu halten, ist für mich die schönste Motivation im Handwerk. Ihre Ausbildungsstelle als Tischler und Ihr Fokus auf [konkrete Leistung oder Projekt] entsprechen genau dem Berufsbild, das ich erlernen möchte.

Meinen [Schulabschluss] habe ich im Jahr [Jahr] an der [Name der Schule] in [Ort] abgeschlossen. Praktische Aufgaben, genaues Maßnehmen und der sorgfältige Umgang mit Materialien und Werkzeugen liegen mir besonders.

Ihr Betrieb spricht mich vor allem durch [Qualität oder Leistungsspektrum] an. Ich möchte das Handwerk bei Fachkräften erlernen, die Wert auf Qualität, Termintreue und ein kollegiales Miteinander legen.

Im Arbeitsalltag bringe ich körperliche Ausdauer, Verlässlichkeit und echte Lernfreude mit. Auch vorbereitende oder anspruchsvolle Aufgaben übernehme ich engagiert, arbeite sauber und achte konsequent auf Sicherheit.

Gerne überzeuge ich Sie in einem persönlichen Gespräch von meiner Motivation und Lernbereitschaft. Ein Ausbildungsbeginn ist mir ab [frühestmöglichen Termin] möglich.

Mit freundlichen Grüßen`,
  },
  {
    id: "tpl-10-lagerlogistik",
    page: 10,
    title: "Bewerbung um einen Ausbildungsplatz als Fachkraft für Lagerlogistik – Logistik und Spedition",
    profession: "Fachkraft für Lagerlogistik",
    field: "Lagerlogistik Logistik Fachlagerist Spedition Versand Warenwirtschaft Lager Transport",
    context: "ausbildung",
    salutationStyle: "neutral",
    introStyle: "ueberblick_tempo",
    motivationStyle: "prozess_und_bewegung",
    strengthStyle: "organisiert_zuverlaessig",
    closingStyle: "gespraech_verfuegbar",
    hasInternship: false,
    hasDocumentsLine: false,
    hasAvailabilityLine: true,
    raw: `Sehr geehrte Damen und Herren,

ein reibungsloser Warenfluss verlangt Überblick, Genauigkeit und verlässliche Teamarbeit – genau diese Verbindung macht die Ausbildung zur Fachkraft für Lagerlogistik für mich so attraktiv. Besonders angesprochen hat mich in Ihrer Anzeige der Bereich [konkrete Leistung oder Projekt].

Im Jahr [Jahr] habe ich meinen [Schulabschluss] an der [Name der Schule] in [Ort] erreicht. Die Mischung aus praktischer Tätigkeit im Lager und digitaler Bestandskontrolle am System entspricht genau meiner Arbeitsweise.

An Ihrem Unternehmen überzeugt mich vor allem [Qualität oder Leistungsspektrum]. Ich möchte alle Schritte von der Warenannahme über die fachgerechte Lagerung bis zur pünktlichen Versandabwicklung systematisch erlernen und Verantwortung übernehmen.

Ich arbeite ordentlich, zügig und gewissenhaft – auch dann, wenn das Aufkommen hoch ist. Pünktlichkeit, sorgfältiger Umgang mit Ware und Technik sowie ein kollegialer Umgang im Team sind für mich selbstverständlich.

Ab [frühestmöglichen Termin] bin ich für den Ausbildungsstart einsatzbereit und freue mich auf ein persönliches Kennenlernen.

Mit freundlichen Grüßen`,
  },
  {
    id: "tpl-11-gastronomie-kueche",
    page: 11,
    title: "Bewerbung um einen Ausbildungsplatz als Koch / Restaurantfachmann – Gastronomie und Hotellerie",
    profession: "Koch",
    field: "Gastronomie Hotellerie Küche Service Gastgewerbe Restaurant Systemgastronomie",
    context: "ausbildung",
    salutationStyle: "neutral",
    introStyle: "gastgeber_qualitaet",
    motivationStyle: "dynamik_handwerk",
    strengthStyle: "belastbar_sauber",
    closingStyle: "gespraech_verfuegbar",
    hasInternship: false,
    hasDocumentsLine: false,
    hasAvailabilityLine: true,
    raw: `Sehr geehrte Damen und Herren,

Gästen mit Qualität, Tempo und echter Gastfreundschaft ein hervorragendes Erlebnis zu bereiten, motiviert mich für die Ausbildung zum Koch. Ihre Ausschreibung und insbesondere Ihr Anspruch an [konkrete Leistung oder Projekt] haben mich sofort begeistert.

Meinen [Schulabschluss] habe ich im Jahr [Jahr] an der [Name der Schule] in [Ort] erworben. Ich schätze Berufe mit lebendigem Alltag, klaren Abläufen und spürbarem Zusammenhalt im Team.

Ihr Haus überzeugt mich durch [Qualität oder Leistungsspektrum]. In einem professionell geführten Betrieb möchte ich fachliche Grundlagen, effiziente Organisation und höchste Hygiene- und Qualitätsstandards sicher erlernen.

Auch zu Stoßzeiten behalte ich einen klaren Kopf, arbeite strukturiert und unterstütze meine Kolleginnen und Kollegen aktiv. Zuverlässigkeit, Sauberkeit und Flexibilität bei den Einsatzzeiten bringe ich selbstverständlich mit.

Gerne überzeuge ich Sie in einem persönlichen Gespräch von meiner Einsatzfreude. Ein Start ist ab [frühestmöglichen Termin] möglich.

Mit freundlichen Grüßen`,
  },
  {
    id: "tpl-12-hotellerie-lebensmittelhandwerk",
    page: 12,
    title: "Bewerbung um einen Ausbildungsplatz als Hotelfachmann / Bäcker / Konditor – Gastgewerbe & Lebensmittel",
    profession: "Hotelfachmann",
    field: "Hotellerie Gastgewerbe Gastronomie Bäcker Konditor Fleischer Gästebetreuung Lebensmittel",
    context: "ausbildung",
    salutationStyle: "named",
    introStyle: "service_herzlichkeit",
    motivationStyle: "vielseitigkeit_haus",
    strengthStyle: "freundlich_organisiert",
    closingStyle: "gespraech_unterlagen",
    hasInternship: true,
    hasDocumentsLine: true,
    hasAvailabilityLine: true,
    raw: `Sehr geehrte Frau [Nachname],

ein herzlicher Empfang, reibungslose Abläufe hinter den Kulissen und die Liebe zum Detail machen die Arbeit als Hotelfachmann für mich besonders reizvoll. In Ihrer Ausschreibung hat mich vor allem Ihr Fokus auf [konkrete Leistung oder Projekt] angesprochen.

Im Jahr [Jahr] habe ich meinen [Schulabschluss] an der [Name der Schule] in [Ort] abgeschlossen. Während meines Praktikums bei [Name des Betriebs] habe ich erlebt, wie viel Freude mir der direkte Kontakt mit Menschen und eine verlässliche, gut organisierte Teamarbeit bereiten.

An Ihrem Haus schätze ich besonders [Qualität oder Leistungsspektrum]. Ich möchte alle wichtigen Bereiche fundiert kennenlernen und dazu beitragen, dass sich jede Besucherin und jeder Besucher rundum gut betreut fühlt.

Mich zeichnen ein gepflegtes, zuvorkommendes Auftreten, hohe Belastbarkeit und ein Blick für Details aus. Ich bleibe auch in trubeligen Momenten freundlich, arbeite genau und nehme neue Aufgaben engagiert an.

Meine vollständigen Unterlagen sende ich Ihnen im Anhang. Über eine Einladung zu einem persönlichen Gespräch freue ich mich sehr; ab [frühestmöglichen Termin] kann ich starten.

Mit freundlichen Grüßen`,
  },
  {
    id: "tpl-13-bueromanagement-verwaltung",
    page: 13,
    title: "Bewerbung um einen Ausbildungsplatz als Kaufmann für Büromanagement – Büro und Verwaltung",
    profession: "Kaufmann für Büromanagement",
    field: "Verwaltung Büromanagement Kaufmännisch Büro Organisation Industriekaufmann Buchhaltung Steuer Recht",
    context: "ausbildung",
    salutationStyle: "named",
    introStyle: "organisation_kommunikation",
    motivationStyle: "kaufmaennische_vielfalt",
    strengthStyle: "strukturiert_sorgfaeltig",
    closingStyle: "gespraech_unterlagen",
    hasInternship: false,
    hasDocumentsLine: true,
    hasAvailabilityLine: true,
    raw: `Sehr geehrter Herr [Nachname],

strukturierte Organisation, klare Kommunikation und kaufmännisches Denken bilden die Grundlage für meine Entscheidung, die Ausbildung zum Kaufmann für Büromanagement zu beginnen. Ihre Ausschreibung und insbesondere Ihr Schwerpunkt auf [konkrete Leistung oder Projekt] haben mich unmittelbar überzeugt.

Meine schulische Grundlage bildet der [Schulabschluss], den ich im Jahr [Jahr] an der [Name der Schule] in [Ort] erworben habe. Sorgfältiges Arbeiten am Computer, ein sicherer Umgang mit Texten und Zahlen sowie Termintreue gehören zu meinen besonderen Stärken.

An Ihrem Unternehmen spricht mich vor allem [Qualität oder Leistungsspektrum] an. Ich möchte die kaufmännischen und administrativen Prozesse Ihres Hauses umfassend kennenlernen und das Team Schritt für Schritt eigenständig entlasten.

Im Arbeitsalltag zeichnen mich Zuverlässigkeit, Diskretion und ein freundlicher, professioneller Umgang mit Kundinnen, Kunden und Geschäftspartnern aus. Neue Software und Arbeitsabläufe eigne ich mir schnell und gründlich an.

Im Anhang finden Sie meine vollständigen Bewerbungsunterlagen. Ich freue mich auf ein persönliches Gespräch und kann die Ausbildung ab [frühestmöglichen Termin] antreten.

Mit freundlichen Grüßen`,
  },
  {
    id: "tpl-14-einzelhandel-vertrieb",
    page: 14,
    title: "Bewerbung um einen Ausbildungsplatz als Kaufmann im Einzelhandel – Handel und Kundenberatung",
    profession: "Kaufmann im Einzelhandel",
    field: "Einzelhandel Verkauf Verkäufer Handel Vertrieb Kundenberatung Großhandel Außenhandel",
    context: "ausbildung",
    salutationStyle: "neutral",
    introStyle: "beratung_begeisterung",
    motivationStyle: "kunde_und_kaufmann",
    strengthStyle: "kommunikativ_zuverlaessig",
    closingStyle: "gespraech_verfuegbar",
    hasInternship: false,
    hasDocumentsLine: false,
    hasAvailabilityLine: true,
    raw: `Sehr geehrte Damen und Herren,

Kundinnen und Kunden kompetent zu beraten, aufmerksam zuzuhören und gleichzeitig kaufmännische Abläufe im Blick zu behalten – genau diese Mischung begeistert mich an der Ausbildung zum Kaufmann im Einzelhandel. Ihr Profil und Ihr Fokus auf [konkrete Leistung oder Projekt] passen ideal zu meinen Stärken.

Im Jahr [Jahr] habe ich meinen [Schulabschluss] an der [Name der Schule] in [Ort] erfolgreich abgeschlossen. Der offene Umgang mit unterschiedlichen Menschen sowie ein gepflegtes, geordnetes Arbeitsumfeld motivieren mich jeden Tag aufs Neue.

An Ihrem Unternehmen überzeugt mich besonders [Qualität oder Leistungsspektrum]. Ich möchte fundierte Produktkenntnisse, ansprechende Warenpräsentation und professionelle Verkaufs- und Kassenprozesse in einem starken Team erlernen.

Ich trete freundlich, verbindlich und hilfsbereit auf, arbeite zuverlässig und behalte auch bei hohem Kundenaufkommen den Überblick. Flexibilität und echte Freude am Service bringe ich selbstverständlich mit.

Für ein persönliches Vorstellungsgespräch stehe ich Ihnen gerne zur Verfügung und kann die Ausbildung ab [frühestmöglichen Termin] beginnen.

Mit freundlichen Grüßen`,
  },
  {
    id: "tpl-15-paedagogik-soziales",
    page: 15,
    title: "Bewerbung um einen Ausbildungsplatz im Bereich Pädagogik & Soziales – Erziehung und Betreuung",
    profession: "Erzieher",
    field: "Pädagogik Sozialwesen Erziehung Kita Kinderpflege Sozialassistent Betreuung Bildung",
    context: "ausbildung",
    salutationStyle: "named",
    introStyle: "begleitung_entwicklung",
    motivationStyle: "sinnvolle_arbeit",
    strengthStyle: "geduldig_kreativ",
    closingStyle: "gespraech_verfuegbar",
    hasInternship: true,
    hasDocumentsLine: false,
    hasAvailabilityLine: true,
    raw: `Sehr geehrte Frau [Nachname],

junge Menschen in ihrer Entwicklung aufmerksam zu begleiten und einen verlässlichen, wertschätzenden Alltag mitzugestalten, ist meine größte Motivation für die Ausbildung als Erzieher. Ihre Einrichtung und insbesondere Ihr Konzept rund um [konkrete Leistung oder Projekt] haben mich sehr angesprochen.

Im Jahr [Jahr] habe ich meinen [Schulabschluss] an der [Name der Schule] in [Ort] erworben. In meinem Praktikum bei [Name des Betriebs] konnte ich bereits erste praktische Erfahrungen sammeln und erleben, wie viel mir eine herzliche, klare und verlässliche Zusammenarbeit im Team bedeutet.

An Ihrer Einrichtung überzeugt mich vor allem [Qualität oder Leistungsspektrum]. Genau in einem solchen pädagogischen Umfeld möchte ich mein Fachwissen ausbauen und Verantwortung Schritt für Schritt übernehmen.

Geduld, Kreativität und ein respektvoller Umgang auf Augenhöhe prägen meine Arbeitsweise. Ich bleibe auch in lebendigen Situationen ruhig, höre aufmerksam zu und bringe mich aktiv und zuverlässig in den Gruppenalltag ein.

Gerne lerne ich Sie und Ihr Team in einem persönlichen Gespräch näher kennen. Ab [frühestmöglichen Termin] stehe ich für den Ausbildungsstart bereit.

Mit freundlichen Grüßen`,
  },
  {
    id: "tpl-16-ausbildung-universal",
    page: 16,
    title: "Bewerbung um einen Ausbildungsplatz – Branchenübergreifende Universal-Vorlage",
    profession: "Auszubildender",
    field: "Ausbildung Berufseinstieg Praxis Teamarbeit Dienstleistung Technik Handel Mediengestaltung Sport",
    context: "ausbildung",
    salutationStyle: "neutral",
    introStyle: "zielstrebig_praxis",
    motivationStyle: "konkretes_angebot",
    strengthStyle: "lernbereit_verlaesslich",
    closingStyle: "gespraech_verfuegbar",
    hasInternship: false,
    hasDocumentsLine: false,
    hasAvailabilityLine: true,
    raw: `Sehr geehrte Damen und Herren,

eine fundierte Ausbildung mit klarer Praxisnähe und echter Entwicklungsperspektive ist genau der Weg, den ich einschlagen möchte. Ihre Ausschreibung und insbesondere Ihre Aufgaben im Bereich [konkrete Leistung oder Projekt] haben mein Interesse sofort geweckt.

Meine schulische Grundlage bildet der [Schulabschluss], den ich im Jahr [Jahr] an der [Name der Schule] in [Ort] abgeschlossen habe. Ich bin bereit, mich mit voller Konzentration in ein neues Fachgebiet einzuarbeiten und Theorie wie Praxis engagiert zu verbinden.

An Ihrem Unternehmen überzeugt mich besonders [Qualität oder Leistungsspektrum]. Ich suche einen Ausbildungsbetrieb, in dem Verlässlichkeit, Qualität und ein respektvolles Miteinander gelebt werden – genau dort möchte ich meinen Beitrag leisten.

Im Alltag zeichnen mich Pünktlichkeit, Sorgfalt und eine schnelle Auffassungsgabe aus. Ich arbeite gewissenhaft im Team, nehme Rückmeldungen dankbar an und übernehme neue Aufgaben motiviert und verantwortungsbewusst.

Über eine Einladung zu einem persönlichen Vorstellungsgespräch freue ich mich sehr. Ein Ausbildungsbeginn ist mir ab [frühestmöglichen Termin] möglich.

Mit freundlichen Grüßen`,
  },

  // =========================================================================
  // 17–20: BERUFSERFAHRUNG (alle Hauptbereiche + Universal)
  // =========================================================================
  {
    id: "tpl-17-erfahrung-technik-handwerk",
    page: 17,
    title: "Bewerbung als Fachkraft in Technik, Handwerk & Produktion – mit Berufserfahrung",
    profession: "Fachkraft Technik",
    field: "Technik Handwerk Produktion Montage Industrie Wartung Bauwesen Metall Elektro",
    context: "erfahrung",
    salutationStyle: "neutral",
    introStyle: "praxiserfahrung_direkt",
    motivationStyle: "qualitaet_und_verantwortung",
    strengthStyle: "eigenstaendig_sicher",
    closingStyle: "gespraech_unterlagen",
    hasInternship: false,
    hasDocumentsLine: true,
    hasAvailabilityLine: true,
    raw: `Sehr geehrte Damen und Herren,

mit praktischer Erfahrung, sauberer Arbeitsweise und hohem Qualitätsbewusstsein möchte ich Ihr Team im Bereich [konkrete Leistung oder Projekt] tatkräftig verstärken. Ihre Stellenausschreibung passt fachlich wie persönlich sehr gut zu meinem Profil.

Durch meine bisherige Tätigkeit als [frühere Tätigkeit] bringe ich fundierte Praxis in [Berufserfahrung bzw. Qualifikation] mit. Dabei habe ich gelernt, Aufgaben eigenständig, termingerecht und unter konsequenter Einhaltung aller Sicherheits- und Qualitätsstandards umzusetzen.

An Ihrem Unternehmen spricht mich insbesondere [Qualität oder Leistungsspektrum] an. Ich schätze klare Abläufe, verlässliche Zusammenarbeit auf Augenhöhe und ein Umfeld, in dem saubere Facharbeit zählt.

Kolleginnen, Kollegen und Vorgesetzte kennen mich als belastbar, pünktlich und lösungsorientiert. Auch in arbeitsintensiven Phasen behalte ich den Überblick und arbeite mich rasch in neue Anlagen, Werkzeuge oder Prozesse ein.

Meine vollständigen Unterlagen finden Sie im Anhang. Ab [frühestmöglichen Termin] stehe ich für einen Einstieg bereit und freue mich auf ein persönliches Gespräch.

Mit freundlichen Grüßen`,
  },
  {
    id: "tpl-18-erfahrung-kaufmaennisch-vertrieb",
    page: 18,
    title: "Bewerbung als kaufmännische Fachkraft / Büro & Vertrieb – mit Berufserfahrung",
    profession: "Kaufmännische Fachkraft",
    field: "Kaufmännisch Verwaltung Büro Vertrieb Einzelhandel Kundenservice Beratung Verkauf",
    context: "erfahrung",
    salutationStyle: "named",
    introStyle: "ergebnis_service",
    motivationStyle: "prozess_und_kunde",
    strengthStyle: "strukturiert_kommunikativ",
    closingStyle: "gespraech_verfuegbar",
    hasInternship: false,
    hasDocumentsLine: false,
    hasAvailabilityLine: true,
    raw: `Sehr geehrte Frau [Nachname],

strukturierte Arbeitsabläufe, verbindliche Kommunikation und echte Serviceorientierung prägen meinen beruflichen Alltag. Ihre ausgeschriebene Position – insbesondere mit Blick auf [konkrete Leistung oder Projekt] – bietet genau das Aufgabengebiet, in dem ich meine Erfahrung gezielt einbringen möchte.

In meiner bisherigen Rolle als [frühere Tätigkeit] konnte ich meine Stärken in [Berufserfahrung bzw. Qualifikation] erfolgreich unter Beweis stellen. Eigenverantwortliches Organisieren, sorgfältige Dokumentation und ein professioneller Umgang mit Kundinnen, Kunden und Partnern gehören zu meiner täglichen Routine.

Besonders überzeugt mich an Ihrem Unternehmen [Qualität oder Leistungsspektrum]. Ich möchte dazu beitragen, Ihre Abläufe zuverlässig zu unterstützen und gemeinsam nachhaltige Ergebnisse zu erzielen.

Ich arbeite vorausschauend, genau und termintreu. Neue digitale Werkzeuge erfasse ich zügig, und auch bei parallelen Aufgaben setze ich klare Prioritäten.

Über ein persönliches Gespräch, in dem wir gemeinsam prüfen, wie ich Ihr Team ab [frühestmöglichen Termin] bestmöglich unterstützen kann, freue ich mich sehr.

Mit freundlichen Grüßen`,
  },
  {
    id: "tpl-19-erfahrung-pflege-service-logistik",
    page: 19,
    title: "Bewerbung als Fachkraft in Pflege, Gastronomie & Logistik – mit Berufserfahrung",
    profession: "Pflegehelfer",
    field: "Pflege Gesundheit Gastronomie Hotellerie Service Logistik Lager Reinigung Fahrer Küche",
    context: "erfahrung",
    salutationStyle: "neutral",
    introStyle: "einsatzstark_menschlich",
    motivationStyle: "zuverlaessigkeit_im_alltag",
    strengthStyle: "belastbar_teamstark",
    closingStyle: "gespraech_verfuegbar",
    hasInternship: false,
    hasDocumentsLine: false,
    hasAvailabilityLine: true,
    raw: `Sehr geehrte Damen und Herren,

Verlässlichkeit, Einsatzfreude und ein respektvoller Umgang im Team sind für mich die Basis guter Arbeit. Ihre Stellenausschreibung und Ihr Schwerpunkt auf [konkrete Leistung oder Projekt] sprechen mich sehr an, da ich genau in diesem Umfeld meine praktische Erfahrung einbringen möchte.

Durch meine bisherige Tätigkeit als [frühere Tätigkeit] verfüge ich über wertvolle Routine in [Berufserfahrung bzw. Qualifikation]. Ich bin es gewohnt, sorgfältig, zügig und verantwortungsbewusst zu arbeiten – auch wenn im Alltag viel gleichzeitig passiert.

An Ihrem Betrieb schätze ich besonders [Qualität oder Leistungsspektrum]. Ich suche eine langfristige Aufgabe in einem verlässlichen Team, in dem gegenseitige Unterstützung und ordentliche Arbeit großgeschrieben werden.

Pünktlichkeit, Flexibilität und eine positive, hilfsbereite Ausstrahlung zeichnen mich aus. Neue Abläufe setze ich sicher um und packe dort mit an, wo Unterstützung gebraucht wird.

Ab [frühestmöglichen Termin] kann ich Ihr Team verstärken und freue mich sehr auf die Gelegenheit zu einem persönlichen Gespräch.

Mit freundlichen Grüßen`,
  },
  {
    id: "tpl-20-erfahrung-universal",
    page: 20,
    title: "Bewerbung um eine Festanstellung – Branchenübergreifende Universal-Vorlage (mit Berufserfahrung)",
    profession: "Fachkraft",
    field: "Branchenübergreifend Fachkraft Dienstleistung Projektarbeit Organisation Team Verwaltung",
    context: "erfahrung",
    salutationStyle: "named",
    introStyle: "mehrwert_fokus",
    motivationStyle: "weiterentwicklung_beitrag",
    strengthStyle: "eigeninitiativ_zuverlaessig",
    closingStyle: "gespraech_unterlagen",
    hasInternship: false,
    hasDocumentsLine: true,
    hasAvailabilityLine: true,
    raw: `Sehr geehrter Herr [Nachname],

eine Aufgabe, bei der ich meine bisherigen Erfahrungen gezielt einsetzen und gleichzeitig Verantwortung in einem engagierten Team übernehmen kann, ist genau der nächste Schritt, den ich suche. Ihre Ausschreibung – insbesondere im Bereich [konkrete Leistung oder Projekt] – hat mein Interesse sofort geweckt.

In meiner bisherigen Tätigkeit als [frühere Tätigkeit] habe ich fundierte Kenntnisse in [Berufserfahrung bzw. Qualifikation] aufgebaut. Dabei stand für mich stets im Mittelpunkt, zuverlässige Ergebnisse zu liefern, sorgfältig zu arbeiten und im Team konstruktiv Lösungen zu finden.

Ihr Unternehmen überzeugt mich durch [Qualität oder Leistungsspektrum]. Ich schätze ein professionelles Arbeitsumfeld mit klaren Zielen, in dem Eigeninitiative und Verlässlichkeit geschätzt werden.

Ich bringe eine schnelle Auffassungsgabe, hohe Einsatzbereitschaft und eine ruhige, strukturierte Arbeitsweise mit. Veränderungen begegne ich offen und nutze Feedback, um meine Arbeit stetig weiterzuentwickeln.

Meine vollständigen Bewerbungsunterlagen liegen bei. Ich stehe ab [frühestmöglichen Termin] zur Verfügung und freue mich auf ein persönliches Kennenlernen.

Mit freundlichen Grüßen`,
  },
];

export const COVER_LETTER_TEMPLATES: CoverLetterTemplate[] = SEEDS.map((s) => ({
  ...s,
  text: toTemplateText(s.raw),
}));

export const getCoverLetterTemplate = (id: string) =>
  COVER_LETTER_TEMPLATES.find((t) => t.id === id) ?? null;

export const templateByPage = (page: number) =>
  COVER_LETTER_TEMPLATES.find((t) => t.page === page) ?? null;
