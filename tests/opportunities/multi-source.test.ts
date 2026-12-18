import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ADZUNA_PROVIDER,
  ARBEITNOW_PROVIDER,
  JOOBLE_PROVIDER,
  fetchAdzunaOpportunities,
  fetchArbeitnowOpportunities,
  fetchJoobleOpportunities,
  fetchSecondaryOpportunities,
  isSecondaryProviderKey,
  mergeOpportunitiesWithDedupe,
  resolveSecondaryOpportunity,
} from "@/lib/opportunities/providers/multi-source";
import { OpportunityNotFoundError } from "@/lib/opportunities/providers/arbeitsagentur";
import {
  normalizeSearchParams,
  searchParamsSchema,
  type Opportunity,
} from "@/lib/opportunities/types";

function makeParams(overrides: Partial<Record<string, unknown>> = {}) {
  return normalizeSearchParams(
    searchParamsSchema.parse({
      goal: "arbeit",
      ...overrides,
    }),
  );
}

function makePrimaryOffer(over: Partial<Opportunity> = {}): Opportunity {
  return {
    id: "arbeitsagentur:10000-111111-S",
    provider: "arbeitsagentur",
    external_id: "10000-111111-S",
    source_name: "Bundesagentur für Arbeit – Jobbörse",
    source_url: "https://www.arbeitsagentur.de/jobsuche/jobdetail/10000-111111-S",
    source_type: "official_source",
    additional_sources: [],
    application_url: "https://www.arbeitsagentur.de/jobsuche/jobdetail/10000-111111-S",
    aggregator_url: null,
    title: "Softwareentwickler (m/w/d)",
    goal: "arbeit",
    stellenangebotsart: "1",
    company_name: "Alpha Tech GmbH",
    company_url: null,
    location: "10115 Berlin",
    location_detail: {
      city: "Berlin",
      region: "Berlin",
      country: "Deutschland",
      postal_code: "10115",
    },
    distance_km: null,
    latitude: null,
    longitude: null,
    profession: "Softwareentwickler",
    alternative_professions: [],
    description: "Entwicklung von Webanwendungen.",
    tasks: [],
    requirements: [],
    employment_type: "Vollzeit",
    home_office: null,
    career_change_friendly: null,
    salary: null,
    training_type: null,
    education_requirement: null,
    valid_from: null,
    application_deadline: null,
    posted_at: "2026-12-17T08:00:00.000Z",
    updated_at: "2026-12-17T08:00:00.000Z",
    retrieved_at: "2026-12-18T08:00:00.000Z",
    contact: null,
    required_skills: [],
    preferred_skills: [],
    required_languages: [],
    extracted_keywords: [],
    enrichment: null,
    source_ids: ["arbeitsagentur"],
    match: null,
    ...over,
  };
}

describe("multi-source German job providers", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.restoreAllMocks();
    delete process.env.ADZUNA_APP_ID;
    delete process.env.ADZUNA_APP_KEY;
    delete process.env.JOOBLE_API_KEY;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.unstubAllGlobals();
  });

  it("identifies secondary provider keys accurately", () => {
    expect(isSecondaryProviderKey("arbeitnow:slug-1")).toBe(true);
    expect(isSecondaryProviderKey("adzuna:12345")).toBe(true);
    expect(isSecondaryProviderKey("jooble:abc")).toBe(true);
    expect(isSecondaryProviderKey("arbeitsagentur:10000-111111-S")).toBe(false);
    expect(isSecondaryProviderKey("invalid-key")).toBe(false);
  });

  it("Arbeitnow fetches German jobs, extracts emails from HTML, classifies Ausbildung vs Arbeit, and filters by keyword/city", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL) => {
        const url = String(input);
        if (url.includes("page=2")) {
          return { ok: true, json: async () => ({ data: [] }) };
        }
        return {
          ok: true,
          json: async () => ({
            data: [
              {
                slug: "fachinformatiker-ausbildung-berlin-1",
                company_name: "Nordic Cloud GmbH",
                title: "Ausbildung Fachinformatiker Anwendungsentwicklung",
                description:
                  "<p>Bewirb dich per E-Mail an bewerbung@nordic-cloud.de!</p>",
                remote: false,
                url: "https://www.arbeitnow.com/jobs/companies/nordic/fachinformatiker-ausbildung-berlin-1",
                tags: ["Ausbildung", "IT"],
                job_types: ["Vollzeit"],
                location: "Berlin, Germany",
                created_at: Math.floor(Date.now() / 1000) - 3600,
              },
              {
                slug: "senior-backend-munich-2",
                company_name: "Bavaria Systems AG",
                title: "Backend Engineer TypeScript",
                description: "<p>Send CV to jobs@bavaria-systems.de</p>",
                remote: true,
                url: "https://www.arbeitnow.com/jobs/companies/bavaria/senior-backend-munich-2",
                tags: ["Software Development"],
                job_types: ["Full time"],
                location: "München",
                created_at: Math.floor(Date.now() / 1000) - 7200,
              },
            ],
          }),
        };
      }),
    );

    const ausbildungRes = await fetchArbeitnowOpportunities(
      makeParams({ goal: "ausbildung", keyword: "Fachinformatiker", location: "Berlin" }),
    );
    expect(ausbildungRes.items).toHaveLength(1);
    expect(ausbildungRes.items[0].provider).toBe(ARBEITNOW_PROVIDER);
    expect(ausbildungRes.items[0].id).toBe("arbeitnow:fachinformatiker-ausbildung-berlin-1");
    expect(ausbildungRes.items[0].contact?.email).toBe("bewerbung@nordic-cloud.de");

    const arbeitRes = await fetchArbeitnowOpportunities(
      makeParams({ goal: "arbeit", keyword: "TypeScript", location: "München" }),
    );
    expect(arbeitRes.items).toHaveLength(1);
    expect(arbeitRes.items[0].home_office).toBe(true);
    expect(arbeitRes.items[0].contact?.email).toBe("jobs@bavaria-systems.de");
  });

  it("Adzuna returns empty cleanly when keys are absent, and maps German results + monthly salary when keys are set", async () => {
    const emptyRes = await fetchAdzunaOpportunities(makeParams({ keyword: "Pflege" }));
    expect(emptyRes).toEqual({ items: [], total: 0 });

    process.env.ADZUNA_APP_ID = "demo-id";
    process.env.ADZUNA_APP_KEY = "demo-key";
    const fetchMock = vi.fn(async (_url: string | URL) => ({
      ok: true,
      json: async () => ({
        count: 142,
        results: [
          {
            id: "998877",
            title: "Ausbildung zum Koch (m/w/d)",
            description: "Bewerbungen an karriere@hotel-am-see.de senden.",
            redirect_url: "https://www.adzuna.de/details/998877",
            created: "2026-12-18T09:00:00Z",
            company: { display_name: "Hotel am See GmbH" },
            location: { display_name: "Hamburg", area: ["Deutschland", "Hamburg"] },
            salary_min: 14400,
            contract_time: "full_time",
          },
        ],
      }),
    }));
    vi.stubGlobal("fetch", fetchMock);

    const res = await fetchAdzunaOpportunities(
      makeParams({ goal: "ausbildung", keyword: "Koch", location: "Hamburg" }),
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const calledUrl = String(fetchMock.mock.calls[0]?.[0] ?? "");
    expect(calledUrl).toContain("api.adzuna.com/v1/api/jobs/de/search/1");
    expect(calledUrl).toContain("what=Koch+Ausbildung");
    expect(res.total).toBe(142);
    expect(res.items).toHaveLength(1);
    expect(res.items[0].provider).toBe(ADZUNA_PROVIDER);
    expect(res.items[0].salary?.amount).toBe(1200);
    expect(res.items[0].contact?.email).toBe("karriere@hotel-am-see.de");
  });

  it("Jooble returns empty cleanly without key and maps German offers when JOOBLE_API_KEY is configured", async () => {
    expect(await fetchJoobleOpportunities(makeParams({ keyword: "Elektriker" }))).toEqual({
      items: [],
      total: 0,
    });

    process.env.JOOBLE_API_KEY = "test-jooble-key";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          totalCount: 55,
          jobs: [
            {
              id: "j-42",
              title: "Elektroniker für Betriebstechnik",
              location: "Köln",
              snippet: "Kontakt: hr@rhein-energie-partner.de",
              source: "StepStone",
              type: "Vollzeit",
              link: "https://de.jooble.org/desc/42",
              company: "Rhein Partner GmbH",
              updated: "2026-12-18T07:00:00Z",
            },
          ],
        }),
      })),
    );

    const res = await fetchJoobleOpportunities(
      makeParams({ goal: "arbeit", keyword: "Elektroniker", location: "Köln" }),
    );
    expect(res.total).toBe(55);
    expect(res.items).toHaveLength(1);
    expect(res.items[0].provider).toBe(JOOBLE_PROVIDER);
    expect(res.items[0].source_name).toBe("Jooble · StepStone");
    expect(res.items[0].contact?.email).toBe("hr@rhein-energie-partner.de");
  });

  it("deduplicates matching (company, title, city) across sources and upgrades missing primary contact email", () => {
    const primary = [makePrimaryOffer({ contact: null })];
    const duplicateWithEmail = makePrimaryOffer({
      id: "arbeitnow:alpha-softwareentwickler-berlin",
      provider: ARBEITNOW_PROVIDER,
      external_id: "alpha-softwareentwickler-berlin",
      source_name: "Arbeitnow",
      source_url: "https://www.arbeitnow.com/jobs/alpha-softwareentwickler-berlin",
      contact: { person: null, email: "jobs@alpha-tech.de", phone: null },
      source_ids: [ARBEITNOW_PROVIDER],
    });
    const uniqueSecondary = makePrimaryOffer({
      id: "adzuna:777",
      provider: ADZUNA_PROVIDER,
      external_id: "777",
      source_name: "Adzuna Deutschland",
      source_url: "https://www.adzuna.de/details/777",
      title: "Frontend Developer React",
      company_name: "Beta Digital GmbH",
      contact: { person: null, email: "recruiting@beta-digital.de", phone: null },
      source_ids: [ADZUNA_PROVIDER],
    });

    const { merged, addedCount } = mergeOpportunitiesWithDedupe(primary, [
      duplicateWithEmail,
      uniqueSecondary,
    ]);

    expect(addedCount).toBe(1);
    expect(merged).toHaveLength(2);
    // Primary row kept authoritative, upgraded with email & provenance:
    expect(merged[0].id).toBe("arbeitsagentur:10000-111111-S");
    expect(merged[0].contact?.email).toBe("jobs@alpha-tech.de");
    expect(merged[0].source_ids).toContain(ARBEITNOW_PROVIDER);
    expect(merged[0].additional_sources).toHaveLength(1);
    // Unique secondary offer appended cleanly:
    expect(merged[1].id).toBe("adzuna:777");
  });

  it("isolates secondary provider failures and resolves Arbeitnow slugs live", async () => {
    process.env.ADZUNA_APP_ID = "id";
    process.env.ADZUNA_APP_KEY = "key";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL) => {
        const url = String(input);
        if (url.includes("adzuna.com")) {
          throw new Error("Adzuna timeout");
        }
        if (url.includes("page=2")) {
          return { ok: true, json: async () => ({ data: [] }) };
        }
        return {
          ok: true,
          json: async () => ({
            data: [
              {
                slug: "live-slug-99",
                company_name: "Live GmbH",
                title: "DevOps Engineer",
                description: "Apply at devops@live-gmbh.de",
                remote: true,
                url: "https://www.arbeitnow.com/jobs/live-slug-99",
                tags: ["DevOps"],
                job_types: ["Full time"],
                location: "Berlin",
                created_at: Math.floor(Date.now() / 1000),
              },
            ],
          }),
        };
      }),
    );

    const agg = await fetchSecondaryOpportunities(
      makeParams({ goal: "arbeit", keyword: "DevOps" }),
      { forceInTests: true },
    );
    expect(agg.activeProviders).toEqual([ARBEITNOW_PROVIDER]);
    expect(agg.items).toHaveLength(1);

    const resolved = await resolveSecondaryOpportunity("arbeitnow:live-slug-99");
    expect(resolved.title).toBe("DevOps Engineer");

    await expect(resolveSecondaryOpportunity("adzuna:missing")).rejects.toBeInstanceOf(
      OpportunityNotFoundError,
    );
  });
});
