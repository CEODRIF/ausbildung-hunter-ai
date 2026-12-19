import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildQuickAddPayload,
  compactAdTextForAi,
  enrichAdExtractFromText,
  normalizeAdTextForCache,
} from "../src/lib/auto-bewerb/ad-preprocess";
import { adExtractSchema } from "../src/lib/studio/schema";

const ROOT = path.resolve(__dirname, "..");

function readSource(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

describe("Step 2 ad preprocessing, AI token savings & zero-loss enrichment", () => {
  it("strips web-portal boilerplate, duplicate paragraphs, and tracking URL params while keeping all job facts", () => {
    const noisyAd = [
      "Cookie-Einstellungen",
      "Datenschutz",
      "Impressum",
      "Jetzt bewerben",
      "Ausbildung zum Fachinformatiker Anwendungsentwicklung (m/w/d)",
      "NordTech Solutions GmbH — Hamburg, Start 01.08.2027",
      "Wir suchen motivierte Auszubildende mit Teamfähigkeit, Eigeninitiative und analytischem Denken.",
      "Wir suchen motivierte Auszubildende mit Teamfähigkeit, Eigeninitiative und analytischem Denken.",
      "https://portal.example.de/jobs/123?utm_source=google&utm_medium=cpc&utm_campaign=summer2027_very_long_tracking_string",
      "Bewerbung per E-Mail bis 30.09.2026 an Frau Lisa Meyer, karriere@nordtech.de",
      "Ähnliche Jobs",
      "Anzeige drucken",
      "Auf LinkedIn teilen",
    ].join("\n\n");

    const compacted = compactAdTextForAi(noisyAd);
    expect(compacted.length).toBeLessThan(noisyAd.length * 0.72);
    expect(compacted).not.toContain("Cookie-Einstellungen");
    expect(compacted).not.toContain("utm_source=");
    expect(compacted).not.toContain("Ähnliche Jobs");
    expect(compacted).toContain("NordTech Solutions GmbH");
    expect(compacted).toContain("karriere@nordtech.de");
    expect(compacted).toContain("Frau Lisa Meyer");
    expect(compacted).toContain("30.09.2026");
  });

  it("caps oversized 20,000-char ads to <= 7,510 chars while preserving both head requirements and tail contact info", () => {
    const header = "Ausbildung Pflegefachmann (m/w/d) — Charité Klinik Berlin\nAnforderungen: Deutsch B2, Teamfähigkeit.\n";
    const filler = "Allgemeine Beschreibung des Klinikalltags und moderner Stationen. ".repeat(350);
    const tail = "\nBewerbung per E-Mail bis zum 15.10.2026 an Frau Dr. Weber, bewerbung@klinik-berlin.de.";
    const hugeAd = `${header}${filler}${tail}`;

    const compacted = compactAdTextForAi(hugeAd);
    expect(compacted.length).toBeLessThanOrEqual(7_520);
    expect(compacted).toContain("Charité Klinik Berlin");
    expect(compacted).toContain("bewerbung@klinik-berlin.de");
    expect(compacted).toContain("15.10.2026");
  });

  it("enrichAdExtractFromText fills ONLY empty contact/date fields and never overwrites AI values", () => {
    const rawAd =
      "Ausbildungsstart: 01.09.2027. Bitte senden Sie Ihre Bewerbung bis zum 31.05.2027 " +
      "an Frau Sabine Klein, jobs@beispiel-gmbh.de (nicht an noreply@portal.de).";

    const emptyExtract = adExtractSchema.parse({
      company: "Beispiel GmbH",
      jobTitle: "Mechatroniker (m/w/d)",
    });

    const enriched = enrichAdExtractFromText(emptyExtract, rawAd);
    expect(enriched.applicationEmail).toBe("jobs@beispiel-gmbh.de");
    expect(enriched.contactPerson).toBe("Frau Sabine Klein");
    expect(enriched.applicationDeadline).toBe("31.05.2027");
    expect(enriched.startDate).toBe("01.09.2027");

    // Never overwrites values the AI already provided:
    const prefilled = adExtractSchema.parse({
      company: "Beispiel GmbH",
      applicationEmail: "hr@custom.de",
      contactPerson: "Herr Max Weber",
      applicationDeadline: "15.06.2027",
      startDate: "01.08.2027",
    });
    const preserved = enrichAdExtractFromText(prefilled, rawAd);
    expect(preserved.applicationEmail).toBe("hr@custom.de");
    expect(preserved.contactPerson).toBe("Herr Max Weber");
    expect(preserved.applicationDeadline).toBe("15.06.2027");
    expect(preserved.startDate).toBe("01.08.2027");
  });

  it("normalizeAdTextForCache collapses formatting differences so duplicate ads hit cache", () => {
    const a = "Ausbildung  IT\n\n  bei   Firma GmbH\tBerlin";
    const b = "Ausbildung IT bei Firma GmbH Berlin";
    expect(normalizeAdTextForCache(a)).toBe(normalizeAdTextForCache(b));
  });

  it("buildQuickAddPayload generates a valid >=40-char adRaw and structured AdExtract with zero AI calls", () => {
    const { adRaw, extract } = buildQuickAddPayload({
      company: "Müller Bau GmbH",
      jobTitle: "Ausbildung Anlagenmechaniker SHK",
      applicationEmail: "info@mueller-bau.de",
      location: "München",
      contactPerson: "Herr Thomas Müller",
      startDate: "01.09.2027",
    });
    expect(adRaw.length).toBeGreaterThanOrEqual(40);
    expect(adExtractSchema.safeParse(extract).success).toBe(true);
    expect(extract.company).toBe("Müller Bau GmbH");
    expect(extract.applicationEmail).toBe("info@mueller-bau.de");
    expect(extract.location).toBe("München");
  });

  it("wires maxTokens ceiling, 15-min cache, parallel DB lookups, and optimistic Step 2 patchWs", () => {
    const routeSrc = readSource("src/app/api/auto-bewerb/analyze-ad/route.ts");
    expect(routeSrc).toContain("compactAdTextForAi(");
    expect(routeSrc).toContain("enrichAdExtractFromText(");
    expect(routeSrc).toContain("maxTokens: 2000");
    expect(routeSrc).toContain("AD_ANALYSIS_CACHE_TTL_MS");
    expect(routeSrc).toContain("Promise.all([");

    const step2Src = readSource("src/components/auto-bewerb/step2-companies.tsx");
    expect(step2Src).toContain("applySavedCompanyLocally");
    expect(step2Src).toContain("alreadyAnalyzedCurrent");
    expect(step2Src).toContain("buildQuickAddPayload");
  });
});
