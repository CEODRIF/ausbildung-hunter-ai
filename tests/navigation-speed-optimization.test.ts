import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  needsSupabaseTokenRefresh,
  TOKEN_REFRESH_LEAD_SECONDS,
} from "@/lib/supabase/session-freshness";

function makeJwt(exp: number): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({ sub: "user-1", exp })).toString("base64url");
  return `${header}.${payload}.sig`;
}

describe("navigation & page-open speed optimizations", () => {
  it("skips redundant proxy refresh when no Supabase auth cookie exists", () => {
    expect(needsSupabaseTokenRefresh([{ name: "aha_lang", value: "ar" }], 1_700_000_000)).toBe(false);
  });

  it("skips redundant proxy refresh when access token is fresh (> 5 min before exp)", () => {
    const now = 1_700_000_000;
    const jwt = makeJwt(now + TOKEN_REFRESH_LEAD_SECONDS + 120);
    const encoded = `base64-${Buffer.from(JSON.stringify({ access_token: jwt })).toString("base64url")}`;
    expect(
      needsSupabaseTokenRefresh(
        [{ name: "sb-proj-auth-token", value: encoded }],
        now,
      ),
    ).toBe(false);
  });

  it("reassembles chunked Supabase auth cookies (.0 / .1) accurately", () => {
    const now = 1_700_000_000;
    const jwt = makeJwt(now + 1800);
    const encoded = `base64-${Buffer.from(JSON.stringify({ access_token: jwt })).toString("base64url")}`;
    const mid = Math.floor(encoded.length / 2);
    expect(
      needsSupabaseTokenRefresh(
        [
          { name: "sb-proj-auth-token.1", value: encoded.slice(mid) },
          { name: "sb-proj-auth-token.0", value: encoded.slice(0, mid) },
        ],
        now,
      ),
    ).toBe(false);
  });

  it("runs refresh when token is near expiry (< 5 min), expired, or malformed", () => {
    const now = 1_700_000_000;
    const nearExpiry = makeJwt(now + 60);
    const expired = makeJwt(now - 30);

    expect(
      needsSupabaseTokenRefresh(
        [{ name: "sb-proj-auth-token", value: JSON.stringify({ access_token: nearExpiry }) }],
        now,
      ),
    ).toBe(true);
    expect(
      needsSupabaseTokenRefresh(
        [{ name: "sb-proj-auth-token", value: JSON.stringify({ access_token: expired }) }],
        now,
      ),
    ).toBe(true);
    expect(
      needsSupabaseTokenRefresh(
        [{ name: "sb-proj-auth-token", value: "corrupt-not-json" }],
        now,
      ),
    ).toBe(true);
  });

  it("provides instant loading.tsx skeletons for all core authenticated routes", () => {
    const root = process.cwd();
    const routes = [
      "src/app/dashboard/loading.tsx",
      "src/app/dashboard/templates/loading.tsx",
      "src/app/dashboard/cover-letter/loading.tsx",
      "src/app/dashboard/deckblatt/loading.tsx",
      "src/app/opportunities/loading.tsx",
      "src/app/opportunities/saved/loading.tsx",
      "src/app/auto-bewerb/loading.tsx",
      "src/app/bewerbung-scanner/loading.tsx",
      "src/app/settings/billing/loading.tsx",
      "src/app/settings/email/loading.tsx",
      "src/app/settings/profile/loading.tsx",
    ];
    for (const rel of routes) {
      expect(existsSync(resolve(root, rel)), `${rel} should exist`).toBe(true);
    }
  });

  it("parallelizes server reads in profile, billing, saved, and email pages", () => {
    const root = process.cwd();
    for (const rel of [
      "src/app/settings/profile/page.tsx",
      "src/app/settings/billing/page.tsx",
      "src/app/opportunities/saved/page.tsx",
      "src/app/settings/email/page.tsx",
    ]) {
      const src = readFileSync(resolve(root, rel), "utf8");
      expect(src).toContain("Promise.all([");
    }
  });
});
