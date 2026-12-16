import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const rpcMock = vi.fn();
const fromMock = vi.fn();

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: rpcMock,
    from: fromMock,
  }),
}));

const { DAILY_EMAIL_SENDING_LIMIT, getUsageSnapshot } = await import(
  "@/lib/email-campaigns"
);

function mockAutoBewerbCount(result: { count: number | null; error: unknown }) {
  const gte = vi.fn().mockResolvedValue(result);
  const eqStatus = vi.fn().mockReturnValue({ gte });
  const eqUser = vi.fn().mockReturnValue({ eq: eqStatus });
  const select = vi.fn().mockReturnValue({ eq: eqUser });
  fromMock.mockImplementation((table: string) => {
    if (table === "auto_bewerb_send_attempts") {
      return { select };
    }
    throw new Error(`Unexpected table: ${table}`);
  });
  return { select, eqUser, eqStatus, gte };
}

describe("getUsageSnapshot — Auto-Bewerb daily link & 100/day cap", () => {
  beforeEach(() => {
    rpcMock.mockReset();
    fromMock.mockReset();
  });

  it("caps legacy 500/day plan limits down to 100/day and counts sent Auto-Bewerb emails today", async () => {
    rpcMock.mockResolvedValue({
      data: {
        date: "2026-12-16",
        emails_sent: 0,
        emails_reserved: 0,
        daily_limit: 500,
        remaining: 500,
      },
      error: null,
    });
    const mocks = mockAutoBewerbCount({ count: 14, error: null });

    const snap = await getUsageSnapshot("user-pro-1");

    expect(DAILY_EMAIL_SENDING_LIMIT).toBe(100);
    expect(snap.daily_limit).toBe(100);
    expect(snap.emails_sent).toBe(14);
    expect(snap.remaining).toBe(86);
    expect(mocks.eqUser).toHaveBeenCalledWith("user_id", "user-pro-1");
    expect(mocks.eqStatus).toHaveBeenCalledWith("status", "sent");
    expect(mocks.gte).toHaveBeenCalledWith(
      "sent_at",
      expect.stringMatching(/T00:00:00\.000Z$/),
    );
  });

  it("clamps remaining at 0 once 100 emails are sent today", async () => {
    rpcMock.mockResolvedValue({
      data: {
        date: "2026-12-16",
        emails_sent: 2,
        emails_reserved: 0,
        daily_limit: 250,
        remaining: 248,
      },
      error: null,
    });
    mockAutoBewerbCount({ count: 98, error: null });

    const snap = await getUsageSnapshot("user-pro-2");

    expect(snap.daily_limit).toBe(100);
    expect(snap.emails_sent).toBe(100);
    expect(snap.remaining).toBe(0);
  });

  it("preserves fail-closed 0 and lower trial limits without fabricating 100", async () => {
    rpcMock.mockResolvedValueOnce({
      data: {
        date: "2026-12-16",
        emails_sent: 0,
        emails_reserved: 0,
        daily_limit: 0,
        remaining: 0,
      },
      error: null,
    });
    mockAutoBewerbCount({ count: 0, error: null });

    const noPlan = await getUsageSnapshot("user-none");
    expect(noPlan.daily_limit).toBe(0);
    expect(noPlan.remaining).toBe(0);

    rpcMock.mockResolvedValueOnce({
      data: {
        date: "2026-12-16",
        emails_sent: 0,
        emails_reserved: 0,
        daily_limit: 3,
        remaining: 3,
      },
      error: null,
    });
    mockAutoBewerbCount({ count: 1, error: null });

    const trial = await getUsageSnapshot("user-trial");
    expect(trial.daily_limit).toBe(3);
    expect(trial.emails_sent).toBe(1);
    expect(trial.remaining).toBe(2);
  });

  it("degrades gracefully to 0 Auto-Bewerb emails if the table read fails", async () => {
    rpcMock.mockResolvedValue({
      data: {
        date: "2026-12-16",
        emails_sent: 3,
        emails_reserved: 0,
        daily_limit: 500,
        remaining: 497,
      },
      error: null,
    });
    mockAutoBewerbCount({ count: null, error: { message: "rls" } });

    const snap = await getUsageSnapshot("user-fallback");
    expect(snap.daily_limit).toBe(100);
    expect(snap.emails_sent).toBe(3);
    expect(snap.remaining).toBe(97);
  });

  it("wires both /dashboard and /settings/usage to /auto-bewerb", () => {
    const root = join(__dirname, "..");
    const dashboard = readFileSync(
      join(root, "src/components/dashboard-content.tsx"),
      "utf8",
    );
    const usagePage = readFileSync(
      join(root, "src/app/settings/usage/page.tsx"),
      "utf8",
    );

    expect(dashboard).toContain('href="/auto-bewerb"');
    expect(dashboard).toContain('t("nav.autoBewerb")');
    expect(usagePage).toContain('href="/auto-bewerb"');
    expect(usagePage).toContain("getUsageSnapshot");
  });
});
