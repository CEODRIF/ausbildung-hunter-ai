/**
 * @vitest-environment jsdom
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const setLangActionSpy = vi.fn(async (raw: string) => raw);

vi.mock("@/lib/i18n/actions", () => ({
  setLangAction: (raw: string) => setLangActionSpy(raw),
}));

const { I18nProvider, I18nText, useI18n } = await import("@/lib/i18n");

function Harness() {
  const { lang, dir, setLang, t } = useI18n();
  return (
    <div>
      <span data-testid="lang">{lang}</span>
      <span data-testid="dir">{dir}</span>
      <span data-testid="label">{t("nav.dashboard")}</span>
      <span data-testid="text">
        <I18nText path="pages.opportunitiesSaved.title" />
      </span>
      <button type="button" onClick={() => setLang("ar")}>
        AR
      </button>
      <button type="button" onClick={() => setLang("en")}>
        EN
      </button>
    </div>
  );
}

afterEach(() => {
  cleanup();
  setLangActionSpy.mockClear();
  window.localStorage.clear();
  document.cookie = "aha_lang=; path=/; max-age=0";
  window.history.replaceState({}, "", "/");
});

describe("Instant language switching (0ms on click)", () => {
  it("switches lang, dir, localStorage, and document.cookie synchronously on /dashboard without triggering a slow Server Action RSC re-render", () => {
    window.history.replaceState({}, "", "/dashboard");
    render(
      <I18nProvider>
        <Harness />
      </I18nProvider>,
    );

    fireEvent.click(screen.getByText("AR"));

    expect(screen.getByTestId("lang").textContent).toBe("ar");
    expect(screen.getByTestId("dir").textContent).toBe("rtl");
    expect(document.documentElement.lang).toBe("ar");
    expect(document.documentElement.dir).toBe("rtl");
    expect(window.localStorage.getItem("aha:lang")).toBe("ar");
    expect(document.cookie).toContain("aha_lang=ar");
    // Client-translated route: zero slow Server Action round-trip!
    expect(setLangActionSpy).not.toHaveBeenCalled();
  });

  it("also skips the slow Server Action on /opportunities and updates I18nText immediately", () => {
    window.history.replaceState({}, "", "/opportunities");
    render(
      <I18nProvider>
        <Harness />
      </I18nProvider>,
    );

    fireEvent.click(screen.getByText("EN"));

    expect(screen.getByTestId("lang").textContent).toBe("en");
    expect(document.documentElement.lang).toBe("en");
    expect(document.documentElement.dir).toBe("ltr");
    expect(document.cookie).toContain("aha_lang=en");
    expect(setLangActionSpy).not.toHaveBeenCalled();
  });

  it("still syncs server-rendered routes (e.g. /settings/billing) via setLangAction in the background while updating UI immediately", () => {
    window.history.replaceState({}, "", "/settings/billing");
    render(
      <I18nProvider>
        <Harness />
      </I18nProvider>,
    );

    fireEvent.click(screen.getByText("AR"));

    expect(screen.getByTestId("lang").textContent).toBe("ar");
    expect(document.documentElement.dir).toBe("rtl");
    expect(document.cookie).toContain("aha_lang=ar");
    expect(setLangActionSpy).toHaveBeenCalledWith("ar");
  });
});
