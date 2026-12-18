import { describe, expect, it } from "vitest";
import { selectBestCoverLetterTemplate } from "@/lib/auto-bewerb/letter-template-match";
import {
  buildDeterministicTemplateLetter,
  polishGermanCoverLetter,
} from "@/lib/auto-bewerb/letter-fallback";
import {
  buildFallbackSummary,
  mergeTailoredCvDocument,
  polishTailoredSummary,
} from "@/lib/auto-bewerb/tailored-cv";
import { cvEmpty } from "@/lib/templates/cv";
import type { AdExtract } from "@/lib/auto-bewerb/schema";
import type { CandidateProfile } from "@/lib/bewerbung-schema";

describe("Step 5: 32 German HR-grade templates (16 Ausbildung + 16 Arbeit) & HR Quality Polish Guard", () => {
  it("matches diverse Arbeit job sectors to their dedicated Arbeit templates (pages 17–32)", () => {
    const cases = [
      { jobTitle: "Softwareentwickler TypeScript", expectedId: "tpl-17-arbeit-software-it" },
      { jobTitle: "Pflegefachkraft Krankenhaus", expectedId: "tpl-19-arbeit-pflege-gesundheit" },
      { jobTitle: "Anlagenmechaniker SHK Heizung", expectedId: "tpl-21-arbeit-shk-haustechnik" },
      { jobTitle: "Lagermitarbeiter Kommissionierung", expectedId: "tpl-24-arbeit-lager-logistik" },
      { jobTitle: "Berufskraftfahrer Nahverkehr", expectedId: "tpl-25-arbeit-fahrer-transport" },
      { jobTitle: "Verkäufer Einzelhandel Filiale", expectedId: "tpl-30-arbeit-einzelhandel-verkauf" },
    ];

    for (const c of cases) {
      const matched = selectBestCoverLetterTemplate({
        jobTitle: c.jobTitle,
        occupation: c.jobTitle,
        adRaw: `Festanstellung in Vollzeit: ${c.jobTitle}`,
        contactPerson: "",
        hasInternshipExperience: false,
        forcedContext: "erfahrung",
      }).template;
      expect(matched.context).toBe("erfahrung");
      expect(matched.page).toBeGreaterThanOrEqual(17);
      expect(matched.id, c.jobTitle).toBe(c.expectedId);
    }
  });

  it("polishGermanCoverLetter eliminates clichés, weak Konjunktiv, job-board noise, Probearbeitstag, and Arbeit-mode Ausbildung leaks", () => {
    const noisy = [
      "Sehr geehrte Damen und Herren,",
      "",
      "Hiermit bewerbe ich mich um einen Ausbildungsplatz als ***Lagermitarbeiter (m/w/d)*** bei Logistik Nord GmbH. {{company_reference}}",
      "",
      "Gerne stehe ich auch für einen Probearbeitstag zur Verfügung.",
      "",
      "Über eine Einladung zu einem persönlichen Gespräch würde ich mich sehr freuen.",
      "",
      "Mit freundlichen Grüßen",
      "",
      "Mustapha Drif",
    ].join("\n");

    const polished = polishGermanCoverLetter(noisy, {
      applicationMode: "arbeit",
      candidateName: "Mustapha Drif",
    });

    expect(polished).not.toMatch(/hiermit bewerbe ich mich/i);
    expect(polished).not.toMatch(/würde ich mich/i);
    expect(polished).not.toMatch(/probearbeit/i);
    expect(polished).not.toMatch(/ausbildungsplatz/i);
    expect(polished).not.toContain("(m/w/d)");
    expect(polished).not.toContain("***");
    expect(polished).not.toContain("{{company_reference}}");
    expect(polished).toContain("freue ich mich sehr");
    expect(polished).toContain("Logistik Nord GmbH");
  });

  it("deterministic fallback produces clean, mode-accurate German letters for both Arbeit and Ausbildung", () => {
    const profile: CandidateProfile = {
      candidate: { full_name: "Mustapha Drif", location: "Casablanca" },
      education: [{ degree: "Abitur", school: "Lycée Technique", graduation_year: "2022" }],
      experience: [{ job_title: "Servicetechniker", company: "Atlas Kälte", type: "work", responsibilities: ["Wartung von Klimaanlagen"] }],
      skills: { technical: ["Kältetechnik", "Wartung"], it: ["MS Office"], software_tools: [] },
      languages: [{ language: "Deutsch", level: "B2" }],
    } as unknown as CandidateProfile;

    const extract: AdExtract = {
      company: "Nordkälte GmbH",
      jobTitle: "***Anlagenmechaniker SHK (m/w/d)*** ab sofort",
      occupation: "Anlagenmechaniker SHK",
      location: "Hamburg",
      startDate: "01.09.2026",
      contactPerson: "",
      responsibilities: ["Installation und Wartung moderner Wärmepumpen"],
      technicalSkills: ["Kältetechnik"],
      requiredQualifications: [],
      preferredQualifications: [],
      softSkills: [],
      languageRequirements: ["Deutsch B2"],
      educationRequirement: "",
      requestedDocuments: [],
      applicationMethod: "per E-Mail",
      applicationEmail: "jobs@nordkaelte.de",
      companyNotes: ["moderne Wärmepumpen- und Kältetechnik in Norddeutschland"],
      missingOrAmbiguous: [],
    } as unknown as AdExtract;

    const jobTpl = selectBestCoverLetterTemplate({
      jobTitle: extract.jobTitle,
      occupation: extract.occupation,
      adRaw: "",
      contactPerson: "",
      hasInternshipExperience: false,
      forcedContext: "erfahrung",
    }).template;

    const letter = buildDeterministicTemplateLetter({
      template: jobTpl,
      extract,
      analysis: { matched: [{ requirement: "Kältetechnik" }], transferable: [], missing: [] },
      profile,
      candidateName: "Mustapha Drif",
      applyingFromAbroad: true,
    });

    expect(letter).toContain("Nordkälte GmbH");
    expect(letter).toContain("Deutschkenntnisse (B2)");
    expect(letter).not.toContain("(m/w/d)");
    expect(letter).not.toContain("***");
    expect(letter).not.toMatch(/ausbildungsplatz|probearbeit|würde ich mich/i);
  });
});

describe("Step 4: Recruiter-grade CV PROFIL polish & ATS-first skill ordering (template untouched)", () => {
  it("polishTailoredSummary strips noisy job-board markers and isolates Arbeit mode", () => {
    const cleaned = polishTailoredSummary(
      "Abschluss: Motivierter Bewerber für eine Ausbildung als ***Elektroniker (m/w/d)*** bei Elektro Süd.",
      "arbeit",
    );
    expect(cleaned).not.toContain("Abschluss:");
    expect(cleaned).not.toContain("(m/w/d)");
    expect(cleaned).not.toContain("***");
    expect(cleaned).not.toMatch(/ausbildung/i);
    expect(cleaned).toContain("Position als Elektroniker bei Elektro Süd");
  });

  it("buildFallbackSummary cleans noisy job-board prefixes cleanly", () => {
    const cv = cvEmpty();
    cv.personal.gender = "male";
    cv.skills = ["Kältetechnik"];
    const summary = buildFallbackSummary(cv, {
      occupation: "***Ausbildung 2027 zum Anlagenmechaniker SHK (m/w/d)*** Praktikum möglich",
      company: "Hanse Klima GmbH",
      applicationMode: "ausbildung",
    });
    expect(summary).toContain("Ausbildung als Anlagenmechaniker SHK bei Hanse Klima GmbH");
    expect(summary).not.toContain("***");
    expect(summary).not.toContain("(m/w/d)");
    expect(summary).not.toContain("Praktikum möglich");
  });

  it("mergeTailoredCvDocument floats ad-matching verified skills to the top for ATS 6-second scan while keeping templateId & personal data untouched", () => {
    const original = cvEmpty();
    original.templateId = "classic-serif";
    original.personal.fullName = "Mustapha Drif";
    original.skills = ["Kundenbetreuung", "MS Office", "Kältetechnik", "Schaltpläne lesen"];

    const merged = mergeTailoredCvDocument({
      original,
      generated: {
        ...original,
        templateId: "modern", // must be ignored (platform keeps original template)
        summary: "Motivierter Bewerber für Anlagenmechaniker (m/w/d) bei Nordkälte GmbH mit Kältetechnik und Schaltpläne lesen.",
        skills: ["Kundenbetreuung", "MS Office", "Kältetechnik", "Schaltpläne lesen"],
      },
      profileText: "Mustapha Drif. Kenntnisse: Kundenbetreuung, MS Office, Kältetechnik, Schaltpläne lesen.",
      ad: {
        skillTerms: ["Kältetechnik", "Schaltpläne lesen"],
        summaryContext: {
          occupation: "Anlagenmechaniker",
          company: "Nordkälte GmbH",
          applicationMode: "arbeit",
        },
      },
    });

    expect(merged).not.toBeNull();
    expect(merged!.templateId).toBe("classic-serif");
    expect(merged!.summary).not.toContain("(m/w/d)");
    // Ad-relevant verified skills float to positions 0 & 1!
    expect(merged!.skills.slice(0, 2)).toEqual(["Kältetechnik", "Schaltpläne lesen"]);
    // All other verified skills remain preserved
    expect(merged!.skills).toContain("MS Office");
    expect(merged!.skills).toContain("Kundenbetreuung");
  });
});
