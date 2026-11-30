import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/search-count/route";
import { safeReturnTo } from "@/lib/return-to";

/**
 * Landing hero search: live count preview + the sign-in gate to the offers.
 *
 * Background: the old hero input was a plain GET form whose text was painted
 * with the dark-theme ink token on the white search card — typed characters
 * were invisible (white on white), so the bar "did not write". The rewrite:
 *
 *   1. typing shows ONLY a count of matching offers (never the offers —
 *      /api/search-count returns `{ q, count }` and nothing else);
 *   2. entering the offers requires a sign-in: signed-out visitors go to
 *      /login?returnTo=/opportunities?q=… and signed-in ones straight to the
 *      search;
 *   3. returnTo crosses a client round trip, so it is allowlist-validated
 *      (safeReturnTo) on the login page AND in the login server action.
 *
 * Pins: count-only responses, anonymous IP rate limiting that never touches
 * the metered search quota, upstream degradation (502), the safe-returnTo
 * allowlist (open-redirect proof) and the hero/page source contracts.
 */

/* ================================================================== *
 * safeReturnTo (pure — open-redirect proof)
 * ================================================================== */

describe("safeReturnTo (pure)", () => {
  it("accepts the job-search paths the flow generates", () => {
    expect(safeReturnTo("/opportunities")).toBe("/opportunities");
    expect(safeReturnTo("/opportunities?q=Koch")).toBe(
      "/opportunities?q=Koch",
    );
    expect(
      safeReturnTo("/opportunities?q=%20Kaufmann%20Berlin&goal=ausbildung"),
    ).toBe("/opportunities?q=%20Kaufmann%20Berlin&goal=ausbildung");
  });

  it("rejects every open-redirect and cross-page shape", () => {
    const rejects: unknown[] = [
      "https://evil.com",
      "http://evil.com",
      "//evil.com",
      "/admin",
      "/opportunities/../admin",
      "javascript:alert(1)",
      "data:text/html,x",
      "/dashboard",
      "/login?returnTo=https://evil.com",
      "",
      "   ",
      "/opportunities?q=a b",
      "/opportunities?q=" + "x".repeat(600),
      null,
      undefined,
      42,
      { returnTo: "/opportunities" },
    ];
    for (const value of rejects) expect(safeReturnTo(value)).toBe(null);
  });
});

/* ================================================================== *
 * /api/search-count (count only, rate limited, degrades)
 * ================================================================== */

const H = vi.hoisted(() => ({
  user: null as null | { id: string },
  mode: "ok" as "ok" | "boom" | "upstream",
  rateLimited: false,
  limitCalls: [] as Array<{ scope: string; key: string }>,
  searchCalls: [] as unknown[],
}));

// Hoisted with H: vi.mock factories run before any top-level declaration.
const { OpportunityProviderError, BaFetchFailure } = vi.hoisted(() => {
  class OpportunityProviderError extends Error {}
  class BaFetchFailure extends OpportunityProviderError {}
  return { OpportunityProviderError, BaFetchFailure };
});

vi.mock("@/lib/auth", () => ({
  getCurrentUserAndProfile: async () => ({
    user: H.user,
    profile: H.user ? { id: "p" } : null,
  }),
}));

vi.mock("@/lib/opportunities/search", () => ({
  BaFetchFailure,
  OpportunityProviderError,
  searchOpportunities: async (params: unknown) => {
    H.searchCalls.push(params);
    if (H.mode === "boom") throw new Error("kaboom");
    if (H.mode === "upstream") throw new BaFetchFailure("source down");
    // Deliberately rich payload — the route must strip everything but total.
    return { total: 1234, results: [{ id: "x", salary: 999 }], filters: {} };
  },
}));

vi.mock("@/lib/rate-limit", () => ({
  checkRateLimit: async (scope: string, key: string) => {
    H.limitCalls.push({ scope, key });
    return H.rateLimited
      ? { allowed: false, count: 21, limit: 20, retryAfterSeconds: 30 }
      : { allowed: true, count: 1, limit: 20, retryAfterSeconds: 0 };
  },
  clientIpKey: async () => "hashed-ip-1",
  rateLimitHeaders: () => ({}),
  tooManyRequests: (r: { retryAfterSeconds: number }) =>
    Response.json({ code: "too_many_requests" }, { status: 429, headers: { "retry-after": String(r.retryAfterSeconds) } }),
}));

const request = (q: string) =>
  GET(new Request(`http://localhost/api/search-count?q=${encodeURIComponent(q)}`));

beforeEach(() => {
  H.user = null;
  H.mode = "ok";
  H.rateLimited = false;
  H.limitCalls = [];
  H.searchCalls = [];
});

describe("/api/search-count", () => {
  it("returns ONLY the count for a valid query (never offer data)", async () => {
    const res = await request("Koch");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ q: "Koch", count: 1234 });
    // The count-only contract: no results, no offer fields leak to the public
    // landing page.
    expect("results" in body).toBe(false);
    expect("filters" in body).toBe(false);
  });

  it("queries the ausbildung market with a 1-item page (cheap count)", async () => {
    await request("Kaufmann");
    expect(H.searchCalls).toHaveLength(1);
    const params = H.searchCalls[0] as {
      goal: string;
      keyword: string;
      page: number;
      pageSize: number;
    };
    expect(params.goal).toBe("ausbildung");
    expect(params.keyword).toBe("Kaufmann");
    expect(params.page).toBe(1);
    expect(params.pageSize).toBe(1);
  });

  it("rejects queries shorter than 2 characters without touching the provider", async () => {
    const res = await request("K");
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "Query too short.",
      code: "too_short",
    });
    expect(H.searchCalls).toHaveLength(0);
  });

  it("degrades to a 502 when the source is down (the hero hides its panel)", async () => {
    H.mode = "upstream";
    const res = await request("Koch");
    expect(res.status).toBe(502);
    expect((await res.json()).code).toBe("upstream");
  });

  it("degrades to a 500 on an unexpected failure (no stack leak)", async () => {
    H.mode = "boom";
    const res = await request("Koch");
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.code).toBe("failed");
    expect(JSON.stringify(body)).not.toContain("kaboom");
  });

  it("caps anonymous visitors per hashed IP — and never touches the metered search quota", async () => {
    H.rateLimited = true;
    const res = await request("Koch");
    expect(res.status).toBe(429);
    expect(H.limitCalls).toHaveLength(1);
    expect(H.limitCalls[0]).toEqual({
      scope: "landing_search_count",
      key: "hashed-ip-1",
    });
    expect(H.searchCalls).toHaveLength(0);
  });

  it("caps signed-in visitors per user id (still not the search quota)", async () => {
    H.user = { id: "user-1" };
    await request("Koch");
    expect(H.limitCalls[0]).toEqual({
      scope: "landing_search_count",
      key: "user-1",
    });
  });
});

/* ================================================================== *
 * Source contracts (wiring the whole gated flow)
 * ================================================================== */

describe("source contracts", () => {
  const HERO = readFileSync(
    "src/components/landing/hero-search.tsx",
    "utf8",
  );
  const PAGE = readFileSync("src/app/page.tsx", "utf8");
  const OPPORTUNITIES = readFileSync("src/app/opportunities/page.tsx", "utf8");
  const LOGIN_PAGE = readFileSync("src/app/login/page.tsx", "utf8");
  const LOGIN_FORM = readFileSync("src/app/login/login-form.tsx", "utf8");
  const LOGIN_ACTIONS = readFileSync("src/app/login/actions.ts", "utf8");

  it("the hero input is a CONTROLLED field painted readable in BOTH themes", () => {
    // The original bug: `text-ink` (near-white in dark theme) inside the white
    // card made typed text invisible. The input must keep a light color
    // scheme with dark text no matter which theme is active.
    expect(HERO).toContain("value={query}");
    expect(HERO).toContain("[color-scheme:light]");
    expect(HERO).toContain("text-slate-900");
    expect(HERO).toContain("caret-slate-900");
    const inputMatch = HERO.match(/<input[\s\S]*?>/);
    expect(inputMatch).not.toBeNull();
    expect(inputMatch![0]).not.toContain("text-ink");
    // One unique id per instance — never a hardcoded (duplicable) id.
    expect(HERO).toContain("useId()");
    expect(HERO).not.toContain('id="hero-keyword"');
    expect(HERO).not.toContain("id={`hero-keyword`}");
  });

  it("the hero previews COUNTS ONLY and gates the offers behind a sign-in", () => {
    expect(HERO).toContain("/api/search-count");
    expect(HERO).toContain("/opportunities?q=");
    expect(HERO).toContain("/login?returnTo=");
    // Debounced, cancellable requests:
    expect(HERO).toContain("setTimeout");
    expect(HERO).toContain("AbortController");
    // The panel announces itself to assistive tech:
    expect(HERO).toContain('role="status"');
    // The no-JS fallback stays a real form into the (now gated) search page:
    expect(HERO).toContain('action="/opportunities"');
    expect(HERO).toContain('name="q"');
  });

  it("the landing passes the real sign-in state into the hero", () => {
    expect(PAGE).toContain("<HeroSearch signedIn={signedIn}");
    expect(PAGE).toContain("supabase.auth.getUser()");
  });

  it("the offers page redirects anonymous visitors to the sign-in with returnTo", () => {
    expect(OPPORTUNITIES).toContain(
      'redirect(\n      returnTo.length <= RETURN_TO_MAX_LENGTH',
    );
    expect(OPPORTUNITIES).toContain("/login?returnTo=");
  });

  it("the offers-page hero bar is readable in BOTH themes (same white-on-white bug)", () => {
    // The /opportunities hero is a fixed-dark card holding a WHITE search bar
    // and a white selected-goal pill: both must paint fixed dark text, never
    // the theme token `text-ink` (near-white in dark theme → invisible input).
    const SEARCH = readFileSync(
      "src/components/opportunity-search.tsx",
      "utf8",
    );
    const bar = SEARCH.match(
      /mt-6 flex items-center gap-1\.5 rounded-full bg-white[\s\S]*?<\/div>/,
    );
    expect(bar).not.toBeNull();
    // Check the INPUT's own class list (a comment inside the bar mentions the
    // old token by name, so the whole block must not be scanned for it).
    const inputClass = bar![0].match(/<input\s+className="([^"]*)"/);
    expect(inputClass).not.toBeNull();
    expect(inputClass![1]).toContain("text-slate-900");
    expect(inputClass![1]).toContain("[color-scheme:light]");
    expect(inputClass![1]).not.toContain("text-ink");
    // The selected goal pill (white in both themes):
    expect(SEARCH).toContain(
      "rounded-full bg-white px-4 py-2 text-xs font-bold text-slate-900",
    );
  });

  it("returnTo is validated on BOTH the login page and the login action", () => {
    expect(LOGIN_PAGE).toContain("safeReturnTo(");
    expect(LOGIN_FORM).toContain('name="returnTo"');
    expect(LOGIN_ACTIONS).toContain('safeReturnTo(formData.get("returnTo"))');
    expect(LOGIN_ACTIONS).toContain("DEFAULT_DESTINATION");
  });
});
