// @vitest-environment jsdom
/**
 * "Back to jobs" restores the reader's PLACE, not just their query.
 *
 * The details page's back link carries `return_to=<offerKey>` (its own
 * route-param id) next to the sanitized search state (`from`). When the
 * search page re-renders the restored page and its results arrive, the card
 * the reader was just reading is scrolled into view and briefly highlighted
 * — instead of dumping them at the top of the list to scroll again.
 *
 * Pinned here:
 *  1. returnToId matching a card on the restored page → that card is
 *     scrolled into view (block: center) and highlighted;
 *  2. the restore is ONE-SHOT: a later search (new results) never
 *     re-scrolls;
 *  3. no returnToId → no scrolling at all (plain page, unchanged behavior);
 *  4. an offer that is not on the restored page → silent degradation
 *     (no scroll, no crash).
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

const { I18nProvider } = await import("@/lib/i18n");
const { OpportunitySearch } = await import(
  "@/components/opportunity-search"
);
const { opportunitySchema } = await import("@/lib/opportunities/types");

function oppFixture(ref: string) {
  return opportunitySchema.parse({
    id: `arbeitsagentur:${ref}`,
    provider: "arbeitsagentur",
    external_id: ref,
    source_name: "Bundesagentur für Arbeit",
    source_url: `https://www.arbeitsagentur.de/angebote/${ref}`,
    application_url: null,
    title: `Ausbildung Veranstaltungskaufmann/-frau (${ref})`,
    goal: "ausbildung",
    stellenangebotsart: "AUSBILDUNG",
    company_name: `Firma ${ref} GmbH`,
    company_url: null,
    location: "10115 Berlin",
    location_detail: null,
    distance_km: null,
    latitude: null,
    longitude: null,
    profession: "Veranstaltungskaufmann/-frau",
    alternative_professions: [],
    description: null,
    tasks: [],
    requirements: [],
    employment_type: "Full-time",
    home_office: null,
    career_change_friendly: null,
    salary: null,
    training_type: "AUSBILDUNG",
    education_requirement: null,
    valid_from: "2026-10-05",
    application_deadline: null,
    posted_at: "2026-09-12T00:00:00.000Z",
    updated_at: null,
    retrieved_at: "2026-01-15T00:00:00.000Z",
    contact: null,
    required_skills: [],
    preferred_skills: [],
    required_languages: [],
    extracted_keywords: [],
    match: null,
  });
}

const RESULTS = [oppFixture("K1"), oppFixture("K2"), oppFixture("K3")];

function searchResponse() {
  return {
    results: RESULTS,
    page: 1,
    total: 3,
    scan_truncated: false,
    mode: "upstream",
    match_available: false,
  };
}

let scrollSpy: ReturnType<typeof vi.fn>;

beforeEach(() => {
  scrollSpy = vi.fn();
  Element.prototype.scrollIntoView = scrollSpy;
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => searchResponse(),
      headers: new Headers(),
    })),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderSearch(returnToId?: string) {
  return render(
    <I18nProvider>
      <OpportunitySearch
        defaultGoal="arbeit"
        initialUrlState=""
        returnToId={returnToId}
      />
    </I18nProvider>,
  );
}

describe("back to the reader's place after reading an offer", () => {
  it("scrolls the offer that was being read into view and highlights it", async () => {
    const { container } = renderSearch("arbeitsagentur:K2");
    await waitFor(() => {
      expect(container.querySelector('[data-opportunity-id="arbeitsagentur:K2"]')).not.toBeNull();
    });
    // The scroll happens on the next frame after the cards commit.
    // (scrollIntoView receives the options as its argument — the CARD is the
    // call's `this`, tracked in mock.contexts.)
    await waitFor(() => expect(scrollSpy).toHaveBeenCalled());
    expect(scrollSpy).toHaveBeenCalledTimes(1);
    expect(scrollSpy.mock.calls[0][0]).toEqual({ block: "center" });
    const scrolled = scrollSpy.mock.contexts[0] as Element;
    expect(scrolled.getAttribute("data-opportunity-id")).toBe(
      "arbeitsagentur:K2",
    );
    // The card is briefly marked so the reader SEES where they are.
    await waitFor(() => {
      expect((scrolled as Element & { className: string }).className).toContain("ring-2");
    });
  });

  it("is one-shot: a later search (new results) never re-scrolls", async () => {
    const { container } = renderSearch("arbeitsagentur:K2");
    await waitFor(() => expect(scrollSpy).toHaveBeenCalled());
    expect(scrollSpy).toHaveBeenCalledTimes(1);
    // A new keyword search → a fresh result set → no second scroll.
    const input = container.querySelector(
      'input[placeholder^="Stichwort"]',
    ) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "Marketing" } });
    fireEvent.submit(input.closest("form")!);
    await new Promise((r) => setTimeout(r, 80));
    expect(scrollSpy).toHaveBeenCalledTimes(1);
  });

  it("without returnToId nothing is scrolled (the plain page is unchanged)", async () => {
    renderSearch();
    await new Promise((r) => setTimeout(r, 50));
    expect(scrollSpy).not.toHaveBeenCalled();
  });

  it("an offer that is not on the restored page degrades silently", async () => {
    renderSearch("arbeitsagentur:missing");
    await new Promise((r) => setTimeout(r, 50));
    expect(scrollSpy).not.toHaveBeenCalled();
  });
});
