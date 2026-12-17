import { describe, expect, it } from "vitest";
import { candidateProfileSchema } from "@/lib/bewerbung-schema";
import { computeMatch } from "@/lib/opportunities/matching";
import {
  canonicalLanguageName,
  parseCefrLevel,
  parseEducationLevel,
} from "@/lib/opportunities/matching/text";
import { resolveMatchTier } from "@/components/match-badge";
import { dictionaries, SUPPORTED_LANGUAGES } from "@/lib/i18n/dictionaries";
import type { Opportunity } from "@/lib/opportunities/types";

const { candidateProfileFixture } = await import("./helpers");

function makeOpportunity(overrides: Partial<Opportunity> = {}): Opportunity {
  return {
    id: "arbeitsagentur:REC-1",
    provider: "arbeitsagentur",
    external_id: "REC-1",
    source_name: "Bundesagentur für Arbeit",
    source_url: "https://example.test/rec-1",
    source_type: "official_source",
    additional_sources: [],
    source_ids: [],
    enrichment: null,
    application_url: null,
    aggregator_url: null,
    title: "Ausbildung zum/zur Kaufmann/Kauffrau im E-Commerce (m/w/d)",
    goal: "ausbildung",
    stellenangebotsart: "AUSBILDUNG",
    company_name: "Muster Commerce GmbH",
    company_url: null,
    location: "10115 Berlin",
    location_detail: null,
    distance_km: null,
    latitude: null,
    longitude: null,
    profession: "Kaufmann/-frau - E-Commerce",
    alternative_professions: [],
    description: null,
    tasks: [],
    requirements: [],
    employment_type: null,
    home_office: null,
    career_change_friendly: null,
    salary: null,
    training_type: "AUSBILDUNG",
    education_requirement: { raw: "MITTLERE REIFE", level: "intermediate" },
    valid_from: null,
    application_deadline: null,
    posted_at: null,
    updated_at: null,
    retrieved_at: "2026-12-17T10:00:00.000Z",
    contact: { person: "Frau Weber", email: "jobs@muster-commerce.de", phone: null },
    required_skills: [],
    preferred_skills: [],
    required_languages: ["Deutsch B2"],
    extracted_keywords: [],
    match: null,
    ...overrides,
  };
}

describe("Upgraded Match engine & multilingual UI", () => {
  it("matches German gender-neutral profession titles as exact role matches", () => {
    const profile = candidateProfileSchema.parse({
      ...candidateProfileFixture(),
      goal: "ausbildung",
      target_roles: [
        { role: "Kaufmann im E-Commerce", reason: "user", source: "user_provided" },
      ],
      education: [
        {
          school: "Lycée",
          university: null,
          degree: "Baccalauréat",
          field_of_study: null,
          graduation_year: "2024",
          education_level: "Baccalauréat",
          source: "user_provided",
        },
      ],
      languages: [
        {
          language: "Deutsch",
          level: "B2",
          level_is_inferred: false,
          source: "user_provided",
        },
      ],
      preferences: {
        ...candidateProfileFixture().preferences,
        preferred_job_titles: [],
        preferred_locations: ["Berlin"],
      },
    });

    const result = computeMatch(profile, makeOpportunity());
    const roleDim = result.dimensions.find((d) => d.id === "role");
    const eduDim = result.dimensions.find((d) => d.id === "education");
    const langDim = result.dimensions.find((d) => d.id === "languages");

    expect(roleDim?.status).toBe("match");
    expect(roleDim?.contribution).toBe(1);
    expect(eduDim?.status).toBe("match");
    expect(langDim?.status).toBe("match");
    expect(result.status).toBe("complete");
    expect(result.score).toBeGreaterThanOrEqual(90);
  });

  it("handles umlaut-folded fluent German, language synonyms, and international education levels", () => {
    expect(parseCefrLevel("fließend")).toBe(6);
    expect(parseCefrLevel("verhandlungssicher")).toBe(6);
    expect(canonicalLanguageName("Französisch")).toBe("french");
    expect(canonicalLanguageName("Türkisch")).toBe("turkish");
    expect(canonicalLanguageName("Allemand")).toBe("german");
    expect(parseEducationLevel("Baccalauréat")).toBe("university");
    expect(parseEducationLevel("بكالوريا")).toBe("university");
    expect(parseEducationLevel("Licence Informatique")).toBe("university");
  });

  it("maps Match scores to the expected visual tier colors", () => {
    expect(resolveMatchTier(92).key).toBe("strong");
    expect(resolveMatchTier(80).key).toBe("strong");
    expect(resolveMatchTier(72).key).toBe("good");
    expect(resolveMatchTier(52).key).toBe("fair");
    expect(resolveMatchTier(28).key).toBe("low");
  });

  it("defines all Match UI tier, dimension, and directHint keys across all 4 languages", () => {
    const dimKeys = [
      "goal",
      "role",
      "education",
      "skills",
      "experience",
      "languages",
      "location",
      "relocation",
      "remote",
      "employment",
      "training_type",
      "preferences",
    ] as const;

    for (const lang of SUPPORTED_LANGUAGES) {
      const dash = dictionaries[lang].dash as unknown as {
        sections: { recommended: { directHint?: string } };
        matchUi: {
          strong?: string;
          good?: string;
          fair?: string;
          low?: string;
          dims?: Record<string, string>;
        };
      };
      expect(dash.sections.recommended.directHint, `${lang} directHint`).toBeTruthy();
      expect(dash.matchUi.strong, `${lang} strong`).toBeTruthy();
      expect(dash.matchUi.good, `${lang} good`).toBeTruthy();
      expect(dash.matchUi.fair, `${lang} fair`).toBeTruthy();
      expect(dash.matchUi.low, `${lang} low`).toBeTruthy();
      for (const dim of dimKeys) {
        expect(dash.matchUi.dims?.[dim], `${lang} dim ${dim}`).toBeTruthy();
      }
    }
  });
});
