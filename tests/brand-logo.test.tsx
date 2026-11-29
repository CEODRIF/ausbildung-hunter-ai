// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  BrandLogo,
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

  it("keeps the compact mark variant within the previous square footprint", () => {
    const { container } = render(<BrandLogo variant="mark" href={null as never} size={30} />);
    const images = container.querySelectorAll("img");
    expect(images).toHaveLength(2);
    expect(images[0]).toHaveAttribute("src", BRAND_LOGO_LIGHT_EMBLEM_URL);
    expect(images[1]).toHaveAttribute("src", BRAND_LOGO_DARK_EMBLEM_URL);
    expect(images[0].parentElement).toHaveStyle({ height: "30px" });
    expect(images[0].parentElement).toHaveStyle({ width: "65px" });
  });
});
