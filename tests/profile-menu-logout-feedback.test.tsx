// @vitest-environment jsdom
/**
 * Verifies:
 *  1. Clicking the Logout button inside ProfileMenu immediately transitions to
 *     a visible pressed + spinning loading state ("Abmeldung läuft …" / etc.),
 *     prevents duplicate submits, and keeps the menu open while signing out.
 *  2. Shared `Button` component includes tactile `:active` press feedback classes.
 *  3. `src/app/globals.css` provides universal `:active` press feedback via the
 *     independent CSS `scale` property (safe with positioned/transformed buttons)
 *     and respects `prefers-reduced-motion`.
 */
import "@testing-library/jest-dom/vitest";
import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Profile } from "@/lib/auth";

vi.mock("@/app/login/actions", () => ({
  logout: vi.fn(),
}));

const { I18nProvider } = await import("@/lib/i18n");
const { ProfileMenu } = await import("@/components/profile-menu");
const { Button } = await import("@/components/ui");

const TEST_PROFILE = {
  id: "u-1",
  email: "user@example.com",
  full_name: "Mohamed El Hachimi",
  role: "user",
  account_status: "active",
  avatar: null,
  avatar_url: null,
} as unknown as Profile;

afterEach(() => {
  cleanup();
});

describe("Logout button press/pending feedback & universal button press effect", () => {
  it("ProfileMenu logout button immediately switches to spinning pending feedback on submit", () => {
    render(
      <I18nProvider>
        <ProfileMenu profile={TEST_PROFILE} currentPlanLabel="Pro" />
      </I18nProvider>,
    );

    // Open profile menu
    const trigger = screen.getByRole("button", { name: /profil/i });
    fireEvent.click(trigger);

    const logoutBtn = screen.getByRole("menuitem", { name: "Abmelden" });
    expect(logoutBtn).toHaveAttribute("aria-busy", "false");
    expect(logoutBtn.className).toContain("active:scale-[0.965]");

    // Trigger form submission
    fireEvent.submit(logoutBtn.closest("form")!);

    const pendingBtn = screen.getByRole("menuitem", { name: "Abmeldung läuft …" });
    expect(pendingBtn).toHaveAttribute("aria-busy", "true");
    expect(pendingBtn).toHaveAttribute("aria-disabled", "true");
    expect(pendingBtn.className).toContain("scale-[0.97]");
    expect(pendingBtn.querySelector(".animate-spin")).not.toBeNull();
  });

  it("shared Button component applies active press feedback and neutralizes it when disabled", () => {
    render(<Button variant="secondary">Speichern</Button>);
    const btn = screen.getByRole("button", { name: "Speichern" });
    expect(btn.className).toContain("active:scale-[0.965]");
    expect(btn.className).toContain("active:brightness-95");
    expect(btn.className).toContain("disabled:active:scale-100");
  });

  it("globals.css provides universal button :active tactile feedback with independent scale and reduced-motion support", () => {
    const css = readFileSync("src/app/globals.css", "utf8");
    expect(css).toContain("button:not(:disabled):active");
    expect(css).toContain('input[type="submit"]:not(:disabled):active');
    expect(css).toContain('[role="button"]:not([aria-disabled="true"]):active');
    expect(css).toContain("scale: 0.96;");
    expect(css).toContain("prefers-reduced-motion: reduce");
  });
});
