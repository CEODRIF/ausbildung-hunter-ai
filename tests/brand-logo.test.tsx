// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { existsSync, readFileSync } from "node:fs";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  BrandLogo,
  BRAND_FAVICON_DARK_URL,
  BRAND_FAVICON_LIGHT_URL,
  BRAND_LOGO_DARK_EMBLEM_URL,
  BRAND_LOGO_DARK_WORDMARK_URL,
  BRAND_LOGO_LIGHT_EMBLEM_URL,
  BRAND_LOGO_LIGHT_WORDMARK_URL,
} from "@/components/brand-logo";

describe("BrandLogo theme-aware transparent artwork", () => {
  it("renders both theme-specific transparent emblem and wordmark assets without chips", () => {
    const { container } = render(<BrandLogo href={null as never} size={36} />);
    const images = container.querySelectorAll("img");
    expect(images).toHaveLength(4);
    expect(images[0]).toHaveAttribute("src", BRAND_LOGO_LIGHT_EMBLEM_URL);
    expect(images[1]).toHaveAttribute("src", BRAND_LOGO_DARK_EMBLEM_URL);
    expect(images[2]).toHaveAttribute("src", BRAND_LOGO_LIGHT_WORDMARK_URL);
    expect(images[3]).toHaveAttribute("src", BRAND_LOGO_DARK_WORDMARK_URL);
    expect(images[2]).toHaveAttribute("alt", "AusbildungsWeg");
    expect(images[3]).toHaveAttribute("alt", "");
    expect(images[0].className).toContain("dark:hidden");
    expect(images[1].className).toContain("dark:block");
    expect(images[2].className).toContain("dark:hidden");
    expect(images[3].className).toContain("dark:block");
    for (const image of images) {
      expect(image.className).not.toContain("bg-white");
      expect(image.className).not.toContain("ring-");
    }
  });

  it("keeps the compact mark variant within a balanced square footprint", () => {
    const { container } = render(<BrandLogo variant="mark" href={null as never} size={30} />);
    const images = container.querySelectorAll("img");
    expect(images).toHaveLength(2);
    expect(images[0]).toHaveAttribute("src", BRAND_LOGO_LIGHT_EMBLEM_URL);
    expect(images[1]).toHaveAttribute("src", BRAND_LOGO_DARK_EMBLEM_URL);
    expect(images[0].parentElement).toHaveStyle({ height: "30px" });
    expect(images[0].parentElement).toHaveStyle({ width: "34px" });
  });

  it("renders light-on-dark artwork when tone='light' is requested on dark surfaces", () => {
    const { container } = render(<BrandLogo tone="light" href={null as never} size={34} />);
    const images = container.querySelectorAll("img");
    expect(images).toHaveLength(2);
    expect(images[0]).toHaveAttribute("src", BRAND_LOGO_DARK_EMBLEM_URL);
    expect(images[1]).toHaveAttribute("src", BRAND_LOGO_DARK_WORDMARK_URL);
  });

  it("ships dedicated light and dark favicons plus app icons and class-based dark variant", () => {
    expect(BRAND_FAVICON_LIGHT_URL).toBe("/branding/favicon-light.png");
    expect(BRAND_FAVICON_DARK_URL).toBe("/branding/favicon-dark.png");
    expect(existsSync("public/branding/favicon-light.png")).toBe(true);
    expect(existsSync("public/branding/favicon-dark.png")).toBe(true);
    expect(existsSync("src/app/icon.png")).toBe(true);
    expect(existsSync("src/app/apple-icon.png")).toBe(true);
    expect(existsSync("src/app/favicon.ico")).toBe(true);
    const css = readFileSync("src/app/globals.css", "utf8");
    expect(css).toContain("@custom-variant dark");
  });
});
