import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveAppOrigin } from "@/lib/auto-bewerb/background-drain";

const root = process.cwd();
const read = (rel: string) => readFileSync(resolve(root, rel), "utf8");

describe("security audit hardening regressions", () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  it("resolveAppOrigin prioritizes trusted server env origins over caller-supplied requestOrigin", () => {
    process.env.NEXT_PUBLIC_SITE_URL = "https://ausbildungsweg.net";
    expect(resolveAppOrigin("https://attacker.example")).toBe(
      "https://ausbildungsweg.net",
    );
  });

  it("resolveAppOrigin refuses untrusted requestOrigin in production when no env origin is set", () => {
    delete process.env.NEXT_PUBLIC_SITE_URL;
    delete process.env.SITE_URL;
    delete process.env.VERCEL_PROJECT_PRODUCTION_URL;
    delete process.env.VERCEL_URL;
    (process.env as Record<string, string>).NODE_ENV = "production";
    expect(resolveAppOrigin("https://evil.example")).toBeNull();
  });

  it("oauth-state signs state cookies with HMAC-SHA256 instead of plain SHA-256 concatenation", () => {
    const src = read("src/lib/oauth-state.ts");
    expect(src).toContain('createHmac("sha256", stateSecret())');
    expect(src).not.toContain('createHash("sha256")');
  });

  it("Deckblatt design endpoint enforces daily deckblatt plan quota (reserve/complete/release)", () => {
    const src = read("src/app/api/dashboard/deckblatt/design/route.ts");
    expect(src).toContain('reserveFeatureOp(user.id, "deckblatt", runId)');
    expect(src).toContain('completeFeatureOp(user.id, "deckblatt", runId)');
    expect(src).toContain('releaseFeatureOp(user.id, "deckblatt", runId)');
  });

  it("Auto-Bewerb sending actions enforce active account status, rate limits, and automation quota", () => {
    const src = read("src/app/auto-bewerb/actions.ts");
    expect(src).toContain('profile.account_status !== "active"');
    expect(src).toContain('checkRateLimit("auto_bewerb_send"');
    expect(src).toContain('checkFeature(userId, "automation")');
    expect(src).toContain('reserveFeatureOp(user.id, "automation"');
  });

  it("email-scan validates offset BEFORE reserving daily opportunity_search quota", () => {
    const src = read("src/app/api/opportunities/email-scan/route.ts");
    const offsetIdx = src.indexOf('raw.get("offset")');
    const reserveIdx = src.indexOf("reserveFeatureOp(");
    expect(offsetIdx).toBeGreaterThan(-1);
    expect(reserveIdx).toBeGreaterThan(-1);
    expect(offsetIdx).toBeLessThan(reserveIdx);
  });

  it("Step 6 live HTML preview escapes token values before token substitution", () => {
    const src = read("src/components/auto-bewerb/step6-email.tsx");
    expect(src).toContain("escapePreviewHtml");
    expect(src).toContain("substituteEmailTokens(bodyDisplay, escapedPreviewValues)");
  });

  it("recovery endpoint rate-limits both GET and POST by hashed client IP", () => {
    const src = read("src/app/api/auth/recovery/route.ts");
    expect(src.match(/checkRateLimit\("auth_recovery"/g)?.length).toBe(2);
  });

  it("register action enforces password maximum length cap (128 chars)", () => {
    const src = read("src/app/register/actions.ts");
    expect(src).toContain('.max(128, "Use at most 128 characters.")');
  });

  it("public /api/health does not disclose internal secret configuration flags", () => {
    const src = read("src/app/api/health/route.ts");
    expect(src).not.toContain("workerSecretConfigured");
  });

  it("upload routes enforce file.size ceiling before buffering file.arrayBuffer()", () => {
    for (const rel of [
      "src/app/api/auto-bewerb/upload-document/route.ts",
      "src/app/api/auto-bewerb/profile-photo/route.ts",
      "src/app/api/auto-bewerb/signature/route.ts",
    ]) {
      const src = read(rel);
      const sizeCheckIdx = src.indexOf("file.size >");
      const arrayBufIdx = src.indexOf("file.arrayBuffer()");
      expect(sizeCheckIdx, rel).toBeGreaterThan(-1);
      expect(sizeCheckIdx, rel).toBeLessThan(arrayBufIdx);
    }
  });
});
