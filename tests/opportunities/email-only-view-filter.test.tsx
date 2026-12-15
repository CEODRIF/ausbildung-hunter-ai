// @vitest-environment jsdom
/**
 * "إضافة إلى التقديم فقط" — the toggle ABOVE the filter panel.
 *
 * The source's search listing carries NO contact data (the e-mail lives on the
 * details record), so the toggle cannot be a search filter: it triggers the
 * bounded server-side scan (`/api/opportunities/email-scan`) that walks the
 * first result pages of the user's CURRENT search and returns ONLY the real
 * e-mail offers. Pinned here:
 *
 *  1. `email=available` renders ONLY the e-mail offers the scan found, with
 *     the REAL found count on the toggle and the honest bound note;
 *  2. the scan request carries the user's search state (and no page/email —
 *     the scan owns both);
 *  3. switching the toggle off returns to the plain, unfiltered search;
 *  4. a scan that finds nothing shows the honest empty state (never a blank
 *     list, never "no results at all").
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
  oppFixture("K2", "karriere@firma-hamburg.de"),
  oppFixture("K3", null),
];
/** The scan's answer for the same search: only the e-mail offer. */
const SCAN_RESULTS = [MIXED_RESULTS[1]];

let fetchMock: ReturnType<typeof vi.fn>;

function stubSource() {
  fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    const isScan = url.includes("/api/opportunities/email-scan");
    const results = isScan ? SCAN_RESULTS : MIXED_RESULTS;
    return {
      ok: true,
      status: 200,
      json: async () =>
        isScan
          ? {
              results,
              scanned: 3,
              total: 3,
              exhausted: true,
              match_available: false,
            }
          : {
              results,
              page: 1,
              total: results.length,
              scan_truncated: false,
              mode: "upstream",
              match_available: false,
            },
      headers: new Headers(),
    };
  });
  vi.stubGlobal("fetch", fetchMock);
}

beforeEach(stubSource);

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

describe("the Add-to-application toggle (bounded e-mail scan)", () => {
  it("shows ONLY the e-mail offers the scan found, with the real count and the honest bound", async () => {
    const { container } = renderSearch(EMAIL_ONLY_URL);
    const button = findToggle(container);
    expect(button).toBeDefined();
    expect(button?.getAttribute("aria-pressed")).toBe("true");

    await waitFor(() => {
      expect(cardIds(container)).toEqual(["arbeitsagentur:K2"]);
    });
    // The REAL found count on the toggle…
    expect(button?.textContent).toContain("1");
    // …and the honest bound: how many results were checked.
    expect(container.textContent).toContain("1 von 3 geprüften");
    expect(container.textContent).toContain(
      "Geprüft werden daher die ersten 3 deiner 3 Ergebnisse",
    );
  });

  it("the scan request carries the search state — and no page or email param", async () => {
    renderSearch(EMAIL_ONLY_URL);
    await waitFor(() => {
      expect(fetchMock.mock.calls.some((c) => String(c[0]).includes("email-scan"))).toBe(true);
    });
    const scanUrl = String(
      fetchMock.mock.calls.find((c) =>
        String(c[0]).includes("email-scan"),
      )![0],
    );
    const query = new URL(scanUrl, "http://localhost").searchParams;
    expect(query.get("goal")).toBe("ausbildung");
    // The scan owns paging and e-mail filtering — the client sends neither.
    expect(query.get("page")).toBeNull();
    expect(query.get("email")).toBeNull();
  });

  it("switching the toggle off returns to the plain, unfiltered search", async () => {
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

  it("a scan that finds nothing shows the honest empty state", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          results: [],
          scanned: 3,
          total: 3,
          exhausted: true,
          match_available: false,
        }),
        headers: new Headers(),
      })),
    );
    const { container } = renderSearch(EMAIL_ONLY_URL);
    await waitFor(() => {
      expect(container.textContent).toContain(
        "Keine E-Mail-Bewerbung unter den ersten 3 Ergebnissen",
      );
    });
    expect(cardIds(container)).toEqual([]);
  });

  it("when OFF, the toggle badge shows ONLY the real count of offers with an email (never the full page size)", async () => {
    const { container } = renderSearch("goal=ausbildung");
    await waitFor(() => {
      expect(cardIds(container)).toEqual([
        "arbeitsagentur:K1",
        "arbeitsagentur:K2",
        "arbeitsagentur:K3",
      ]);
    });
    const button = findToggle(container)!;
    expect(button.getAttribute("aria-pressed")).toBe("false");
    // Only K2 has an application email — badge must say 1, NOT 3:
    expect(button.textContent).toContain("1");
    expect(button.textContent).not.toContain("3");
  });

  it("carries the specialty keyword to /api/opportunities/email-scan and hides pagination in email-only mode", async () => {
    const { container } = renderSearch(
      "goal=ausbildung&q=Mechatroniker&email=available",
    );
    await waitFor(() => {
      expect(cardIds(container)).toEqual(["arbeitsagentur:K2"]);
    });
    const scanUrl = String(
      fetchMock.mock.calls.find((c) => String(c[0]).includes("email-scan"))![0],
    );
    const query = new URL(scanUrl, "http://localhost").searchParams;
    expect(query.get("q")).toBe("Mechatroniker");
    // Pagination is hidden in email-only mode:
    expect(container.querySelector('[aria-label="Weiter"]')).toBeNull();
  });
});
