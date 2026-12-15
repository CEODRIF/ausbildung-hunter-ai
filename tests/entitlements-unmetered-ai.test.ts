import { describe, expect, it, vi } from "vitest";

/**
 * Regression: a plus/pro plan row with `ai_requests_per_day = NULL` (unmetered)
 * must resolve to `aiPerDay: null` — NOT fall back to the no-entitlement
 * default (0), which denied every AI request ("AI daily request limit reached").
 */

let planRow: Record<string, unknown> | null = null;
let subRow: Record<string, unknown> | null = null;

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: table === "subscriptions" ? subRow : planRow }),
        }),
      }),
    }),
  }),
}));

const { getEntitlements } = await import("@/lib/billing/entitlements");

const activePro = {
  plan: "pro",
  status: "active",
  provider: "manual",
  current_period_start: null,
  current_period_end: null,
  canceled_at: null,
  trial_activated_at: null,
};

describe("getEntitlements — unmetered AI plans", () => {
  it("NULL ai_requests_per_day on an active pro row → aiPerDay null (unlimited)", async () => {
    subRow = activePro;
    planRow = { plan_id: "pro", emails_per_day: 500, ai_requests_per_day: null };
    const e = await getEntitlements("u1");
    expect(e.planId).toBe("pro");
    expect(e.source).toBe("subscription");
    expect(e.aiPerDay).toBeNull();
  });

  it("a numeric cap is still returned as is", async () => {
    subRow = activePro;
    planRow = { plan_id: "pro", emails_per_day: 500, ai_requests_per_day: 120 };
    expect((await getEntitlements("u1")).aiPerDay).toBe(120);
  });

  it("a missing plan row still fails closed at 0", async () => {
    subRow = activePro;
    planRow = null;
    const e = await getEntitlements("u1");
    expect(e.aiPerDay).toBe(0);
    expect(e.source).toBe("default");
  });
});
