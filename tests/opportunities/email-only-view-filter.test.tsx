// @vitest-environment jsdom
/**
 * "إضافة إلى التقديم فقط" — the view filter ABOVE the filter panel.
 *
 * The source's search listing carries NO contact data, so "only offers with
 * the Add-to-application button" cannot be a server-side matcher (it would
 * hide everything). The search page enriches the current page's contact
 * blocks and filters the RENDERED cards with the exact button condition
 * (cardHasApplicationEmail). Pinned here:
 *
 *  1. `email=available` renders ONLY the cards that carry the button, with
 *     the honest per-page note ("1 von 3 …") and the toggle pressed;
 *  2. the toggle is a pure VIEW filter — switching it back renders every
 *     card again without a new search;
 *  3. when the filter hides every offer of the loaded page, an honest
 *     empty state is shown (never a blank list, never "no results at all").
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
const { OpportunitySearch } = await import("@/components/opportunity-search");
const { opportunitySchema } = await import("@/lib/opportunities/types");

function oppFixture(ref: string, contactEmail: string | null) {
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
    contact: contactEmail
      ? { person: null, email: contactEmail, phone: null }
      : null,
    required_skills: [],
    preferred_skills: [],
    required_languages: [],
    extracted_keywords: [],
    match: null,
  });
}

/** Three offers — only K2 documents an application email. */
const MIXED_RESULTS = [
  oppFixture("K1", null),
  oppFixture("K2", "karriere@firma.de"),
  oppFixture("K3", null),
];
/** Three offers, NONE of them with an application email. */
const NO_EMAIL_RESULTS = [
  oppFixture("N1", null),
  oppFixture("N2", null),
  oppFixture("N3", null),
];

function stubSearch(results: unknown[]) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        results,
        page: 1,
        total: results.length,
        scan_truncated: false,
        mode: "upstream",
        match_available: false,
      }),
      headers: new Headers(),
    })),
  );
}

beforeEach(() => stubSearch(MIXED_RESULTS));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderSearch(initialUrlState: string) {
  return render(
    <I18nProvider>
      <OpportunitySearch defaultGoal="ausbildung" initialUrlState={initialUrlState} />
    </I18nProvider>,
  );
}

// The shareable URL state requires a valid `goal` (the whole state is dropped
// without one), so the email filter travels next to it.
const EMAIL_ONLY_URL = "goal=ausbildung&email=available";

const cardIds = (container: HTMLElement) =>
  [...container.querySelectorAll("[data-opportunity-id]")].map((el) =>
    el.getAttribute("data-opportunity-id"),
  );

/** The prominent toggle ABOVE the filter panel (default locale: de). */
const findToggle = (container: HTMLElement) =>
  [...container.querySelectorAll("button")].find((b) =>
    b.textContent?.includes("Nur mit E-Mail-Bewerbung"),
  ) as HTMLButtonElement | undefined;

describe("the Add-to-application view filter (above the filter panel)", () => {
  it("email=available renders ONLY the offers carrying the button, with the per-page note", async () => {
    const { container } = renderSearch(EMAIL_ONLY_URL);
    const button = findToggle(container);
    expect(button).toBeDefined();
    expect(button?.getAttribute("aria-pressed")).toBe("true");

    await waitFor(() => {
      expect(cardIds(container)).toEqual(["arbeitsagentur:K2"]);
    });
    // The honest note: how many offers of THIS page carry the button — and
    // the reason a global total cannot exist (emails live in offer details).
    expect(container.textContent).toContain("1 von 3 Angeboten");
    expect(container.textContent).toContain(
      "nur in den Details jedes einzelnen Angebots",
    );
  });

  it("the toggle is a VIEW filter — switching back shows every card again", async () => {
    const { container } = renderSearch(EMAIL_ONLY_URL);
    const button = findToggle(container)!;
    await waitFor(() => expect(cardIds(container)).toEqual(["arbeitsagentur:K2"]));

    fireEvent.click(button);
    await waitFor(() => {
      expect(cardIds(container)).toEqual([
        "arbeitsagentur:K1",
        "arbeitsagentur:K2",
        "arbeitsagentur:K3",
      ]);
    });
    expect(button.getAttribute("aria-pressed")).toBe("false");
  });

  it("hiding every offer of the loaded page shows an honest empty state", async () => {
    stubSearch(NO_EMAIL_RESULTS);
    const { container } = renderSearch(EMAIL_ONLY_URL);
    await waitFor(() => {
      expect(container.textContent).toContain(
        "Keine Angebote mit E-Mail-Bewerbung auf dieser Seite",
      );
    });
    expect(cardIds(container)).toEqual([]);
  });
});
