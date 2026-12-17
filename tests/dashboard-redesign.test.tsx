import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { dictionaries, SUPPORTED_LANGUAGES } from "@/lib/i18n/dictionaries";

const dashboardContentSrc = readFileSync(
  resolve(process.cwd(), "src/components/dashboard-content.tsx"),
  "utf8",
);

const dashboardLoaderSrc = readFileSync(
  resolve(process.cwd(), "src/lib/dashboard.ts"),
  "utf8",
);

describe("Streamlined /dashboard redesign", () => {
  it("removes broken legacy automation links, untranslated nextAction card, AI usage clutter, and duplicate sidebar cards", () => {
    expect(dashboardContentSrc).not.toContain("/bewerbung-automation");
    expect(dashboardContentSrc).not.toContain("NextActionCard");
    expect(dashboardContentSrc).not.toContain("dash.metrics.aiUsage");
    expect(dashboardContentSrc).not.toContain("CompletenessCard");
    expect(dashboardContentSrc).not.toContain("ActivityCard");
    expect(dashboardContentSrc).not.toContain("MatchingCard");
    expect(dashboardContentSrc).not.toContain("function AccountCard");
    expect(dashboardContentSrc).not.toContain("<AccountCard");
  });

  it("wires live Application Center summary and preserves required SubscriptionCard + /auto-bewerb links", () => {
    expect(dashboardLoaderSrc).toContain("export interface DashboardAutoBewerbSummary");
    expect(dashboardLoaderSrc).toContain("loadAutoBewerbSummary");
    expect(dashboardContentSrc).toContain("AutoBewerbHubCard");
    expect(dashboardContentSrc).toContain('href="/auto-bewerb"');
    expect(dashboardContentSrc).toContain('t("nav.autoBewerb")');
    expect(dashboardContentSrc).toContain("export function SubscriptionCard");
    expect(dashboardContentSrc).toContain("<EmailAccountCard");
  });

  it("provides all new dashboard hub & metric keys across all 4 languages (de, en, fr, ar)", () => {
    const requiredHubKeys = [
      "title",
      "subtitle",
      "openCta",
      "addCompaniesCta",
      "connectEmailCta",
      "companies",
      "slotsLeft",
      "cvsReady",
      "lettersReady",
      "sentTotal",
      "checklistTitle",
      "stepProfile",
      "stepCompanies",
      "stepDocs",
      "stepEmail",
      "done",
      "todo",
      "progressLabel",
      "allReadyTitle",
      "allReadyBody",
    ] as const;

    const requiredMetricKeys = [
      "activeCompanies",
      "activeCompaniesDetail",
      "activeCompaniesEmpty",
      "sentTotalBadge",
    ] as const;

    for (const lang of SUPPORTED_LANGUAGES) {
      const dash = dictionaries[lang].dash as unknown as Record<
        string,
        Record<string, string>
      >;
      for (const key of requiredHubKeys) {
        expect(dash.hub?.[key], `missing ${lang}.dash.hub.${key}`).toBeTruthy();
      }
      for (const key of requiredMetricKeys) {
        expect(
          dash.metrics?.[key],
          `missing ${lang}.dash.metrics.${key}`,
        ).toBeTruthy();
      }
    }
  });
});
