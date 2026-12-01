import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Bulk generation vs. the plan allowance (steps 4 and 5).
 *
 * Reported symptom: pressing "Alle generieren" painted an identical red
 * "Ihr Lebenslauf-AI-Limit ist erreicht" row on EVERY company — the run kept
 * hammering a limit that was already exhausted. The wizard must:
 *   1. know the allowance up front (one read of `resume_ai` / `cover_letter`),
 *   2. stop the whole run at the FIRST exhausted unit (leaving the remaining
 *      rows untouched instead of failed), and
 *   3. state the situation ONCE — limit, reset time, what was created.
 *
 * These are source contracts: the behaviour lives in client components that
 * need a live workspace + network to mount, so the invariants are pinned at
 * the source level (same approach as the other step tests).
 */
const read = (p: string) => readFileSync(p, "utf8");
const STEP4 = read("src/components/auto-bewerb/step4-cv-generation.tsx");
const STEP5 = read("src/components/auto-bewerb/step5-cover-letter.tsx");
const ACTIONS = read("src/app/auto-bewerb/actions.ts");

describe("plan allowance is read from the first party", () => {
  it("exposes resume_ai and cover_letter allowances through one action", () => {
    expect(ACTIONS).toContain("export async function getGenerationAllowanceAction");
    expect(ACTIONS).toContain('checkFeature(user.id, "resume_ai")');
    expect(ACTIONS).toContain('checkFeature(user.id, "cover_letter")');
    // `remaining: null` means UNMETERED — it must never be reported as zero.
    expect(ACTIONS).toContain("remaining: e.remaining");
  });

  it("both steps load their own allowance (cv / letter) on mount", () => {
    expect(STEP4).toContain("setAllowance(next.cv)");
    expect(STEP5).toContain("setAllowance(next.letter)");
    // Hook order safety: the effect is declared before the empty-state return.
    expect(STEP4.indexOf("useEffect(")).toBeLessThan(
      STEP4.indexOf("if (ws.companies.length === 0)"),
    );
    expect(STEP5.indexOf("useEffect(")).toBeLessThan(
      STEP5.indexOf("if (ws.companies.length === 0)"),
    );
  });
});

describe("a run stops at the first exhausted unit", () => {
  for (const [name, src] of [
    ["step 4 (CV)", STEP4],
    ["step 5 (letter)", STEP5],
  ] as const) {
    it(`${name}: the failure carries the route CODE`, () => {
      expect(src).toContain("code?: string; message: string");
      expect(src).toContain("code: data.code");
    });

    it(`${name}: quota_exhausted breaks the loop and clears the row state`, () => {
      // Both the PLAN limit and the PAGE daily ceiling stop the run.
      const quotaBlock = src.slice(
        src.indexOf('if (failure?.code === "quota_exhausted"'),
      );
      expect(quotaBlock.length).toBeGreaterThan(0);
      // The row is not marked failed (it was never attempted/failed by the
      // provider) and the loop exits instead of retrying every company.
      expect(quotaBlock.slice(0, 400)).toContain("clearCompanyState");
      expect(quotaBlock.slice(0, 400)).toContain("break;");
      expect(quotaBlock.slice(0, 400)).toContain("setQuotaStop(true)");
      // A retry that hits the limit does not paint a red row either.
      expect(src).toContain('} else if (failure.code === "quota_exhausted" || failure.code === "page_daily_limit") {');
    });

    it(`${name}: the bulk button is disabled when nothing is left`, () => {
      expect(src).toContain("quotaLeft === 0");
      expect(src).toContain("|| quotaBlocked}");
    });

    it(`${name}: one clear banner states limit, reset and progress`, () => {
      expect(src).toContain("quotaBlocked || quotaStop");
      expect(src).toContain('t("autoBewerb.quotaStoppedBody"');
      expect(src).toContain("resetsAt");
    });
  }
});

describe("the banner texts exist in every locale", () => {
  const dict = read("src/lib/i18n/dictionaries.ts");
  for (const key of [
    "quotaExhaustedTitle",
    "quotaExhaustedBody",
    "quotaLetterTitle",
    "quotaLetterBody",
    "quotaStoppedBody",
  ]) {
    it(`${key} is translated 4×`, () => {
      const occurrences = dict.split(`${key}:`).length - 1;
      expect(occurrences, `${key} translations`).toBe(4);
    });
  }
});
