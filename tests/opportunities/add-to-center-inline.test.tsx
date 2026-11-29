// @vitest-environment jsdom
/**
 * "إضافة إلى التقديم" succeeds IN PLACE — no page change.
 *
 * Pressing the button transfers every field to the application center and the
 * card answers with the inline success state ("تمت الإضافة ✓") — the reader
 * stays exactly where they were (no redirect to /auto-bewerb). The offer's AI
 * analysis still completes automatically, but now in the background: same
 * route/quota as the center's Analyze button, silent on failure (the company
 * keeps every source-documented field and the center's Analyze button remains
 * the manual fallback).
 *
 * Pinned here:
 *  1. success → the button flips to the success state + the note, and NO
 *     navigation happens (router.push/replace never called);
 *  2. the background analysis fires (analyze-ad route) and persists via
 *     updateCompanyAction with the source-truth merge;
 *  3. a failed add keeps the normal error path (no success state).
 */
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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

const addRow = {
  id: "company-1",
  ad_raw: "Ausbildung Anlagenmechaniker — Bewerbung per E-Mail.",
  ad_extracted: null,
};
const addResult = { ok: true, value: addRow };
// Loose result type: a refusal carries { ok: false, code, message } instead.
type AddResult =
  | { ok: boolean; value: typeof addRow }
  | { ok: boolean; code: string; message: string };
const addOpportunityToApplicationCenterAction = vi.fn(
  async (): Promise<AddResult> => addResult,
);
const updateCompanyAction = vi.fn(async () => ({ ok: true, value: {} }));
vi.mock("@/app/auto-bewerb/actions", () => ({
  addOpportunityToApplicationCenterAction: (
    ...args: Parameters<typeof addOpportunityToApplicationCenterAction>
  ) => addOpportunityToApplicationCenterAction(...args),
  updateCompanyAction: (
    ...args: Parameters<typeof updateCompanyAction>
  ) => updateCompanyAction(...args),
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

const RESULTS = [
  oppFixture("K1", "karriere@firma-hamburg.de"),
  oppFixture("K2", null),
];

let analyzeFetch: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.clearAllMocks();
  analyzeFetch = vi.fn(async (input: RequestInfo | URL) => ({
    ok: true,
    status: 200,
    json: async () =>
      String(input).includes("/api/auto-bewerb/analyze-ad")
        ? {
            extract: { jobTitle: "AI-Titel" },
            analysis: { summary: "AI-Analyse" },
          }
        : {
            results: RESULTS,
            page: 1,
            total: RESULTS.length,
            scan_truncated: false,
            mode: "upstream",
            match_available: false,
          },
    headers: new Headers(),
  }));
  vi.stubGlobal("fetch", analyzeFetch);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderSearch() {
  return render(
    <I18nProvider>
      <OpportunitySearch defaultGoal="ausbildung" initialUrlState="" />
    </I18nProvider>,
  );
}

const findAddButton = (container: HTMLElement) =>
  [...container.querySelectorAll("button")].find((b) =>
    b.textContent?.includes("Zur Bewerbungszentrale"),
  ) as HTMLButtonElement | undefined;

describe("add to the application center — inline success, no navigation", () => {
  it("flips to the success state and stays on the page", async () => {
    const { container } = renderSearch();
    const button = await waitFor(() => {
      const b = findAddButton(container);
      expect(b).toBeDefined();
      return b!;
    });
    fireEvent.click(button);

    // Success: the button becomes the "Added ✓" link to the center…
    await waitFor(() => {
      expect(container.textContent).toContain("Hinzugefügt ✓");
    });
    // …with the transfer note…
    expect(container.textContent).toContain(
      "Alle Angaben wurden übertragen",
    );
    // …and NO navigation happened (the reader keeps their place).
    expect(pushSpy).not.toHaveBeenCalled();
    expect(replaceSpy).not.toHaveBeenCalled();
  });

  it("completes the AI analysis in the background (same route, source-truth merge)", async () => {
    const { container } = renderSearch();
    const button = await waitFor(() => {
      const b = findAddButton(container);
      expect(b).toBeDefined();
      return b!;
    });
    fireEvent.click(button);

    // The analysis is charged to the same route as the center's Analyze…
    await waitFor(() => {
      expect(analyzeFetch.mock.calls.some((c) =>
        String(c[0]).includes("/api/auto-bewerb/analyze-ad"),
      )).toBe(true);
    });
    // …and its result is persisted for the company that was just added.
    await waitFor(() => {
      expect(updateCompanyAction).toHaveBeenCalledWith(
        "company-1",
        expect.objectContaining({
          analysis: { summary: "AI-Analyse" },
        }),
      );
    });
    expect(pushSpy).not.toHaveBeenCalled();
  });

  it("a refused add keeps the error path (no success state, no navigation)", async () => {
    addOpportunityToApplicationCenterAction.mockImplementationOnce(
      async () => ({ ok: false, code: "no_contact_email", message: "x" }),
    );
    const { container } = renderSearch();
    const button = await waitFor(() => {
      const b = findAddButton(container);
      expect(b).toBeDefined();
      return b!;
    });
    fireEvent.click(button);
    await waitFor(() => {
      expect(container.textContent).toContain("keine Bewerbungs-E-Mail");
    });
    expect(container.textContent).not.toContain("Hinzugefügt ✓");
    expect(pushSpy).not.toHaveBeenCalled();
  });
});
