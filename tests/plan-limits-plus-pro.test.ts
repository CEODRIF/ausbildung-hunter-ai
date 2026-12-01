import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PLUS_PRO_FEATURE_LIMITS } from "@/lib/billing/plans";

/**
 * Plus/Pro limits — OWNER DECISION 2026-12-01.
 *
 *   ai_assistant       -> unlimited (ai_requests_per_day = NULL)
 *   resume_ai          -> unlimited (JSON null in the matrix)
 *   cover_letter       -> unlimited (JSON null in the matrix)
 *   opportunity_search -> unlimited (JSON null in the matrix)
 *
 * The database is the enforcement source; `PLUS_PRO_FEATURE_LIMITS` is its
 * TS mirror and the migration is the applied change. This test keeps the two
 * from drifting apart, and pins "unlimited" to the documented representation
 * (NULL / JSON null = unmetered) rather than to a magic number.
 */
const SQL = readFileSync(
  "supabase/migrations/20261225000000_plus_pro_unlimited_ai.sql",
  "utf8",
);

describe("plus/pro migration (20261225)", () => {
  it("nulls the AI column for exactly the two admin tiers", () => {
    expect(SQL).toContain("set ai_requests_per_day = null");
    expect(SQL).toContain("where plan_id in ('plus', 'pro')");
  });

  it("unmeters both generators AND the search", () => {
    expect(SQL).toContain('"cover_letter": null');
    expect(SQL).toContain('"resume_ai": null');
    expect(SQL).toContain('"opportunity_search": null');
    // A numeric search cap must not linger in this migration.
    expect(SQL).not.toContain('"opportunity_search": 150');
    expect(SQL).not.toContain('"opportunity_search": 300');
  });

  it("merges into the existing matrix (no other feature is dropped)", () => {
    expect(SQL).toContain("coalesce(feature_limits, '{}'::jsonb) ||");
    for (const untouched of [
      "scanner",
      "deckblatt",
      "email_drafts",
      "saved_opportunities",
      "saved_applications",
      "automation",
      "upload",
    ]) {
      expect(SQL).not.toContain(`"${untouched}"`);
    }
  });
});

describe("TS mirror matches the migration", () => {
  for (const plan of ["plus", "pro"] as const) {
    it(`${plan}: cover_letter/resume_ai/search/AI are all unmetered`, () => {
      const row = PLUS_PRO_FEATURE_LIMITS[plan];
      expect(row.cover_letter).toBeNull();
      expect(row.resume_ai).toBeNull();
      // null = unmetered (the engine never reads it as zero).
      expect(row.opportunity_search).toBeNull();
    });

    it(`${plan}: every other feature keeps its 20261125 value`, () => {
      const expected =
        plan === "plus"
          ? { scanner: 20, deckblatt: 15, email_drafts: 60, saved_opportunities: 200, saved_applications: 200, automation: 100, upload: 15 }
          : { scanner: 60, deckblatt: 30, email_drafts: 120, saved_opportunities: 500, saved_applications: 500, automation: 250, upload: 15 };
      for (const [key, value] of Object.entries(expected)) {
        expect(PLUS_PRO_FEATURE_LIMITS[plan][key as keyof typeof expected], key).toBe(value);
      }
      // The salary calculator was already unmetered and stays so.
      expect(PLUS_PRO_FEATURE_LIMITS[plan].salary_calculator).toBeNull();
    });
  }
});

describe("the PAGE keeps its own daily ceiling (unlimited plan or not)", () => {
  const RL = readFileSync("src/lib/rate-limit.ts", "utf8");
  const CV_ROUTE = readFileSync("src/app/api/auto-bewerb/generate-cv/route.ts", "utf8");
  const LETTER_ROUTE = readFileSync("src/app/api/auto-bewerb/generate-letter/route.ts", "utf8");
  const STEP4 = readFileSync("src/components/auto-bewerb/step4-cv-generation.tsx", "utf8");
  const STEP5 = readFileSync("src/components/auto-bewerb/step5-cover-letter.tsx", "utf8");

  it("both page scopes exist at 100 per 24 h", () => {
    expect(RL).toContain("auto_bewerb_cv_daily: { max: 100, windowSeconds: 86400 }");
    expect(RL).toContain("auto_bewerb_letter_daily: { max: 100, windowSeconds: 86400 }");
  });

  it("each generator route enforces its page scope with its own code", () => {
    for (const [route, scope] of [
      [CV_ROUTE, "auto_bewerb_cv_daily"],
      [LETTER_ROUTE, "auto_bewerb_letter_daily"],
    ] as const) {
      expect(route).toContain(`checkRateLimit("${scope}", user.id)`);
      expect(route).toContain('code: "page_daily_limit"');
      // 429 (not a silent skip) and no plan lookup involved.
      expect(route).toContain("status: 429");
    }
  });

  it("the wizard stops the run on the page limit exactly like on a plan limit", () => {
    for (const step of [STEP4, STEP5]) {
      expect(step).toContain('failure?.code === "page_daily_limit"');
      expect(step).toContain('failure.code === "page_daily_limit"');
    }
  });
});
