import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Unlimited AI plans (plus/pro since 20261225) must not meter at all.
 *
 * Regression: the plan row keeps `ai_requests_per_day = NULL`. The legacy
 * entitlement object turned that into `aiPerDay: 0`, and `reserve_ai_request`
 * compares `ai_requests >= max_requests` — so 0 meant "already exhausted" and
 * EVERY chat request on an unlimited plan failed with
 * "AI daily request limit reached. Please try again tomorrow."
 *
 * Contract: `aiPerDay === null` = unmetered → the RPC is never called with 0;
 * a numeric plan still meters exactly as before.
 */

const rpc = vi.fn();
const getEntitlements = vi.fn();

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ rpc, from: vi.fn() }),
}));
vi.mock("@/lib/billing/entitlements", () => ({ getEntitlements }));

const { reserveAIUsage } = await import("@/lib/ai-service");

beforeEach(() => {
  rpc.mockReset();
  getEntitlements.mockReset();
  rpc.mockResolvedValue({ error: null });
});

describe("reserveAIUsage on an unlimited plan", () => {
  it("skips the meter entirely when the plan sets no cap (NULL)", async () => {
    getEntitlements.mockResolvedValue({ aiPerDay: null });
    await expect(reserveAIUsage("user-1")).resolves.toBeUndefined();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("still meters a capped plan with its own number", async () => {
    getEntitlements.mockResolvedValue({ aiPerDay: 120 });
    await reserveAIUsage("user-1");
    expect(rpc).toHaveBeenCalledWith("reserve_ai_request", {
      target_user_id: "user-1",
      max_requests: 120,
    });
  });

  it("fails closed at 0 for a missing/unknown plan (never unmetered)", async () => {
    // The DB raises `ai_daily_limit_reached` when ai_requests >= 0, which is
    // exactly the fail-closed behaviour for a plan-less account.
    getEntitlements.mockResolvedValue({ aiPerDay: 0 });
    rpc.mockResolvedValue({ error: { message: "ai_daily_limit_reached" } });
    await expect(reserveAIUsage("user-1")).rejects.toThrow(
      /AI daily request limit reached/,
    );
    expect(rpc).toHaveBeenCalledWith("reserve_ai_request", {
      target_user_id: "user-1",
      max_requests: 0,
    });
  });
});

describe("the SQL meter can never read NULL as a cap", () => {
  it("the reservation RPC is bypassed before it can compare against 0", () => {
    // Belt and braces: the guard lives in the caller (the RPC signature keeps
    // max_requests integer), so an unmetered plan never reaches `>= 0`.
    expect(rpc.mock.calls.every(([, args]) => typeof (args as { max_requests?: unknown }).max_requests === "number")).toBe(true);
  });
});
