import { readFileSync } from "node:fs";
import { readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Regression guards for the Blender 3D German-landing hero.
 *
 * Pins:
 *   - the four old static hero photos remain GONE (files and every reference),
 *   - the hero renders synchronized Day & Night Blender 3D landing animations
 *     (HD for desktops + SD for mobile/weak/Save-Data devices + WebP posters),
 *   - the theme `dark` class remains the single source of truth for day/night
 *     (MutationObserver, 2000 ms sunset/sunrise transition animation),
 *   - performance/a11y wiring: adaptive HD/SD quality tier, prefers-reduced-motion,
 *     manual header play/pause, hidden-tab pause, off-screen pause,
 *   - the landing-page contract: headline, GET search form, scrim.
 */
const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const read = (relative: string) => readFileSync(resolve(root, relative), "utf8");

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = resolve(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      if (entry === "node_modules" || entry === ".next" || entry === "dist") continue;
      walk(full, out);
    } else {
      out.push(full);
    }
  }
  return out;
}

const OLD_PHOTOS = [
  "photo_6015007192047620733_y.jpg",
  "photo_6015007192047620734_y.jpg",
  "photo_6015007192047620735_y.jpg",
  "photo_6015007192047620736_y.jpg",
];

describe("photo-based hero removal", () => {
  it("the four hero photographs are deleted from public/", () => {
    for (const name of OLD_PHOTOS) {
      expect(() => readFileSync(resolve(root, `public/hero/${name}`)), name).toThrow();
    }
  });

  it("no source or test references the old photos or /hero/ paths", () => {
    const offenders: string[] = [];
    for (const dir of ["src", "tests"]) {
      const base = resolve(root, dir);
      for (const file of walk(base)) {
        if (file.endsWith("hero-flight.test.ts")) continue; // contains the literal probe strings
        const content = readFileSync(file, "utf8");
        for (const name of OLD_PHOTOS) {
          if (content.includes(name)) offenders.push(`${file} -> ${name}`);
        }
        if (content.includes("/hero/")) offenders.push(`${file} -> "/hero/"`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("obsolete photo CSS is removed from globals.css", () => {
    const css = read("src/app/globals.css");
    for (const gone of [
      ".hero-photo",
      ".hero-cam",
      ".hero-glow",
      ".hero-haze",
      ".hero-sheen",
      ".hero-bank",
      "@keyframes hero-cam",
      "@keyframes hero-float",
      "@keyframes bank-drift",
    ]) {
      expect(css, gone).not.toContain(gone);
    }
    for (const kept of [".sky-hero", ".hero-stars", ".hero-scrim", ".hero-flight-layer", ".hero-twilight-sweep"]) {
      expect(css, kept).toContain(kept);
    }
  });

  it("the parallax wrapper for the photos is gone", () => {
    expect(() => read("src/components/landing/hero-parallax.tsx")).toThrow();
    const page = read("src/app/page.tsx");
    expect(page).not.toContain("HeroParallax");
    expect(page).not.toContain("HeroScene");
  });
});

describe("Blender 3D German landing hero", () => {
  const flight = read("src/components/landing/hero-flight.tsx");
  const sky = read("src/components/landing/sky.tsx");

  it("page.tsx mounts HeroFlight and keeps the search contract", () => {
    const page = read("src/app/page.tsx");
    const hero = read("src/components/landing/hero-search.tsx");
    expect(page).toContain('import { HeroFlight } from "@/components/landing/hero-flight";');
    expect(page).toContain("<HeroFlight />");
    expect(page).toContain("<HeroSearch signedIn={signedIn} />");
    expect(page).toContain("supabase.auth.getUser()");
    expect(hero).toContain('action="/opportunities"');
    expect(hero).toContain('method="get"');
    expect(hero).toContain('name="q"');
    expect(hero).toContain("/login?returnTo=");
    expect(hero).toContain("/api/search-count");
    expect(page).toContain(
      "display-title hero-shadow mt-6 text-balance text-[clamp(2.25rem,8vw,4.5rem)] text-white",
    );
  });

  it("is a client component layering Day & Night Blender 3D renders over HeroFallbackSky", () => {
    expect(flight).toContain('"use client"');
    expect(flight).toContain("<HeroFallbackSky />");
    expect(flight).toContain("<video");
    expect(flight).toContain("hero-flight-layer--day");
    expect(flight).toContain("hero-flight-layer--night");
    expect(flight).toContain("hero-twilight-sweep");
    expect(flight).toContain("pointer-events-none absolute inset-0 overflow-hidden");
    expect(sky).toContain("pointer-events-none absolute inset-0 overflow-hidden");
  });

  it("watches the theme system as the single source of truth with 2000ms day/night transition", () => {
    expect(flight).toContain("MutationObserver");
    expect(flight).toContain('attributeFilter: ["class"]');
    expect(flight).toContain('classList.contains("dark")');
    expect(flight).toContain("2000");
    expect(flight).toContain("to-night");
    expect(flight).toContain("to-day");
  });

  it("ships adaptive quality, reduced motion, manual pause, and visibility/viewport pause", () => {
    // Adaptive HD / SD selection for powerful vs weak/mobile devices
    expect(flight).toContain("deviceMemory");
    expect(flight).toContain("hardwareConcurrency");
    expect(flight).toContain("saveData");
    // Accessibility & motion preference
    expect(flight).toContain("prefers-reduced-motion");
    expect(flight).toContain("subscribeMotionPreference");
    expect(flight).toContain("hero-motion-paused");
    // Pause when hidden or off-screen
    expect(flight).toContain("visibilitychange");
    expect(flight).toContain("IntersectionObserver");
  });

  it("ships all synchronized Blender 3D Day/Night HD, SD, and WebP poster assets in public/flight/", () => {
    const expectedAssets = [
      "public/flight/landing-day-hd.mp4",
      "public/flight/landing-day-sd.mp4",
      "public/flight/landing-night-hd.mp4",
      "public/flight/landing-night-sd.mp4",
      "public/flight/landing-day-poster.webp",
      "public/flight/landing-night-poster.webp",
    ];
    for (const rel of expectedAssets) {
      const buf = readFileSync(resolve(root, rel));
      expect(buf.length, rel).toBeGreaterThan(20_000);
    }
  });
});
