import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PLUS_PRO_FEATURE_LIMITS } from "@/lib/billing/plans";

/**
 * Plus/Pro limits — OWNER DECISION 2026-12-01.
 *
 *   ai_assistant       -> unlimited (ai_requests_per_day = NULL)
 *   resume_ai          -> 100 per cycle
 *   cover_letter       -> 100 per day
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

  it("raises the two generation caps to 100 and unmeters the search", () => {
    expect(SQL).toContain('"cover_letter": 100');
    expect(SQL).toContain('"resume_ai": 100');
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
    it(`${plan}: cover_letter/resume_ai = 100, search + AI unmetered`, () => {
      const row = PLUS_PRO_FEATURE_LIMITS[plan];
      expect(row.cover_letter).toBe(100);
      expect(row.resume_ai).toBe(100);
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
