import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import nextConfig from "../next.config";
import { config as proxyConfig } from "../src/proxy";
import {
  createAutoBewerbBatchPrepCache,
  extractEphemeralRenderedPaths,
} from "../src/lib/auto-bewerb/engine";

const ROOT = path.resolve(__dirname, "..");

function readSource(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

describe("Vercel & Supabase resource optimization contracts", () => {
  it("configures long-lived CDN caching headers for heavy media and 30d minimumCacheTTL", async () => {
    expect(nextConfig.images?.minimumCacheTTL).toBe(2592000);
    const headerEntries = await nextConfig.headers!();
    const bySource = new Map(headerEntries.map((h) => [h.source, h.headers]));

    for (const source of ["/images/:path*", "/models/:path*", "/sky/:path*"]) {
      const headers = bySource.get(source);
      expect(headers, `missing Cache-Control for ${source}`).toBeDefined();
      const cc = headers!.find((h) => h.key.toLowerCase() === "cache-control");
      expect(cc?.value).toContain("max-age=604800");
      expect(cc?.value).toContain("stale-while-revalidate=2592000");
    }
  });

  it("excludes webmanifest, pdf, and wasm static files from Edge Middleware matcher", () => {
    const matcher = proxyConfig.matcher[0];
    expect(matcher).toContain("webmanifest");
    expect(matcher).toContain("pdf");
    expect(matcher).toContain("wasm");
  });

  it("extractEphemeralRenderedPaths deletes ONLY temporary rendered PDFs and never user shared docs", () => {
    const paths = extractEphemeralRenderedPaths([
      { storagePath: "auto-bewerb/cv/u1/c1.pdf" },
      { storagePath: "auto-bewerb/letter/u1/c1.pdf" },
      { storagePath: "auto-bewerb/merged/u1/c1.pdf" },
      { storagePath: "u1/auto-bewerb/docs/zeugnis.pdf" },
      { storagePath: "u1/auto-bewerb/photo/abc.jpg" },
      { storagePath: "u1/auto-bewerb/signature/signature.png" },
      { storagePath: null },
    ]);
    expect(paths).toEqual([
      "auto-bewerb/cv/u1/c1.pdf",
      "auto-bewerb/letter/u1/c1.pdf",
      "auto-bewerb/merged/u1/c1.pdf",
    ]);
  });

  it("createAutoBewerbBatchPrepCache pre-seeds settings, library rows, and verified account ID", async () => {
    const cache = createAutoBewerbBatchPrepCache({
      settings: null,
      libraryRows: [],
      verifiedAccountId: "acct-1",
    });
    expect(cache.verifiedAccountIds.has("acct-1")).toBe(true);
    expect(await cache.settingsPromise).toBeNull();
    expect(await cache.libraryRowsPromise).toEqual([]);
    expect(cache.photoDataUrlPromises).toBeInstanceOf(Map);
    expect(cache.sharedDocBytes).toBeInstanceOf(Map);
  });

  it("getAutoBewerbSendHistory and getAutoBewerbWorkspace avoid select('*') on heavy tables", () => {
    const engineSrc = readSource("src/lib/auto-bewerb/engine.ts");
    const historyFn = engineSrc.slice(
      engineSrc.indexOf("export async function getAutoBewerbSendHistory"),
      engineSrc.indexOf("export interface AutoBewerbSweepResult"),
    );
    expect(historyFn).not.toContain('.select("*")');
    expect(historyFn).toContain(
      '.select("id, company, status, recipient_email, ad_extracted, email_account_id, sent_at, updated_at")',
    );
    expect(historyFn).toContain("Promise.all([");

    const workspaceFn = engineSrc.slice(
      engineSrc.indexOf("export async function getAutoBewerbWorkspace"),
    );
    expect(workspaceFn).not.toContain(
      'from("auto_bewerb_send_attempts").select("*")',
    );
    expect(workspaceFn).toContain("ATTEMPT_WORKSPACE_COLUMNS");
  });

  it("skips Supabase Auth round-trip for anonymous /api/search-count requests and caches 120s at edge", () => {
    const routeSrc = readSource("src/app/api/search-count/route.ts");
    expect(routeSrc).toContain("hasSupabaseAuthCookie");
    expect(routeSrc).toContain("s-maxage=120, stale-while-revalidate=300");
  });

  it("caches static billing_plans rows for 5 minutes and deduplicates resolveSubscription per SSR request", () => {
    const entSrc = readSource("src/lib/billing/entitlement-service.ts");
    expect(entSrc).toContain("BILLING_PLAN_CACHE_TTL_MS");
    expect(entSrc).toContain("fetchPlanRowCached");
    expect(entSrc).toContain('process.env.NODE_ENV !== "test"');
    expect(entSrc).toContain("resolveSubscriptionForRequest = cache(");
  });

  it("uses 30s idle background refresh on Auto-Bewerb Steps 1-6 without touching Step 7 live poller", () => {
    const clientSrc = readSource("src/components/auto-bewerb/auto-bewerb-client.tsx");
    expect(clientSrc).toContain("30_000");
    expect(clientSrc).not.toContain("15_000");
  });

  it("keeps the 3D airplane GLB and sky assets compact and skips anonymous landing Auth", () => {
    const glbBytes = fs.statSync(path.join(ROOT, "public/models/airliner.glb")).size;
    expect(glbBytes).toBeLessThanOrEqual(3 * 1024 * 1024);
    expect(glbBytes).toBeGreaterThan(500 * 1024);

    const dayBytes = fs.statSync(path.join(ROOT, "public/sky/day-sky.webp")).size;
    const nightBytes = fs.statSync(path.join(ROOT, "public/sky/night-sky.webp")).size;
    expect(dayBytes + nightBytes).toBeLessThanOrEqual(250 * 1024);

    const homeSrc = readSource("src/app/page.tsx");
    expect(homeSrc).toContain('c.name.startsWith("sb-")');
  });

  it("auto-expires Step 7 send results after 3 hours and prunes old payloads hourly via cron", () => {
    const engineSrc = readSource("src/lib/auto-bewerb/engine.ts");
    expect(engineSrc).toContain("AUTO_BEWERB_SEND_HISTORY_TTL_MS = 3 * 60 * 60 * 1000");
    const historyFn = engineSrc.slice(
      engineSrc.indexOf("export async function getAutoBewerbSendHistory"),
      engineSrc.indexOf("export async function pruneExpiredSendResultsData"),
    );
    expect(historyFn).toContain('.gte("updated_at", cutoffIso)');

    const cronSrc = readSource("src/app/api/cron/auto-bewerb-scheduler/route.ts");
    expect(cronSrc).toContain("pruneExpiredSendResultsData");
    expect(cronSrc).toContain("PRUNE_INTERVAL_MS");
  });
});
