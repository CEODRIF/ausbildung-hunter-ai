import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { GET as getLocaleDict } from "@/app/api/i18n/[lang]/route";

const root = process.cwd();
const read = (rel: string) => readFileSync(resolve(root, rel), "utf8");

describe("lightweight bundle & asset invariants", () => {
  it("client i18n provider never imports the 4-language dictionaries bundle at runtime", () => {
    const provider = read("src/lib/i18n/index.tsx");
    const meta = read("src/lib/i18n/meta.ts");
    expect(provider).not.toContain("./dictionaries");
    expect(provider).not.toContain("./core");
    expect(meta).not.toMatch(/import\s+\{[^}]*dictionaries/);
    expect(provider).toContain('"/dashboard/deckblatt"');
  });

  it("GET /api/i18n/[lang] returns a single edge-cached locale dictionary and 404s unknown locales", async () => {
    const arRes = await getLocaleDict(
      new Request("https://ausbildungsweg.net/api/i18n/ar"),
      { params: Promise.resolve({ lang: "ar" }) },
    );
    expect(arRes.status).toBe(200);
    expect(arRes.headers.get("cache-control")).toContain("max-age=86400");
    const arJson = (await arRes.json()) as { nav?: { dashboard?: string } };
    expect(typeof arJson.nav?.dashboard).toBe("string");

    const badRes = await getLocaleDict(
      new Request("https://ausbildungsweg.net/api/i18n/xx"),
      { params: Promise.resolve({ lang: "xx" }) },
    );
    expect(badRes.status).toBe(404);
  });

  it("removes dead unused public/flight and legacy branding JPG files without touching active airplane assets", () => {
    expect(existsSync(resolve(root, "public/flight"))).toBe(false);
    expect(existsSync(resolve(root, "public/branding/logo-full.jpg"))).toBe(
      false,
    );
    expect(existsSync(resolve(root, "public/branding/logo-emblem.jpg"))).toBe(
      false,
    );
    expect(existsSync(resolve(root, "public/branding/logo-wordmark.jpg"))).toBe(
      false,
    );
    // Active airplane assets must remain untouched
    expect(existsSync(resolve(root, "public/models/airliner.glb"))).toBe(true);
    expect(existsSync(resolve(root, "public/sky/day-sky.webp"))).toBe(true);
    expect(existsSync(resolve(root, "public/sky/night-sky.webp"))).toBe(true);
  });

  it("lazy-loads heavy xlsx, pdf-lib, Step2Companies, and parked DeckblattGenerator on demand", () => {
    const importParse = read("src/components/bewerbung-automation/import-parse.ts");
    expect(importParse).not.toMatch(/^import\s+.*from\s+["']xlsx["']/m);
    expect(importParse).toContain('import("xlsx")');

    const exporter = read("src/lib/deckblatt-studio/exporter.ts");
    expect(exporter).not.toMatch(/^import\s+.*from\s+["']pdf-lib["']/m);
    expect(exporter).toContain('import("pdf-lib")');

    const autoClient = read("src/components/auto-bewerb/auto-bewerb-client.tsx");
    expect(autoClient).toContain('import("./step2-companies")');

    const deckblattPage = read("src/app/deckblatt/page.tsx");
    expect(deckblattPage).toContain('import("@/components/deckblatt-generator")');
  });
});
