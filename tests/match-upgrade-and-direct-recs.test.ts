import { afterEach, describe, expect, it, vi } from "vitest";
import { candidateProfileSchema } from "@/lib/bewerbung-schema";
import { computeMatch } from "@/lib/opportunities/matching";
import {
  computeSmartMatch,
  extractOpportunitySignals,
} from "@/lib/opportunities/matching/smart-match";
import {
  applySmartMatchBatch,
  clearAiMatchCacheForTests,
  resolveGeminiMatchKeys,
} from "@/lib/opportunities/matching/ai-match-assistant";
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

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  clearAiMatchCacheForTests();
});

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

  it("fixes the flat 61% bug on scanner-extracted profiles and differentiates offers cleanly", () => {
    // Reproduces the exact user scenario: scanner-saved profile with ai_extracted fields
    // living abroad / in another city, open to relocating to Germany.
    const scannerProfile = candidateProfileSchema.parse({
      ...candidateProfileFixture(),
      goal: "ausbildung",
      target_roles: [
        { role: "Kaufmann im E-Commerce", reason: "cv", source: "ai_extracted" },
      ],
      education: [
        {
          school: "Lycée",
          university: null,
          degree: "Baccalauréat",
          field_of_study: null,
          graduation_year: "2023",
          education_level: "Baccalauréat",
          source: "ai_extracted",
        },
      ],
      skills: {
        technical: ["MS Office", "E-Commerce", "Excel"],
        soft: ["Teamfähigkeit", "Kommunikation"],
        tools: [],
      },
      languages: [
        { language: "Deutsch", level: "B2", level_is_inferred: false, source: "ai_extracted" },
      ],
      preferences: {
        ...candidateProfileFixture().preferences,
        preferred_job_titles: [],
        preferred_locations: ["Casablanca"],
        willing_to_relocate: true,
      },
    });

    const strongOffer = makeOpportunity({
      id: "arbeitsagentur:STRONG",
      location: "88085 Langenargen",
      description:
        "Wir suchen Auszubildende mit Mittlerer Reife, MS Office, E-Commerce, Teamfähigkeit und Deutsch B2.",
      required_skills: [],
      required_languages: [],
    });
    const weakOffer = makeOpportunity({
      id: "arbeitsagentur:WEAK",
      title: "Ausbildung zum Koch / zur Köchin (m/w/d)",
      profession: "Koch/Köchin",
      location: "88085 Langenargen",
      description:
        "Du arbeitest in unserer Hotelküche. Führerschein Klasse B und Deutsch C1 erforderlich.",
      required_skills: [],
      required_languages: [],
    });

    const strongScore = computeSmartMatch(scannerProfile, strongOffer);
    const weakScore = computeSmartMatch(scannerProfile, weakOffer);

    expect(strongScore.status).toBe("complete");
    expect(weakScore.status).toBe("complete");
    // Previously BOTH would collapse near ~61%; now strong is >= 90 and weak is clearly lower.
    expect(strongScore.score as number).toBeGreaterThanOrEqual(90);
    expect(weakScore.score as number).toBeLessThan(65);
    expect((strongScore.score as number) - (weakScore.score as number)).toBeGreaterThanOrEqual(25);
  });

  it("extracts skills, languages, and school requirements from free-text descriptions", () => {
    const bare = makeOpportunity({
      education_requirement: null,
      required_skills: [],
      required_languages: [],
      description:
        "Voraussetzung ist die Mittlere Reife, gute MS Office Kenntnisse, Excel, Teamfähigkeit sowie Deutsch B2 und Englisch.",
    });
    const enriched = extractOpportunitySignals(bare);
    expect(enriched.education_requirement?.level).toBe("intermediate");
    expect(enriched.required_skills).toEqual(
      expect.arrayContaining(["MS Office", "Excel", "Teamfähigkeit"]),
    );
    expect(enriched.required_languages).toEqual(
      expect.arrayContaining(["Deutsch B2", "Englisch B1"]),
    );
  });

  it("uses unused GEMINI_API_KEY in a single batched call, fails over on 429, caches hits, and enforces hard education caps", async () => {
    vi.stubEnv("GEMINI_API_KEY", "test-primary-gemini-key");
    vi.stubEnv("GEMINI_SMART_INPUT_API_KEY", "test-backup-gemini-key");
    expect(resolveGeminiMatchKeys()).toEqual([
      "test-primary-gemini-key",
      "test-backup-gemini-key",
    ]);

    const profile = candidateProfileSchema.parse({
      ...candidateProfileFixture(),
      goal: "ausbildung",
      target_roles: [
        { role: "Kaufmann im E-Commerce", reason: "user", source: "user_provided" },
      ],
      education: [
        {
          school: "Hauptschule",
          university: null,
          degree: "Hauptschulabschluss",
          field_of_study: null,
          graduation_year: "2024",
          education_level: "Hauptschulabschluss",
          source: "user_provided",
        },
      ],
      languages: [
        { language: "Deutsch", level: "B2", level_is_inferred: false, source: "user_provided" },
      ],
      preferences: {
        ...candidateProfileFixture().preferences,
        preferred_job_titles: [],
      },
    });

    const normalOffer = makeOpportunity({
      id: "arbeitsagentur:AI-1",
      education_requirement: { raw: "HAUPTSCHULABSCHLUSS", level: "basic" },
    });
    const abiturOnlyOffer = makeOpportunity({
      id: "arbeitsagentur:AI-2",
      education_requirement: { raw: "ABITUR", level: "university" },
    });

    const fetchMock = vi.fn(async (url: string | URL) => {
      const s = String(url);
      if (s.includes("test-primary-gemini-key")) {
        return new Response("rate limited", { status: 429 });
      }
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      matches: [
                        {
                          id: "arbeitsagentur:AI-1",
                          score: 94,
                          role_fit: "match",
                          education_fit: "match",
                          skills_fit: "match",
                          languages_fit: "match",
                          reasons: ["Exakter Beruf: Kaufmann im E-Commerce", "Deutsch B2 erfüllt"],
                          gaps: [],
                        },
                        {
                          id: "arbeitsagentur:AI-2",
                          score: 88, // AI tries high score, but deterministic education cap MUST clamp <= 30
                          role_fit: "match",
                          education_fit: "mismatch",
                          skills_fit: "partial",
                          languages_fit: "match",
                          reasons: ["Passender Beruf"],
                          gaps: ["Abitur erforderlich"],
                        },
                      ],
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const first = await applySmartMatchBatch(
      profile,
      [normalOffer, abiturOnlyOffer],
      { allowAi: true },
    );

    expect(first[0].match?.ai_assisted).toBe(true);
    expect(first[0].match?.score).toBeGreaterThanOrEqual(88);
    expect(first[0].match?.reasons).toContain("Exakter Beruf: Kaufmann im E-Commerce");

    // Hard education mismatch guardrail preserved even when AI scores high.
    expect(first[1].match?.ai_assisted).toBe(true);
    expect(first[1].match?.score).toBeLessThanOrEqual(30);
    expect(first[1].match?.gaps).toContain("Abitur erforderlich");

    // Primary key 429 + backup key 200 = 2 calls on cold cache.
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Second call hits L1 cache in 0ms with ZERO extra Gemini requests.
    const second = await applySmartMatchBatch(
      profile,
      [normalOffer, abiturOnlyOffer],
      { allowAi: true },
    );
    expect(second[0].match?.score).toBe(first[0].match?.score);
    expect(fetchMock).toHaveBeenCalledTimes(2);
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

  it("defines all Match UI tier, aiBadge, dimension, and directHint keys across all 4 languages", () => {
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
          aiBadge?: string;
          strong?: string;
          good?: string;
          fair?: string;
          low?: string;
          dims?: Record<string, string>;
        };
      };
      expect(dash.sections.recommended.directHint, `${lang} directHint`).toBeTruthy();
      expect(dash.matchUi.aiBadge, `${lang} aiBadge`).toBeTruthy();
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
