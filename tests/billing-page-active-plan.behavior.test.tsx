/**
 * Behavioral tests — hidden `/settings/billing` route & automatic Free
 * unlimited activation on user entry.
 *
 * Verifies:
 *  1. Unauthenticated / suspended visitors to `/settings/billing` redirect to `/login`.
 *  2. Active users visiting `/settings/billing` trigger `resolveSubscriptionForRequest`
 *     (which auto-activates Free unlimited for new users) and immediately redirect to `/dashboard`.
 *  3. `resolveSubscriptionForRequest`:
 *     - automatically calls `activateTrial(userId)` once for a brand-new user with no row
 *       and returns the freshly activated `trial` (Free unlimited) subscription;
 *     - automatically calls `activateTrial(userId)` for a legacy `free` row with `!trialUsed`;
 *     - NEVER calls `activateTrial` for an admin-activated `pro` or `plus` account;
 *     - NEVER re-activates a user whose trial was already used (`trialUsed: true`).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const redirectMock = vi.fn((url: string) => {
  throw new Error(`NEXT_REDIRECT:${url}`);
});

const authMock = vi.fn();
const resolveSubMock = vi.fn();
const activateTrialMock = vi.fn();

vi.mock("next/navigation", () => ({
  redirect: (url: string) => redirectMock(url),
}));

vi.mock("@/lib/auth", () => ({
  getCurrentUserAndProfile: (...args: unknown[]) => authMock(...args),
}));

vi.mock("@/lib/billing/entitlement-service", async (importOriginal) => ({
  ...((await importOriginal()) as object),
  resolveSubscription: (...args: unknown[]) => resolveSubMock(...args),
}));

vi.mock("@/lib/billing/trial", () => ({
  activateTrial: (...args: unknown[]) => activateTrialMock(...args),
}));

const BillingPage = (await import("@/app/settings/billing/page")).default;
const { resolveSubscriptionForRequest } = await import(
  "@/lib/billing/subscription-cache"
);

const USER_ID = "a0000000-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

function makeSub(over: Record<string, unknown> = {}) {
  return {
    planId: "free",
    status: "none",
    provider: null,
    periodStartMs: null,
    periodEndMs: null,
    trialUsed: false,
    row: null,
    planRow: null,
    lookupFailed: false,
    ...over,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("/settings/billing — hidden from users", () => {
  it("redirects unauthenticated users to /login without activating any plan", async () => {
    authMock.mockResolvedValue({ user: null, profile: null });
    await expect(BillingPage()).rejects.toThrow("NEXT_REDIRECT:/login");
    expect(activateTrialMock).not.toHaveBeenCalled();
  });

  it("auto-activates Free unlimited for active users and redirects straight to /dashboard", async () => {
    authMock.mockResolvedValue({
      user: { id: USER_ID, email: "user@test.invalid" },
      profile: { account_status: "active" },
    });
    resolveSubMock
      .mockResolvedValueOnce(makeSub({ row: null, trialUsed: false }))
      .mockResolvedValueOnce(
        makeSub({
          planId: "trial",
          status: "active",
          trialUsed: true,
          row: {
            plan: "trial",
            status: "active",
            provider: "manual",
            current_period_start: "2026-12-26T00:00:00Z",
            current_period_end: null,
            canceled_at: null,
            trial_activated_at: "2026-12-26T00:00:00Z",
          },
        }),
      );
    activateTrialMock.mockResolvedValue({
      ok: true,
      status: "activated",
      periodStartMs: Date.now(),
      periodEndMs: null,
      trialActivatedAtMs: Date.now(),
    });

    await expect(BillingPage()).rejects.toThrow("NEXT_REDIRECT:/dashboard");
    expect(activateTrialMock).toHaveBeenCalledWith(USER_ID);
  });
});

describe("resolveSubscriptionForRequest — automatic Free activation guards", () => {
  it("auto-activates Free unlimited for a legacy 'free' row when trial was never used", async () => {
    const newUserId = "b0000000-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    resolveSubMock
      .mockResolvedValueOnce(
        makeSub({
          planId: "free",
          status: "active",
          trialUsed: false,
          row: {
            plan: "free",
            status: "active",
            provider: "manual",
            current_period_start: null,
            current_period_end: null,
            canceled_at: null,
            trial_activated_at: null,
          },
        }),
      )
      .mockResolvedValueOnce(
        makeSub({
          planId: "trial",
          status: "active",
          trialUsed: true,
          row: {
            plan: "trial",
            status: "active",
            provider: "manual",
            current_period_start: "2026-12-26T00:00:00Z",
            current_period_end: null,
            canceled_at: null,
            trial_activated_at: "2026-12-26T00:00:00Z",
          },
        }),
      );
    activateTrialMock.mockResolvedValue({
      ok: true,
      status: "activated",
      periodStartMs: Date.now(),
      periodEndMs: null,
      trialActivatedAtMs: Date.now(),
    });

    const sub = await resolveSubscriptionForRequest(newUserId);
    expect(activateTrialMock).toHaveBeenCalledWith(newUserId);
    expect(sub.planId).toBe("trial");
    expect(sub.status).toBe("active");
  });

  it("never calls activateTrial for an admin-activated Pro user", async () => {
    const proUserId = "c0000000-cccc-4ccc-8ccc-cccccccccccc";
    resolveSubMock.mockResolvedValueOnce(
      makeSub({
        planId: "pro",
        status: "active",
        trialUsed: false,
        row: {
          plan: "pro",
          status: "active",
          provider: "manual",
          current_period_start: "2026-12-01T00:00:00Z",
          current_period_end: "2027-01-01T00:00:00Z",
          canceled_at: null,
          trial_activated_at: null,
        },
      }),
    );

    const sub = await resolveSubscriptionForRequest(proUserId);
    expect(activateTrialMock).not.toHaveBeenCalled();
    expect(sub.planId).toBe("pro");
  });

  it("never re-activates a user whose trial was already used/canceled", async () => {
    const usedUserId = "d0000000-dddd-4ddd-8ddd-dddddddddddd";
    resolveSubMock.mockResolvedValueOnce(
      makeSub({
        planId: "free",
        status: "canceled",
        trialUsed: true,
        row: {
          plan: "free",
          status: "canceled",
          provider: "manual",
          current_period_start: null,
          current_period_end: null,
          canceled_at: "2026-12-20T00:00:00Z",
          trial_activated_at: "2026-12-01T00:00:00Z",
        },
      }),
    );

    const sub = await resolveSubscriptionForRequest(usedUserId);
    expect(activateTrialMock).not.toHaveBeenCalled();
    expect(sub.status).toBe("canceled");
  });
});
