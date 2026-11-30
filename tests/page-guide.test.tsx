// @vitest-environment jsdom
/**
 * Per-page walkthrough guide (PageGuide) — behaviour contract.
 *
 * Product spec (exact):
 *  - Entering a page shows the guide, explaining the page PARAGRAPH BY
 *    PARAGRAPH with a light animation (the step container carries the
 *    `anim-fade-up` class and is re-keyed per step so it re-triggers).
 *  - Every paragraph offers exactly TWO buttons:
 *    • "فهمت" (Got it) → next paragraph; on the last one it closes.
 *      SESSION-ONLY dismissal: nothing is persisted, so a fresh login
 *      (new page load) shows the guide again.
 *    • "عدم الإظهار مرة أخرى" (Don't show again) → closes and persists a
 *      PERMANENT dismissal in localStorage: never shows again.
 *
 * Plus the content contract: every user-facing page has walkthrough steps
 * in all four locales, and every page is actually wired to <PageGuide>.
 */
import { readFileSync } from "node:fs";
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { I18nProvider } from "@/lib/i18n";
import { PageGuide } from "@/components/page-guide";
import { GUIDE_CONTENT, GUIDE_PAGES } from "@/lib/guides/content";

const STORAGE_PREFIX = "ausbildungweg-guide:";

function renderGuide(page: Parameters<typeof PageGuide>[0]["page"]) {
  return render(
    <I18nProvider>
      <PageGuide page={page} />
    </I18nProvider>,
  );
}

function dialog() {
  return screen.getByRole("dialog");
}

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("PageGuide — paragraph stepper", () => {
  it("shows the first paragraph with the step counter and the light animation", () => {
    renderGuide("dashboard");
    const guide = dialog();
    // German is the default locale.
    expect(within(guide).getByText("Dein Dashboard")).toBeInTheDocument();
    expect(within(guide).getByText("Schritt 1 von 3")).toBeInTheDocument();
    expect(within(guide).getByText("Dein Profil")).toBeInTheDocument();
    // The step container carries the fade-up animation class.
    const stepBody = within(guide).getByText("Dein Profil").parentElement!;
    expect(stepBody.className).toContain("anim-fade-up");
    // Exactly two buttons per paragraph: Got it + Don't show again.
    expect(within(guide).getAllByRole("button")).toHaveLength(2);
  });

  it("«فهمت» advances paragraph by paragraph and closes after the last one", () => {
    renderGuide("dashboard");
    const guide = dialog();
    const gotIt = within(guide).getByRole("button", { name: "Verstanden" });

    fireEvent.click(gotIt);
    expect(within(dialog()).getByText("Schritt 2 von 3")).toBeInTheDocument();
    expect(within(dialog()).getByText("Empfehlungen & Gespeicherte")).toBeVisible();

    fireEvent.click(within(dialog()).getByRole("button", { name: "Verstanden" }));
    expect(within(dialog()).getByText("Schritt 3 von 3")).toBeInTheDocument();

    // Last paragraph: "Got it" closes the guide for this session.
    fireEvent.click(within(dialog()).getByRole("button", { name: "Verstanden" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("PageGuide — dismissal persistence", () => {
  it("session dismissal («فهمت» only) persists NOTHING: a fresh login shows the guide again", () => {
    renderGuide("saved");
    // Walk through all paragraphs with "Got it".
    for (let i = 0; i < GUIDE_CONTENT.saved.de.steps.length; i++) {
      fireEvent.click(
        within(dialog()).getByRole("button", { name: "Verstanden" }),
      );
    }
    expect(screen.queryByRole("dialog")).toBeNull();
    // Contract: nothing was written — a fresh login (empty in-memory state)
    // therefore shows the guide again.
    expect(window.localStorage.getItem(STORAGE_PREFIX + "saved")).toBeNull();
    expect(window.localStorage.length).toBe(0);
  });

  it("session dismissal keeps the guide quiet for the rest of THIS session", () => {
    renderGuide("ai");
    fireEvent.click(within(dialog()).getByRole("button", { name: "Verstanden" }));
    fireEvent.click(within(dialog()).getByRole("button", { name: "Verstanden" }));
    fireEvent.click(within(dialog()).getByRole("button", { name: "Verstanden" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    // Re-entering the page in the same session: still quiet.
    renderGuide("ai");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("«عدم الإظهار مرة أخرى» closes immediately and NEVER shows again (permanent)", () => {
    renderGuide("scanner");
    fireEvent.click(
      within(dialog()).getByRole("button", { name: "Nicht wieder anzeigen" }),
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(window.localStorage.getItem(STORAGE_PREFIX + "scanner")).toBe("1");

    // Re-entering the page (even a brand-new component instance): stays gone.
    renderGuide("scanner");
    expect(screen.queryByRole("dialog")).toBeNull();

    // A different page is unaffected — dismissal is per page.
    renderGuide("wohnen");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("a permanently dismissed guide stays REACHABLE through the reopen chip", () => {
    // `opportunityDetails` is untouched by the tests above (a session dismissal
    // left from another test keeps that page quiet by design).
    window.localStorage.setItem(STORAGE_PREFIX + "opportunityDetails", "1");
    renderGuide("opportunityDetails");
    // The card itself stays closed (the dismissal is respected)…
    expect(screen.queryByRole("dialog")).toBeNull();
    // …but the page can never be left without a way back to its guide.
    const chip = screen.getByRole("button", { name: "Seitenhilfe erneut anzeigen" });
    expect(chip).toBeInTheDocument();

    fireEvent.click(chip);
    // The guide opens at the first paragraph and the dismissal is forgotten,
    // so the next visit shows it normally again.
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(within(dialog()).getByText(/^Schritt 1 von \d+$/)).toBeInTheDocument();
    expect(
      window.localStorage.getItem(STORAGE_PREFIX + "opportunityDetails"),
    ).toBeNull();
  });

  it("the reopen chip is per page: one page's dismissal never adds a chip elsewhere", () => {
    window.localStorage.setItem(STORAGE_PREFIX + "ai", "1");
    renderGuide("wohnen");
    // A different page is untouched: its own guide shows, no chip.
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Seitenhilfe erneut anzeigen" }),
    ).toBeNull();
  });
});

describe("PageGuide — content contract", () => {
  it("every page has steps in all four locales with non-empty title and body", () => {
    const locales = ["de", "en", "fr", "ar"] as const;
    expect(GUIDE_PAGES.length).toBeGreaterThanOrEqual(10);
    for (const page of GUIDE_PAGES) {
      for (const lang of locales) {
        const content = GUIDE_CONTENT[page][lang];
        expect(content.heading.length > 0, `${page}/${lang} heading`).toBe(true);
        expect(content.steps.length, `${page}/${lang} steps`).toBeGreaterThanOrEqual(2);
        for (const step of content.steps) {
          expect(step.title.trim().length, `${page}/${lang} title`).toBeGreaterThan(0);
          expect(step.body.trim().length, `${page}/${lang} body`).toBeGreaterThan(0);
        }
      }
    }
  });

  it("mobile guide stays above the fixed bottom navigation with visible actions", () => {
    const component = readFileSync("src/components/page-guide.tsx", "utf8");
    expect(component).toContain("bottom-[calc(6rem_+_env(safe-area-inset-bottom))]");
    expect(component).toContain("max-h-[min(42dvh,19rem)]");
    expect(component).toContain("overflow-hidden");
    expect(component).toContain("min-h-0 overflow-y-auto overscroll-contain");
    expect(component).toContain("shrink-0 items-center gap-2");
    expect(component).toContain("min-h-10 flex-1");
    // Desktop keeps the original corner position and card width.
    expect(component).toContain("sm:bottom-4");
    expect(component).toContain("sm:end-4");
    expect(component).toContain("sm:w-[min(92vw,22rem)]");
    // The AI page's docked composer is cleared by the `raised` anchor.
    expect(component).toContain("raised");
    expect(component).toContain("sm:bottom-[8.5rem]");
  });

  it("every user-facing page is wired to <PageGuide> with a known key", () => {
    const wired: Array<[string, string]> = [
      ["src/app/dashboard/page.tsx", "dashboard"],
      ["src/app/opportunities/page.tsx", "opportunities"],
      ["src/app/opportunities/[id]/page.tsx", "opportunityDetails"],
      ["src/app/opportunities/saved/page.tsx", "saved"],
      ["src/app/auto-bewerb/page.tsx", "autoBewerb"],
      ["src/app/bibliothek/page.tsx", "bibliothek"],
      ["src/app/ai/page.tsx", "ai"],
      ["src/app/bewerbung-scanner/page.tsx", "scanner"],
      ["src/app/wohnen/page.tsx", "wohnen"],
      ["src/app/settings/layout.tsx", "settings"],
    ];
    for (const [file, key] of wired) {
      const source = readFileSync(file, "utf8");
      // The AI page passes `raised` (its composer is docked to the bottom);
      // every other page uses the plain form.
      const expected =
        key === "ai" ? `<PageGuide page="ai" raised` : `<PageGuide page="${key}" />`;
      expect(source, `${file} must render the guide`).toContain(expected);
      expect(GUIDE_PAGES, `${key} must be a known guide key`).toContain(
        key as (typeof GUIDE_PAGES)[number],
      );
    }
  });
});
