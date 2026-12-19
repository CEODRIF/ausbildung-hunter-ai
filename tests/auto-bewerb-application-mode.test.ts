import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  AUTO_BEWERB_EMAIL_TEMPLATES,
  getEmailTemplatesForMode,
} from "@/lib/auto-bewerb/email-templates";
import { buildDeterministicEmailDraft } from "@/lib/auto-bewerb/email-fallback";
import {
  buildAutoBewerbCvBatchPrompt,
  buildAutoBewerbCvPrompt,
  buildAutoBewerbEmailTemplatePrompt,
  buildAutoBewerbLetterBatchPrompt,
  buildAutoBewerbLetterPrompt,
} from "@/lib/auto-bewerb/prompts";
import { selectBestCoverLetterTemplate } from "@/lib/auto-bewerb/letter-template-match";
import { buildFallbackSummary } from "@/lib/auto-bewerb/tailored-cv";
import { cvEmpty } from "@/lib/templates/cv";
import type { AdExtract } from "@/lib/auto-bewerb/schema";

const SAMPLE_EXTRACT: AdExtract = {
  jobTitle: "Anlagenmechaniker SHK",
  occupation: "Anlagenmechaniker SHK",
  company: "Nordkälte Technik GmbH",
  companyAddress: "Hafenstraße 1, 20457 Hamburg",
  location: "Hamburg",
  startDate: "01.08.2026",
  applicationDeadline: "",
  requiredQualifications: ["Teamfähigkeit"],
  preferredQualifications: [],
  technicalSkills: ["Kälteanlagen"],
  softSkills: ["Zuverlässigkeit"],
  languageRequirements: ["Deutsch B2"],
  educationRequirement: "Mittlere Reife",
  responsibilities: ["Wartung von Kälteanlagen"],
  requestedDocuments: ["Lebenslauf"],
  applicationMethod: "per E-Mail",
  contactPerson: "",
  applicationEmail: "jobs@nordkaelte.de",
  companyNotes: [],
  missingOrAmbiguous: [],
} as unknown as AdExtract;

describe("Ausbildung vs. Arbeit / Job mode (Steps 1, 4, 5, 6)", () => {
  it("template matcher switches between Ausbildung (1–16) and Arbeit/Erfahrung (17–20) via forcedContext", () => {
    const ausb = selectBestCoverLetterTemplate({
      jobTitle: SAMPLE_EXTRACT.jobTitle,
      occupation: SAMPLE_EXTRACT.occupation,
      adRaw: "Wir suchen einen Mitarbeiter für Kälteanlagen.",
      contactPerson: "",
      hasInternshipExperience: false,
      forcedContext: "ausbildung",
    }).template;
    const job = selectBestCoverLetterTemplate({
      jobTitle: SAMPLE_EXTRACT.jobTitle,
      occupation: SAMPLE_EXTRACT.occupation,
      adRaw: "Wir bieten eine Ausbildung zum Anlagenmechaniker SHK.",
      contactPerson: "",
      hasInternshipExperience: false,
      forcedContext: "erfahrung",
    }).template;

    expect(ausb.context).toBe("ausbildung");
    expect(ausb.page).toBeLessThanOrEqual(16);
    expect(job.context).toBe("erfahrung");
    expect(job.page).toBeGreaterThanOrEqual(17);
  });

  it("CV fallback summary switches cleanly between Ausbildung and Job (never mentions Ausbildung in Job mode)", () => {
    const baseCv = cvEmpty();
    baseCv.personal.gender = "male";
    baseCv.skills = ["Kälteanlagen", "Schaltpläne lesen"];

    const ausbSummary = buildFallbackSummary(baseCv, {
      occupation: "Anlagenmechaniker SHK",
      company: "Nordkälte Technik GmbH",
      applicationMode: "ausbildung",
    });
    const jobSummary = buildFallbackSummary(baseCv, {
      occupation: "Anlagenmechaniker SHK",
      company: "Nordkälte Technik GmbH",
      applicationMode: "arbeit",
    });

    expect(ausbSummary).toContain("eine Ausbildung als Anlagenmechaniker SHK");
    expect(jobSummary).toContain("eine Position als Anlagenmechaniker SHK");
    expect(jobSummary).not.toMatch(/ausbildung/i);
  });

  it("CV and Cover Letter single & batch prompts explicitly enforce Arbeit/Festanstellung when arbeit mode is active", () => {
    const cvSingle = buildAutoBewerbCvPrompt({
      extract: SAMPLE_EXTRACT,
      analysis: null,
      adRaw: "Stellenanzeige",
      profileText: "KANDIDATENPROFIL",
      templateId: "classic",
      applicationMode: "arbeit",
    });
    const cvBatch = buildAutoBewerbCvBatchPrompt({
      profileText: "KANDIDATENPROFIL",
      companies: [{ companyId: "c1", extract: SAMPLE_EXTRACT, analysis: null, adRaw: "Anzeige" }],
      applicationMode: "arbeit",
    });
    const jobTemplate = selectBestCoverLetterTemplate({
      jobTitle: SAMPLE_EXTRACT.jobTitle,
      occupation: SAMPLE_EXTRACT.occupation,
      adRaw: "",
      contactPerson: "",
      hasInternshipExperience: false,
      forcedContext: "erfahrung",
    }).template;
    const letterSingle = buildAutoBewerbLetterPrompt({
      profileText: "KANDIDATENPROFIL",
      adFenced: "AD",
      extract: SAMPLE_EXTRACT,
      analysis: null,
      candidateName: "Mustapha Drif",
      template: jobTemplate,
      applicationMode: "arbeit",
    });
    const letterBatch = buildAutoBewerbLetterBatchPrompt({
      profileText: "KANDIDATENPROFIL",
      candidateName: "Mustapha Drif",
      companies: [{ companyId: "c1", extract: SAMPLE_EXTRACT, analysis: null, adRaw: "AD", template: jobTemplate }],
      applicationMode: "arbeit",
    });

    expect(cvSingle).toContain("REGULÄRE ARBEITSSTELLE / FESTANSTELLUNG");
    expect(cvBatch).toContain("REGULÄRE ARBEITSSTELLE / FESTANSTELLUNG");
    expect(letterSingle).toContain("REGULÄRE ARBEITSSTELLE / FESTANSTELLUNG");
    expect(letterBatch).toContain("REGULÄRE ARBEITSSTELLE / FESTANSTELLUNG");
  });

  it("Step 6 email templates & fallback cover both Ausbildung and Arbeit with modern cliché-free German", () => {
    const ausbPresets = getEmailTemplatesForMode("ausbildung");
    const jobPresets = getEmailTemplatesForMode("arbeit");
    expect(ausbPresets.length).toBe(6);
    expect(jobPresets.length).toBe(6);
    expect(AUTO_BEWERB_EMAIL_TEMPLATES.length).toBe(12);

    for (const preset of AUTO_BEWERB_EMAIL_TEMPLATES) {
      expect(preset.subject).toContain("{{position}}");
      expect(preset.body).toContain("{{greeting}}");
      expect(preset.body).toContain("{{company_name}}");
      expect(preset.body).toContain("{{candidate_name}}");
      expect(preset.body).not.toMatch(/hiermit bewerbe ich mich|probearbeit|probetag/i);
      if (preset.mode === "arbeit") {
        expect(preset.subject).not.toMatch(/ausbildung/i);
        expect(preset.body).not.toMatch(/ausbildung/i);
      }
    }

    const fallbackJob = buildDeterministicEmailDraft({
      profile: null,
      sharedAttachmentNames: [],
      applicationMode: "arbeit",
    });
    const fallbackAusb = buildDeterministicEmailDraft({
      profile: null,
      sharedAttachmentNames: [],
      applicationMode: "ausbildung",
    });
    expect(fallbackJob.subject).not.toMatch(/ausbildung/i);
    expect(fallbackJob.body).not.toMatch(/ausbildung|hiermit bewerbe ich mich/i);
    expect(fallbackAusb.subject).toMatch(/Ausbildungsplatz/);
    expect(fallbackAusb.body).not.toMatch(/hiermit bewerbe ich mich/i);

    const jobEmailPrompt = buildAutoBewerbEmailTemplatePrompt({
      sharedAttachmentNames: [],
      applicationMode: "arbeit",
      applyingFromAbroad: true,
    });
    expect(jobEmailPrompt).toContain("REGULÄRE ARBEITSSTELLE / FESTANSTELLUNG");
    expect(jobEmailPrompt).toContain("Umzugsbereitschaft nach Deutschland");

    const fallbackAbroadEmail = buildDeterministicEmailDraft({
      profile: null,
      sharedAttachmentNames: [],
      applicationMode: "ausbildung",
      applyingFromAbroad: true,
    });
    expect(fallbackAbroadEmail.body).toContain("Umzug nach Deutschland");
    expect(fallbackAbroadEmail.body).toContain("Online- oder Telefongespräch");
  });

  it("applyingFromAbroad adds dignified relocation readiness to cover letters (AI prompts + fallback)", async () => {
    const { buildDeterministicTemplateLetter } = await import("@/lib/auto-bewerb/letter-fallback");
    const tpl = selectBestCoverLetterTemplate({
      jobTitle: SAMPLE_EXTRACT.jobTitle,
      occupation: SAMPLE_EXTRACT.occupation,
      adRaw: "",
      contactPerson: "",
      hasInternshipExperience: false,
    }).template;

    const letterPrompt = buildAutoBewerbLetterPrompt({
      profileText: "KANDIDATENPROFIL",
      adFenced: "AD",
      extract: SAMPLE_EXTRACT,
      analysis: null,
      candidateName: "Mustapha Drif",
      template: tpl,
      applyingFromAbroad: true,
    });
    expect(letterPrompt).toContain("BEWERBUNG AUS DEM AUSLAND");
    expect(letterPrompt).toContain("Umzugsbereitschaft nach Deutschland");

    const batchPrompt = buildAutoBewerbLetterBatchPrompt({
      profileText: "KANDIDATENPROFIL",
      candidateName: "Mustapha Drif",
      companies: [{ companyId: "c1", extract: SAMPLE_EXTRACT, analysis: null, adRaw: "AD", template: tpl }],
      applyingFromAbroad: true,
    });
    expect(batchPrompt).toContain("BEWERBUNG AUS DEM AUSLAND");

    const fallbackText = buildDeterministicTemplateLetter({
      template: tpl,
      extract: SAMPLE_EXTRACT,
      analysis: null,
      profile: {
        candidate: { full_name: "Mustapha Drif", contact: {} },
        education: [],
        experience: [],
        skills: { technical: [], software_tools: [], marketing: [], it: [], soft: [] },
        languages: [{ language: "Deutsch", level: "B2" }],
        certifications: [],
      } as never,
      candidateName: "Mustapha Drif",
      applyingFromAbroad: true,
    });
    expect(fallbackText).toContain("Umzug nach Deutschland");
    expect(fallbackText).toContain("B2");
  });

  it("diversityKey rotates deterministically across templates for multiple companies in the same field", () => {
    const picked = new Set<string>();
    for (let i = 1; i <= 12; i++) {
      const sel = selectBestCoverLetterTemplate({
        jobTitle: "Ausbildung Pflegefachmann",
        occupation: "Pflegefachmann",
        adRaw: "Ausbildung in der Pflege im Krankenhaus.",
        contactPerson: "",
        hasInternshipExperience: false,
        forcedContext: "ausbildung",
        diversityKey: `company-pflege-${i}`,
      }).template;
      expect(sel.context).toBe("ausbildung");
      expect(sel.salutationStyle).toBe("neutral");
      picked.add(sel.id);
    }
    expect(picked.size).toBeGreaterThanOrEqual(2);
    // Same diversityKey always selects the exact same template (deterministic).
    const first = selectBestCoverLetterTemplate({
      jobTitle: "Ausbildung Pflegefachmann",
      occupation: "Pflegefachmann",
      adRaw: "Ausbildung in der Pflege im Krankenhaus.",
      contactPerson: "",
      hasInternshipExperience: false,
      forcedContext: "ausbildung",
      diversityKey: "company-pflege-1",
    }).template.id;
    const second = selectBestCoverLetterTemplate({
      jobTitle: "Ausbildung Pflegefachmann",
      occupation: "Pflegefachmann",
      adRaw: "Ausbildung in der Pflege im Krankenhaus.",
      contactPerson: "",
      hasInternshipExperience: false,
      forcedContext: "ausbildung",
      diversityKey: "company-pflege-1",
    }).template.id;
    expect(first).toBe(second);
  });

  it("export-pdf route uses Job-appropriate fallback subject (Fachkraft) for Job cover letters", () => {
    const src = readFileSync("src/app/api/auto-bewerb/export-pdf/route.ts", "utf8");
    expect(src).toContain('const fallbackRole = isJobLetter ? "Fachkraft" : "Auszubildende:r";');
  });

  it("all new mode, abroad, & email preset i18n keys exist in all 4 languages", () => {
    const dict = readFileSync("src/lib/i18n/dictionaries.ts", "utf8");
    for (const key of [
      "modeSelectorTitle",
      "modeAusbildung",
      "modeJob",
      "modeAusbildungHint",
      "modeJobHint",
      "emailDraftAusbildungButton",
      "emailDraftJobButton",
      "emailPresetsTitle",
      "abroadToggleLabel",
      "abroadToggleHint",
    ]) {
      expect(dict.split(`${key}:`).length - 1, key).toBeGreaterThanOrEqual(4);
    }
  });
});
