import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Profile } from "@/lib/auth";

const state = vi.hoisted(() => ({
  queriedTables: [] as string[],
  selectedColumnsByTable: new Map<string, string[]>(),
  calledRpcs: [] as string[],
  candidateProfileRow: null as {
    profile_json: unknown;
    updated_at: string;
  } | null,
  searchOpportunitiesCalls: 0,
  checkFeatureCalls: 0,
  activeUser: null as { user: { id: string }; profile: Profile } | null,
}));

function makeChain(table: string) {
  const c = {
    select: (cols?: string) => {
      if (cols) {
        const list = state.selectedColumnsByTable.get(table) ?? [];
        list.push(cols);
        state.selectedColumnsByTable.set(table, list);
      }
      return c;
    },
    eq: () => c,
    in: () => c,
    not: () => c,
    order: () => c,
    limit: () => c,
    single: async () => ({ data: null, error: null }),
    maybeSingle: async () => {
      if (table === "candidate_profiles") {
        return { data: state.candidateProfileRow, error: null };
      }
      return { data: null, error: null };
    },
    then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) =>
      Promise.resolve({ data: [], error: null, count: 0 }).then(res, rej),
  };
  return c;
}

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => {
      state.queriedTables.push(`user:${table}`);
      return makeChain(table);
    },
    rpc: (fn: string) => {
      state.calledRpcs.push(fn);
      return makeChain(fn);
    },
  }),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      state.queriedTables.push(`admin:${table}`);
      return makeChain(table);
    },
    rpc: async (fn: string) => {
      state.calledRpcs.push(fn);
      return { data: null, error: null };
    },
  }),
}));

vi.mock("@/lib/billing/entitlement-service", () => ({
  resolveSubscription: async () => ({
    planId: "plus",
    row: { plan: "plus" },
    status: "active",
    provider: "manual",
    periodStartMs: null,
    periodEndMs: null,
    lookupFailed: false,
  }),
  displayPlanLabel: () => "Plus",
  checkFeature: async () => {
    state.checkFeatureCalls += 1;
    return {
      allowed: false,
      reason: "feature_disabled",
      planId: "free",
      featureId: "ai_assistant",
      limit: 0,
      used: 0,
      remaining: 0,
      resetsAt: null,
    };
  },
}));

vi.mock("@/lib/opportunities/saved", () => ({
  listSavedOpportunities: async () => [],
  evaluateSnapshotStaleness: () => ({ stale: false, reasons: [] }),
  formatSnapshotDate: (d: string) => d,
}));

vi.mock("@/lib/email-campaigns", () => ({
  getUsageSnapshot: async () => ({
    emails_sent: 3,
    daily_limit: 100,
    remaining: 97,
    date: "2026-12-18",
  }),
}));

vi.mock("@/lib/opportunities/search", () => ({
  searchOpportunities: async () => {
    state.searchOpportunitiesCalls += 1;
    return {
      items: [],
      total: 0,
      page: 1,
      size: 25,
      hasMore: false,
      source: "arbeitsagentur",
    };
  },
}));

vi.mock("@/lib/contact-name-support", () => ({
  hasCampaignOwnedContent: async () => true,
}));

vi.mock("@/lib/auth", () => ({
  requireActiveUser: async () => state.activeUser,
}));

import { getDashboardFastData } from "@/lib/dashboard";
import { GET as getRecommendationsRoute } from "@/app/api/dashboard/recommendations/route";

const SAMPLE_PROFILE: Profile = {
  id: "22222222-2222-4222-8222-222222222222",
  full_name: "Youssef El Amrani",
  email: "youssef@gmail.com",
  account_status: "active",
  selected_goal: "ausbildung",
  daily_email_limit: 100,
  created_at: "2026-01-01T00:00:00.000Z",
  updated_at: "2026-01-01T00:00:00.000Z",
};

const VALID_CANDIDATE_PROFILE = {
  candidate: {
    full_name: "Youssef El Amrani",
    location: "Casablanca",
    country: "Morocco",
    current_location: "Casablanca",
    target_location: ["Berlin"],
    contact: {
      email: "youssef@gmail.com",
      phone: "+212600000000",
      linkedin: null,
    },
  },
  summary: "Motivierter Bewerber für eine Ausbildung als Pflegefachmann.",
  goal: "ausbildung",
  education: [],
  training: [],
  experience: [],
  skills: {
    technical: ["Pflege"],
    software_tools: [],
    marketing: [],
    it: [],
    soft: ["Teamarbeit"],
  },
  languages: [{ language: "Deutsch", level: "B2", level_is_inferred: false }],
  preferences: {
    target: "ausbildung",
    preferred_job_titles: ["Pflegefachmann"],
    preferred_industries: ["Gesundheitswesen"],
    preferred_locations: ["Berlin"],
    willing_to_relocate: true,
    remote_hybrid_preference: null,
  },
  target_roles: [
    {
      role: "Pflegefachmann",
      reason: "Starke Motivation im Gesundheitswesen",
      source: "user_provided",
    },
  ],
  strengths: ["Zuverlässigkeit"],
  missing_information: [],
  potential_concerns: [],
  keywords: ["Pflegefachmann"],
};

describe("getDashboardFastData — instant /dashboard loading", () => {
  beforeEach(() => {
    state.queriedTables = [];
    state.selectedColumnsByTable = new Map();
    state.calledRpcs = [];
    state.candidateProfileRow = null;
    state.searchOpportunitiesCalls = 0;
    state.checkFeatureCalls = 0;
    state.activeUser = null;
  });

  it("reuses initialProfile, skips dead queries, omits ad_raw, and returns pending recommendations without calling external search", async () => {
    state.candidateProfileRow = {
      profile_json: VALID_CANDIDATE_PROFILE,
      updated_at: "2026-12-18T10:00:00.000Z",
    };

    const data = await getDashboardFastData(SAMPLE_PROFILE.id, SAMPLE_PROFILE);

    // 1. Reused initialProfile → zero redundant profiles DB queries
    expect(state.queriedTables).not.toContain("user:profiles");
    expect(state.queriedTables).not.toContain("admin:profiles");
    expect(data.profile.full_name).toBe("Youssef El Amrani");

    // 2. Dead / unrendered dashboard queries completely eliminated
    expect(state.queriedTables).not.toContain("user:activity_logs");
    expect(state.queriedTables).not.toContain("user:bewerbung_scans");
    expect(state.queriedTables).not.toContain("admin:email_campaigns");
    expect(state.queriedTables).not.toContain("admin:application_drafts");
    expect(state.calledRpcs).not.toContain("get_or_create_daily_usage");
    expect(state.checkFeatureCalls).toBe(0);

    // 3. Bulky ad_raw column omitted on fast dashboard summary
    const companySelects =
      state.selectedColumnsByTable.get("auto_bewerb_companies") ?? [];
    expect(companySelects.length).toBeGreaterThan(0);
    for (const selectStr of companySelects) {
      expect(selectStr).not.toContain("ad_raw");
    }

    // 4. External Bundesagentur search is NEVER awaited during /dashboard SSR
    expect(state.searchOpportunitiesCalls).toBe(0);
    expect(data.recommendations).toEqual({
      available: false,
      blockedReason: null,
      pending: true,
      items: [],
    });

    // 5. Usage & subscription still populated honestly
    expect(data.usage.emails_sent).toBe(3);
    expect(data.subscription?.planLabel).toBe("Plus");
  });

  it("returns no_profile immediately (non-pending) when the user has no candidate profile yet", async () => {
    state.candidateProfileRow = null;

    const data = await getDashboardFastData(SAMPLE_PROFILE.id, SAMPLE_PROFILE);

    expect(state.searchOpportunitiesCalls).toBe(0);
    expect(data.recommendations.pending).toBeFalsy();
    expect(data.recommendations).toEqual({
      available: false,
      blockedReason: "no_profile",
      items: [],
    });
  });
});

describe("GET /api/dashboard/recommendations", () => {
  beforeEach(() => {
    state.queriedTables = [];
    state.selectedColumnsByTable = new Map();
    state.candidateProfileRow = null;
    state.searchOpportunitiesCalls = 0;
    state.activeUser = null;
  });

  it("returns 401 when unauthenticated", async () => {
    const res = await getRecommendationsRoute();
    expect(res.status).toBe(401);
  });

  it("returns recommendations JSON with private cache headers when authenticated", async () => {
    state.activeUser = {
      user: { id: SAMPLE_PROFILE.id },
      profile: SAMPLE_PROFILE,
    };
    state.candidateProfileRow = null;

    const res = await getRecommendationsRoute();
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("private, max-age=120");
    const json = (await res.json()) as {
      available: boolean;
      blockedReason: string | null;
      items: unknown[];
    };
    expect(json).toEqual({
      available: false,
      blockedReason: "no_profile",
      items: [],
    });
  });
});
