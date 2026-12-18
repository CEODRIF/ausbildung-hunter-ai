import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  directEmailPriorityTier,
  expandGermanJobSynonyms,
  prioritizeDirectEmailCandidates,
} from "@/lib/opportunities/providers/email-boost";
import { scanEmailOffers } from "@/lib/opportunities/search";
import type { Opportunity } from "@/lib/opportunities/types";
import { baseParams, createAdminMock, jsonResponse, mkSearchItem } from "../helpers";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
const { createAdminClient } = await import("@/lib/supabase/admin");
const detailsFixture = (await import("../fixtures/ba-details-arbeit.json")) as Record<
  string,
  unknown
>;

function mkOpp(over: Partial<Opportunity>): Opportunity {
  return {
    id: "arbeitsagentur:10000-111-S",
    provider: "arbeitsagentur",
    external_id: "10000-111-S",
    source_name: "Bundesagentur für Arbeit – Jobbörse",
    source_url: "https://www.arbeitsagentur.de/jobsuche/jobdetail/10000-111-S",
    source_type: "official_source",
    additional_sources: [],
    application_url: null,
    aggregator_url: null,
    title: "Ausbildung Pflegefachmann",
    goal: "ausbildung",
    stellenangebotsart: "AUSBILDUNG",
    company_name: "Klinikum Muster",
    company_url: null,
    location: "10115 Berlin",
    location_detail: { city: "Berlin", region: "Berlin", country: "Deutschland", postal_code: "10115" },
    distance_km: null,
    latitude: null,
    longitude: null,
    profession: "Pflegefachmann",
    alternative_professions: [],
    description: null,
    tasks: [],
    requirements: [],
    employment_type: "Vollzeit",
    home_office: null,
    career_change_friendly: null,
    salary: null,
    training_type: "AUSBILDUNG",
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

describe("email-boost: direct-BA prioritization & German occupational synonyms", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("ranks already-emailed > direct BA employer (10000-/10001-) > other BA > external portal redirect, stably", () => {
    const portalRedirect = mkOpp({
      id: "arbeitsagentur:10000-ext-S",
      external_id: "10000-ext-S",
      aggregator_url: "https://external-portal.example.de/apply/1",
    });
    const partnerRefA = mkOpp({
      id: "arbeitsagentur:14756-a-S",
      external_id: "14756-a-S",
      aggregator_url: null,
    });
    const partnerRefB = mkOpp({
      id: "arbeitsagentur:16818-b-S",
      external_id: "16818-b-S",
      aggregator_url: null,
    });
    const directBa1 = mkOpp({
      id: "arbeitsagentur:10000-direct1-S",
      external_id: "10000-direct1-S",
      aggregator_url: null,
    });
    const directBa2 = mkOpp({
      id: "arbeitsagentur:10001-direct2-S",
      external_id: "10001-direct2-S",
      aggregator_url: null,
    });
    const readyEmail = mkOpp({
      id: "personio:cargoboard_1",
      provider: "personio",
      external_id: "cargoboard_1",
      contact: { person: null, email: "career@cargoboard.com", phone: null },
    });

    expect(directEmailPriorityTier(readyEmail)).toBe(3);
    expect(directEmailPriorityTier(directBa1)).toBe(2);
    expect(directEmailPriorityTier(partnerRefA)).toBe(1);
    expect(directEmailPriorityTier(portalRedirect)).toBe(0);

    const ordered = prioritizeDirectEmailCandidates([
      portalRedirect,
      partnerRefA,
      directBa1,
      partnerRefB,
      readyEmail,
      directBa2,
    ]);
    expect(ordered.map((o) => o.id)).toEqual([
      "personio:cargoboard_1",
      "arbeitsagentur:10000-direct1-S",
      "arbeitsagentur:10001-direct2-S",
      "arbeitsagentur:14756-a-S",
      "arbeitsagentur:16818-b-S",
      "arbeitsagentur:10000-ext-S",
    ]);
  });

  it("expands German & English occupational keywords to complementary BA search terms without repeating the input", () => {
    expect(expandGermanJobSynonyms("Pflege", "ausbildung")).toEqual([
      "Altenpflege",
      "Pflegefachmann",
    ]);
    expect(expandGermanJobSynonyms("Altenpflege", "ausbildung")).toEqual([
      "Pflegefachmann",
      "Krankenpflege",
    ]);
    expect(expandGermanJobSynonyms("Koch", "ausbildung")).toEqual([
      "Restaurantfachmann",
      "Systemgastronomie",
    ]);
    expect(expandGermanJobSynonyms("IT", "ausbildung")).toEqual([
      "Fachinformatiker",
      "Systemintegration",
    ]);
    expect(expandGermanJobSynonyms("Logistik", "arbeit")).toEqual([
      "Lagerlogistik",
      "Lagerhelfer",
    ]);
    expect(expandGermanJobSynonyms("electrician", "ausbildung")).toEqual([
      "Elektroniker",
      "Elektroinstallateur",
    ]);
    expect(expandGermanJobSynonyms("", "ausbildung")).toEqual([]);
    expect(expandGermanJobSynonyms("UnbekannterBerufXYZ", "ausbildung")).toEqual([]);
  });

  it("scanEmailOffers expands German synonyms in parallel, prioritizes direct BA listings, and isolates synonym failures", async () => {
    const adminMock = await createAdminMock();
    vi.mocked(createAdminClient).mockReturnValue(adminMock.admin as never);

    const detailOrder: string[] = [];
    const requestedWas: string[] = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/jobdetails/")) {
          const b64 = url.split("/jobdetails/")[1] ?? "";
          const ref = Buffer.from(b64, "base64").toString("utf8");
          detailOrder.push(ref);
          const hasEmail = !ref.includes("ext");
          return jsonResponse({
            ...detailsFixture,
            referenznummer: ref,
            stellenangebotsart: "AUSBILDUNG",
            stellenangebotsTitel: `Ausbildung ${ref}`,
            stellenangebotsBeschreibung: hasEmail
              ? `Bewerbung an karriere@${ref.toLowerCase().replace(/[^a-z0-9]/g, "")}.de`
              : "Nur über externes Portal bewerben.",
          });
        }

        const was = new URL(url).searchParams.get("was") ?? "";
        requestedWas.push(was);
        if (was === "Pflege") {
          return jsonResponse({
            ergebnisliste: [
              mkSearchItem("14756-ext-S", "2026-12-17", {
                stellenangebotsart: "AUSBILDUNG",
                externeURL: "https://portal.example.de/job/1",
              }),
              mkSearchItem("10000-direct-pflege-S", "2026-12-17", {
                stellenangebotsart: "AUSBILDUNG",
              }),
            ],
            maxErgebnisse: 2,
          });
        }
        if (was === "Altenpflege") {
          return jsonResponse({
            ergebnisliste: [
              // Duplicate with primary query (must be deduped):
              mkSearchItem("10000-direct-pflege-S", "2026-12-17", {
                stellenangebotsart: "AUSBILDUNG",
              }),
              // Brand new direct-email offer discovered via German synonym:
              mkSearchItem("10001-syn-altenpflege-S", "2026-12-17", {
                stellenangebotsart: "AUSBILDUNG",
              }),
            ],
            maxErgebnisse: 2,
          });
        }
        // Simulate failure on the 2nd synonym ("Pflegefachmann") — must fail silently!
        throw new Error("Synonym upstream timeout");
      }),
    );

    const res = await scanEmailOffers(
      baseParams({ goal: "ausbildung", keyword: "Pflege" }),
      null,
      { enableSynonymsInTests: true },
    );

    expect(requestedWas).toContain("Pflege");
    expect(requestedWas).toContain("Altenpflege");
    expect(requestedWas).toContain("Pflegefachmann");
    // Direct BA listing checked BEFORE external-URL listing in the primary wave:
    expect(detailOrder.indexOf("10000-direct-pflege-S")).toBeLessThan(
      detailOrder.indexOf("14756-ext-S"),
    );
    // Primary scanned count stays exact (2), while results include BOTH primary + synonym email offers:
    expect(res.scanned).toBe(2);
    expect(res.results.map((r) => r.external_id)).toEqual([
      "10000-direct-pflege-S",
      "10001-syn-altenpflege-S",
    ]);
  });
});
