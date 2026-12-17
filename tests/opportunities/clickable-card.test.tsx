// @vitest-environment jsdom
/**
 * Opportunity card UX:
 *  - Clicking anywhere on the card opens the in-place detail drawer;
 *  - The redundant "View Details" ("عرض التفاصيل" / "Details ansehen") button
 *    is removed from the card;
 *  - Clicking nested controls ("Add to application", "Apply") does NOT open
 *    the detail drawer.
 */
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: vi.fn(() => ({ push: vi.fn(), replace: vi.fn() })),
  usePathname: vi.fn(() => "/opportunities"),
}));
vi.mock("next/link", async () => {
  const React = await import("react");
  return {
    default: (props: { href: string; children?: React.ReactNode; className?: string }) =>
      React.createElement("a", { href: props.href, className: props.className }, props.children),
  };
});
vi.mock("@/components/opportunity-save-button", () => ({
  SaveOpportunityButton: () => null,
}));

const addSingleMock = vi.fn(async () => ({
  ok: true,
  value: { id: "c-1", ad_raw: "", ad_extracted: null },
}));
vi.mock("@/app/auto-bewerb/actions", () => ({
  addOpportunityToApplicationCenterAction: () => addSingleMock(),
  addOpportunitiesToApplicationCenterBatchAction: vi.fn(),
  updateCompanyAction: vi.fn(),
}));

const { I18nProvider } = await import("@/lib/i18n");
const { OpportunitySearch } = await import("@/components/opportunity-search");
const { opportunitySchema } = await import("@/lib/opportunities/types");

const OFFER = opportunitySchema.parse({
  id: "arbeitsagentur:C100",
  provider: "arbeitsagentur",
  external_id: "C100",
  source_name: "Bundesagentur für Arbeit",
  source_url: "https://www.arbeitsagentur.de/angebote/C100",
  application_url: null,
  title: "Ausbildung Mechatroniker (m/w/d)",
  goal: "ausbildung",
  stellenangebotsart: "AUSBILDUNG",
  company_name: "Nord Technik GmbH",
  company_url: null,
  location: "20095 Hamburg",
  location_detail: null,
  distance_km: null,
  latitude: null,
  longitude: null,
  profession: "Mechatroniker",
  alternative_professions: [],
  description: "Spannende Ausbildung in Hamburg.",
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
  contact: { person: null, email: "jobs@nord-technik.de", phone: null },
  required_skills: [],
  preferred_skills: [],
  required_languages: [],
  extracted_keywords: [],
  match: null,
});

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (!url.includes("/api/opportunities/search") && url.includes("/api/opportunities/")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ opportunity: OFFER, match_available: false }),
          headers: new Headers(),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          results: [OFFER],
          page: 1,
          total: 1,
          scan_truncated: false,
          mode: "upstream",
          match_available: false,
        }),
        headers: new Headers(),
      };
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("Clickable opportunity card (no View Details button)", () => {
  it("removes the View Details button and opens the detail drawer on card click", async () => {
    const { container, queryByRole, findByRole } = render(
      <I18nProvider>
        <OpportunitySearch defaultGoal="ausbildung" initialUrlState="" />
      </I18nProvider>,
    );

    const card = await waitFor(() => {
      const el = container.querySelector<HTMLElement>(
        'article[data-opportunity-id="arbeitsagentur:C100"]',
      );
      expect(el).not.toBeNull();
      return el!;
    });

    // View Details button is completely removed
    expect(card.textContent).not.toContain("Details ansehen");
    expect(card.textContent).not.toContain("عرض التفاصيل");
    expect(queryByRole("dialog")).toBeNull();

    // Clicking the card opens the in-place details drawer
    fireEvent.click(card);
    const dialog = await findByRole("dialog");
    expect(dialog.textContent).toContain("Ausbildung Mechatroniker");
  });

  it("does NOT open the detail drawer when clicking the nested Add to application button", async () => {
    const { container, queryByRole } = render(
      <I18nProvider>
        <OpportunitySearch defaultGoal="ausbildung" initialUrlState="" />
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
    await waitFor(() => expect(addSingleMock).toHaveBeenCalledTimes(1));
    expect(queryByRole("dialog")).toBeNull();
  });
});
