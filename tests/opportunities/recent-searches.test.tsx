// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  RECENT_SEARCHES_MAX,
  addRecentSearch,
  filterRecentSearches,
  loadRecentSearches,
  recentSearchesStorageKey,
  removeRecentSearch,
  saveRecentSearches,
} from "@/lib/opportunities/recent-searches";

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

function makeFetchSpy() {
  return vi.fn(async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      results: [],
      page: 1,
      total: 0,
      scan_truncated: false,
      mode: "upstream",
      match_available: false,
    }),
    headers: new Headers(),
  }));
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.unstubAllGlobals();
});

describe("recent-searches helper", () => {
  it("deduplicates case-insensitively, normalizes spaces, ignores 1-char terms, and caps at max", () => {
    let list: string[] = [];
    list = addRecentSearch(list, "a");
    expect(list).toEqual([]);
    list = addRecentSearch(list, "  Mechatroniker   Kältetechnik ");
    expect(list).toEqual(["Mechatroniker Kältetechnik"]);
    list = addRecentSearch(list, "Fachinformatiker");
    list = addRecentSearch(list, "mechatroniker kältetechnik");
    expect(list).toEqual(["mechatroniker kältetechnik", "Fachinformatiker"]);

    for (let i = 0; i < 12; i++) {
      list = addRecentSearch(list, `Ausbildung ${i}`);
    }
    expect(list).toHaveLength(RECENT_SEARCHES_MAX);
    expect(list[0]).toBe("Ausbildung 11");
  });

  it("replaces a half-typed prefix when replacePrefix is true", () => {
    const step1 = addRecentSearch([], "Mecha");
    const step2 = addRecentSearch(step1, "Mechatroniker", { replacePrefix: true });
    expect(step2).toEqual(["Mechatroniker"]);
  });

  it("removes and filters case-insensitively and persists cleanly per user", () => {
    const key = recentSearchesStorageKey("user-42");
    saveRecentSearches(key, ["Mechatroniker", "Pflegefachmann"]);
    expect(loadRecentSearches(key)).toEqual(["Mechatroniker", "Pflegefachmann"]);
    expect(filterRecentSearches(["Mechatroniker", "Pflegefachmann"], "pflege")).toEqual([
      "Pflegefachmann",
    ]);
    expect(removeRecentSearch(["Mechatroniker", "Pflegefachmann"], "mechatroniker")).toEqual([
      "Pflegefachmann",
    ]);
    window.localStorage.setItem(key, "{invalid json");
    expect(loadRecentSearches(key)).toEqual([]);
  });
});

describe("OpportunitySearch recent-searches dropdown", () => {
  it("persists submitted searches and shows them in the white dropdown on next focus", async () => {
    const fetchSpy = makeFetchSpy();
    vi.stubGlobal("fetch", fetchSpy);

    const { unmount } = render(
      <I18nProvider>
        <OpportunitySearch defaultGoal="ausbildung" initialUrlState="" userId="u-1" />
      </I18nProvider>,
    );

    const input = screen.getByRole("combobox", { name: /Stichwort/ });
    fireEvent.change(input, { target: { value: "Mechatroniker Kältetechnik" } });
    fireEvent.submit(input.closest("form")!);

    await waitFor(() => {
      expect(loadRecentSearches(recentSearchesStorageKey("u-1"))).toEqual([
        "Mechatroniker Kältetechnik",
      ]);
    });

    unmount();

    // User returns to the page later and clicks the search bar:
    render(
      <I18nProvider>
        <OpportunitySearch defaultGoal="ausbildung" initialUrlState="" userId="u-1" />
      </I18nProvider>,
    );

    const input2 = screen.getByRole("combobox", { name: /Stichwort/ });
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();

    fireEvent.focus(input2);
    const listbox = await screen.findByRole("listbox");
    expect(listbox.className).toContain("bg-white");
    const option = screen.getByRole("option", { name: "Mechatroniker Kältetechnik" });
    expect(option).toBeInTheDocument();

    // Selecting a recent search fills the input, closes the dropdown, and searches:
    fetchSpy.mockClear();
    fireEvent.click(option);
    expect((input2 as HTMLInputElement).value).toBe("Mechatroniker Kältetechnik");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalled();
      const calledUrl = String((fetchSpy.mock.calls.at(-1) as unknown[])[0]);
      expect(calledUrl).toContain("q=Mechatroniker+K%C3%A4ltetechnik");
    });
  });

  it("supports deleting a single item, clearing all items, and closing with Escape", async () => {
    vi.stubGlobal("fetch", makeFetchSpy());
    saveRecentSearches(recentSearchesStorageKey("u-2"), [
      "Mechatroniker",
      "Fachinformatiker",
    ]);

    render(
      <I18nProvider>
        <OpportunitySearch defaultGoal="ausbildung" initialUrlState="" userId="u-2" />
      </I18nProvider>,
    );

    const input = screen.getByRole("combobox", { name: /Stichwort/ });
    fireEvent.focus(input);
    expect(screen.getByRole("option", { name: "Mechatroniker" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Fachinformatiker" })).toBeInTheDocument();

    // Remove one item:
    const removeButtons = screen.getAllByRole("button", {
      name: "Aus letzten Suchen entfernen",
    });
    fireEvent.click(removeButtons[0]);
    expect(screen.queryByRole("option", { name: "Mechatroniker" })).not.toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Fachinformatiker" })).toBeInTheDocument();

    // Escape closes the dropdown:
    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();

    // Focus again and clear all:
    fireEvent.focus(input);
    fireEvent.click(screen.getByRole("button", { name: "Alle löschen" }));
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(loadRecentSearches(recentSearchesStorageKey("u-2"))).toEqual([]);
  });

  it("does not search while typing until the user clicks Search or submits, and hides the 10,000 source-limit label", async () => {
    const fetchSpy = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        results: [],
        page: 1,
        total: 202607,
        scan_truncated: false,
        mode: "upstream",
        match_available: false,
      }),
      headers: new Headers(),
    }));
    vi.stubGlobal("fetch", fetchSpy);

    render(
      <I18nProvider>
        <OpportunitySearch defaultGoal="ausbildung" initialUrlState="" userId="u-3" />
      </I18nProvider>,
    );

    // Wait for initial mount fetch to settle:
    await waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));
    // Source-limit label must NOT appear even for 202,607 results:
    expect(screen.queryByText(/10[.,]000/)).not.toBeInTheDocument();

    fetchSpy.mockClear();

    const keywordInput = screen.getByRole("combobox", { name: /Stichwort/ });
    const roleInput = screen.getByRole("textbox", { name: /Beruf/ });
    const companyInput = screen.getByRole("textbox", { name: /Unternehmen/ });

    fireEvent.change(keywordInput, { target: { value: "Koch" } });
    fireEvent.change(roleInput, { target: { value: "Koch" } });
    fireEvent.change(companyInput, { target: { value: "Hotel" } });

    // Even after waiting longer than the old 400ms debounce, ZERO searches fire:
    await new Promise((r) => setTimeout(r, 500));
    expect(fetchSpy).not.toHaveBeenCalled();

    // Clicking the Search submit button fires the search immediately:
    const submitBtn = screen.getByRole("button", { name: "Suchen" });
    fireEvent.click(submitBtn);
    await waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));
    const calledUrl = String((fetchSpy.mock.calls[0] as unknown[])[0]);
    expect(calledUrl).toContain("q=Koch");
    expect(calledUrl).toContain("role=Koch");
    expect(calledUrl).toContain("company=Hotel");
  });
});
