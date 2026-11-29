/**
 * "Add to application center" (إضافة إلى التقديم) — search-page wiring:
 *
 *  1. search enrichment: `enrichContact: true` attaches the source-documented
 *     contact block to the current page's cards (bounded, cached, graceful);
 *     the default stays lean (no contact — dashboard/AI-search callers are
 *     unchanged);
 *  2. the server action boundary: auth, id validation, the EMAIL-ONLY gate
 *     (no documented application email ⇒ no_contact_email, nothing added),
 *     provider failure ⇒ opportunity_unavailable, success ⇒ the engine
 *     bridge is called with the SERVER-RESOLVED opportunity;
 *  3. i18n completeness: the button label + every error code is translated in
 *     all four locales (never a raw key).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { createAdminMock, baseParams, jsonResponse } = await import("../helpers");
const searchArbeit = (await import("../fixtures/ba-search-arbeit.json")) as {
  ergebnisliste: Record<string, unknown>[];
  maxErgebnisse: number;
};

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/opportunities/providers/arbeitsagentur", async (importOriginal) => {
  const actual = await importOriginal<
    typeof import("@/lib/opportunities/providers/arbeitsagentur")
  >();
  return { ...actual, resolveOpportunity: vi.fn() };
});

const { createAdminClient } = await import("@/lib/supabase/admin");
const { resolveOpportunity } = await import(
  "@/lib/opportunities/providers/arbeitsagentur"
);
const { searchOpportunities } = await import(
  "@/lib/opportunities/search"
);
const { opportunitySchema } = await import("@/lib/opportunities/types");
const { dictionaries } = await import("@/lib/i18n/dictionaries");
const { addOpportunityToApplicationCenterAction } = await import(
  "@/app/auto-bewerb/actions"
);

let adminMock: Awaited<ReturnType<typeof createAdminMock>>;

function setAdminMock(options: Parameters<typeof createAdminMock>[0] = {}) {
  adminMock = createAdminMock(options);
  vi.mocked(createAdminClient).mockReturnValue(adminMock.admin as never);
}

/** A details-shaped opportunity (what resolveOpportunity returns). */
function detailsFixture(ref: string, email: string | null) {
  return opportunitySchema.parse({
    id: `arbeitsagentur:${ref}`,
    provider: "arbeitsagentur",
    external_id: ref,
    source_name: "Bundesagentur für Arbeit",
    source_url: `https://www.arbeitsagentur.de/angebote/${ref}`,
    application_url: null,
    title: `Stelle ${ref}`,
    goal: "arbeit",
    stellenangebotsart: "ARBEIT",
    company_name: `Firma ${ref}`,
    company_url: null,
    location: "10115 Berlin",
    location_detail: null,
    distance_km: null,
    latitude: null,
    longitude: null,
    profession: null,
    alternative_professions: [],
    description: `Beschreibung für ${ref} — wir wachsen und suchen Verstärkung.`,
    tasks: [],
    requirements: [],
    employment_type: null,
    home_office: null,
    career_change_friendly: null,
    salary: null,
    training_type: null,
    education_requirement: null,
    valid_from: null,
    application_deadline: null,
    posted_at: null,
    updated_at: null,
    retrieved_at: "2026-01-15T00:00:00.000Z",
    contact: email
      ? { person: null, email, phone: null }
      : { person: null, email: null, phone: null },
    required_skills: [],
    preferred_skills: [],
    required_languages: [],
    extracted_keywords: [],
    match: null,
  });
}

beforeEach(() => {
  setAdminMock();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("search contact enrichment (button visibility data)", () => {
  it("enrichContact: true attaches the source-documented contact to the cards", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse(searchArbeit)));
    vi.mocked(resolveOpportunity).mockImplementation(
      async (key) => detailsFixture(key.split(":")[1] ?? key, `jobs@firma-${key.split(":")[1]}.de`),
    );
    const res = await searchOpportunities(
      baseParams(),
      null,
      { enrichContact: true },
    );
    expect(res.results.length).toBeGreaterThan(0);
    for (const item of res.results) {
      expect(item.contact?.email).toMatch(/@firma-/);
    }
    expect(resolveOpportunity).toHaveBeenCalled();
  });

  it("default (no flag): the listing stays lean — no detail lookups at all", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse(searchArbeit)));
    const res = await searchOpportunities(baseParams(), null);
    for (const item of res.results) {
      expect(item.contact).toBeNull();
    }
    expect(resolveOpportunity).not.toHaveBeenCalled();
  });

  it("a failing detail lookup degrades gracefully (the card keeps its search shape)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse(searchArbeit)));
    vi.mocked(resolveOpportunity).mockRejectedValue(
      new Error("upstream down"),
    );
    const res = await searchOpportunities(
      baseParams(),
      null,
      { enrichContact: true },
    );
    // The search itself still succeeds — every card simply has no contact.
    expect(res.results.length).toBeGreaterThan(0);
    for (const item of res.results) {
      expect(item.contact).toBeNull();
    }
  });

  it("an offer whose details document NO email stays contact-free (no button)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse(searchArbeit)));
    vi.mocked(resolveOpportunity).mockImplementation(
      async (key) => detailsFixture(key.split(":")[1] ?? key, null),
    );
    const res = await searchOpportunities(
      baseParams(),
      null,
      { enrichContact: true },
    );
    for (const item of res.results) {
      expect(item.contact?.email ?? null).toBeNull();
    }
  });
});

describe("addOpportunityToApplicationCenterAction — boundary", () => {
  // The action module pulls in the engine + search; mock both boundaries.
  const actionMocks = vi.hoisted(() => ({
    auth: vi.fn(),
    resolve: vi.fn(),
    bridge: vi.fn(),
    rateLimit: vi.fn(),
  }));
  vi.mock("@/lib/auth", () => ({
    getCurrentUserAndProfile: actionMocks.auth,
  }));
  vi.mock("@/lib/opportunities/search", async (importOriginal) => {
    const actual = await importOriginal<
      typeof import("@/lib/opportunities/search")
    >();
    return { ...actual, resolveOpportunityCached: actionMocks.resolve };
  });
  vi.mock("@/lib/auto-bewerb/engine", async (importOriginal) => {
    const actual = await importOriginal<
      typeof import("@/lib/auto-bewerb/engine")
    >();
    return {
      ...actual,
      addAutoBewerbCompanyFromOpportunity: actionMocks.bridge,
    };
  });
  vi.mock("@/lib/rate-limit", () => ({
    checkRateLimit: actionMocks.rateLimit,
  }));

  const USER = "11111111-1111-4111-8111-111111111111";
  const OPP_KEY = "arbeitsagentur:K000";

  beforeEach(() => {
    actionMocks.rateLimit.mockResolvedValue({ allowed: true });
    actionMocks.auth.mockResolvedValue({
      user: { id: USER },
      profile: { account_status: "active" },
    });
  });

  it("unauthenticated → unauthorized (never a grant)", async () => {
    actionMocks.auth.mockResolvedValue({ user: null, profile: null });
    const res = await addOpportunityToApplicationCenterAction(OPP_KEY);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("unauthorized");
    expect(actionMocks.resolve).not.toHaveBeenCalled();
  });

  it("a malformed key is rejected BEFORE any source call", async () => {
    const res = await addOpportunityToApplicationCenterAction("ab");
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("invalid_opportunity");
    expect(actionMocks.resolve).not.toHaveBeenCalled();
  });

  it("an unknown key fails safely (stable code, no crash, nothing added)", async () => {
    actionMocks.resolve.mockRejectedValue(new Error("not found"));
    const res =
      await addOpportunityToApplicationCenterAction("arbeitsagentur:nope");
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("opportunity_unavailable");
    expect(actionMocks.bridge).not.toHaveBeenCalled();
  });

  it("a source failure → opportunity_unavailable (no source message leak)", async () => {
    actionMocks.resolve.mockRejectedValue(
      new Error("STELLENANGEBOT_NICHT_GEFUNDEN"),
    );
    const res = await addOpportunityToApplicationCenterAction(OPP_KEY);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe("opportunity_unavailable");
      expect(res.message).toBe("opportunity_unavailable");
    }
    expect(actionMocks.bridge).not.toHaveBeenCalled();
  });

  it("an unresolved record fails closed (never reaches the email gate)", async () => {
    actionMocks.resolve.mockResolvedValue(undefined as never);
    const res = await addOpportunityToApplicationCenterAction(OPP_KEY);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("opportunity_unavailable");
    expect(actionMocks.bridge).not.toHaveBeenCalled();
  });

  it("the EMAIL-ONLY gate: no documented application email → no_contact_email, nothing added", async () => {
    actionMocks.resolve.mockResolvedValue(
      detailsFixture("K000", null),
    );
    const res = await addOpportunityToApplicationCenterAction(OPP_KEY);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("no_contact_email");
    expect(actionMocks.bridge).not.toHaveBeenCalled();
  });

  it("success: the SERVER-RESOLVED opportunity is handed to the engine bridge", async () => {
    const resolved = detailsFixture("K000", "bewerbung@alpha.de");
    actionMocks.resolve.mockResolvedValue(resolved);
    actionMocks.bridge.mockResolvedValue({
      ok: true,
      value: { id: "company-1" },
    });
    const res = await addOpportunityToApplicationCenterAction(OPP_KEY);
    expect(res.ok).toBe(true);
    expect(actionMocks.resolve).toHaveBeenCalledWith(OPP_KEY);
    expect(actionMocks.bridge).toHaveBeenCalledWith(USER, resolved);
  });

  it("an engine refusal surfaces its stable code (e.g. company_duplicate)", async () => {
    const resolved = detailsFixture("K000", "bewerbung@alpha.de");
    actionMocks.resolve.mockResolvedValue(resolved);
    actionMocks.bridge.mockResolvedValue({
      ok: false,
      code: "company_duplicate",
      message: "x",
    });
    const res = await addOpportunityToApplicationCenterAction(OPP_KEY);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("company_duplicate");
  });
});

describe("i18n — button + every error code in all four locales", () => {
  const CODES = [
    "no_contact_email",
    "opportunity_unavailable",
    "invalid_opportunity",
    "rate_limited",
    "company_duplicate",
    "workflow_full",
    "slot_conflict",
    "schema_pending",
    "invalid_recipient",
    "storage_error",
    "add_failed",
    "unauthorized",
  ];
  it("addToCenter / addingToCenter / all error codes are translated (never a raw key)", () => {
    for (const lang of Object.keys(dictionaries)) {
      const dict = dictionaries[lang as keyof typeof dictionaries];
      expect(
        (dict.search.addToCenter as string).length,
        `locale ${lang} addToCenter`,
      ).toBeGreaterThan(3);
      expect(
        (dict.search.addingToCenter as string).length,
        `locale ${lang} addingToCenter`,
      ).toBeGreaterThan(2);
      for (const code of CODES) {
        const message = dict.search.addToCenterErrors[code as never];
        expect(typeof message, `locale ${lang} ${code}`).toBe("string");
        expect((message as string).length, `locale ${lang} ${code}`).toBeGreaterThan(5);
        expect(message, `locale ${lang} ${code}`).not.toBe(code);
      }
    }
  });

  it("the Arabic label is exactly the requested button text", () => {
    const ar = dictionaries.ar;
    expect(ar.search.addToCenter).toBe("إضافة إلى التقديم");
  });
});
