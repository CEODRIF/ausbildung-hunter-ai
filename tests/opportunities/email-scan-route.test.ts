import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getCurrentUserAndProfile: vi.fn() }));
// The scan route meters each executed scan against the opportunity_search
// quota (reserve → scan → complete/release) — the same pattern as the search
// route's tests: an always-available, always-reserving meter.
vi.mock("@/lib/billing/entitlement-service", () => ({
  reserveFeatureOp: vi.fn(async () => ({ outcome: "reserved" })),
  completeFeatureOp: vi.fn(async () => undefined),
  releaseFeatureOp: vi.fn(async () => undefined),
}));
vi.mock("@/lib/opportunities/search", () => ({
  BA_SOURCE_ID: "bundesagentur",
  BaFetchFailure: class extends Error {},
  OpportunityProviderError: class extends Error {},
  scanEmailOffers: vi.fn(),
}));

const { getCurrentUserAndProfile } = await import("@/lib/auth");
const { createAdminClient } = await import("@/lib/supabase/admin");
const { completeFeatureOp, releaseFeatureOp } = await import(
  "@/lib/billing/entitlement-service"
);
const { BaFetchFailure, scanEmailOffers } = await import(
  "@/lib/opportunities/search"
);
const { RATE_LIMITS } = await import("@/lib/rate-limit");
const { GET, maxDuration } = await import(
  "@/app/api/opportunities/email-scan/route"
);

const USER_ID = "88888888-8888-4888-8888-888888888888";

function mockLimiter(result: {
  data?: Record<string, unknown> | null;
  error?: { message: string } | null;
}) {
  vi.mocked(createAdminClient).mockReturnValue({
    rpc: vi.fn().mockResolvedValue(result),
  } as never);
}

function allowedResult() {
  const { max } = RATE_LIMITS.opportunity_email_scan;
  return { data: { allowed: true, count: 1, limit: max, retry_after: 0 } };
}

function deniedResult() {
  const { max } = RATE_LIMITS.opportunity_email_scan;
  return {
    data: { allowed: false, count: max + 1, limit: max, retry_after: 42 },
  };
}

function mockProfile(userId: string | null) {
  vi.mocked(getCurrentUserAndProfile).mockResolvedValue({
    user: userId ? { id: userId } : null,
    profile: userId
      ? { id: userId, email: "user@example.com", account_status: "active" }
      : null,
  } as never);
}

const scanResponse = {
  results: [],
  scanned: 200,
  total: 8520,
  exhausted: false,
  match_available: false,
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("GET /api/opportunities/email-scan", () => {
  it("requires an active session", async () => {
    mockProfile(null);
    mockLimiter(allowedResult());
    const res = await GET(
      new Request("http://localhost/api/opportunities/email-scan?goal=arbeit"),
    );
    expect(res.status).toBe(401);
    expect(scanEmailOffers).not.toHaveBeenCalled();
  });

  it("caps bursts with its own scope (429 + retry-after)", async () => {
    mockProfile(USER_ID);
    mockLimiter(deniedResult());
    const res = await GET(
      new Request("http://localhost/api/opportunities/email-scan?goal=arbeit"),
    );
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("42");
    expect(scanEmailOffers).not.toHaveBeenCalled();
  });

  it("walks the user's exact search and completes the quota op", async () => {
    mockProfile(USER_ID);
    mockLimiter(allowedResult());
    vi.mocked(scanEmailOffers).mockResolvedValue(scanResponse);
    const res = await GET(
      new Request(
        "http://localhost/api/opportunities/email-scan?goal=arbeit&cities=Berlin,Hamburg&freshness=1w",
      ),
    );
    expect(res.status).toBe(200);
    expect(scanEmailOffers).toHaveBeenCalledTimes(1);
    const params = vi.mocked(scanEmailOffers).mock.calls[0][0];
    // The scan must cover EXACTLY the search the user sees.
    expect(params.goal).toBe("arbeit");
    expect(params.cities).toEqual(["Berlin", "Hamburg"]);
    expect(params.freshness).toBe("1w");
    // … and it must NOT rely on a server-side contact matcher.
    expect(params.contact_email).toBe("any");
    const body = (await res.json()) as typeof scanResponse;
    expect(body.scanned).toBe(200);
    expect(body.total).toBe(8520);
    expect(completeFeatureOp).toHaveBeenCalledWith(
      USER_ID,
      "opportunity_search",
      expect.any(String),
    );
  });

  it("releases the quota op and reports a retryable source failure as 502", async () => {
    mockProfile(USER_ID);
    mockLimiter(allowedResult());
    // The mocked BaFetchFailure is a plain Error stand-in — set the flag the
    // route reads (the real class derives it from kind: TIMEOUT is retryable).
    const failure = new BaFetchFailure("BA unreachable", {
      kind: "TIMEOUT",
    }) as Error & { retryable: boolean };
    failure.retryable = true;
    vi.mocked(scanEmailOffers).mockRejectedValue(failure);
    const res = await GET(
      new Request("http://localhost/api/opportunities/email-scan?goal=arbeit"),
    );
    expect(res.status).toBe(502);
    const body = (await res.json()) as {
      source_status?: { status: string; retryable: boolean };
    };
    expect(body.source_status?.status).toBe("temporarily_unavailable");
    expect(body.source_status?.retryable).toBe(true);
    expect(releaseFeatureOp).toHaveBeenCalledWith(
      USER_ID,
      "opportunity_search",
      expect.any(String),
    );
    expect(completeFeatureOp).not.toHaveBeenCalled();
  });

  it("exports maxDuration >= 60 so multi-page specialty scans do not time out on Vercel", () => {
    expect(maxDuration).toBeGreaterThanOrEqual(60);
  });
});
