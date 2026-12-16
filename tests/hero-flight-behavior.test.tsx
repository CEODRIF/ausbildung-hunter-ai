// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FLIGHT_MEDIA, HeroFlight } from "@/components/landing/hero-flight";

function mockMatchMedia(reduced: boolean) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query.includes("prefers-reduced-motion") ? reduced : false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

describe("HeroFlight behavior (adaptive Blender 3D Day/Night & transitions)", () => {
  beforeEach(() => {
    document.documentElement.className = "";
    mockMatchMedia(false);
    Object.defineProperty(window, "innerWidth", { writable: true, configurable: true, value: 1440 });
    Object.defineProperty(navigator, "hardwareConcurrency", { configurable: true, value: 8 });
    Object.defineProperty(navigator, "deviceMemory", { configurable: true, value: 8 });
    Object.defineProperty(navigator, "connection", { configurable: true, value: { saveData: false, effectiveType: "4g" } });
    vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(() => Promise.resolve());
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("renders HD Day Blender landing video on capable desktops and switches to Night with sunset transition animation", async () => {
    const { container } = render(<HeroFlight />);
    const root = container.firstElementChild as HTMLElement;
    expect(root.getAttribute("data-hero-mode")).toBe("day");
    expect(root.getAttribute("data-hero-tier")).toBe("hd");

    const dayVideo = container.querySelector(".hero-flight-layer--day video") as HTMLVideoElement | null;
    expect(dayVideo).not.toBeNull();
    expect(dayVideo?.getAttribute("src")).toBe(FLIGHT_MEDIA.day.hd);
    expect(container.querySelector(".hero-flight-layer--day")?.className).toContain("is-active");
    expect(container.querySelector(".hero-flight-layer--night")?.className).toContain("is-hidden");

    // Toggle to Dark Mode -> triggers Day -> Night sunset transition & activates Night video
    await act(async () => {
      document.documentElement.classList.add("dark");
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(root.getAttribute("data-hero-mode")).toBe("night");
    expect(container.querySelector(".hero-flight-layer--night")?.className).toContain("is-active");
    expect(container.querySelector(".hero-twilight-sweep--to-night")).not.toBeNull();
    const nightVideo = container.querySelector(".hero-flight-layer--night video") as HTMLVideoElement | null;
    expect(nightVideo?.getAttribute("src")).toBe(FLIGHT_MEDIA.night.hd);

    // Toggle back to Light Mode -> triggers Night -> Day sunrise transition
    await act(async () => {
      document.documentElement.classList.remove("dark");
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(root.getAttribute("data-hero-mode")).toBe("day");
    expect(container.querySelector(".hero-twilight-sweep--to-day")).not.toBeNull();
  });

  it("selects lightweight SD video on mobile or low-RAM devices", () => {
    Object.defineProperty(window, "innerWidth", { writable: true, configurable: true, value: 390 });
    Object.defineProperty(navigator, "deviceMemory", { configurable: true, value: 2 });

    const { container } = render(<HeroFlight />);
    const root = container.firstElementChild as HTMLElement;
    expect(root.getAttribute("data-hero-tier")).toBe("sd");
    const dayVideo = container.querySelector(".hero-flight-layer--day video") as HTMLVideoElement | null;
    expect(dayVideo?.getAttribute("src")).toBe(FLIGHT_MEDIA.day.sd);
  });

  it("respects prefers-reduced-motion by rendering static posters with zero video playback", () => {
    mockMatchMedia(true);
    const { container } = render(<HeroFlight />);
    expect(container.querySelectorAll("video").length).toBe(0);
    expect(container.querySelectorAll(".hero-flight-poster").length).toBe(2);
  });
});
