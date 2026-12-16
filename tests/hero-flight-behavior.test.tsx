// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { HeroFlight } from "@/components/landing/hero-flight";

describe("HeroFlight behavior (photorealistic skies + interactive 3D canvas)", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders photorealistic Day & Night sky backdrops underneath the 3D flight canvas", () => {
    const { container } = render(<HeroFlight />);

    const daySky = container.querySelector(".hero-sky-backdrop--day") as HTMLElement | null;
    const nightSky = container.querySelector(".hero-sky-backdrop--night") as HTMLElement | null;
    const canvas = container.querySelector("canvas.hero-flight-canvas");

    expect(daySky).not.toBeNull();
    expect(nightSky).not.toBeNull();
    expect(daySky?.style.backgroundImage).toContain("/sky/day-sky.webp");
    expect(nightSky?.style.backgroundImage).toContain("/sky/night-sky.webp");
    expect(canvas).not.toBeNull();
  });

  it("preserves overflow-hidden decorative wrapper and night star shimmer layers", () => {
    const { container } = render(<HeroFlight />);
    const root = container.firstElementChild as HTMLElement | null;

    expect(root?.getAttribute("aria-hidden")).toBe("true");
    expect(root?.className).toContain("pointer-events-none");
    expect(root?.className).toContain("overflow-hidden");
    expect(container.querySelector(".hero-stars--bright")).not.toBeNull();
    expect(container.querySelector(".hero-stars--faint")).not.toBeNull();
  });
});
