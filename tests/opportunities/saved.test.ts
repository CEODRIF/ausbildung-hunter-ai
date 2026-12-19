import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const detailsArbeit =
  (await import("../fixtures/ba-details-arbeit.json")) as Record<
    string,
    unknown
  >;

const {
  createAdminMock,
  candidateProfileFixture,
  jsonResponse,
  commercialMaybeSingleData,
} = await import("../helpers");

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: vi.fn(),
}));
const { createAdminClient } = await import("@/lib/supabase/admin");

vi.mock("@/lib/auth", () => ({
  getCurrentUserAndProfile: vi.fn(),
}));
const { getCurrentUserAndProfile } = await import("@/lib/auth");

const {
  saveOpportunityFromKey,
  removeSavedOpportunity,
  updateSavedOpportunityNotes,
  listSavedOpportunities,
  evaluateSnapshotStaleness,
  formatSnapshotDate,
} = await import("@/lib/opportunities/saved");
const { MATCHER_VERSION } = await import("@/lib/opportunities/matching");
const { OpportunityNotFoundError, OpportunityProviderError } =
  await import("@/lib/opportunities/providers/arbeitsagentur");

const DETAILS_REF = detailsArbeit.referenznummer as string;

let adminMock: Awaited<ReturnType<typeof createAdminMock>>;

function detailsSingleRow(): Record<string, unknown> {
  return {
    id: "row-1",
    user_id: "user-1",
    opportunity_key: `arbeitsagentur:${DETAILS_REF}`,
    provider: "arbeitsagentur",
    goal: "arbeit",
    title: detailsArbeit.stellenangebotsTitel,
    company_name: detailsArbeit.firma,
    location: "Berlin",
    source_url: `https://www.arbeitsagentur.de/jobsuche/jobdetail/${DETAILS_REF}`,
    source_name: "Bundesagentur für Arbeit – Jobbörse",
    posted_at: "2026-09-28T00:00:00.000Z",
    salary_label: "13,90 € / hour",
    training_type: null,
    education_requirement: null,
    contact_email: "wedding.service@perzukunft.de",
    notes: null,
    match_score: null,
    match_status: null,
    matcher_version: null,
    match_profile_updated_at: null,
    saved_at: "2026-09-28T12:00:00.000Z",
  };
}

beforeEach(() => {
  adminMock = createAdminMock({
    singleData: () => detailsSingleRow(),
    maybeSingleData: (table) =>
      table === "candidate_profiles"
        ? { profile_json: null }
        : commercialMaybeSingleData(table), // verified commercial subscriber
  });
  vi.mocked(createAdminClient).mockReturnValue(adminMock.admin as never);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => jsonResponse(detailsArbeit)),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("saveOpportunityFromKey (server-derived data only)", () => {
  it("stores fields derived from the source, keyed by the session user", async () => {
    const row = await saveOpportunityFromKey(
      "user-1",
      `arbeitsagentur:${DETAILS_REF}`,
      "Worth applying to",
    );
    const upsert = adminMock.calls.find(
      (call) => call.table === "saved_opportunities" && call.op === "upsert",
    );
    expect(upsert).toBeDefined();
    const payload = upsert?.args[0] as Record<string, unknown>;
    expect(payload.user_id).toBe("user-1");
    expect(payload.opportunity_key).toBe(`arbeitsagentur:${DETAILS_REF}`);
    expect(payload.title).toBe(detailsArbeit.stellenangebotsTitel);
    expect(payload.company_name).toBe(detailsArbeit.firma);
    expect(payload.goal).toBe("arbeit");
    expect(payload.contact_email).toBe("wedding.service@perzukunft.de");
    expect(payload.notes).toBe("Worth applying to");
    expect(payload.source_url).toContain(DETAILS_REF);
    // Duplicate saves are prevented by the unique constraint upsert.
    expect(upsert?.args[1]).toEqual({
      onConflict: "user_id,opportunity_key",
      ignoreDuplicates: true,
    });
    // The API returns the canonical row from the database.
    expect(row.id).toBe("row-1");
  });

  it("never persists fields that are not in the server-derived payload", async () => {
    await saveOpportunityFromKey("user-1", `arbeitsagentur:${DETAILS_REF}`);
    const upsert = adminMock.calls.find(
      (call) => call.table === "saved_opportunities" && call.op === "upsert",
    );
    const payload = upsert?.args[0] as Record<string, unknown>;
    const unexpected = Object.keys(payload).filter(
      (key) =>
        ![
          "user_id",
          "opportunity_key",
          "provider",
          "goal",
          "title",
          "company_name",
          "location",
          "source_url",
          "source_name",
          "posted_at",
          "salary_label",
          "training_type",
          "education_requirement",
          "contact_email",
          "notes",
          "match_score",
          "match_status",
          "matcher_version",
          "match_profile_updated_at",
        ].includes(key),
    );
    expect(unexpected).toEqual([]);
  });

  it("stores a server-computed match snapshot only when a profile exists", async () => {
    adminMock = createAdminMock({
      singleData: () => detailsSingleRow(),
      maybeSingleData: (table) =>
        table === "candidate_profiles"
          ? {
              profile_json: candidateProfileFixture(),
              updated_at: "2026-09-20T09:00:00.000Z",
            }
          : commercialMaybeSingleData(table), // verified commercial subscriber
    });
    vi.mocked(createAdminClient).mockReturnValue(adminMock.admin as never);
    await saveOpportunityFromKey("user-1", `arbeitsagentur:${DETAILS_REF}`);
    const upsert = adminMock.calls.find(
      (call) => call.table === "saved_opportunities" && call.op === "upsert",
    );
    const payload = upsert?.args[0] as Record<string, unknown>;
    // Profile exists → a complete snapshot with a real score (Servicekraft
    // job: goal + location match, role mismatch for this fixture profile).
    expect(payload.match_score).toBeTypeOf("number");
    expect((payload.match_score as number) >= 0).toBe(true);
    expect(payload.match_status).toBe("complete");
    // Snapshot provenance (v2 metadata): engine version + profile revision
    // at snapshot time, both server-derived.
    expect(payload.matcher_version).toBe(MATCHER_VERSION);
    expect(payload.match_profile_updated_at).toBe("2026-09-20T09:00:00.000Z");
  });

  it("stores match_status=incomplete (null score) when the profile lacks essentials", async () => {
    adminMock = createAdminMock({
      singleData: () => detailsSingleRow(),
      maybeSingleData: (table) =>
        table === "candidate_profiles"
          ? {
              profile_json: {
                ...candidateProfileFixture(),
                target_roles: [],
                preferences: {
                  ...candidateProfileFixture().preferences,
                  preferred_job_titles: [],
                },
              },
            }
          : commercialMaybeSingleData(table), // verified commercial subscriber
    });
    vi.mocked(createAdminClient).mockReturnValue(adminMock.admin as never);
    await saveOpportunityFromKey("user-1", `arbeitsagentur:${DETAILS_REF}`);
    const upsert = adminMock.calls.find(
      (call) => call.table === "saved_opportunities" && call.op === "upsert",
    );
    const payload = upsert?.args[0] as Record<string, unknown>;
    // No documented target roles → role dimension unknown → incomplete, no score.
    expect(payload.match_score).toBeNull();
    expect(payload.match_status).toBe("incomplete");
  });

  it("rejects malformed or foreign keys before any network call", async () => {
    vi.unstubAllGlobals();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(
      saveOpportunityFromKey("user-1", "not-a-key"),
    ).rejects.toBeInstanceOf(OpportunityProviderError);
    await expect(
      saveOpportunityFromKey("user-1", "otherprovider:abc123-S"),
    ).rejects.toBeInstanceOf(OpportunityProviderError);
    await expect(
      saveOpportunityFromKey("user-1", "arbeitsagentur:bad ref"),
    ).rejects.toBeInstanceOf(OpportunityProviderError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("propagates not-found errors for expired source references", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              messages: [{ code: "STELLENANGEBOT_NICHT_GEFUNDEN" }],
              timestamp: "2026-09-28T00:00:00Z",
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          ),
      ),
    );
    await expect(
      saveOpportunityFromKey("user-1", `arbeitsagentur:${DETAILS_REF}`),
    ).rejects.toBeInstanceOf(OpportunityNotFoundError);
    expect(
      adminMock.calls.some(
        (call) => call.table === "saved_opportunities" && call.op === "upsert",
      ),
    ).toBe(false);
  });
});

describe("user isolation on remove/notes", () => {
  it("scopes deletes to the authenticated user", async () => {
    await removeSavedOpportunity("user-A", `arbeitsagentur:${DETAILS_REF}`);
    const deleteCall = adminMock.calls.find(
      (call) => call.table === "saved_opportunities" && call.op === "eq",
    );
    expect(deleteCall).toBeDefined();
    // The final eq chain must contain both the user scope and the key.
    const allEq = adminMock.calls.filter(
      (call) => call.table === "saved_opportunities" && call.op === "eq",
    );
    const filterValues = allEq.map((call) => call.args[0]);
    expect(filterValues).toContain("user_id");
    expect(filterValues).toContain("opportunity_key");
    const userScope = allEq.find((call) => call.args[0] === "user_id");
    expect(userScope?.args[1]).toBe("user-A");
  });

  it("scopes notes updates to the authenticated user", async () => {
    await updateSavedOpportunityNotes(
      "user-B",
      `arbeitsagentur:${DETAILS_REF}`,
      "New notes",
    );
    const updateCall = adminMock.calls.find(
      (call) => call.table === "saved_opportunities" && call.op === "update",
    );
    expect(updateCall).toBeDefined();
    expect(updateCall?.args[0]).toEqual({ notes: "New notes" });
    const userScope = adminMock.calls.find(
      (call) =>
        call.table === "saved_opportunities" &&
        call.op === "eq" &&
        call.args[0] === "user_id",
    );
    expect(userScope?.args[1]).toBe("user-B");
  });
});

describe("save route contract", () => {
  const loadRoute = () => import("@/app/api/opportunities/save/route");

  type AuthResult = Awaited<ReturnType<typeof getCurrentUserAndProfile>>;
  const authed = (userId: string): AuthResult =>
    ({ user: { id: userId }, profile: { account_status: "active" } }) as unknown as AuthResult;
  const unauthenticated = (): AuthResult =>
    ({ user: null, profile: null }) as unknown as AuthResult;

  it("requires authentication", async () => {
    vi.mocked(getCurrentUserAndProfile).mockResolvedValue(unauthenticated());
    const { POST } = await loadRoute();
    const response = await POST(
      new Request("http://localhost/api/opportunities/save", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          opportunityKey: `arbeitsagentur:${DETAILS_REF}`,
        }),
      }),
    );
    expect(response.status).toBe(401);
  });

  it("rejects bodies that inject opportunity data (strict schema)", async () => {
    vi.mocked(getCurrentUserAndProfile).mockResolvedValue(authed("user-1"));
    const { POST } = await loadRoute();
    const response = await POST(
      new Request("http://localhost/api/opportunities/save", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          opportunityKey: `arbeitsagentur:${DETAILS_REF}`,
          company_name: "FAKE COMPANY",
          title: "FAKE TITLE",
          salary: "999999 €",
          match_score: 100,
        }),
      }),
    );
    expect(response.status).toBe(400);
    expect(
      adminMock.calls.some(
        (call) => call.table === "saved_opportunities" && call.op === "upsert",
      ),
    ).toBe(false);
  });

  it("saves via the server-derived flow on a clean body", async () => {
    vi.mocked(getCurrentUserAndProfile).mockResolvedValue(authed("user-1"));
    const { POST } = await loadRoute();
    const response = await POST(
      new Request("http://localhost/api/opportunities/save", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          opportunityKey: `arbeitsagentur:${DETAILS_REF}`,
        }),
      }),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      saved: { title: string; company_name: string };
    };
    expect(body.saved.title).toBe(detailsArbeit.stellenangebotsTitel);
    expect(body.saved.company_name).toBe(detailsArbeit.firma);
  });

  it("maps expired references to 404", async () => {
    vi.mocked(getCurrentUserAndProfile).mockResolvedValue(authed("user-1"));
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              messages: [{ code: "STELLENANGEBOT_NICHT_GEFUNDEN" }],
              timestamp: "2026-09-28T00:00:00Z",
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          ),
      ),
    );
    const { POST } = await loadRoute();
    const response = await POST(
      new Request("http://localhost/api/opportunities/save", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          opportunityKey: `arbeitsagentur:${DETAILS_REF}`,
        }),
      }),
    );
    expect(response.status).toBe(404);
  });

  it("maps a source body without vacancy data to 404 (nothing fabricated)", async () => {
    vi.mocked(getCurrentUserAndProfile).mockResolvedValue(authed("user-1"));
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ someUnexpectedField: true })),
    );
    const { POST } = await loadRoute();
    const response = await POST(
      new Request("http://localhost/api/opportunities/save", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          opportunityKey: `arbeitsagentur:${DETAILS_REF}`,
        }),
      }),
    );
    expect(response.status).toBe(404);
  });
});

// ---------------------------------------------------------------------------
// Migrated-schema alignment (regression guard): the save/saved-page flows must
// only ever touch columns that the Supabase migrations create. An unmigrated
// column makes PostgREST reject the whole request (42703) — that is exactly
// the production failure mode this guards against.
// ---------------------------------------------------------------------------

describe("saved flow ↔ migrated database schema", () => {
  // Full column set of public.saved_opportunities as created by:
  // 20260927060000_opportunities.sql (base),
  // 20260928000000_opportunities_phase2.sql,
  // 20260929000000_opportunities_matching_v2.sql,
  // 20260931000000_match_snapshot_metadata.sql.
  const MIGRATED_COLUMNS = new Set([
    "id",
    "user_id",
    "opportunity_key",
    "provider",
    "source_url",
    "title",
    "company_name",
    "location",
    "goal",
    "saved_at",
    "notes",
    "source_name",
    "posted_at",
    "salary_label",
    "training_type",
    "education_requirement",
    "contact_email",
    "match_score",
    "match_status",
    "matcher_version",
    "match_profile_updated_at",
  ]);

  it("listSavedOpportunities selects only migrated columns, scoped to the session user", async () => {
    const rows = await listSavedOpportunities("user-1");
    expect(rows).toEqual([]); // the mock returns no rows
    const selectCall = adminMock.calls.find(
      (call) => call.table === "saved_opportunities" && call.op === "select",
    );
    expect(selectCall).toBeDefined();
    const columns = (selectCall?.args[0] as string)
      .split(",")
      .map((column) => column.trim());
    for (const column of columns) {
      expect(MIGRATED_COLUMNS.has(column)).toBe(true);
    }
    // Read is always keyed by the authenticated user → the same rows come
    // back after refresh and after logout/login.
    const userScope = adminMock.calls.find(
      (call) =>
        call.table === "saved_opportunities" &&
        call.op === "eq" &&
        call.args[0] === "user_id",
    );
    expect(userScope?.args[1]).toBe("user-1");
  });

  it("the save upsert writes only migrated columns (user_id from the session)", async () => {
    await saveOpportunityFromKey("user-1", `arbeitsagentur:${DETAILS_REF}`);
    const upsert = adminMock.calls.find(
      (call) => call.table === "saved_opportunities" && call.op === "upsert",
    );
    const payload = upsert?.args[0] as Record<string, unknown>;
    expect(payload).toBeDefined();
    for (const column of Object.keys(payload!)) {
      expect(MIGRATED_COLUMNS.has(column)).toBe(true);
    }
    expect(payload.user_id).toBe("user-1");
  });

  it("an incomplete but valid opportunity can be saved (optionals stay null)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({
          referenznummer: DETAILS_REF,
          stellenangebotsTitel: "Minimale Stelle",
          stellenangebotsart: "ARBEIT",
        }),
      ),
    );
    const row = await saveOpportunityFromKey(
      "user-1",
      `arbeitsagentur:${DETAILS_REF}`,
    );
    expect(row.id).toBe("row-1");
    const upsert = adminMock.calls.find(
      (call) => call.table === "saved_opportunities" && call.op === "upsert",
    );
    const payload = upsert?.args[0] as Record<string, unknown>;
    expect(payload.title).toBe("Minimale Stelle");
    expect(payload.company_name).toBeNull();
    expect(payload.location).toBeNull();
    expect(payload.salary_label).toBeNull();
    expect(payload.contact_email).toBeNull();
    expect(payload.posted_at).toBeNull();
    expect(payload.training_type).toBeNull();
    expect(payload.education_requirement).toBeNull();
  });

  it("a source body without vacancy data is rejected safely (no write, no fabrication)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ someUnexpectedField: true })),
    );
    await expect(
      saveOpportunityFromKey("user-1", `arbeitsagentur:${DETAILS_REF}`),
    ).rejects.toBeInstanceOf(OpportunityNotFoundError);
    expect(
      adminMock.calls.some(
        (call) => call.table === "saved_opportunities" && call.op === "upsert",
      ),
    ).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Snapshot staleness (profile changes must not masquerade as current data)
// ---------------------------------------------------------------------------

describe("snapshot staleness (v2 metadata)", () => {
  const baseRow = {
    match_score: 72,
    match_status: "complete" as string | null,
    matcher_version: 1,
    match_profile_updated_at: "2026-09-20T09:00:00.000Z",
    saved_at: "2026-09-20T09:00:00.000Z",
  };

  it("fresh snapshot (same profile revision, current matcher) is not stale", () => {
    const result = evaluateSnapshotStaleness(
      { ...baseRow, matcher_version: MATCHER_VERSION },
      {
        profileUpdatedAt: "2026-09-20T09:00:00.000Z",
        matcherVersion: MATCHER_VERSION,
      },
    );
    expect(result.hasSnapshot).toBe(true);
    expect(result.stale).toBe(false);
    expect(result.reasons).toEqual([]);
  });

  it("profile updated after the snapshot → stale, with a factual reason", () => {
    const result = evaluateSnapshotStaleness(baseRow, {
      profileUpdatedAt: "2026-10-01T09:00:00.000Z",
      matcherVersion: 1,
    });
    expect(result.stale).toBe(true);
    expect(result.reasons.join(" ")).toContain("Profil");
  });

  it("matcher version advanced after the snapshot → stale", () => {
    const result = evaluateSnapshotStaleness(baseRow, {
      profileUpdatedAt: "2026-09-20T09:00:00.000Z",
      matcherVersion: MATCHER_VERSION,
    });
    expect(result.stale).toBe(true);
    expect(result.reasons.join(" ")).toContain("Matcher-Version");
  });

  it("no snapshot (null status) is never presented as stale or current", () => {
    const result = evaluateSnapshotStaleness(
      { ...baseRow, match_score: null, match_status: null },
      {
        profileUpdatedAt: "2026-10-01T09:00:00.000Z",
        matcherVersion: MATCHER_VERSION,
      },
    );
    expect(result.hasSnapshot).toBe(false);
    expect(result.stale).toBe(false);
    expect(result.reasons).toEqual([]);
  });

  it("incomplete snapshots can be stale too (they are snapshots)", () => {
    const result = evaluateSnapshotStaleness(
      { ...baseRow, match_score: null, match_status: "incomplete" },
      {
        profileUpdatedAt: "2026-10-01T09:00:00.000Z",
        matcherVersion: 1,
      },
    );
    expect(result.hasSnapshot).toBe(true);
    expect(result.stale).toBe(true);
  });

  it("formatSnapshotDate renders a German date and tolerates nulls", () => {
    expect(formatSnapshotDate("2026-09-20T09:00:00.000Z")).toMatch(
      /^\d{2}\.\d{2}\.\d{4}$/,
    );
    expect(formatSnapshotDate(null)).toBeNull();
    expect(formatSnapshotDate("not-a-date")).toBeNull();
  });

  it("legacy rows (all optional/snapshot data missing) pass the saved-page pipeline without crashing", () => {
    const legacyRow = {
      match_score: null,
      match_status: null,
      matcher_version: null,
      match_profile_updated_at: null,
      saved_at: "2026-09-27T12:00:00.000Z",
    };
    const result = evaluateSnapshotStaleness(legacyRow, {
      profileUpdatedAt: "2026-10-01T09:00:00.000Z",
      matcherVersion: MATCHER_VERSION,
    });
    expect(result.hasSnapshot).toBe(false);
    expect(result.stale).toBe(false);
    expect(result.reasons).toEqual([]);
    expect(formatSnapshotDate(legacyRow.match_profile_updated_at)).toBeNull();
  });
});
