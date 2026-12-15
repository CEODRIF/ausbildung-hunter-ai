import { describe, expect, it } from "vitest";
import { buildFallbackSummary, genderOccupation } from "@/lib/auto-bewerb/tailored-cv";
import { cvEmpty } from "@/lib/templates/cv";

const ctx = { occupation: "Medizinische/r Fachangestellte/r (m/w/d)", company: "Klinik Nord" };

function cvWith(gender?: "male" | "female") {
  const cv = cvEmpty();
  cv.personal.fullName = "Max Muster";
  if (gender) cv.personal.gender = gender;
  cv.skills = ["Kältetechnik", "Klimatechnik"];
  return cv;
}

describe("PROFIL fallback — professional, gendered wording", () => {
  it("genders the occupation and drops (m/w/d)", () => {
    expect(genderOccupation(ctx.occupation, "male")).toBe("Medizinischer Fachangestellter");
    expect(genderOccupation(ctx.occupation, "female")).toBe("Medizinische Fachangestellte");
    expect(genderOccupation(ctx.occupation)).toBe("Medizinische/r Fachangestellte/r");
  });

  it("male / female / neutral openers; never the name or 'Bewerber:in'", () => {
    const m = buildFallbackSummary(cvWith("male"), ctx);
    const f = buildFallbackSummary(cvWith("female"), ctx);
    const n = buildFallbackSummary(cvWith(), ctx);
    expect(m).toContain("Motivierter und zuverlässiger Bewerber");
    expect(m).toContain("Ausbildung als Medizinischer Fachangestellter bei Klinik Nord");
    expect(f).toContain("Motivierte und zuverlässige Bewerberin");
    expect(f).toContain("Ausbildung als Medizinische Fachangestellte");
    expect(n).toContain("auf der Suche nach einer Ausbildung als Medizinische/r Fachangestellte/r bei Klinik Nord");
    for (const text of [m, f, n]) {
      expect(text).not.toContain("Bewerber:in");
      expect(text).not.toContain("Max Muster");
      expect(text).not.toContain("Abschluss:");
      expect(text).toContain("Strukturierte Arbeitsweise, Verantwortungsbewusstsein und hohe Lernbereitschaft");
      expect(text.length).toBeLessThanOrEqual(420);
    }
    expect(n).not.toMatch(/Bewerberin|Bewerber\b/);
  });

  it("empty candidate without a target position yields an empty text", () => {
    expect(buildFallbackSummary(cvEmpty(), {})).toBe("");
  });
});
