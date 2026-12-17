// @vitest-environment jsdom
/**
 * Opportunities ↔ Application Center compatibility, speed, and live counter:
 *  1. opportunity_save rate limit raised from 10/min to 60/min (no cliff at #11);
 *  2. addAutoBewerbCompaniesFromOpportunities imports 15+ companies in ONE
 *     conflict-free batch (unique sequential slots, dedupe, email gate, 100 cap);
 *  3. OpportunitySearch bulk add uses ONE batch server action with ZERO
 *     background AI analysis flood, shows bulk summary, and updates the
 *     floating liquid-glass top remaining-slots pill live;
 *  4. Single add updates the floating pill live and preserves background AI;
 *  5. All 7 new i18n keys resolve across de, en, fr, ar.
 */
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createStudioDb } from "../helpers-studio";

const pushSpy = vi.fn();
const replaceSpy = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: vi.fn(() => ({ push: pushSpy, replace: replaceSpy })),
  usePathname: vi.fn(() => "/opportunities"),
}));
vi.mock("next/link", async () => {
  const React = await import("react");
  return {
    default: (props: {
      href: string;
      children?: React.ReactNode;
      className?: string;
    }) =>
      React.createElement(
        "a",
        { href: props.href, className: props.className },
        props.children,
      ),
  };
});
vi.mock("@/components/opportunity-save-button", () => ({
  SaveOpportunityButton: () => null,
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/email-providers", () => ({ createEmailProvider: vi.fn() }));

const singleAddMock = vi.fn();
const batchAddMock = vi.fn();
const updateCompanyMock = vi.fn(async (..._args: unknown[]) => ({
  ok: true,
  value: {},
}));
vi.mock("@/app/auto-bewerb/actions", () => ({
  addOpportunityToApplicationCenterAction: (...args: unknown[]) =>
    singleAddMock(...args),
  addOpportunitiesToApplicationCenterBatchAction: (...args: unknown[]) =>
    batchAddMock(...args),
  updateCompanyAction: (...args: unknown[]) => updateCompanyMock(...args),
}));

const { createAdminClient } = await import("@/lib/supabase/admin");
const { addAutoBewerbCompaniesFromOpportunities } = await import(
  "@/lib/auto-bewerb/engine"
);
const { AUTO_BEWERB_COMPANY_LIMIT, AUTO_BEWERB_TABLES } = await import(
  "@/lib/auto-bewerb/schema"
);
const { RATE_LIMITS } = await import("@/lib/rate-limit");
const { opportunitySchema } = await import("@/lib/opportunities/types");
const { translate } = await import("@/lib/i18n/core");
const { I18nProvider } = await import("@/lib/i18n");
const { OpportunitySearch } = await import("@/components/opportunity-search");

const USER = "11111111-1111-4111-8111-111111111111";

function mkOpp(ref: string, email: string | null, companyName?: string) {
  return opportunitySchema.parse({
    id: `arbeitsagentur:${ref}`,
    provider: "arbeitsagentur",
    external_id: ref,
    source_name: "Bundesagentur für Arbeit",
    source_url: `https://www.arbeitsagentur.de/angebote/${ref}`,
    application_url: null,
    title: `Ausbildung Fachinformatiker (${ref})`,
    goal: "ausbildung",
    stellenangebotsart: "AUSBILDUNG",
    company_name: companyName ?? `Firma ${ref} GmbH`,
    company_url: null,
    location: "10115 Berlin",
    location_detail: null,
    distance_km: null,
    latitude: null,
    longitude: null,
    profession: "Fachinformatiker",
    alternative_professions: [],
    description: `Bewerbung an ${email ?? "Portal"} (${ref})`,
    tasks: [],
    requirements: [],
    employment_type: "Full-time",
    home_office: null,
    career_change_friendly: null,
    salary: null,
    training_type: "AUSBILDUNG",
    education_requirement: null,
    valid_from: "2026-09-01",
    application_deadline: null,
    posted_at: "2026-09-12T00:00:00.000Z",
    updated_at: null,
    retrieved_at: "2026-01-15T00:00:00.000Z",
    contact: email ? { person: null, email, phone: null } : null,
    required_skills: [],
    preferred_skills: [],
    required_languages: [],
    extracted_keywords: [],
    match: null,
  });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("rate limit & batch import engine", () => {
  it("raises opportunity_save budget well past 10/min so bulk/fast adding never hits a cliff at #11", () => {
    expect(RATE_LIMITS.opportunity_save.max).toBeGreaterThanOrEqual(60);
    expect(RATE_LIMITS.opportunity_save.windowSeconds).toBe(60);
  });

  it("imports 15 distinct offers in one conflict-free batch with sequential slots, dedupe, and exact remaining count", async () => {
    const db = createStudioDb({
      ...Object.fromEntries(AUTO_BEWERB_TABLES.map((t) => [t, []])),
      activity_logs: [],
    });
    db.enableCompanyKeyUnique("auto_bewerb_companies");
    vi.mocked(createAdminClient).mockReturnValue(db.admin as never);

    const entries = [
      ...Array.from({ length: 15 }, (_, i) => {
        const opp = mkOpp(`B${i + 1}`, `hr@firma-${i + 1}.de`);
        return { opportunityId: opp.id, opportunity: opp };
      }),
      // Duplicate company name within the same batch
      {
        opportunityId: "arbeitsagentur:DUP1",
        opportunity: mkOpp("DUP1", "hr@firma-1.de", "Firma B1 GmbH"),
      },
      // Missing email
      {
        opportunityId: "arbeitsagentur:NOEMAIL",
        opportunity: mkOpp("NOEMAIL", null),
      },
      // Unavailable opportunity
      {
        opportunityId: "arbeitsagentur:MISSING",
        opportunity: null,
      },
    ];

    const res = await addAutoBewerbCompaniesFromOpportunities(USER, entries);
    expect(res.ok).toBe(true);
    if (!res.ok || !res.value) return;

    expect(res.value.addedCount).toBe(15);
    expect(res.value.duplicateCount).toBe(1);
    expect(res.value.failedCount).toBe(2);
    expect(res.value.reservedCount).toBe(15);
    expect(res.value.remainingSlots).toBe(AUTO_BEWERB_COMPANY_LIMIT - 15);
    expect(res.value.reachedLimit).toBe(false);

    const rows = db.tables.auto_bewerb_companies as Array<{ slot_no: number }>;
    expect(rows).toHaveLength(15);
    const slots = rows.map((r) => r.slot_no).sort((a, b) => a - b);
    expect(slots).toEqual(Array.from({ length: 15 }, (_, i) => i + 1));
  });

  it("enforces the 100-company global cap cleanly mid-batch", async () => {
    const existing = Array.from({ length: 98 }, (_, i) => ({
      id: `existing-${i + 1}`,
      user_id: USER,
      company: `Existing ${i + 1}`,
      company_key: `existing ${i + 1}`,
      slot_no: i + 1,
      ad_raw: `ad ${i + 1}`,
      status: "draft",
    }));
    const db = createStudioDb({
      ...Object.fromEntries(AUTO_BEWERB_TABLES.map((t) => [t, []])),
      auto_bewerb_companies: existing,
      activity_logs: [],
    });
    vi.mocked(createAdminClient).mockReturnValue(db.admin as never);

    const entries = Array.from({ length: 5 }, (_, i) => {
      const opp = mkOpp(`CAP${i + 1}`, `jobs@cap-${i + 1}.de`);
      return { opportunityId: opp.id, opportunity: opp };
    });

    const res = await addAutoBewerbCompaniesFromOpportunities(USER, entries);
    expect(res.ok).toBe(true);
    if (!res.ok || !res.value) return;

    expect(res.value.addedCount).toBe(2);
    expect(res.value.failedCount).toBe(3);
    expect(res.value.reservedCount).toBe(100);
    expect(res.value.remainingSlots).toBe(0);
    expect(res.value.reachedLimit).toBe(true);
    expect(
      res.value.items.filter((i) => i.code === "workflow_full"),
    ).toHaveLength(3);
  });
});

describe("OpportunitySearch floating liquid-glass capacity pill & fast bulk add", () => {
  const THREE_OFFERS = [
    mkOpp("S1", "jobs@alpha.de"),
    mkOpp("S2", "jobs@beta.de"),
    mkOpp("S3", "jobs@gamma.de"),
  ];

  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        results: THREE_OFFERS,
        page: 1,
        total: THREE_OFFERS.length,
        scan_truncated: false,
        mode: "upstream",
        match_available: false,
      }),
      headers: new Headers(),
    }));
    vi.stubGlobal("fetch", fetchMock);
  });

  it("shows the floating glass pill when adding and uses ONE batch action with zero AI flood", async () => {
    batchAddMock.mockResolvedValueOnce({
      ok: true,
      value: {
        items: THREE_OFFERS.map((o, idx) => ({
          opportunityId: o.id,
          status: "added",
          companyId: `c-${idx + 1}`,
        })),
        addedCount: 3,
        duplicateCount: 0,
        failedCount: 0,
        reservedCount: 15,
        remainingSlots: 85,
        limit: 100,
        reachedLimit: false,
      },
    });

    const { container, queryByTestId, findByTestId } = render(
      <I18nProvider>
        <OpportunitySearch
          defaultGoal="ausbildung"
          initialUrlState=""
          initialActiveCenterCount={12}
        />
      </I18nProvider>,
    );

    // Wait for results & Add All button
    const addAllBtn = await waitFor(() => {
      const btn = [...container.querySelectorAll("button")].find((b) =>
        b.textContent?.includes("Alle hinzufügen"),
      );
      expect(btn).toBeDefined();
      return btn!;
    });

    // Hidden before the user starts adding
    expect(queryByTestId("center-capacity-floating-pill")).toBeNull();

    fireEvent.click(addAllBtn);

    // Batch action called ONCE with all 3 IDs (not 3 separate calls!)
    await waitFor(() => {
      expect(batchAddMock).toHaveBeenCalledTimes(1);
    });
    expect(batchAddMock).toHaveBeenCalledWith(THREE_OFFERS.map((o) => o.id));
    expect(singleAddMock).not.toHaveBeenCalled();

    // Zero background /api/auto-bewerb/analyze-ad calls during bulk import
    expect(
      fetchMock.mock.calls.some((c) =>
        String(c[0]).includes("/api/auto-bewerb/analyze-ad"),
      ),
    ).toBe(false);

    // Floating liquid-glass capacity pill shows authoritative live remaining slots (85) and 15/100
    const pill = await findByTestId("center-capacity-floating-pill");
    expect(pill.textContent).toContain("85");
    expect(pill.textContent).toContain("15/100");

    // Bulk summary banner is shown
    const summary = await findByTestId("bulk-add-summary");
    expect(summary.textContent).toContain("3");
  });

  it("updates the floating glass pill live on single manual card click", async () => {
    singleAddMock.mockResolvedValueOnce({
      ok: true,
      value: {
        id: "c-single",
        ad_raw: "",
        ad_extracted: null,
      },
    });

    const { container, findByTestId } = render(
      <I18nProvider>
        <OpportunitySearch
          defaultGoal="ausbildung"
          initialUrlState=""
          initialActiveCenterCount={10}
        />
      </I18nProvider>,
    );

    const addBtn = await waitFor(() => {
      const btn = [...container.querySelectorAll("button")].find((b) =>
        b.textContent?.includes("Zur Bewerbungszentrale"),
      );
      expect(btn).toBeDefined();
      return btn!;
    });

    fireEvent.click(addBtn);

    const pill = await findByTestId("center-capacity-floating-pill");
    await waitFor(() => {
      expect(pill.textContent).toContain("89");
      expect(pill.textContent).toContain("11/100");
    });
  });

  it("resolves all 7 new i18n keys cleanly across de, en, fr, ar", () => {
    const keys = [
      "search.centerCapacityRemaining",
      "search.centerCapacityFull",
      "search.centerCapacityOpen",
      "search.bulkAddSummary",
      "search.bulkAddDuplicates",
      "search.bulkAddFailed",
      "search.bulkAddLimitReached",
    ];
    for (const lang of ["de", "en", "fr", "ar"] as const) {
      for (const key of keys) {
        const val = translate(lang, key, {
          remaining: 85,
          limit: 100,
          added: 5,
          count: 2,
        });
        expect(val, `${lang}:${key}`).not.toBe(key);
        expect(val.trim().length, `${lang}:${key}`).toBeGreaterThan(2);
      }
    }
  });
});
