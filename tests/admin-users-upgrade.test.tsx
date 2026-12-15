// @vitest-environment jsdom
/**
 * Tests for the upgraded Admin Users dashboard:
 *   1. Parallel batched user stats (daily_usage + auto_bewerb_send_attempts
 *      sent today, total sent, active companies, connected mail provider,
 *      online presence, and temporary/permanent ban state — zero per-row RPCs).
 *   2. Temporary and permanent ban / unban API enforcement (self-ban blocked,
 *      invalid duration rejected, profile status + auth ban_duration updated).
 *   3. Two-step confirmation in AdminUserActions for ban & unban flows.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));

const { dictionaries } = await import("@/lib/i18n/dictionaries");
const makeT = () => (key: string, params?: Record<string, unknown>) => {
  let cur: unknown = dictionaries.en;
  for (const part of key.split(".")) {
    cur = (cur as Record<string, unknown> | undefined)?.[part];
  }
  let s = typeof cur === "string" ? cur : key;
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      s = s.split(`{${k}}`).join(String(v));
    }
  }
  return s;
};

vi.mock("@/lib/i18n", () => ({
  useI18n: () => ({ t: makeT(), lang: "en" }),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

const { createClient } = await import("@/lib/supabase/server");
const { createAdminClient } = await import("@/lib/supabase/admin");
const { POST } = await import("@/app/api/admin/users/[id]/route");
const { listAdminUsers } = await import("@/lib/billing/admin-users");
const { AdminUserActions } = await import("@/components/admin-user-actions");

const ADMIN_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const TARGET_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const BANNED_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

function mockSession(userId: string | null) {
  vi.mocked(createClient).mockResolvedValue({
    auth: {
      getUser: async () => ({
        data: { user: userId ? { id: userId } : null },
      }),
    },
  } as never);
}

function makeAdminMock(options: {
  list?: (table: string) => Array<Record<string, unknown>> | null;
  authUsers?: Array<{
    id: string;
    last_sign_in_at?: string | null;
    banned_until?: string | null;
  }>;
}) {
  const updates: Array<{ table: string; payload: unknown }> = [];
  const inserts: Array<{ table: string; payload: unknown }> = [];
  const authUpdates: Array<{ id: string; attrs: Record<string, unknown> }> = [];
  const rpcCalls: string[] = [];

  const from = (table: string) => {
    const filters: Record<string, unknown> = {};
    const chain: Record<string, unknown> = new Proxy(
      {},
      {
        get(_t, prop) {
          if (typeof prop !== "string") return undefined;
          if (prop === "select" || prop === "in" || prop === "order" || prop === "limit" || prop === "or") {
            return () => chain;
          }
          if (prop === "eq") {
            return (col: string, val: unknown) => {
              filters[col] = val;
              return chain;
            };
          }
          if (prop === "update") {
            return (payload: unknown) => {
              updates.push({ table, payload });
              return chain;
            };
          }
          if (prop === "insert") {
            return (payload: unknown) => {
              inserts.push({ table, payload });
              return chain;
            };
          }
          if (prop === "maybeSingle" || prop === "single") {
            return async () => {
              if (table === "admins" && filters["user_id"] === ADMIN_ID) {
                return { data: { user_id: ADMIN_ID }, error: null };
              }
              if (
                table === "profiles" &&
                (filters["id"] === ADMIN_ID ||
                  filters["id"] === TARGET_ID ||
                  filters["id"] === BANNED_ID)
              ) {
                return {
                  data: {
                    id: filters["id"],
                    email: "user@example.com",
                    full_name: "User",
                    account_status: "active",
                  },
                  error: null,
                };
              }
              return { data: null, error: null };
            };
          }
          if (prop === "then") {
            return (resolve: (v: unknown) => unknown) =>
              Promise.resolve({
                data: options.list?.(table) ?? [],
                error: null,
              }).then(resolve);
          }
          return () => chain;
        },
      },
    );
    return chain;
  };

  vi.mocked(createAdminClient).mockReturnValue({
    from,
    rpc: (name: string) => {
      rpcCalls.push(name);
      if (name === "check_rate_limit") {
        return Promise.resolve({
          data: { allowed: true, count: 1, limit: 30, retry_after: 0 },
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    },
    auth: {
      admin: {
        listUsers: async () => ({
          data: { users: options.authUsers ?? [] },
          error: null,
        }),
        updateUserById: async (id: string, attrs: Record<string, unknown>) => {
          authUpdates.push({ id, attrs });
          return { data: { user: { id } }, error: null };
        },
      },
    },
  } as never);

  return { updates, inserts, authUpdates, rpcCalls };
}

describe("listAdminUsers — batched daily emails, presence & ban state", () => {
  beforeEach(() => vi.clearAllMocks());

  it("aggregates daily_usage + auto_bewerb_send_attempts sent today, presence, and ban status with zero per-row RPCs", async () => {
    const now = Date.now();
    const fiveMinAgo = new Date(now - 5 * 60 * 1000).toISOString();
    const twoDaysAgo = new Date(now - 2 * 24 * 60 * 60 * 1000).toISOString();
    const tomorrow = new Date(now + 24 * 60 * 60 * 1000).toISOString();

    const mock = makeAdminMock({
      authUsers: [
        { id: TARGET_ID, last_sign_in_at: fiveMinAgo, banned_until: null },
        { id: BANNED_ID, last_sign_in_at: twoDaysAgo, banned_until: tomorrow },
      ],
      list: (table) => {
        if (table === "profiles") {
          return [
            {
              id: TARGET_ID,
              email: "active@example.com",
              full_name: "Active User",
              selected_goal: "ausbildung",
              account_status: "active",
              created_at: twoDaysAgo,
            },
            {
              id: BANNED_ID,
              email: "banned@example.com",
              full_name: "Banned User",
              selected_goal: "arbeit",
              account_status: "suspended",
              created_at: twoDaysAgo,
            },
          ];
        }
        if (table === "daily_usage") {
          return [
            {
              user_id: TARGET_ID,
              emails_sent: 2,
              ai_requests: 4,
              updated_at: fiveMinAgo,
            },
          ];
        }
        if (table === "auto_bewerb_send_attempts") {
          return [
            { user_id: TARGET_ID, sent_at: fiveMinAgo },
            { user_id: TARGET_ID, sent_at: fiveMinAgo },
            { user_id: TARGET_ID, sent_at: twoDaysAgo },
          ];
        }
        if (table === "email_accounts") {
          return [
            {
              user_id: TARGET_ID,
              provider: "gmail",
              is_active: true,
              last_used_at: fiveMinAgo,
            },
          ];
        }
        if (table === "auto_bewerb_companies") {
          return [
            { user_id: TARGET_ID, status: "ready", updated_at: fiveMinAgo },
            { user_id: TARGET_ID, status: "sent", updated_at: fiveMinAgo },
          ];
        }
        return [];
      },
    });

    const rows = await listAdminUsers();
    expect(mock.rpcCalls).toEqual([]);
    expect(rows).toHaveLength(2);

    const active = rows.find((r) => r.id === TARGET_ID)!;
    // 2 legacy daily_usage + 2 auto_bewerb sent today = 4 today; 3 total auto_bewerb → max(4, 3) = 4
    expect(active.usage_today).toEqual({ emails_sent: 4, ai_requests: 4 });
    expect(active.emails_sent_total).toBe(4);
    expect(active.active_companies).toBe(1);
    expect(active.email_provider).toBe("gmail");
    expect(active.is_online).toBe(true);
    expect(active.ban_type).toBe("none");

    const banned = rows.find((r) => r.id === BANNED_ID)!;
    expect(banned.is_online).toBe(false);
    expect(banned.ban_type).toBe("temporary");
    expect(banned.banned_until).toBe(tomorrow);
  });
});

describe("admin ban_user / unban_user API", () => {
  beforeEach(() => vi.clearAllMocks());

  const post = (body: unknown, target = TARGET_ID) =>
    POST(
      new Request("http://localhost/api/admin/users/x", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }) as never,
      { params: Promise.resolve({ id: target }) } as never,
    );

  it("blocks self-ban with 400 self_ban_blocked", async () => {
    mockSession(ADMIN_ID);
    const mock = makeAdminMock({});
    const res = await post(
      { action: "ban_user", banDuration: "24h" },
      ADMIN_ID,
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "self_ban_blocked" });
    expect(mock.updates).toEqual([]);
    expect(mock.authUpdates).toEqual([]);
  });

  it("temporary ban suspends profile, sets auth ban_duration, and logs activity", async () => {
    mockSession(ADMIN_ID);
    const mock = makeAdminMock({});
    const res = await post({ action: "ban_user", banDuration: "168h" });
    expect(res.status).toBe(200);
    expect(mock.updates).toContainEqual({
      table: "profiles",
      payload: { account_status: "suspended" },
    });
    expect(mock.authUpdates).toEqual([
      { id: TARGET_ID, attrs: { ban_duration: "168h" } },
    ]);
    expect(
      mock.inserts.find((i) => i.table === "activity_logs"),
    ).toBeDefined();
  });

  it("permanent ban uses 876000h auth ban_duration", async () => {
    mockSession(ADMIN_ID);
    const mock = makeAdminMock({});
    const res = await post({ action: "ban_user", banDuration: "permanent" });
    expect(res.status).toBe(200);
    expect(mock.authUpdates).toEqual([
      { id: TARGET_ID, attrs: { ban_duration: "876000h" } },
    ]);
  });

  it("unban_user restores profile active status and clears auth ban_duration", async () => {
    mockSession(ADMIN_ID);
    const mock = makeAdminMock({});
    const res = await post({ action: "unban_user" });
    expect(res.status).toBe(200);
    expect(mock.updates).toContainEqual({
      table: "profiles",
      payload: { account_status: "active" },
    });
    expect(mock.authUpdates).toEqual([
      { id: TARGET_ID, attrs: { ban_duration: "none" } },
    ]);
  });
});

describe("AdminUserActions — two-step confirmation for ban & unban", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ message: "ok" }),
    }));
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("requires confirmation before POSTing ban_user and sends exact banDuration", async () => {
    render(
      <AdminUserActions
        actorId={ADMIN_ID}
        row={{
          id: TARGET_ID,
          email: "target@example.com",
          is_admin: false,
          account_status: "active",
          ban_type: "none",
          banned_until: null,
          subscription: null,
        }}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Ban" }));
    fireEvent.click(screen.getByRole("button", { name: "7 days" }));
    expect(fetchMock).not.toHaveBeenCalled();

    expect(await screen.findByText(/target@example\.com/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const body = JSON.parse(String(fetchMock.mock.calls[0][1].body));
    expect(body).toEqual({ action: "ban_user", banDuration: "168h" });
  });

  it("renders Unban button for banned user and requires confirmation", async () => {
    render(
      <AdminUserActions
        actorId={ADMIN_ID}
        row={{
          id: BANNED_ID,
          email: "banned@example.com",
          is_admin: false,
          account_status: "suspended",
          ban_type: "permanent",
          banned_until: null,
          subscription: null,
        }}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Unban" }));
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const body = JSON.parse(String(fetchMock.mock.calls[0][1].body));
    expect(body).toEqual({ action: "unban_user" });
  });
});
