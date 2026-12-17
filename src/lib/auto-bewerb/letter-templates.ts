/**
 * AUTO BEWERB — Step 5: 32 modern, German-recruiter-grade cover-letter templates.
 *
 * Built for maximum HR & employer appeal across ALL German Ausbildung and Job
 * sectors (16 Ausbildung + 16 Arbeit / Festanstellung):
 * - Modern DIN-5008 German following the "Mehrwert-Formel":
 *     1) Specific, active hook connecting role + employer + concrete ad focus
 *        (zero "hiermit bewerbe ich mich", zero repetitive "Interesse geweckt").
 *     2) Verified qualification / practical proof anchored in candidate facts.
 *     3) Concrete company-specific bridge (`{{company_reference}}` / `{{company_reputation}}`).
 *     4) Concrete working style & team value (zero empty buzzwords).
 *     5) Confident, active closing (Aktiv statt Konjunktiv, concrete start date,
 *        no on-site trial-day mentions so it works seamlessly from Germany or abroad).
 * - Compact 7-paragraph layout (~170–215 words) that always fits comfortably on
 *   ONE A4 page in the DIN-5008 PDF folio renderer.
 * - `raw` matches the canonical source file in
 *   `src/data/auto-bewerb/cover-letter-templates.raw.txt` 1:1; `text` replaces
 *   only the bracketed placeholders with structured `{{variables}}`.
 */

export type LetterContext = "ausbildung" | "erfahrung";
export type SalutationStyle = "neutral" | "named";

export interface CoverLetterTemplate {
  /** Stable id (number + profession/field slug). */
  id: string;
  /** Template index (1..32, unique, maps 1:1 to canonical source file). */
  page: number;
  title: string;
  /** Primary profession the template is written for. */
  profession: string;
  /** Occupational field keywords (used by the deterministic matcher). */
  field: string;
  /** ausbildung (1–16): Ausbildung/Berufseinstieg · erfahrung (17–32): Arbeit/Festanstellung. */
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
    field: "Pflege Gesundheit Medizin Krankenhaus Altenpflege Klinik Therapie Betreuung",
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

Menschen im Alltag professionell zu begleiten und fachliche Sorgfalt mit echter Empathie zu verbinden, ist meine zentrale Motivation für die Ausbildung als Pflegefachmann. Ihr Schwerpunkt im Bereich [konkrete Leistung oder Projekt] zeigt genau das praxisnahe Umfeld, in dem ich diesen Beruf von Grund auf erlernen möchte.

Mit meinem [Schulabschluss] ([Jahr], [Name der Schule] in [Ort]) bringe ich eine stabile schulische Grundlage mit. Besonders wichtig ist mir eine fundierte Ausbildung, in der ich pflegerische Abläufe, saubere Dokumentation und den sicheren Umgang mit Patientinnen und Patienten systematisch aufbaue.

An Ihrer Einrichtung überzeugt mich [Qualität oder Leistungsspektrum]. In einem strukturierten Team, das Qualität und respektvolle Zusammenarbeit lebt, möchte ich Schritt für Schritt Verantwortung übernehmen und mich langfristig entwickeln.

Im täglichen Miteinander zeichnen mich Ruhe, Belastbarkeit und ein aufmerksamer Blick für mein Gegenüber aus. Vorgaben setze ich gewissenhaft um, stelle gezielte Rückfragen und unterstütze meine Kolleginnen und Kollegen zuverlässig – auch bei hohem Arbeitsaufkommen.

Ab [frühestmöglichen Termin] stehe ich für den Ausbildungsstart bereit und freue mich auf ein persönliches Gespräch mit Ihnen.

Mit freundlichen Grüßen`,
  },
  {
    id: "tpl-02-medizinische-fachangestellte",
    page: 2,
    title: "Bewerbung um einen Ausbildungsplatz als Medizinische Fachangestellte – Medizin und Praxisorganisation",
    profession: "Medizinische Fachangestellte",
    field: "Medizin Arztpraxis Gesundheit Pflege Pharmazie Zahnmedizin Klinik Labor",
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

medizinische Assistenz mit strukturierter Praxisorganisation und persönlichem Patientenkontakt zu verbinden, entspricht genau meinen Stärken. Ihre Ausschreibung mit dem Fokus auf [konkrete Leistung oder Projekt] passt ideal zu meinem Wunsch, mich in diesem Bereich ausbilden zu lassen.

Im Jahr [Jahr] habe ich meinen [Schulabschluss] an der [Name der Schule] in [Ort] erworben. Durch mein Praktikum bei [Name des Betriebs] weiß ich aus eigener Erfahrung, wie entscheidend ein freundlicher Empfang, klare Abläufe und sorgfältige Abstimmung im Team sind.

Ihre Ausrichtung auf [Qualität oder Leistungsspektrum] bietet mir genau den Rahmen, um sowohl medizinische Grundlagen als auch moderne Verwaltungsprozesse sicher zu erlernen.

Ich arbeite präzise, gehe mit sensiblen Daten selbstverständlich diskret um und bewahre auch in stressigen Sprechstunden einen ruhigen, verbindlichen Ton. Neue Programme und Abläufe eigne ich mir zügig an.

Meine vollständigen Bewerbungsunterlagen liegen dieser Nachricht bei. Ein Ausbildungsbeginn ist ab [frühestmöglichen Termin] möglich, und ich freue mich auf ein persönliches Kennenlernen.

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

komplexe Anforderungen in saubere, wartbare Softwarelösungen zu übersetzen, begeistert mich an der Anwendungsentwicklung. Ihr Ausbildungsplatz mit Einblicken in [konkrete Leistung oder Projekt] bietet genau die praxisnahe Umgebung, in der ich mein analytisches Denken gezielt vertiefen möchte.

Die Basis dafür bildet mein [Schulabschluss] aus dem Jahr [Jahr] ([Name der Schule], [Ort]). Strukturiertes Problemlösen, konzentriertes Arbeiten und die eigenständige Einarbeitung in neue technische Werkzeuge fallen mir leicht und motivieren mich täglich.

Besonders attraktiv an Ihrem Unternehmen ist [Qualität oder Leistungsspektrum]. Ich möchte professionelle Entwicklungsstandards, saubere Codequalität und agile Zusammenarbeit im Team von Beginn an richtig erlernen.

In der Praxis überzeuge ich durch Ausdauer bei der Fehlersuche, Genauigkeit im Detail und eine klare Kommunikation. Konstruktives Feedback nutze ich gezielt, um meine Ergebnisse konsequent zu verbessern.

Ab [frühestmöglichen Termin] bin ich startklar und freue mich auf ein persönliches Gespräch, um Sie von meiner Lernbereitschaft zu überzeugen.

Mit freundlichen Grüßen`,
  },
  {
    id: "tpl-04-fachinformatiker-systemintegration",
    page: 4,
    title: "Bewerbung um einen Ausbildungsplatz als Fachinformatiker für Systemintegration – IT-Infrastruktur",
    profession: "Fachinformatiker für Systemintegration",
    field: "Informationstechnik Systemintegration IT Netzwerk Administration Support Server Technik",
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

stabile Netzwerke, sichere Systeme und schneller Support halten jedes moderne Unternehmen am Laufen – genau für diese Verantwortung möchte ich die Ausbildung zum Fachinformatiker für Systemintegration bei Ihnen beginnen. Ihr Aufgabenfeld rund um [konkrete Leistung oder Projekt] spricht mich dabei besonders an.

Nach meinem [Schulabschluss] im Jahr [Jahr] ([Name der Schule], [Ort]) konnte ich bei [Name des Betriebs] erste Praxiserfahrungen sammeln und feststellen, wie viel Freude mir die systematische Analyse technischer Störungen bereitet.

Ihr Leistungsprofil im Bereich [Qualität oder Leistungsspektrum] bietet mir die Chance, IT-Infrastrukturen im realen Betrieb zu betreuen, sauber zu dokumentieren und langfristig im Team mitzuwachsen.

Ich gehe Aufgaben ruhig, methodisch und lösungsorientiert an. Gegenüber Anwenderinnen und Anwendern kommuniziere ich verständlich und hilfsbereit, sodass technische Probleme zügig gelöst werden.

Für den Ausbildungsstart ab [frühestmöglichen Termin] stehe ich bereit und freue mich auf Ihre Einladung zu einem persönlichen Gespräch.

Mit freundlichen Grüßen`,
  },
  {
    id: "tpl-05-kfz-mechatroniker",
    page: 5,
    title: "Bewerbung um einen Ausbildungsplatz als Kfz-Mechatroniker – Fahrzeugtechnik und Werkstatt",
    profession: "Kfz-Mechatroniker",
    field: "Kraftfahrzeugtechnik Kfz Automobil Werkstatt Mechanik Elektronik Diagnose Nutzfahrzeuge",
    context: "ausbildung",
    salutationStyle: "neutral",
    introStyle: "mechanik_elektronik",
    motivationStyle: "diagnose_praxis",
    strengthStyle: "sorgfaeltig_zupackend",
    closingStyle: "gespraech_verfuegbar",
    hasInternship: false,
    hasDocumentsLine: false,
    hasAvailabilityLine: true,
    raw: `Sehr geehrte Damen und Herren,

moderne Fahrzeugtechnik verbindet klassische Mechanik mit präziser elektronischer Diagnose – genau diese Kombination macht die Ausbildung zum Kfz-Mechatroniker für mich so reizvoll. Ihr Schwerpunkt bei [konkrete Leistung oder Projekt] passt hervorragend zu meinem Berufsziel.

Mit meinem [Schulabschluss] ([Jahr], [Name der Schule] in [Ort]) bringe ich technisches Verständnis und die Bereitschaft mit, konzentriert und handwerklich sauber zu arbeiten. Es motiviert mich, Fehlerursachen systematisch zu finden und Fahrzeuge sicher wieder auf die Straße zu bringen.

An Ihrem Betrieb überzeugt mich [Qualität oder Leistungsspektrum]. In einer gut organisierten Werkstatt möchte ich Wartungs-, Prüf- und Diagnoseschritte nach Herstellervorgaben fundiert erlernen.

Zuverlässigkeit, Pünktlichkeit und ein ordentlicher Umgang mit Werkzeugen und Prüftechnik sind für mich selbstverständlich. Ich packe tatkräftig mit an und arbeite gerne im Team an gemeinsamen Tageszielen.

Ein Ausbildungsbeginn ist mir ab [frühestmöglichen Termin] möglich. Ich freue mich auf ein persönliches Gespräch in Ihrem Haus.

Mit freundlichen Grüßen`,
  },
  {
    id: "tpl-06-elektroniker",
    page: 6,
    title: "Bewerbung um einen Ausbildungsplatz als Elektroniker – Elektrotechnik und Gebäudeautomation",
    profession: "Elektroniker",
    field: "Elektrotechnik Elektronik Energie Gebäudetechnik Betriebstechnik Automatisierung Schaltanlagen",
    context: "ausbildung",
    salutationStyle: "named",
    introStyle: "sicherheit_praezision",
    motivationStyle: "energie_zukunft",
    strengthStyle: "konzentriert_regelkonform",
    closingStyle: "gespraech_unterlagen",
    hasInternship: false,
    hasDocumentsLine: true,
    hasAvailabilityLine: true,
    raw: `Sehr geehrter Herr [Nachname],

zuverlässige Energieversorgung und moderne Gebäudetechnik verlangen höchste Präzision und technisches Verständnis. Genau deshalb bewerbe ich mich um die Ausbildung zum Elektroniker in Ihrem Unternehmen – insbesondere Ihr Fokus auf [konkrete Leistung oder Projekt] hat mich sofort überzeugt.

Meinen [Schulabschluss] habe ich im Jahr [Jahr] an der [Name der Schule] in [Ort] erfolgreich abgeschlossen. Technisch-logisches Denken, konzentriertes Arbeiten nach Schaltplänen und Sorgfalt bei jedem Arbeitsschritt zählen zu meinen Stärken.

An Ihrem Unternehmen schätze ich [Qualität oder Leistungsspektrum]. Ich möchte Sicherheitsvorschriften, Messtechnik sowie fachgerechte Installation und Wartung unter erfahrener Anleitung fundiert erlernen.

Auf der Baustelle wie in der Werkstatt arbeite ich umsichtig, pünktlich und verantwortungsbewusst. Sicherheitsregeln halte ich strikt ein und unterstütze mein Team zuverlässig bei anspruchsvollen Projekten.

Meine Bewerbungsunterlagen finden Sie im Anhang. Ab [frühestmöglichen Termin] kann ich die Ausbildung beginnen und freue mich auf ein persönliches Kennenlernen.

Mit freundlichen Grüßen`,
  },
  {
    id: "tpl-07-anlagenmechaniker-shk",
    page: 7,
    title: "Bewerbung um einen Ausbildungsplatz als Anlagenmechaniker SHK – Sanitär, Heizung und Klimatechnik",
    profession: "Anlagenmechaniker SHK",
    field: "Sanitär Heizung Klima Kältetechnik Haustechnik Versorgungstechnik Handwerk Gebäude",
    context: "ausbildung",
    salutationStyle: "neutral",
    introStyle: "handwerk_zukunft",
    motivationStyle: "sichtbare_ergebnisse",
    strengthStyle: "belastbar_sorgfaeltig",
    closingStyle: "gespraech_verfuegbar",
    hasInternship: false,
    hasDocumentsLine: false,
    hasAvailabilityLine: true,
    raw: `Sehr geehrte Damen und Herren,

effiziente Heizungs-, Sanitär- und Klimatechnik leistet jeden Tag einen sichtbaren Beitrag für Komfort und Nachhaltigkeit. Ihre Ausbildung als Anlagenmechaniker SHK mit Projekten im Bereich [konkrete Leistung oder Projekt] entspricht genau dem praxisnahen Handwerksberuf, den ich anstrebe.

Meine schulische Grundlage bildet der [Schulabschluss] ([Jahr], [Name der Schule] in [Ort]). Praktisches Anpacken, räumliches Vorstellungsvermögen und sauberes Arbeiten nach Plan bereiten mir große Freude.

Ihr Betrieb überzeugt mich durch [Qualität oder Leistungsspektrum]. Ich möchte Montage-, Wartungs- und Instandsetzungsarbeiten von Grund auf fachgerecht erlernen und mich zu einer verlässlichen Fachkraft in Ihrem Team entwickeln.

Körperliche Belastbarkeit, Pünktlichkeit und ein höflicher Umgang bei Kundeneinsätzen sind für mich selbstverständlich. Ich arbeite gewissenhaft, halte meinen Arbeitsplatz ordentlich und lerne neue Techniken schnell.

Ab [frühestmöglichen Termin] stehe ich für den Ausbildungsbeginn zur Verfügung und freue mich auf ein persönliches Gespräch.

Mit freundlichen Grüßen`,
  },
  {
    id: "tpl-08-industriemechaniker",
    page: 8,
    title: "Bewerbung um einen Ausbildungsplatz als Industriemechaniker / Mechatroniker – Industrie und Produktion",
    profession: "Industriemechaniker",
    field: "Industrie Maschinenbau Metall Mechatronik Produktion Fertigung Wartung CNC Technik",
    context: "ausbildung",
    salutationStyle: "neutral",
    introStyle: "praezision_anlagen",
    motivationStyle: "maschinen_verstehen",
    strengthStyle: "genau_qualitaetsbewusst",
    closingStyle: "gespraech_verfuegbar",
    hasInternship: false,
    hasDocumentsLine: false,
    hasAvailabilityLine: true,
    raw: `Sehr geehrte Damen und Herren,

präzise gefertigte Bauteile und reibungslos laufende Produktionsanlagen faszinieren mich an der industriellen Technik. Ihre ausgeschriebene Ausbildung mit dem Schwerpunkt [konkrete Leistung oder Projekt] bietet genau den technischen Anspruch, den ich suche.

Im Jahr [Jahr] habe ich meinen [Schulabschluss] an der [Name der Schule] in [Ort] erworben. Ich arbeite gerne konzentriert, verstehe technische Zusammenhänge zügig und achte auf exakte Ergebnisse bis ins Detail.

Besonders beeindruckt mich an Ihrem Unternehmen [Qualität oder Leistungsspektrum]. Ich möchte den professionellen Umgang mit Maschinen, Prüfmitteln und technischen Zeichnungen systematisch erlernen und langfristig zu Ihrer Produktionsqualität beitragen.

Im Arbeitsalltag bringe ich hohe Zuverlässigkeit, Sicherheitsbewusstsein und Teamgeist mit. Anweisungen setze ich sauber um und bleibe auch bei komplexen Arbeitsabläufen fokussiert.

Ein Ausbildungsstart ist ab [frühestmöglichen Termin] möglich. Ich freue mich darauf, Sie in einem persönlichen Gespräch kennenzulernen.

Mit freundlichen Grüßen`,
  },
  {
    id: "tpl-09-kaufmann-bueromanagement",
    page: 9,
    title: "Bewerbung um einen Ausbildungsplatz als Kaufmann für Büromanagement – Büro und Organisation",
    profession: "Kaufmann für Büromanagement",
    field: "Büromanagement Verwaltung Kaufmännisch Organisation Assistenz Sachbearbeitung Office",
    context: "ausbildung",
    salutationStyle: "named",
    introStyle: "struktur_organisation",
    motivationStyle: "prozesse_koordiniert",
    strengthStyle: "sorgfaeltig_kommunikativ",
    closingStyle: "gespraech_unterlagen",
    hasInternship: false,
    hasDocumentsLine: true,
    hasAvailabilityLine: true,
    raw: `Sehr geehrte Frau [Nachname],

klare Abläufe, verlässliche Terminplanung und professionelle Korrespondenz sind das Rückgrat jedes erfolgreichen Betriebs. Die Ausbildung zum Kaufmann für Büromanagement in Ihrem Unternehmen – gerade mit Blick auf [konkrete Leistung oder Projekt] – verbindet Organisationstalent und kaufmännische Praxis genau so, wie ich es mir vorstelle.

Meinen [Schulabschluss] habe ich [Jahr] an der [Name der Schule] in [Ort] abgeschlossen. Strukturierte Arbeit am Computer, sorgfältiges Prüfen von Unterlagen und ein freundlicher, verbindlicher Umgang mit Menschen liegen mir besonders.

An Ihrem Unternehmen überzeugt mich [Qualität oder Leistungsspektrum]. Ich möchte kaufmännische Prozesse von der Auftragsbearbeitung bis zur Buchführung fundiert erlernen und Ihr Team im Tagesgeschäft aktiv entlasten.

Ich arbeite vorausschauend, genau und termintreu. Neue Software und Arbeitsabläufe eigne ich mir schnell an und behalte auch bei mehreren parallelen Aufgaben den Überblick.

Meine vollständigen Unterlagen finden Sie im Anhang. Ab [frühestmöglichen Termin] bin ich verfügbar und freue mich auf ein persönliches Gespräch.

Mit freundlichen Grüßen`,
  },
  {
    id: "tpl-10-industriekaufmann",
    page: 10,
    title: "Bewerbung um einen Ausbildungsplatz als Industriekaufmann – Einkauf, Vertrieb und Betriebswirtschaft",
    profession: "Industriekaufmann",
    field: "Industrie Kaufmännisch Einkauf Vertrieb Controlling Finanzen Betriebswirtschaft Großhandel",
    context: "ausbildung",
    salutationStyle: "neutral",
    introStyle: "wirtschaft_zusammenhaenge",
    motivationStyle: "abteilungen_verbinden",
    strengthStyle: "analytisch_verlaesslich",
    closingStyle: "gespraech_verfuegbar",
    hasInternship: false,
    hasDocumentsLine: false,
    hasAvailabilityLine: true,
    raw: `Sehr geehrte Damen und Herren,

betriebswirtschaftliche Abläufe vom Einkauf bis zum Kundenvertrieb im Zusammenhang zu verstehen und aktiv mitzugestalten, motiviert mich für die Ausbildung zum Industriekaufmann. Ihr vielseitiges Ausbildungsprofil im Bereich [konkrete Leistung oder Projekt] passt hervorragend zu meinen Zielen.

Mit meinem [Schulabschluss] ([Jahr], [Name der Schule] in [Ort]) bringe ich Zahlenverständnis, eine gute Ausdrucksfähigkeit und Freude an strukturierter Projektarbeit mit.

Ihr Unternehmen überzeugt mich durch [Qualität oder Leistungsspektrum]. Besonders reizvoll finde ich die Perspektive, verschiedene kaufmännische Abteilungen praxisnah kennenzulernen und schrittweise eigene Aufgaben verantwortungsvoll zu übernehmen.

Ich arbeite sorgfältig, denke mit und kommuniziere klar und respektvoll im Team. Neue kaufmännische Systeme und Abläufe erfasse ich zügig und setze sie zuverlässig um.

Ab [frühestmöglichen Termin] stehe ich für den Ausbildungsbeginn bereit und freue mich auf ein persönliches Vorstellungsgespräch.

Mit freundlichen Grüßen`,
  },
  {
    id: "tpl-11-kaufmann-einzelhandel",
    page: 11,
    title: "Bewerbung um einen Ausbildungsplatz als Kaufmann im Einzelhandel / Verkäufer – Handel und Beratung",
    profession: "Kaufmann im Einzelhandel",
    field: "Einzelhandel Verkauf Beratung Filiale Kasse Warenwirtschaft Handel Kundenservice",
    context: "ausbildung",
    salutationStyle: "neutral",
    introStyle: "kundenfokus_handel",
    motivationStyle: "beratung_und_ware",
    strengthStyle: "freundlich_einsatzbereit",
    closingStyle: "gespraech_verfuegbar",
    hasInternship: false,
    hasDocumentsLine: false,
    hasAvailabilityLine: true,
    raw: `Sehr geehrte Damen und Herren,

Kundinnen und Kunden kompetent zu beraten und gleichzeitig für eine ansprechende Warenpräsentation sowie reibungslose Filialabläufe zu sorgen, macht den Einzelhandel für mich besonders spannend. Ihre Ausbildungsstelle mit dem Fokus auf [konkrete Leistung oder Projekt] spricht mich dabei gezielt an.

Meine schulische Ausbildung habe ich [Jahr] mit dem [Schulabschluss] an der [Name der Schule] in [Ort] abgeschlossen. Offene Kommunikation, Serviceorientierung und ein sicherer Umgang mit Zahlen gehören zu meinen Stärken.

An Ihrem Unternehmen schätze ich [Qualität oder Leistungsspektrum]. Ich möchte Warenwirtschaft, Kassenabläufe und professionelle Verkaufsgespräche von der Pike auf lernen und zum positiven Einkaufserlebnis Ihrer Kundschaft beitragen.

Auch zu Stoßzeiten bleibe ich freundlich, aufmerksam und belastbar. Pünktlichkeit, gepflegtes Auftreten und kollegiale Zusammenarbeit im Team sind für mich selbstverständlich.

Ab [frühestmöglichen Termin] kann ich die Ausbildung starten und freue mich auf ein persönliches Gespräch mit Ihnen.

Mit freundlichen Grüßen`,
  },
  {
    id: "tpl-12-fachkraft-lagerlogistik",
    page: 12,
    title: "Bewerbung um einen Ausbildungsplatz als Fachkraft für Lagerlogistik – Lager und Warenfluss",
    profession: "Fachkraft für Lagerlogistik",
    field: "Logistik Lager Spedition Versand Wareneingang Kommissionierung Supply Chain Transport",
    context: "ausbildung",
    salutationStyle: "neutral",
    introStyle: "ordnung_warenfluss",
    motivationStyle: "logistik_praezise",
    strengthStyle: "zuverlaessig_anpackend",
    closingStyle: "gespraech_verfuegbar",
    hasInternship: false,
    hasDocumentsLine: false,
    hasAvailabilityLine: true,
    raw: `Sehr geehrte Damen und Herren,

wenn jede Ware zur richtigen Zeit am richtigen Ort ankommt, steckt dahinter präzise Planung und verlässliche Teamarbeit. Genau das reizt mich an der Ausbildung zur Fachkraft für Lagerlogistik – insbesondere in Ihrem Betrieb mit dem Schwerpunkt [konkrete Leistung oder Projekt].

Im Jahr [Jahr] habe ich meinen [Schulabschluss] an der [Name der Schule] in [Ort] erworben. Praktische Aufgaben mit klarer Struktur, sorgfältige Bestandskontrolle und zügiges Arbeiten liegen mir sehr.

Ihr Unternehmen überzeugt mich durch [Qualität oder Leistungsspektrum]. Ich möchte den gesamten Warenfluss – von der Warenannahme über moderne Lagerverwaltungssysteme bis zur termingerechten Versandabwicklung – fundiert erlernen.

Ich bin körperlich belastbar, pünktlich und achte konsequent auf Ordnung sowie Arbeitssicherheit. Im Team packe ich zuverlässig mit an und behalte auch bei hohem Versandaufkommen den Überblick.

Ab [frühestmöglichen Termin] stehe ich für den Ausbildungsbeginn zur Verfügung und freue mich auf Ihre Einladung zum Gespräch.

Mit freundlichen Grüßen`,
  },
  {
    id: "tpl-13-hotelfachmann",
    page: 13,
    title: "Bewerbung um einen Ausbildungsplatz als Hotelfachmann / Fachmann für Restaurants – Hotel und Gastronomie",
    profession: "Hotelfachmann",
    field: "Hotellerie Gastronomie Hotel Empfang Rezeption Service Veranstaltung Tourismus",
    context: "ausbildung",
    salutationStyle: "named",
    introStyle: "gastfreundschaft_service",
    motivationStyle: "gastgeber_qualitaet",
    strengthStyle: "herzlich_organisiert",
    closingStyle: "gespraech_verfuegbar",
    hasInternship: true,
    hasDocumentsLine: false,
    hasAvailabilityLine: true,
    raw: `Sehr geehrte Frau [Nachname],

Gästen einen rundum angenehmen Aufenthalt zu bereiten und im Hintergrund alle Abläufe professionell zu koordinieren, verbindet meine Freude am Umgang mit Menschen mit meinem Sinn für Organisation. Ihre Ausbildung im Bereich [konkrete Leistung oder Projekt] entspricht genau meinen Vorstellungen.

Meinen [Schulabschluss] habe ich [Jahr] an der [Name der Schule] in [Ort] abgeschlossen. Während meines Praktikums bei [Name des Betriebs] habe ich erlebt, wie viel Freude mir lebendige Teamarbeit und aufmerksamer Gästeservice bereiten.

An Ihrem Haus begeistert mich [Qualität oder Leistungsspektrum]. Ich möchte sowohl den professionellen Empfang als auch den Service und die internen Hotelabläufe auf hohem Niveau erlernen.

Ein gepflegtes, herzliches Auftreten, Flexibilität und Ruhe bei vollem Haus zeichnen mich aus. Ich bin verlässlich, lernbereit und übernehme Verantwortung gegenüber Gästen und Team.

Ab [frühestmöglichen Termin] bin ich startbereit und freue mich sehr auf ein persönliches Kennenlernen.

Mit freundlichen Grüßen`,
  },
  {
    id: "tpl-14-koch",
    page: 14,
    title: "Bewerbung um einen Ausbildungsplatz als Koch / Köchin – Küche und Kulinarik",
    profession: "Koch",
    field: "Küche Gastronomie Hotel Catering Lebensmittel Kulinarik Systemgastronomie Bäckerei",
    context: "ausbildung",
    salutationStyle: "neutral",
    introStyle: "handwerk_kueche",
    motivationStyle: "qualitaet_tempo",
    strengthStyle: "belastbar_hygienebewusst",
    closingStyle: "gespraech_verfuegbar",
    hasInternship: false,
    hasDocumentsLine: false,
    hasAvailabilityLine: true,
    raw: `Sehr geehrte Damen und Herren,

aus frischen Zutaten mit Handwerk, Timing und Disziplin erstklassige Gerichte zuzubereiten, fasziniert mich am Kochberuf. Ihre Ausbildung mit dem Fokus auf [konkrete Leistung oder Projekt] bietet genau den professionellen Küchenalltag, den ich erlernen möchte.

Mit meinem [Schulabschluss] ([Jahr], [Name der Schule] in [Ort]) bringe ich Ausdauer, Kreativität und hohe Einsatzbereitschaft mit. Ich arbeite gerne praktisch, strukturiert und mit klarem Qualitätsanspruch.

An Ihrer Küche schätze ich besonders [Qualität oder Leistungsspektrum]. Ich möchte Warenkunde, saubere Schnitt- und Gartechniken sowie professionelle Küchenorganisation von erfahrenen Fachkräften erlernen.

Zuverlässigkeit, strikte Hygiene und Ruhe im hektischen Servicegeschäft sind für mich selbstverständlich. Ich füge mich zügig ins Küchenteam ein und halte meinen Posten stets sauber und vorbereitet.

Ein Ausbildungsbeginn ist mir ab [frühestmöglichen Termin] möglich. Über ein persönliches Gespräch freue ich mich sehr.

Mit freundlichen Grüßen`,
  },
  {
    id: "tpl-15-handwerk-bau",
    page: 15,
    title: "Bewerbung um einen Ausbildungsplatz im Handwerk & Bauwesen – Tischler, Maler und Ausbau",
    profession: "Handwerker",
    field: "Handwerk Bauwesen Tischler Schreiner Maler Lackierer Dachdecker Zimmerer Ausbau Montage",
    context: "ausbildung",
    salutationStyle: "neutral",
    introStyle: "handwerk_qualitaet",
    motivationStyle: "werkstoff_praezision",
    strengthStyle: "geschickt_verlaesslich",
    closingStyle: "gespraech_verfuegbar",
    hasInternship: false,
    hasDocumentsLine: false,
    hasAvailabilityLine: true,
    raw: `Sehr geehrte Damen und Herren,

am Ende des Tages auf saubere, dauerhafte Handwerksarbeit zu blicken, ist für mich der beste Antrieb. Ihre Ausbildung im Bereich [konkrete Leistung oder Projekt] passt perfekt zu meinem Wunsch, einen zukunftssicheren Handwerksberuf fundiert zu erlernen.

Meine schulische Grundlage bildet der [Schulabschluss] aus dem Jahr [Jahr] ([Name der Schule], [Ort]). Handwerkliches Geschick, sorgfältiges Messen und zuverlässiges Arbeiten im Team zählen zu meinen Stärken.

An Ihrem Betrieb überzeugt mich [Qualität oder Leistungsspektrum]. Ich möchte Materialkunde, fachgerechte Verarbeitung und den sicheren Umgang mit Maschinen und Werkzeugen praxisnah von Grund auf lernen.

Pünktlichkeit, Ausdauer und Respekt vor Kunden, Material und Arbeitssicherheit sind für mich selbstverständlich. Neue Arbeitsschritte setze ich konzentriert und gewissenhaft um.

Ab [frühestmöglichen Termin] stehe ich für den Ausbildungsstart bereit und freue mich auf ein persönliches Gespräch mit Ihnen.

Mit freundlichen Grüßen`,
  },
  {
    id: "tpl-16-ausbildung-universal",
    page: 16,
    title: "Bewerbung um einen Ausbildungsplatz – Branchenübergreifende Universal-Vorlage",
    profession: "Auszubildender",
    field: "Branchenübergreifend Ausbildung Berufseinstieg Praxis Dienstleistung Technik Handel",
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

eine fundierte Ausbildung mit klarer Praxisnähe und langfristiger Perspektive ist genau der Weg, den ich einschlagen möchte. Ihr Ausbildungsangebot im Bereich [konkrete Leistung oder Projekt] verbindet fachlichen Anspruch mit echtem Praxisbezug und passt ideal zu meinem Ziel.

Mit meinem [Schulabschluss] ([Jahr], [Name der Schule] in [Ort]) bringe ich eine solide Basis und hohe Lernbereitschaft mit. Ich arbeite mich konzentriert in neue Themen ein und verbinde theoretisches Wissen engagiert mit der praktischen Anwendung.

An Ihrem Unternehmen überzeugt mich [Qualität oder Leistungsspektrum]. Ich suche einen verlässlichen Ausbildungsbetrieb, in dem Qualität, klare Anleitung und ein respektvolles Miteinander gelebt werden.

Im Alltag zeichnen mich Pünktlichkeit, Sorgfalt und eine schnelle Auffassungsgabe aus. Ich unterstütze mein Team zuverlässig, nehme Rückmeldungen aktiv auf und übernehme neue Aufgaben motiviert und verantwortungsbewusst.

Ab [frühestmöglichen Termin] bin ich für den Ausbildungsbeginn verfügbar und freue mich auf die Einladung zu einem persönlichen Gespräch.

Mit freundlichen Grüßen`,
  },

  // =========================================================================
  // 17–32: ARBEIT / FESTANSTELLUNG (16 branchenspezifische Profi-Vorlagen)
  // =========================================================================
  {
    id: "tpl-17-arbeit-software-it",
    page: 17,
    title: "Bewerbung als Softwareentwickler / IT-Spezialist – IT, Software & Digitalisierung",
    profession: "Softwareentwickler",
    field: "Softwareentwicklung IT Informatik Programmierung Web Cloud DevOps Daten Digitalisierung",
    context: "erfahrung",
    salutationStyle: "neutral",
    introStyle: "ergebnis_tech",
    motivationStyle: "architektur_mehrwert",
    strengthStyle: "analytisch_eigenstaendig",
    closingStyle: "gespraech_unterlagen",
    hasInternship: false,
    hasDocumentsLine: true,
    hasAvailabilityLine: true,
    raw: `Sehr geehrte Damen und Herren,

verlässliche Software entsteht dort, wo saubere Architektur auf klares Verständnis der fachlichen Anforderungen trifft. Mit meiner praktischen Erfahrung möchte ich Ihr Entwicklungsteam im Bereich [konkrete Leistung oder Projekt] direkt und wirksam unterstützen.

In meiner bisherigen Tätigkeit als [frühere Tätigkeit] habe ich fundierte Praxis in [Berufserfahrung bzw. Qualifikation] aufgebaut. Dabei stand für mich stets im Vordergrund, wartbare Lösungen termingerecht umzusetzen, Fehler nachhaltig zu beheben und eng mit dem Team abzustimmen.

Ihr Unternehmen überzeugt mich durch [Qualität oder Leistungsspektrum]. Besonders reizt mich die Möglichkeit, meine technischen Stärken gezielt in praxisnahe Produkte einzubringen und gemeinsam messbaren Mehrwert zu schaffen.

Ich arbeite strukturiert, eigenständig und lösungsorientiert. Neue Frameworks und bestehende Codebasen erfasse ich zügig, dokumentiere nachvollziehbar und schätze offenes, konstruktives Feedback.

Meine vollständigen Unterlagen finden Sie im Anhang. Ab [frühestmöglichen Termin] stehe ich für einen Einstieg bereit und freue mich auf ein persönliches Gespräch.

Mit freundlichen Grüßen`,
  },
  {
    id: "tpl-18-arbeit-it-support-admin",
    page: 18,
    title: "Bewerbung als IT-Systemadministrator / IT-Support – Infrastruktur & Netzwerke",
    profession: "IT-Systemadministrator",
    field: "IT Systemintegration Administration Support Helpdesk Netzwerk Server Infrastruktur Security",
    context: "erfahrung",
    salutationStyle: "named",
    introStyle: "stabilitaet_support",
    motivationStyle: "betrieb_sichern",
    strengthStyle: "ruhig_serviceorientiert",
    closingStyle: "gespraech_verfuegbar",
    hasInternship: false,
    hasDocumentsLine: false,
    hasAvailabilityLine: true,
    raw: `Sehr geehrter Herr [Nachname],

ein stabiler IT-Betrieb und schneller, kompetenter Support entscheiden jeden Tag über produktives Arbeiten im gesamten Unternehmen. Genau diese Verantwortung übernehme ich gerne in Ihrer ausgeschriebenen Position rund um [konkrete Leistung oder Projekt].

Durch meine bisherige Tätigkeit als [frühere Tätigkeit] bringe ich praxiserprobte Kenntnisse in [Berufserfahrung bzw. Qualifikation] mit. Störungsanalysen, Systempflege und klare Dokumentation gehören ebenso zu meiner Routine wie die freundliche Unterstützung von Anwenderinnen und Anwendern.

An Ihrem Unternehmen schätze ich [Qualität oder Leistungsspektrum]. Ich möchte dazu beitragen, Ihre IT-Systeme zuverlässig verfügbar zu halten und interne Abläufe Schritt für Schritt zu optimieren.

Auch bei zeitkritischen Störungen bleibe ich ruhig, priorisiere sauber und löse Probleme nachhaltig statt nur kurzfristig. Verlässliche Absprachen im Team sind für mich selbstverständlich.

Ab [frühestmöglichen Termin] kann ich Ihr Team verstärken und freue mich auf ein persönliches Gespräch mit Ihnen.

Mit freundlichen Grüßen`,
  },
  {
    id: "tpl-19-arbeit-pflege-gesundheit",
    page: 19,
    title: "Bewerbung als Pflegefachkraft / Pflegehelfer – Pflege, Klinik & Gesundheitswesen",
    profession: "Pflegefachkraft",
    field: "Pflege Gesundheit Medizin Krankenhaus Klinik Altenpflege Pflegehelfer Praxis Betreuung",
    context: "erfahrung",
    salutationStyle: "neutral",
    introStyle: "fachlich_empathisch",
    motivationStyle: "versorgung_qualitaet",
    strengthStyle: "belastbar_zuverlaessig",
    closingStyle: "gespraech_verfuegbar",
    hasInternship: false,
    hasDocumentsLine: false,
    hasAvailabilityLine: true,
    raw: `Sehr geehrte Damen und Herren,

fachliche Sicherheit, Verlässlichkeit und ein würdevoller Umgang mit den anvertrauten Menschen stehen im Mittelpunkt meiner Arbeit. Mit meiner Erfahrung möchte ich Ihr Team im Bereich [konkrete Leistung oder Projekt] tatkräftig und langfristig verstärken.

Als [frühere Tätigkeit] habe ich fundierte Routine in [Berufserfahrung bzw. Qualifikation] gewonnen. Gewissenhafte Versorgung, präzise Dokumentation und eine aufmerksame Beobachtung im Schichtalltag sind für mich gelebter Standard.

An Ihrer Einrichtung überzeugt mich [Qualität oder Leistungsspektrum]. Ich suche ein stabiles, kollegiales Umfeld, in dem hohe Versorgungsqualität und gegenseitige Unterstützung im Team zählen.

Kolleginnen, Kollegen und Vorgesetzte schätzen meine Ruhe in anspruchsvollen Situationen, meine Pünktlichkeit und meine hohe Einsatzbereitschaft. Neue Abläufe übernehme ich sicher und verlässlich.

Ab [frühestmöglichen Termin] stehe ich für einen Einstieg zur Verfügung und freue mich sehr auf ein persönliches Gespräch.

Mit freundlichen Grüßen`,
  },
  {
    id: "tpl-20-arbeit-technik-elektronik",
    page: 20,
    title: "Bewerbung als Elektroniker / Mechatroniker / Servicetechniker – Elektrotechnik & Wartung",
    profession: "Elektroniker",
    field: "Elektrotechnik Elektronik Mechatronik Servicetechniker Wartung Instandhaltung Automatisierung",
    context: "erfahrung",
    salutationStyle: "neutral",
    introStyle: "praxis_sicherheit",
    motivationStyle: "anlagen_zuverlaessig",
    strengthStyle: "eigenstaendig_praezise",
    closingStyle: "gespraech_unterlagen",
    hasInternship: false,
    hasDocumentsLine: true,
    hasAvailabilityLine: true,
    raw: `Sehr geehrte Damen und Herren,

fachgerechte Fehlerdiagnose, sichere Installation und vorausschauende Wartung verhindern kostspielige Ausfälle. Genau diese technische Zuverlässigkeit bringe ich für Ihre Position im Bereich [konkrete Leistung oder Projekt] mit.

In meiner bisherigen Rolle als [frühere Tätigkeit] konnte ich praxisnahe Erfahrung in [Berufserfahrung bzw. Qualifikation] sammeln. Ich bin es gewohnt, nach technischen Unterlagen eigenständig, sauber und unter konsequenter Einhaltung aller Sicherheitsvorschriften zu arbeiten.

Ihr Unternehmen spricht mich besonders durch [Qualität oder Leistungsspektrum] an. Ich schätze klare Arbeitsprozesse und ein professionelles Team, in dem präzise Facharbeit anerkannt wird.

Belastbarkeit, Pünktlichkeit und systematisches Vorgehen zeichnen meinen Arbeitsstil aus. Auch in komplexe Anlagen oder neue Mess- und Prüfverfahren arbeite ich mich schnell und sicher ein.

Meine vollständigen Bewerbungsunterlagen liegen bei. Ab [frühestmöglichen Termin] bin ich einsatzbereit und freue mich auf ein persönliches Gespräch.

Mit freundlichen Grüßen`,
  },
  {
    id: "tpl-21-arbeit-shk-haustechnik",
    page: 21,
    title: "Bewerbung als Anlagenmechaniker SHK / Kälte- & Gebäudetechniker – Haustechnik",
    profession: "Anlagenmechaniker SHK",
    field: "Sanitär Heizung Klima Kältetechnik Haustechnik Gebäudetechnik Versorgungstechnik Montage",
    context: "erfahrung",
    salutationStyle: "neutral",
    introStyle: "handwerk_direkt",
    motivationStyle: "saubere_ausfuehrung",
    strengthStyle: "zupackend_kundenfreundlich",
    closingStyle: "gespraech_verfuegbar",
    hasInternship: false,
    hasDocumentsLine: false,
    hasAvailabilityLine: true,
    raw: `Sehr geehrte Damen und Herren,

saubere Montage, sichere Wartung und zufriedene Kundschaft sind für mich der Maßstab guter Arbeit in der Gebäudetechnik. Mit meiner praktischen Erfahrung möchte ich Ihren Betrieb im Bereich [konkrete Leistung oder Projekt] zuverlässig verstärken.

Durch meine bisherige Tätigkeit als [frühere Tätigkeit] verfüge ich über solide Praxis in [Berufserfahrung bzw. Qualifikation]. Ich arbeite selbstständig nach Plan, achte auf fachgerechte Ausführung und hinterlasse Baustellen und Anlagen ordentlich.

An Ihrem Betrieb überzeugt mich [Qualität oder Leistungsspektrum]. Ich suche eine langfristige Anstellung in einem eingespielten Handwerksteam, in dem Verlässlichkeit und Qualität an erster Stelle stehen.

Ich bin körperlich belastbar, termintreu und trete bei Kundeneinsätzen freundlich und verbindlich auf. Auch bei kurzfristigen Störungen packe ich lösungsorientiert mit an.

Ab [frühestmöglichen Termin] kann ich Ihr Team unterstützen und freue mich auf ein persönliches Gespräch.

Mit freundlichen Grüßen`,
  },
  {
    id: "tpl-22-arbeit-industrie-produktion",
    page: 22,
    title: "Bewerbung als Produktionsmitarbeiter / Industriemechaniker / Maschinenführer – Industrie & Fertigung",
    profession: "Industriemechaniker",
    field: "Produktion Fertigung Industrie Metall Maschinenführer CNC Qualitätskontrolle Schichtarbeit",
    context: "erfahrung",
    salutationStyle: "neutral",
    introStyle: "qualitaet_fertigung",
    motivationStyle: "prozesssicherheit",
    strengthStyle: "sorgfaeltig_ausdauernd",
    closingStyle: "gespraech_verfuegbar",
    hasInternship: false,
    hasDocumentsLine: false,
    hasAvailabilityLine: true,
    raw: `Sehr geehrte Damen und Herren,

hohe Produktqualität, sichere Maschinenbedienung und termingerechte Fertigung verlangen konzentrierte und verlässliche Mitarbeiterinnen und Mitarbeiter. Mit meiner Praxiserfahrung möchte ich Ihre Produktion im Bereich [konkrete Leistung oder Projekt] gezielt verstärken.

In meiner bisherigen Tätigkeit als [frühere Tätigkeit] habe ich fundierte Routine in [Berufserfahrung bzw. Qualifikation] aufgebaut. Das genaue Einhalten von Qualitäts- und Sicherheitsstandards sowie eine zügige, saubere Arbeitsweise gehören zu meinem täglichen Anspruch.

Ihr Unternehmen überzeugt mich durch [Qualität oder Leistungsspektrum]. Ich schätze klar strukturierte Produktionsabläufe und ein verlässliches Team, auf das man sich in jeder Schicht verlassen kann.

Pünktlichkeit, Belastbarkeit und ein wacher Blick für Details zeichnen mich aus. In neue Anlagen, Prüfprozesse oder Fertigungslinien arbeite ich mich rasch und gewissenhaft ein.

Ab [frühestmöglichen Termin] stehe ich für den Einstieg bereit und freue mich auf ein persönliches Kennenlernen.

Mit freundlichen Grüßen`,
  },
  {
    id: "tpl-23-arbeit-handwerk-bau-montage",
    page: 23,
    title: "Bewerbung als Handwerker / Monteur / Kfz- & Baufachkraft – Handwerk & Bau",
    profession: "Handwerker",
    field: "Handwerk Bau Montage Werkstatt Kfz Tischler Maler Metallbau Schlosser Dachdecker",
    context: "erfahrung",
    salutationStyle: "neutral",
    introStyle: "anpacken_qualitaet",
    motivationStyle: "facharbeit_team",
    strengthStyle: "zuverlaessig_eigenstaendig",
    closingStyle: "gespraech_verfuegbar",
    hasInternship: false,
    hasDocumentsLine: false,
    hasAvailabilityLine: true,
    raw: `Sehr geehrte Damen und Herren,

handwerkliches Können zeigt sich an sauberer Ausführung, Termintreue und dem respektvollen Umgang mit Material und Kundschaft. Genau diese Haltung bringe ich für Ihre Position im Bereich [konkrete Leistung oder Projekt] mit.

Als [frühere Tätigkeit] habe ich praktische Erfahrung in [Berufserfahrung bzw. Qualifikation] gesammelt. Ob allein oder im eingespielten Team – ich arbeite zügig, genau und halte vereinbarte Qualitäts- und Sicherheitsvorgaben konsequent ein.

An Ihrem Betrieb spricht mich besonders [Qualität oder Leistungsspektrum] an. Ich suche eine feste, langfristige Aufgabe, bei der ehrliche Facharbeit und gute Zusammenarbeit zählen.

Sie gewinnen mit mir einen pünktlichen, belastbaren und mitdenkenden Mitarbeiter, der Probleme pragmatisch löst und dort anpackt, wo Unterstützung gebraucht wird.

Ab [frühestmöglichen Termin] bin ich einsatzbereit und freue mich auf ein persönliches Gespräch in Ihrem Betrieb.

Mit freundlichen Grüßen`,
  },
  {
    id: "tpl-24-arbeit-lager-logistik",
    page: 24,
    title: "Bewerbung als Lagermitarbeiter / Fachkraft Lagerlogistik – Lager, Versand & Kommissionierung",
    profession: "Lagermitarbeiter",
    field: "Lager Logistik Kommissionierung Versand Wareneingang Stapler Verpackung Bestand",
    context: "erfahrung",
    salutationStyle: "neutral",
    introStyle: "tempo_genauigkeit",
    motivationStyle: "reibungsloser_versand",
    strengthStyle: "belastbar_ordentlich",
    closingStyle: "gespraech_verfuegbar",
    hasInternship: false,
    hasDocumentsLine: false,
    hasAvailabilityLine: true,
    raw: `Sehr geehrte Damen und Herren,

fehlerfreie Kommissionierung, saubere Bestandspflege und pünktlicher Versand sorgen dafür, dass Ihre Kundschaft sich jederzeit auf Sie verlassen kann. Mit meiner praktischen Erfahrung möchte ich Ihr Lagerteam im Bereich [konkrete Leistung oder Projekt] tatkräftig unterstützen.

Durch meine bisherige Tätigkeit als [frühere Tätigkeit] bringe ich sichere Routine in [Berufserfahrung bzw. Qualifikation] mit. Zügiges Arbeiten bei gleichbleibender Sorgfalt und konsequente Beachtung der Arbeitssicherheit sind für mich selbstverständlich.

An Ihrem Unternehmen überzeugt mich [Qualität oder Leistungsspektrum]. Ich schätze klare Lagerstrukturen, verlässliche Absprachen und ein kollegiales Miteinander, in dem jeder seinen Teil zum Tagesziel beiträgt.

Ich bin körperlich belastbar, pünktlich und arbeite mich schnell in neue Scanner-, Lagerverwaltungs- und Versandabläufe ein. Auch in Spitzenzeiten behalte ich die Ruhe und den Überblick.

Ab [frühestmöglichen Termin] kann ich starten und freue mich auf Ihre Einladung zu einem persönlichen Gespräch.

Mit freundlichen Grüßen`,
  },
  {
    id: "tpl-25-arbeit-fahrer-transport",
    page: 25,
    title: "Bewerbung als Berufskraftfahrer / Auslieferungsfahrer – Transport, Spedition & Zustellung",
    profession: "Berufskraftfahrer",
    field: "Fahrer Kraftfahrer Transport Spedition Logistik Auslieferung Kurier Fuhrpark Nahverkehr",
    context: "erfahrung",
    salutationStyle: "neutral",
    introStyle: "sicher_puenktlich",
    motivationStyle: "verlaessliche_touren",
    strengthStyle: "umsichtig_kundenfreundlich",
    closingStyle: "gespraech_verfuegbar",
    hasInternship: false,
    hasDocumentsLine: false,
    hasAvailabilityLine: true,
    raw: `Sehr geehrte Damen und Herren,

sichere Fahrweise, pünktliche Lieferung und ein freundliches Auftreten an der Rampe wie beim Kunden machen einen guten Fahrer aus. Genau mit dieser Zuverlässigkeit bewerbe ich mich auf Ihre Stelle im Bereich [konkrete Leistung oder Projekt].

In meiner bisherigen Tätigkeit als [frühere Tätigkeit] habe ich umfassende Praxis in [Berufserfahrung bzw. Qualifikation] erworben. Termingerechte Tourenabwicklung, sorgfältige Ladungssicherung und pfleglicher Umgang mit dem Fahrzeug gehören zu meiner täglichen Routine.

Ihr Betrieb überzeugt mich durch [Qualität oder Leistungsspektrum]. Ich suche eine langfristige Stelle mit klarer Tourenplanung und einem verlässlichen, fairen Arbeitsumfeld.

Umsicht im Straßenverkehr, Pünktlichkeit und ruhiges Handeln auch bei engem Zeitplan zeichnen mich aus. Lieferpapiere und Übergaben erledige ich ordentlich und vollständig.

Ab [frühestmöglichen Termin] stehe ich zur Verfügung und freue mich auf ein persönliches Kennenlernen.

Mit freundlichen Grüßen`,
  },
  {
    id: "tpl-26-arbeit-gastronomie-hotel",
    page: 26,
    title: "Bewerbung als Mitarbeiter Gastronomie / Service / Hotel – Hotellerie & Gastgewerbe",
    profession: "Servicekraft",
    field: "Gastronomie Hotellerie Service Hotel Empfang Rezeption Restaurant Housekeeping Bedienung",
    context: "erfahrung",
    salutationStyle: "named",
    introStyle: "gastgeber_profis",
    motivationStyle: "service_qualitaet",
    strengthStyle: "aufmerksam_belastbar",
    closingStyle: "gespraech_verfuegbar",
    hasInternship: false,
    hasDocumentsLine: false,
    hasAvailabilityLine: true,
    raw: `Sehr geehrte Frau [Nachname],

herzliche Gastfreundschaft, aufmerksamer Service und reibungslose Abläufe sorgen dafür, dass Gäste gerne wiederkommen. Mit meiner praktischen Erfahrung möchte ich Ihr Team im Bereich [konkrete Leistung oder Projekt] engagiert verstärken.

Durch meine bisherige Tätigkeit als [frühere Tätigkeit] bringe ich wertvolle Praxis in [Berufserfahrung bzw. Qualifikation] mit. Ein souveräner, freundlicher Umgang mit Gästen sowie sauberes und zügiges Arbeiten im Team gehören zu meinen Stärken.

An Ihrem Haus spricht mich besonders [Qualität oder Leistungsspektrum] an. Ich schätze ein gepflegtes Umfeld mit klarem Qualitätsanspruch, in dem Servicefreude und Teamgeist gelebt werden.

Auch bei vollem Haus bleibe ich ruhig, höflich und organisiert. Pünktlichkeit, gepflegtes Auftreten und Verlässlichkeit im Dienstplan sind für mich selbstverständlich.

Ab [frühestmöglichen Termin] kann ich Ihr Team unterstützen und freue mich sehr auf ein persönliches Gespräch.

Mit freundlichen Grüßen`,
  },
  {
    id: "tpl-27-arbeit-kueche-lebensmittel",
    page: 27,
    title: "Bewerbung als Koch / Küchenkraft / Lebensmittelproduktion – Küche & Catering",
    profession: "Koch",
    field: "Küche Koch Küchenhilfe Catering Gastronomie Bäckerei Lebensmittel Systemgastronomie",
    context: "erfahrung",
    salutationStyle: "neutral",
    introStyle: "kueche_routine",
    motivationStyle: "frische_und_tempo",
    strengthStyle: "hygienisch_teamstark",
    closingStyle: "gespraech_verfuegbar",
    hasInternship: false,
    hasDocumentsLine: false,
    hasAvailabilityLine: true,
    raw: `Sehr geehrte Damen und Herren,

gleichbleibend hohe Qualität auf jedem Teller, sauberes Mise en Place und verlässliches Timing im Team sind in der Küche unverzichtbar. Mit meiner Erfahrung möchte ich Ihre Küche im Bereich [konkrete Leistung oder Projekt] tatkräftig verstärken.

Als [frühere Tätigkeit] habe ich praktische Routine in [Berufserfahrung bzw. Qualifikation] aufgebaut. Zügiges, strukturiertes Arbeiten unter strikter Einhaltung der Hygienestandards ist für mich tägliche Selbstverständlichkeit.

An Ihrem Betrieb überzeugt mich [Qualität oder Leistungsspektrum]. Ich suche ein stabiles Küchenteam, in dem sauberes Handwerk, Respekt und Zuverlässigkeit großgeschrieben werden.

Ich bin belastbar, pünktlich und packe an jedem Posten mit an, an dem Unterstützung gebraucht wird. Auch zu Stoßzeiten arbeite ich ruhig, konzentriert und sauber.

Ab [frühestmöglichen Termin] stehe ich für den Einstieg bereit und freue mich auf ein persönliches Gespräch.

Mit freundlichen Grüßen`,
  },
  {
    id: "tpl-28-arbeit-buero-verwaltung",
    page: 28,
    title: "Bewerbung als kaufmännischer Mitarbeiter / Sachbearbeiter – Büro, Verwaltung & Buchhaltung",
    profession: "Kaufmännischer Mitarbeiter",
    field: "Kaufmännisch Büro Verwaltung Sachbearbeitung Buchhaltung Finanzen Assistenz Backoffice Personal",
    context: "erfahrung",
    salutationStyle: "named",
    introStyle: "struktur_praezision",
    motivationStyle: "prozesse_entlasten",
    strengthStyle: "genau_vorausschauend",
    closingStyle: "gespraech_unterlagen",
    hasInternship: false,
    hasDocumentsLine: true,
    hasAvailabilityLine: true,
    raw: `Sehr geehrte Frau [Nachname],

strukturierte Arbeitsabläufe, genaue Dokumentation und verbindliche Kommunikation entlasten den gesamten Betrieb nachhaltig. Genau diese Stärken möchte ich in Ihrer ausgeschriebenen Position im Bereich [konkrete Leistung oder Projekt] einbringen.

In meiner bisherigen Funktion als [frühere Tätigkeit] habe ich fundierte Erfahrung in [Berufserfahrung bzw. Qualifikation] gesammelt. Eigenständige Sachbearbeitung, termingerechte Koordination und ein professioneller Umgang mit Kundinnen, Kunden und Partnern gehören zu meinem Arbeitsalltag.

Besonders überzeugt mich an Ihrem Unternehmen [Qualität oder Leistungsspektrum]. Ich möchte Ihre kaufmännischen Abläufe zuverlässig unterstützen und Verantwortung für saubere Ergebnisse übernehmen.

Ich arbeite vorausschauend, diskret und sehr sorgfältig. In neue digitale Systeme arbeite ich mich rasch ein und setze auch bei parallelen Aufgaben klare Prioritäten.

Meine vollständigen Unterlagen finden Sie im Anhang. Ab [frühestmöglichen Termin] bin ich verfügbar und freue mich auf ein persönliches Gespräch.

Mit freundlichen Grüßen`,
  },
  {
    id: "tpl-29-arbeit-vertrieb-kundenservice",
    page: 29,
    title: "Bewerbung als Kundenberater / Vertriebsmitarbeiter – Vertrieb, Beratung & Kundenservice",
    profession: "Kundenberater",
    field: "Vertrieb Sales Kundenservice Kundenberatung Support Callcenter Beratung Kommunikation",
    context: "erfahrung",
    salutationStyle: "neutral",
    introStyle: "beratung_vertrauen",
    motivationStyle: "kunden_begeistern",
    strengthStyle: "kommunikativ_abschlusssicher",
    closingStyle: "gespraech_verfuegbar",
    hasInternship: false,
    hasDocumentsLine: false,
    hasAvailabilityLine: true,
    raw: `Sehr geehrte Damen und Herren,

gute Beratung hört zuerst genau zu und liefert dann klare, verlässliche Lösungen. Mit meiner kommunikativen Stärke und Praxiserfahrung möchte ich Ihr Team im Bereich [konkrete Leistung oder Projekt] nachhaltig unterstützen.

Durch meine bisherige Tätigkeit als [frühere Tätigkeit] bringe ich wertvolle Erfahrung in [Berufserfahrung bzw. Qualifikation] mit. Ich bin es gewohnt, Anliegen professionell zu klären, Beziehungen langfristig zu pflegen und Vorgänge sauber nachzuhalten.

An Ihrem Unternehmen überzeugt mich [Qualität oder Leistungsspektrum]. Besonders motiviert mich die Aufgabe, Ihre Kundinnen und Kunden kompetent zu begleiten und aktiv zum gemeinsamen Erfolg beizutragen.

Verbindliches Auftreten, Geduld und eine strukturierte Arbeitsweise zeichnen mich aus. Auch bei anspruchsvollen Gesprächen bleibe ich freundlich, sachlich und lösungsorientiert.

Ab [frühestmöglichen Termin] stehe ich für einen Einstieg zur Verfügung und freue mich auf ein persönliches Kennenlernen.

Mit freundlichen Grüßen`,
  },
  {
    id: "tpl-30-arbeit-einzelhandel-verkauf",
    page: 30,
    title: "Bewerbung als Verkäufer / Mitarbeiter Einzelhandel – Handel, Filiale & Kasse",
    profession: "Verkäufer",
    field: "Einzelhandel Verkauf Filiale Kasse Handel Markt Kundenberatung Warenpräsentation",
    context: "erfahrung",
    salutationStyle: "neutral",
    introStyle: "service_filiale",
    motivationStyle: "verkauf_und_ordnung",
    strengthStyle: "freundlich_zuverlaessig",
    closingStyle: "gespraech_verfuegbar",
    hasInternship: false,
    hasDocumentsLine: false,
    hasAvailabilityLine: true,
    raw: `Sehr geehrte Damen und Herren,

freundliche Beratung, gepflegte Verkaufsflächen und zügige Kassenabläufe entscheiden darüber, ob Kundinnen und Kunden gerne wiederkommen. Mit meiner praktischen Erfahrung möchte ich Ihre Filiale im Bereich [konkrete Leistung oder Projekt] zuverlässig verstärken.

In meiner bisherigen Tätigkeit als [frühere Tätigkeit] habe ich sichere Praxis in [Berufserfahrung bzw. Qualifikation] erworben. Ob Kundenberatung, Warenverräumung oder Kassenverantwortung – ich arbeite genau, aufmerksam und serviceorientiert.

Ihr Unternehmen schätze ich besonders für [Qualität oder Leistungsspektrum]. Ich bringe mich gerne in ein eingespieltes Filialteam ein, das Verlässlichkeit und kundenfreundliches Handeln lebt.

Pünktlichkeit, Belastbarkeit und ein offenes, gepflegtes Auftreten sind für mich selbstverständlich. Auch an besucherstarken Tagen behalte ich die Ruhe und ein freundliches Lächeln.

Ab [frühestmöglichen Termin] kann ich Ihr Team verstärken und freue mich auf ein persönliches Gespräch.

Mit freundlichen Grüßen`,
  },
  {
    id: "tpl-31-arbeit-quereinsteiger-einstieg",
    page: 31,
    title: "Bewerbung als Mitarbeiter / Quereinsteiger – Direkteinstieg, Service & Reinigung",
    profession: "Mitarbeiter",
    field: "Quereinsteiger Direkteinstieg Helfer Reinigung Gebäudereinigung Service Hausmeister Assistenz",
    context: "erfahrung",
    salutationStyle: "neutral",
    introStyle: "einsatzstark_direkt",
    motivationStyle: "schnelle_einarbeitung",
    strengthStyle: "puenktlich_gruendlich",
    closingStyle: "gespraech_verfuegbar",
    hasInternship: false,
    hasDocumentsLine: false,
    hasAvailabilityLine: true,
    raw: `Sehr geehrte Damen und Herren,

Verlässlichkeit, Gründlichkeit und die Bereitschaft, vom ersten Tag an tatkräftig mit anzupacken, sind im Arbeitsalltag oft mehr wert als lange Theorie. Genau mit dieser Einstellung bewerbe ich mich auf Ihre Stelle im Bereich [konkrete Leistung oder Projekt].

Aus meiner bisherigen Tätigkeit als [frühere Tätigkeit] bringe ich praktische Erfahrung in [Berufserfahrung bzw. Qualifikation] mit. Ich bin es gewohnt, Aufgaben sorgfältig, termingerecht und selbstständig zu erledigen.

An Ihrem Betrieb spricht mich besonders [Qualität oder Leistungsspektrum] an. Ich suche eine feste, langfristige Beschäftigung in einem respektvollen Team, in dem ordentliche Arbeit geschätzt wird.

Pünktlichkeit, schnelle Einarbeitung und hohe Belastbarkeit zeichnen mich aus. Vorgaben setze ich gewissenhaft um und bleibe auch bei hohem Arbeitsaufkommen ruhig und genau.

Ab [frühestmöglichen Termin] bin ich einsatzbereit und freue mich darauf, Sie in einem persönlichen Gespräch kennenzulernen.

Mit freundlichen Grüßen`,
  },
  {
    id: "tpl-32-arbeit-universal",
    page: 32,
    title: "Bewerbung um eine Festanstellung – Branchenübergreifende Universal-Vorlage",
    profession: "Fachkraft",
    field: "Branchenübergreifend Fachkraft Festanstellung Vollzeit Teilzeit Dienstleistung Projekt Organisation Team",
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

eine Aufgabe, in der ich meine bisherigen Erfahrungen gezielt einsetzen und vom ersten Tag an verlässlichen Mehrwert für das Team schaffen kann, ist genau der nächste Schritt, den ich anstrebe. Ihre Position im Bereich [konkrete Leistung oder Projekt] passt hervorragend zu meinem Profil.

In meiner bisherigen Tätigkeit als [frühere Tätigkeit] habe ich fundierte Praxis in [Berufserfahrung bzw. Qualifikation] aufgebaut. Dabei stand für mich stets im Mittelpunkt, saubere Ergebnisse zu liefern, Abläufe verlässlich mitzutragen und konstruktiv im Team zu arbeiten.

Ihr Unternehmen überzeugt mich durch [Qualität oder Leistungsspektrum]. Ich schätze ein professionelles Arbeitsumfeld mit klaren Zielen, in dem Eigeninitiative und Qualität anerkannt werden.

Ich bringe eine schnelle Auffassungsgabe, hohe Einsatzbereitschaft und eine strukturierte, ruhige Arbeitsweise mit. Neue Anforderungen nehme ich motiviert an und entwickle meine Arbeit stetig weiter.

Meine vollständigen Bewerbungsunterlagen liegen dieser Nachricht bei. Ab [frühestmöglichen Termin] stehe ich zur Verfügung und freue mich auf ein persönliches Gespräch.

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
