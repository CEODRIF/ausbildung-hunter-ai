import { afterEach, describe, expect, it, vi } from "vitest";
import {
  MAX_BACKGROUND_CHAIN_HOPS,
  resolveAppOrigin,
  triggerAutoBewerbBackgroundDrain,
} from "@/lib/auto-bewerb/background-drain";

const ORIGINAL_SECRET = process.env.CRON_SECRET;
const ORIGINAL_SITE = process.env.NEXT_PUBLIC_SITE_URL;

afterEach(() => {
  process.env.CRON_SECRET = ORIGINAL_SECRET;
  process.env.NEXT_PUBLIC_SITE_URL = ORIGINAL_SITE;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Zero-load server-side background drain handoff", () => {
  it("resolves valid HTTPS and localhost origins and rejects unsafe protocols", () => {
    expect(resolveAppOrigin("https://ausbildungsweg.net/auto-bewerb")).toBe(
      "https://ausbildungsweg.net",
    );
    expect(resolveAppOrigin("http://localhost:3000/test")).toBe(
      "http://localhost:3000",
    );
    process.env.NEXT_PUBLIC_SITE_URL = "";
    delete process.env.SITE_URL;
    delete process.env.VERCEL_PROJECT_PRODUCTION_URL;
    delete process.env.VERCEL_URL;
    expect(resolveAppOrigin("javascript:alert(1)")).toBeNull();
    expect(resolveAppOrigin("http://169.254.169.254")).toBeNull();
  });

  it("fails closed when CRON_SECRET is missing or hop limit is reached", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    process.env.CRON_SECRET = "short";
    expect(
      await triggerAutoBewerbBackgroundDrain({
        hop: 0,
        requestOrigin: "https://ausbildungsweg.net",
      }),
    ).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();

    process.env.CRON_SECRET = "0123456789abcdef0123456789abcdef";
    expect(
      await triggerAutoBewerbBackgroundDrain({
        hop: MAX_BACKGROUND_CHAIN_HOPS,
        requestOrigin: "https://ausbildungsweg.net",
      }),
    ).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fires a lightweight authenticated async handoff (?async=1&hop=N+1)", async () => {
    process.env.CRON_SECRET = "0123456789abcdef0123456789abcdef";
    const fetchMock = vi.fn(async () => ({ ok: true, status: 202 }));
    vi.stubGlobal("fetch", fetchMock);

    const ok = await triggerAutoBewerbBackgroundDrain({
      hop: 2,
      requestOrigin: "https://ausbildungsweg.net",
    });
    expect(ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://ausbildungsweg.net/api/cron/auto-bewerb-scheduler?async=1&hop=3");
    expect((init.headers as Record<string, string>).authorization).toBe(
      "Bearer 0123456789abcdef0123456789abcdef",
    );
  });

  it("allocates sufficient chain hops (>= 180) to drain 100-company batches with micro-pauses without stalling at ~95/100", async () => {
    const mod = await import("@/lib/auto-bewerb/background-drain");
    expect(mod.MAX_BACKGROUND_CHAIN_HOPS).toBeGreaterThanOrEqual(180);
    expect(mod.MAX_CHAIN_WAIT_WINDOW_MS).toBeGreaterThanOrEqual(180_000);
  });
});
