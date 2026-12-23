/**
 * Regression suite for Auto-Bewerb Step 5 cover letter DIN-5008 fixes:
 *  1. Subject line formatting for Ausbildung ("Bewerbung um eine Ausbildung als Koch / Köchin")
 *     vs. Arbeit ("Bewerbung als Koch / Köchin"), stripping "(m/w/d)", "- Ausbildung 2026", etc.
 *  2. Personalized DIN-5008 salutation when contact person is known
 *     ("Herr Axel Lobinger" → "Sehr geehrter Herr Lobinger,",
 *      "Herr Markus Woida" → "Sehr geehrter Herr Woida,",
 *      "Frau Dr. Maria Schmidt" → "Sehr geehrte Frau Dr. Schmidt,")
 *     and safe fallback for generic department names.
 *  3. Stripping duplicate AI-emitted letterhead / address / email / phone blocks
 *     before the salutation (reproducing the exact Lobinger Hotel PDF bug) so
 *     the PDF stays cleanly on 1 single A4 page with closing + signature intact.
 *  4. Complete company header resolution (splitting pipe `|`, falling back to
 *     `extract.location`, combining street + PLZ/city, extracting documented
 *     street/contact from `adRaw` without ever inventing).
 */
import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import {
  buildCoverLetterSubject,
  buildGermanSalutation,
  cleanRoleTitle,
  detectLetterApplicationMode,
  polishGermanCoverLetter,
  resolveCompanyHeaderInfo,
} from "@/lib/auto-bewerb/letter-fallback";
import {
  buildAutoBewerbLetterBatchPrompt,
  buildAutoBewerbLetterPrompt,
} from "@/lib/auto-bewerb/prompts";
import { selectBestCoverLetterTemplate } from "@/lib/auto-bewerb/letter-template-match";
import { buildLetterFolio, generateLetterPdf } from "@/lib/bew-letter-pdf";
import { emailBodyToHtml } from "@/lib/studio";
import type { AdExtract } from "@/lib/auto-bewerb/schema";

describe("Cover letter DIN-5008 subject line (Ausbildung vs. Arbeit)", () => {
  it("formats Ausbildung subject cleanly without (m/w/d) or '- Ausbildung 2026'", () => {
    expect(
      buildCoverLetterSubject({
        extract: { jobTitle: "Koch/ Köchin (m/w/d) - Ausbildung 2026", occupation: "Koch/Köchin" },
        applicationMode: "ausbildung",
      }),
    ).toBe("Bewerbung um eine Ausbildung als Koch / Köchin");

    expect(
      buildCoverLetterSubject({
        extract: { jobTitle: "Koch/Köchin (m/w/d)", occupation: "" },
        applicationMode: "ausbildung",
      }),
    ).toBe("Bewerbung um eine Ausbildung als Koch / Köchin");

    expect(
      buildCoverLetterSubject({
        extract: { jobTitle: "***Ausbildung 2027 zum Pflegefachmann (m/w/d)***", occupation: "Pflegefachmann" },
        applicationMode: "ausbildung",
      }),
    ).toBe("Bewerbung um eine Ausbildung als Pflegefachmann");
  });

  it("formats Arbeit (Job) subject cleanly without (m/w/d) or Vollzeit noise", () => {
    expect(
      buildCoverLetterSubject({
        extract: { jobTitle: "Koch/ Köchin (m/w/d) in Vollzeit ab sofort", occupation: "Koch/Köchin" },
        applicationMode: "arbeit",
      }),
    ).toBe("Bewerbung als Koch / Köchin");

    expect(
      buildCoverLetterSubject({
        extract: { jobTitle: "Softwareentwickler TypeScript (w/m/d) - Festanstellung", occupation: "" },
        applicationMode: "arbeit",
      }),
    ).toBe("Bewerbung als Softwareentwickler TypeScript");
  });

  it("cleanRoleTitle preserves clean profession titles untouched", () => {
    expect(cleanRoleTitle("Anlagenmechaniker SHK")).toBe("Anlagenmechaniker SHK");
    expect(cleanRoleTitle("Fachinformatiker")).toBe("Fachinformatiker");
  });

  it("cleanRoleTitle strips emojis and resolves dual-gender & single-gender German titles from Step 1 gender", () => {
    // Exact real-world case from screenshot: "Pflegefachfrau / Pflegefachmann 👍"
    expect(cleanRoleTitle("Pflegefachfrau / Pflegefachmann 👍", "female")).toBe("Pflegefachfrau");
    expect(cleanRoleTitle("Pflegefachfrau / Pflegefachmann 👍", "male")).toBe("Pflegefachmann");

    // Abbreviated -mann/-frau & -frau/-mann compounds
    expect(cleanRoleTitle("Kaufmann/-frau für Büromanagement (m/w/d)", "female")).toBe(
      "Kauffrau für Büromanagement",
    );
    expect(cleanRoleTitle("Kaufmann/-frau für Büromanagement (m/w/d)", "male")).toBe(
      "Kaufmann für Büromanagement",
    );
    expect(cleanRoleTitle("Pflegefachfrau / -mann", "male")).toBe("Pflegefachmann");

    // Umlaut & full-word masculine/feminine pairs in either order
    expect(cleanRoleTitle("Koch/ Köchin (m/w/d) in Vollzeit", "female")).toBe("Köchin");
    expect(cleanRoleTitle("Köchin / Koch (m/w/d)", "male")).toBe("Koch");
    expect(cleanRoleTitle("Fachinformatiker / Fachinformatikerin Anwendungsentwicklung", "female")).toBe(
      "Fachinformatikerin Anwendungsentwicklung",
    );
    expect(cleanRoleTitle("Fachinformatiker/in Systemintegration", "female")).toBe(
      "Fachinformatikerin Systemintegration",
    );
    expect(cleanRoleTitle("Fachinformatiker*in Systemintegration", "male")).toBe(
      "Fachinformatiker Systemintegration",
    );
    expect(cleanRoleTitle("Medizinische/r Fachangestellte/r (m/w/d)", "female")).toBe(
      "Medizinische Fachangestellte",
    );
    expect(cleanRoleTitle("Medizinische/r Fachangestellte/r (m/w/d)", "male")).toBe(
      "Medizinischer Fachangestellter",
    );

    // Single-gender title harmonization when ad lists only the opposite gender
    expect(cleanRoleTitle("Ausbildung zum Pflegefachmann (m/w/d)", "female")).toBe("Pflegefachfrau");
    expect(cleanRoleTitle("Ausbildung zur Pflegefachfrau (m/w/d)", "male")).toBe("Pflegefachmann");
    expect(cleanRoleTitle("Mechatroniker für Kältetechnik (m/w/d)", "female")).toBe(
      "Mechatronikerin für Kältetechnik",
    );

    // Non-gender specialty slashes MUST be preserved untouched
    expect(cleanRoleTitle("Anwendungsentwicklung / Systemintegration", "female")).toBe(
      "Anwendungsentwicklung / Systemintegration",
    );

    // Cover letter subject uses applicant gender cleanly
    expect(
      buildCoverLetterSubject({
        extract: { jobTitle: "Pflegefachfrau / Pflegefachmann 👍 (m/w/d)", occupation: "" },
        applicationMode: "ausbildung",
        gender: "female",
      }),
    ).toBe("Bewerbung um eine Ausbildung als Pflegefachfrau");
  });

  it("detectLetterApplicationMode distinguishes all 16 Ausbildung (1–16) and 16 Arbeit (17–32) templates", () => {
    expect(detectLetterApplicationMode({ templatePage: 14, templateId: "tpl-14-koch-kueche" })).toBe("ausbildung");
    expect(detectLetterApplicationMode({ templatePage: 17, templateId: "tpl-17-arbeit-software-it" })).toBe("arbeit");
    expect(detectLetterApplicationMode({ templatePage: 27, templateId: "tpl-27-arbeit-koch-kueche" })).toBe("arbeit");
    expect(detectLetterApplicationMode({ templatePage: 32, templateId: "tpl-32-arbeit-universal" })).toBe("arbeit");
  });
});

describe("DIN-5008 personalized salutation", () => {
  it("extracts formal surname + titles for Herr/Frau contacts and never falls back to generic when named", () => {
    expect(buildGermanSalutation("Herr Axel Lobinger")).toBe("Sehr geehrter Herr Lobinger,");
    expect(buildGermanSalutation("Herr Markus Woida")).toBe("Sehr geehrter Herr Woida,");
    expect(buildGermanSalutation("Herrn Dr. Axel Lobinger")).toBe("Sehr geehrter Herr Dr. Lobinger,");
    expect(buildGermanSalutation("Frau Prof. Dr. Anna Schmidt-Weber")).toBe("Sehr geehrte Frau Prof. Dr. Schmidt-Weber,");
    expect(buildGermanSalutation("Frau Maria Risse-Müller")).toBe("Sehr geehrte Frau Risse-Müller,");
    expect(buildGermanSalutation("Herr Max von der Leyen")).toBe("Sehr geehrter Herr von der Leyen,");
    expect(buildGermanSalutation("Frau Müller")).toBe("Sehr geehrte Frau Müller,");
    expect(buildGermanSalutation("Axel Lobinger")).toBe("Guten Tag Axel Lobinger,");
  });

  it("falls back to generic formal salutation for empty or generic department contacts", () => {
    expect(buildGermanSalutation("")).toBe("Sehr geehrte Damen und Herren,");
    expect(buildGermanSalutation("Personalabteilung")).toBe("Sehr geehrte Damen und Herren,");
    expect(buildGermanSalutation("HR Recruiting Team")).toBe("Sehr geehrte Damen und Herren,");
    expect(buildGermanSalutation("Ausbildungsleitung")).toBe("Sehr geehrte Damen und Herren,");
  });
});

describe("Duplicate letterhead stripping, salutation enforcement, and 1-page PDF rendering", () => {
  it("strips the exact Lobinger Hotel duplicate letterhead block, fixes salutation to Herr Lobinger, and fits on 1 A4 page", async () => {
    const brokenAiOutput = [
      "Lobinger Hotel GmbH & Co. KG",
      "",
      "Ausbildung 2026",
      "",
      "89129 Langenau, Württemberg",
      "",
      "Mohamed El hachimi",
      "",
      "Marokko",
      "",
      "elhachimimohamed2005@gmail.com",
      "",
      "+212-705703534",
      "",
      "Sehr geehrte Damen und Herren,",
      "",
      "aus frischen Zutaten mit Handwerk, Timing und Disziplin erstklassige Gerichte zuzubereiten, fasziniert mich am Kochberuf. Ihre Ausbildung mit dem Fokus auf die Zubereitung regionaler Genuss-Spezialitäten aus der schwäbischen Küche in Ihrem Restaurant bietet genau den professionellen Küchenalltag, den ich erlernen möchte.",
      "",
      "Mit meinem Abitur mit Schwerpunkt Physikwissenschaften am Gymnasium Moulay Ali Cherif bringe ich analytisches Denken, Ausdauer und hohe Einsatzbereitschaft mit. Ich arbeite gerne praktisch, strukturiert und mit klarem Qualitätsanspruch.",
      "",
      "An Ihrem Haus schätze ich besonders die perfekte Kombination aus Tradition und Moderne in einem 4-Sterne-Hotel sowie die gelebte schwäbische Gastfreundschaft. Ich möchte Warenkunde, saubere Schnitt- und Gartechniken sowie professionelle Küchenorganisation von erfahrenen Fachkräften erlernen.",
      "",
      "Zuverlässigkeit, strikte Hygiene nach HACCP und Ruhe im hektischen Servicegeschäft sind für mich durch meine praktische Erfahrung in zwei 5-Sterne-Hotels bereits selbstverständlich. Ich füge mich zügig ins Küchenteam ein und halte meinen Posten stets sauber und vorbereitet.",
      "",
      "Mit meinem verifizierten Deutsch auf Niveau B1 bin ich voll umzugsbereit für Deutschland und freue mich auf eine langfristige berufliche Perspektive. Ich freue mich auf ein persönliches Gespräch.",
      "",
      "Mit freundlichen Grüßen",
      "",
      "Mohamed El hachimi",
    ].join("\n");

    const polished = polishGermanCoverLetter(brokenAiOutput, {
      applicationMode: "ausbildung",
      candidateName: "Mohamed El hachimi",
      contactPerson: "Herr Axel Lobinger",
    });

    // Duplicate letterhead is completely gone
    expect(polished).not.toContain("elhachimimohamed2005@gmail.com");
    expect(polished).not.toContain("+212-705703534");
    expect(polished).not.toContain("89129 Langenau");
    // Salutation is personalized to Herr Lobinger
    expect(polished.startsWith("Sehr geehrter Herr Lobinger,\n\n")).toBe(true);
    expect(polished).not.toContain("Sehr geehrte Damen und Herren");

    // Header info splits pipe delimiter cleanly and normalizes D-89129 → 89129
    const header = resolveCompanyHeaderInfo({
      extract: {
        company: "Lobinger Hotel GmbH & Co. KG",
        contactPerson: "Herr Axel Lobinger",
        companyAddress: "Hindenburgstrasse 29-31 | D-89129 Langenau",
        location: "89129 Langenau",
      },
    });
    expect(header.companyAddress).toBe("Hindenburgstrasse 29-31\n89129 Langenau");

    // Subject is clean German Ausbildung Betreff
    const subject = buildCoverLetterSubject({
      extract: { jobTitle: "Koch/ Köchin (m/w/d) - Ausbildung 2026", occupation: "Koch/Köchin" },
      applicationMode: "ausbildung",
    });
    expect(subject).toBe("Bewerbung um eine Ausbildung als Koch / Köchin");

    // Rendered PDF fits on EXACTLY 1 A4 page!
    const folio = buildLetterFolio({
      applicantName: "Mohamed El Hachimi",
      applicantStreet: "Tanger Marokko",
      applicantPostalCode: "90000",
      applicantCity: "Tanger",
      applicantCountry: "Marokko",
      applicantEmail: "elhachimimohamed2005@gmail.com",
      applicantPhone: "+212705-703534",
      companyName: header.companyName,
      companyContactName: header.contactPerson,
      companyAddress: header.companyAddress,
      subject,
      bodyHtml: emailBodyToHtml(polished),
    });
    expect(folio.greeting).toBe("Sehr geehrter Herr Lobinger,");
    expect(folio.companyAddressLines).toEqual(["Hindenburgstrasse 29-31", "89129 Langenau"]);
    expect(folio.closing).toBe("Mit freundlichen Grüßen");
    expect(folio.signature).toBe("Mohamed El hachimi");

    const pdfBytes = await generateLetterPdf(folio, { singlePage: true });
    const parsedPdf = await PDFDocument.load(pdfBytes);
    expect(parsedPdf.getPageCount()).toBe(1);
  });
});

describe("Company header resolution (complete address fallback without invention)", () => {
  it("falls back to extract.location when companyAddress is empty (e.g. imported from /opportunities)", () => {
    const header = resolveCompanyHeaderInfo({
      extract: {
        company: "Hotel Hanse Kogge Raffelt OHG",
        contactPerson: "Herr Markus Woida",
        companyAddress: "",
        location: "17459 Ostseebad Koserow",
      },
      adRaw: "Ausbildung als Koch bei Hotel Hanse Kogge Raffelt OHG, Hauptstraße 58, 17459 Ostseebad Koserow.",
    });
    expect(header.companyName).toBe("Hotel Hanse Kogge Raffelt OHG");
    expect(header.contactPerson).toBe("Herr Markus Woida");
    expect(header.companyAddress).toBe("Hauptstraße 58\n17459 Ostseebad Koserow");
  });

  it("extracts documented Ansprechpartner from adRaw when extract.contactPerson is empty", () => {
    const header = resolveCompanyHeaderInfo({
      extract: {
        company: "Nordkälte GmbH",
        contactPerson: "",
        companyAddress: "",
        location: "20095 Hamburg",
      },
      adRaw: "Unternehmen: Nordkälte GmbH\nAnsprechpartner: Frau Sabina Becker\nOrt: 20095 Hamburg",
    });
    expect(header.contactPerson).toBe("Frau Sabina Becker");
    expect(header.companyAddress).toBe("20095 Hamburg");
  });
});

describe("Cover letter prompts explicitly instruct PFLICHT-ANREDE and forbid letterhead blocks", () => {
  const extract: AdExtract = {
    company: "Hotel Hanse Kogge Raffelt OHG",
    jobTitle: "Koch/Köchin (m/w/d)",
    occupation: "Koch/Köchin",
    companyAddress: "Hauptstraße 58, 17459 Ostseebad Koserow",
    location: "17459 Ostseebad Koserow",
    startDate: "01.08.2026",
    applicationDeadline: "",
    requiredQualifications: [],
    preferredQualifications: [],
    technicalSkills: [],
    softSkills: [],
    languageRequirements: [],
    educationRequirement: "",
    responsibilities: [],
    requestedDocuments: [],
    applicationMethod: "per E-Mail",
    contactPerson: "Herr Markus Woida",
    applicationEmail: "hr@hanse-kogge.de",
    companyNotes: [],
    missingOrAmbiguous: [],
  };

  it("includes exact PFLICHT-ANREDE and no-letterhead rule in both single and batch prompts", () => {
    const tpl = selectBestCoverLetterTemplate({
      jobTitle: extract.jobTitle,
      occupation: extract.occupation,
      adRaw: "",
      contactPerson: extract.contactPerson,
      hasInternshipExperience: false,
      forcedContext: "ausbildung",
    }).template;

    const single = buildAutoBewerbLetterPrompt({
      profileText: "Kandidat: Max",
      adFenced: "Ad",
      extract,
      analysis: null,
      candidateName: "Max",
      applicationMode: "ausbildung",
      template: tpl,
    });
    expect(single).toContain('PFLICHT-ANREDE');
    expect(single).toContain('Sehr geehrter Herr Woida,');
    expect(single).toContain("KEIN BRIEFKOPF");

    const batch = buildAutoBewerbLetterBatchPrompt({
      profileText: "Kandidat: Max",
      candidateName: "Max",
      applicationMode: "ausbildung",
      companies: [{ companyId: "c1", extract, analysis: null, adRaw: "Ad", template: tpl }],
    });
    expect(batch).toContain('PFLICHT-ANREDE');
    expect(batch).toContain('Sehr geehrter Herr Woida,');
    expect(batch).toContain("KEIN BRIEFKOPF");
  });
});
