import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  DECKBLATT_FIELDS,
  DECKBLATT_SECTORS,
  buildDefaultHeadline,
  getDeckblattField,
} from "@/lib/deckblatt-studio/fields";
import {
  DECKBLATT_STUDIO_TEMPLATES,
  getDeckblattStudioTemplate,
  getTemplatesForSector,
} from "@/lib/deckblatt-studio/templates";
import { generateDeckblattStudioDesign } from "@/lib/deckblatt-studio/ai-engine";

vi.mock("server-only", () => ({}));

describe("Deckblatt Studio — 20 templates & comprehensive German career fields", () => {
  it("bundles exactly 20 unique professional Deckblatt templates (2 dedicated per sector across 8 layouts)", () => {
    expect(DECKBLATT_STUDIO_TEMPLATES).toHaveLength(20);
    const ids = new Set(DECKBLATT_STUDIO_TEMPLATES.map((t) => t.id));
    expect(ids.size).toBe(20);

    const layouts = new Set(DECKBLATT_STUDIO_TEMPLATES.map((t) => t.layout));
    expect(layouts.size).toBe(8);

    const motifs = new Set(DECKBLATT_STUDIO_TEMPLATES.map((t) => t.motif));
    expect(motifs.size).toBe(20);

    const categories = new Set(
      DECKBLATT_STUDIO_TEMPLATES.map((t) => t.category),
    );
    expect(categories.size).toBe(5);

    for (const sector of DECKBLATT_SECTORS) {
      const pair = getTemplatesForSector(sector.id);
      expect(pair, `sector ${sector.id}`).toHaveLength(2);
    }
  });

  it("covers all 10 German career sectors with 45+ real professions and valid template recommendations", () => {
    expect(DECKBLATT_SECTORS).toHaveLength(10);
    expect(DECKBLATT_FIELDS.length).toBeGreaterThanOrEqual(45);

    const templateIds = new Set(DECKBLATT_STUDIO_TEMPLATES.map((t) => t.id));
    for (const field of DECKBLATT_FIELDS) {
      expect(field.recommendedTemplates).toHaveLength(3);
      for (const tplId of field.recommendedTemplates) {
        expect(templateIds.has(tplId), `${field.id} -> ${tplId}`).toBe(true);
      }
      expect(field.defaultHighlights).toHaveLength(3);
    }
    expect(getDeckblattField("custom").id).toBe("custom");
  });

  it("formats clean German Ausbildung and Arbeit headlines", () => {
    expect(buildDefaultHeadline("Koch / Köchin", "ausbildung")).toBe(
      "Bewerbung um einen Ausbildungsplatz als Koch / Köchin",
    );
    expect(buildDefaultHeadline("Pflegefachmann", "arbeit")).toBe(
      "Bewerbung als Pflegefachmann",
    );
  });

  it("generates a complete fallback-safe design even without live API keys", async () => {
    const originalG1 = process.env.GEMINI_SMART_INPUT_API_KEY;
    const originalG2 = process.env.GEMINI_GROUNDING_API_KEY;
    const originalG3 = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_SMART_INPUT_API_KEY;
    delete process.env.GEMINI_GROUNDING_API_KEY;
    delete process.env.GEMINI_API_KEY;

    try {
      const res = await generateDeckblattStudioDesign({
        fieldId: "pflegefachmann",
        applicationMode: "ausbildung",
        templateId: "auto",
        targetCompany: "Charité Berlin",
        skills: ["Teamfähigkeit", "Pflege"],
        useAiBackdrop: false,
      });

      expect(getDeckblattStudioTemplate(res.templateId).id).toBe(res.templateId);
      expect(res.headline).toContain("Pflegefachmann");
      expect(res.tagline).toContain("Charité Berlin");
      expect(res.highlights).toHaveLength(3);
      expect(res.anlagen.length).toBeGreaterThanOrEqual(3);
    } finally {
      if (originalG1 !== undefined) process.env.GEMINI_SMART_INPUT_API_KEY = originalG1;
      if (originalG2 !== undefined) process.env.GEMINI_GROUNDING_API_KEY = originalG2;
      if (originalG3 !== undefined) process.env.GEMINI_API_KEY = originalG3;
    }
  });

  it("places /dashboard/deckblatt directly below /dashboard/cover-letter in navigation", () => {
    const shell = readFileSync("src/components/app-shell.tsx", "utf8");
    const coverIdx = shell.indexOf('href: "/dashboard/cover-letter"');
    const deckblattIdx = shell.indexOf('href: "/dashboard/deckblatt"');
    expect(coverIdx).toBeGreaterThan(-1);
    expect(deckblattIdx).toBeGreaterThan(coverIdx);
    expect(deckblattIdx - coverIdx).toBeLessThan(200);
  });
});
