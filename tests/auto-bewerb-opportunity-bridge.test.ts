/**
 * AUTO BEWERB — opportunity bridge: "Add to application center" from the job
 * search (the search card's "إضافة إلى التقديم" button).
 *
 * Contract verified here:
 *  - buildOpportunityAdText: the published description is the ad text; when
 *    the source documents none, a minimal skeleton of DOCUMENTED facts is
 *    composed (title, employer, location, occupation, contact, source URL) —
 *    nothing is ever invented;
 *  - buildOpportunityAdExtract: every extract field maps from the source
 *    record (strictly Zod-validated); missing data stays empty;
 *  - addAutoBewerbCompanyFromOpportunity: schema gate, EMAIL-ONLY gate
 *    (fail-closed — no documented application email ⇒ refused), and the
 *    happy path (documented fields land in the company row, dedupe + slot
 *    capacity unchanged via createAutoBewerbCompany).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createStudioDb, type StudioDb } from "./helpers-studio";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/email-providers", () => ({ createEmailProvider: vi.fn() }));

import { createAdminClient } from "@/lib/supabase/admin";
import {
  addAutoBewerbCompanyFromOpportunity,
  buildOpportunityAdExtract,
  buildOpportunityAdText,
} from "@/lib/auto-bewerb/engine";
import { AUTO_BEWERB_TABLES } from "@/lib/auto-bewerb/schema";
import { opportunitySchema, type Opportunity } from "@/lib/opportunities/types";

const USER = "11111111-1111-4111-8111-111111111111";

function mkOpportunity(overrides: Partial<Opportunity> = {}): Opportunity {
  return opportunitySchema.parse({
    id: "arbeitsagentur:K000",
    provider: "arbeitsagentur",
    external_id: "K000",
    source_name: "Bundesagentur für Arbeit",
    source_url: "https://www.arbeitsagentur.de/angebote/K000",
    application_url: null,
    title: "Auszubildende:r Fachinformatiker (m/w/d)",
    goal: "ausbildung",
    stellenangebotsart: "AUSBILDUNG",
    company_name: "Alpha GmbH",
    company_url: null,
    location: "10115 Berlin",
    location_detail: null,
    distance_km: null,
    latitude: null,
    longitude: null,
    profession: null,
    alternative_professions: [],
    description:
      "Wir suchen zum 01.09.2026 Verstärkung für unser Team. " +
      "Aufgaben: Analyse, Entwicklung und Wartung moderner IT-Systeme.",
    tasks: [],
    requirements: [],
    employment_type: null,
    home_office: null,
    career_change_friendly: null,
    salary: null,
    training_type: "AUSBILDUNG",
    education_requirement: null,
    valid_from: null,
    application_deadline: null,
    posted_at: null,
    updated_at: null,
    retrieved_at: "2026-01-15T00:00:00.000Z",
    contact: {
      person: "Herr Müller",
      email: "bewerbung@alpha.de",
      phone: "030 123456",
    },
    required_skills: [],
    preferred_skills: [],
    required_languages: [],
    extracted_keywords: [],
    match: null,
    ...overrides,
  });
}

let db: StudioDb;

beforeEach(() => {
  db = createStudioDb({
    ...Object.fromEntries(AUTO_BEWERB_TABLES.map((t) => [t, []])),
    activity_logs: [],
  });
  db.enableCompanyKeyUnique("auto_bewerb_companies");
  (createAdminClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue(
    db.admin,
  );
});

describe("buildOpportunityAdText — documented facts only", () => {
  it("starts with the published description, then appends the documented facts", () => {
    const opp = mkOpportunity();
    const text = buildOpportunityAdText(opp);
    expect(text).toBe(
      [
        opp.description,
        opp.title,
        "Arbeitgeber: Alpha GmbH",
        "Ort: 10115 Berlin",
        "Ansprechpartner: Herr Müller",
        "E-Mail: bewerbung@alpha.de",
        "Telefon: 030 123456",
        `Quelle: ${opp.source_url}`,
      ].join("\n\n"),
    );
  });

  it("composes a skeleton from documented facts when the source has no description", () => {
    const opp = mkOpportunity({ description: null });
    const text = buildOpportunityAdText(opp);
    expect(text).toContain(opp.title);
    expect(text).toContain("Alpha GmbH");
    expect(text).toContain("10115 Berlin");
    expect(text).toContain("bewerbung@alpha.de");
    expect(text).toContain(opp.source_url);
  });

  it("never invents content: an empty record still yields only its real fields", () => {
    const opp = mkOpportunity({
      description: null,
      company_name: null,
      location: null,
      profession: null,
      contact: null,
      application_url: null,
    });
    const text = buildOpportunityAdText(opp);
    expect(text).toContain(opp.title);
    expect(text).toContain(opp.source_url);
    expect(text).not.toContain("Arbeitgeber:");
    expect(text).not.toContain("E-Mail:");
  });
});

describe("buildOpportunityAdExtract — source-faithful mapping", () => {
  it("maps every documented field onto the AdExtract contract", () => {
    const opp = mkOpportunity({
      profession: "Fachinformatiker",
      valid_from: "2026-09-01",
      application_deadline: "2026-08-01",
      requirements: ["Abitur", "Teamfähigkeit"],
      tasks: ["Analyse", "Entwicklung"],
      required_skills: ["Java"],
      required_languages: ["Deutsch C1"],
      education_requirement: { raw: "Abitur", level: "advanced" },
    });
    const extract = buildOpportunityAdExtract(opp);
    expect(extract.jobTitle).toBe(opp.title);
    expect(extract.occupation).toBe("Fachinformatiker");
    expect(extract.company).toBe("Alpha GmbH");
    expect(extract.location).toBe("10115 Berlin");
    expect(extract.startDate).toBe("2026-09-01");
    expect(extract.applicationDeadline).toBe("2026-08-01");
    expect(extract.requiredQualifications).toEqual(["Abitur", "Teamfähigkeit"]);
    expect(extract.responsibilities).toEqual(["Analyse", "Entwicklung"]);
    expect(extract.technicalSkills).toEqual(["Java"]);
    expect(extract.languageRequirements).toEqual(["Deutsch C1"]);
    expect(extract.educationRequirement).toBe("Abitur");
    expect(extract.contactPerson).toBe("Herr Müller");
    expect(extract.applicationEmail).toBe("bewerbung@alpha.de");
    expect(extract.applicationMethod).toBe("per E-Mail");
  });

  it("keeps missing source data empty (never guessed)", () => {
    const opp = mkOpportunity({
      contact: null,
      company_name: null,
      location: null,
      profession: null,
      application_url: null,
    });
    const extract = buildOpportunityAdExtract(opp);
    expect(extract.applicationEmail).toBe("");
    expect(extract.contactPerson).toBe("");
    expect(extract.company).toBe("");
    expect(extract.location).toBe("");
    expect(extract.applicationMethod).toBe("");
  });
});

describe("addAutoBewerbCompanyFromOpportunity", () => {
  it("adds the company with every documented field prefilled", async () => {
    const opp = mkOpportunity();
    const res = await addAutoBewerbCompanyFromOpportunity(USER, opp);
    expect(res.ok).toBe(true);
    if (!res.ok || !res.value) return;
    expect(res.value.company).toBe("Alpha GmbH");
    const row = db.tables.auto_bewerb_companies[0] as Record<string, unknown>;
    expect(row.ad_raw).toBe(buildOpportunityAdText(opp));
    expect(row.ad_raw).toContain(opp.description as string);
    const extract = row.ad_extracted as Record<string, unknown>;
    expect(extract.applicationEmail).toBe("bewerbung@alpha.de");
    expect(extract.company).toBe("Alpha GmbH");
    // Auto-confirm + auto-approve (the unchanged engine contract).
    expect(row.ad_confirmed_at).toBeTruthy();
    expect(row.approved).toBe(true);
  });

  it("EMAIL-ONLY gate: an offer without a documented application email is refused", async () => {
    const noEmail = mkOpportunity({
      contact: { person: "Herr Müller", email: null, phone: "030 123456" },
    });
    const res = await addAutoBewerbCompanyFromOpportunity(USER, noEmail);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.code).toBe("invalid_recipient");
    expect(db.tables.auto_bewerb_companies).toHaveLength(0);
  });

  it("an offer with NO contact block at all is refused (fail-closed)", async () => {
    const res = await addAutoBewerbCompanyFromOpportunity(
      USER,
      mkOpportunity({ contact: null }),
    );
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("invalid_recipient");
    expect(db.tables.auto_bewerb_companies).toHaveLength(0);
  });

  it("the same offer twice is a duplicate (the engine's dedupe is unchanged)", async () => {
    const opp = mkOpportunity();
    expect(
      (await addAutoBewerbCompanyFromOpportunity(USER, opp)).ok,
    ).toBe(true);
    const second = await addAutoBewerbCompanyFromOpportunity(USER, opp);
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.code).toBe("company_duplicate");
    expect(db.tables.auto_bewerb_companies).toHaveLength(1);
  });
});
