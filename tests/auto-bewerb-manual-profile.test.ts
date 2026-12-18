import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { candidateProfileSchema } from "@/lib/bewerbung-schema";
import {
  createEmptyManualProfile,
  validateManualProfile,
} from "@/lib/auto-bewerb/manual-profile";
import { importCandidateProfileToCv } from "@/lib/templates/cv";
import { formatProfileForPrompt } from "@/lib/templates/cover-letter";

function buildCompleteManualProfile() {
  const p = createEmptyManualProfile();
  p.candidate.full_name = "Saifeddine Fennani";
  p.candidate.gender = "male";
  p.candidate.contact.email = "fennanisaifeddin@gmail.com";
  p.candidate.contact.phone = "+212 701-217861";
  p.candidate.current_location = "Casablanca, Marokko";
  p.candidate.location = "Casablanca, Marokko";
  p.candidate.nationality = "Marokkaner";
  p.candidate.date_of_birth = "06/10/2002";
  p.candidate.driving_license = "Klasse B";
  p.target_roles = [
    { role: "Kälte- und Klimatechniker", reason: "user_provided", source: "user_provided" },
  ];
  p.summary =
    "Ich bin Saifeddine Fennani, 24 Jahre alt und komme aus Marokko. Als ausgebildeter Kälte- und Klimatechniker verfüge ich über mehr als drei Jahre Berufserfahrung.";
  p.experience = [
    {
      job_title: "Kälte- und Klimatechniker",
      company: "Primus Cooling",
      location: "Casablanca",
      start_date: "07/2025",
      end_date: "10/2025",
      responsibilities: [
        "Installation, Wartung und Reparatur von Klimaanlagen",
        "Befüllung von Klimaanlagen mit Kältemittel",
      ],
      type: "employment",
      source: "user_provided",
    },
  ];
  p.education = [
    {
      school: "El Mansour Dahbi",
      university: "El Mansour Dahbi",
      degree: "Hauptschulabschluss",
      field_of_study: null,
      location: null,
      start_date: "2021",
      graduation_year: "2022",
      description: "Schulische Schwerpunkte: Mathematik, Physik, Chemie.",
      education_level: null,
      source: "user_provided",
    },
  ];
  p.skills.technical = ["Kälteanlagen", "Klimatechnik", "Störungsdiagnose"];
  p.skills.soft = ["Teamfähigkeit", "Zuverlässigkeit"];
  p.languages = [
    { language: "Deutsch", level: "B1", level_is_inferred: false, source: "user_provided" },
    { language: "Arabisch", level: "Muttersprache", level_is_inferred: false, source: "user_provided" },
  ];
  return p;
}

describe("Step 1 manual CV profile", () => {
  it("rejects an empty manual profile and lists all missing mandatory fields", () => {
    const empty = createEmptyManualProfile();
    const res = validateManualProfile(empty);
    expect(res.valid).toBe(false);
    expect(res.completedSections).toBe(0);
    expect(res.totalSections).toBe(6);
    expect(res.missing).toEqual(
      expect.arrayContaining([
        "full_name",
        "professional_title",
        "gender",
        "email",
        "phone",
        "location",
        "nationality",
        "date_of_birth",
        "driving_license",
        "summary",
        "experience",
        "education",
        "skills",
        "languages",
      ]),
    );
  });

  it("accepts a complete manual profile and parses through candidateProfileSchema", () => {
    const profile = buildCompleteManualProfile();
    const parsed = candidateProfileSchema.safeParse(profile);
    expect(parsed.success).toBe(true);
    const res = validateManualProfile(profile);
    expect(res.valid).toBe(true);
    expect(res.missing).toEqual([]);
    expect(res.completedSections).toBe(6);
  });

  it("maps every manual profile field into CvDocument and AI prompt text", () => {
    const profile = buildCompleteManualProfile();
    const cv = importCandidateProfileToCv(profile);
    expect(cv.personal.fullName).toBe("Saifeddine Fennani");
    expect(cv.personal.professionalTitle).toBe("Kälte- und Klimatechniker");
    expect(cv.personal.nationality).toBe("Marokkaner");
    expect(cv.personal.dateOfBirth).toBe("06/10/2002");
    expect(cv.personal.drivingLicense).toBe("Klasse B");
    expect(cv.summary).toContain("Kälte- und Klimatechniker");
    expect(cv.experience[0]?.location).toBe("Casablanca");
    expect(cv.education[0]?.start).toBe("2021");
    expect(cv.education[0]?.end).toBe("2022");
    expect(cv.education[0]?.description).toContain("Mathematik");

    const promptText = formatProfileForPrompt(profile);
    expect(promptText).toContain("Staatsangehörigkeit: Marokkaner");
    expect(promptText).toContain("Geburtsdatum: 06/10/2002");
    expect(promptText).toContain("Führerschein: Klasse B");
    expect(promptText).toContain("Profil:");
  });

  it("links Step 1 to the Bewerbung Scanner (no duplicate form or cv-analyze) while keeping optional photo upload", () => {
    const step1 = readFileSync(
      resolve(process.cwd(), "src/components/auto-bewerb/step1-cv.tsx"),
      "utf8",
    );
    expect(step1).not.toContain("/api/auto-bewerb/cv-analyze");
    expect(step1).toContain('href="/bewerbung-scanner"');
    expect(step1).toContain("scannerOpenButton");
    expect(step1).toContain("/api/auto-bewerb/profile-photo");
  });
});
