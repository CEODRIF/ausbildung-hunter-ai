// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { I18nProvider } from "@/lib/i18n";
import { AutoBewerbContext, type AutoBewerbContextValue } from "@/components/auto-bewerb/shared";
import { Step1Cv } from "@/components/auto-bewerb/step1-cv";
import type { AutoBewerbWorkspace } from "@/lib/auto-bewerb/schema";
import { createEmptyManualProfile } from "@/lib/auto-bewerb/manual-profile";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("@/components/auto-bewerb/signature-upload", () => ({
  SignatureUpload: () => <div data-testid="signature-upload" />,
}));

afterEach(() => {
  cleanup();
});

function buildWorkspace(profile: AutoBewerbWorkspace["profile"]): AutoBewerbWorkspace {
  return {
    ready: true,
    setupIssue: null,
    profile,
    photoSupported: true,
    photo: null,
    companies: [],
    companiesStatus: "ok",
    attachments: [],
    emailTemplate: "",
    emailSettings: null,
    emailSettingsSupported: false,
    emailAccounts: [],
    candidateName: "",
    batchesSupported: false,
    batches: [],
    sendStats: {
      sentToday: 0,
      scheduled: 0,
      processing: 0,
      totalToday: 0,
      failed: 0,
    },
  };
}

function renderStep1(profile: AutoBewerbWorkspace["profile"], lang: "ar" | "de" = "ar") {
  const ctx: AutoBewerbContextValue = {
    ws: buildWorkspace(profile),
    refresh: vi.fn(async () => undefined),
    step: 1,
    goToStep: vi.fn(),
    toast: null,
    notify: vi.fn(),
    dismissToast: vi.fn(),
    syncing: false,
    companyId: null,
    selectCompany: vi.fn(),
    drafts: { cv: {}, letter: {} },
    setDraft: vi.fn(),
    patchWs: vi.fn(),
    applicationMode: "ausbildung",
    setApplicationMode: vi.fn(),
    applyingFromAbroad: false,
    setApplyingFromAbroad: vi.fn(),
  };

  return render(
    <I18nProvider initialLang={lang}>
      <AutoBewerbContext.Provider value={ctx}>
        <Step1Cv />
      </AutoBewerbContext.Provider>
    </I18nProvider>,
  );
}

describe("Step1Cv — Bewerbung Scanner link & auto-sync", () => {
  it("guides users without a saved profile straight to /bewerbung-scanner with no duplicate manual form", () => {
    renderStep1(null, "ar");
    expect(
      screen.getByText("يرجى ملء معلومات سيرتك الذاتية أولاً في صفحة ماسح الطلبات"),
    ).toBeTruthy();
    const scannerLink = screen.getByRole("link", {
      name: /الانتقال إلى ماسح الطلبات لملء المعلومات/,
    });
    expect(scannerLink.getAttribute("href")).toBe("/bewerbung-scanner");
    expect(document.querySelectorAll("textarea")).toHaveLength(0);
  });

  it("displays auto-loaded profile facts and edit link to /bewerbung-scanner when already filled", () => {
    const extracted = createEmptyManualProfile();
    extracted.candidate.full_name = "MUSTAPHA DRIF";
    extracted.candidate.contact.email = "drifmustapha2003@gmail.com";
    extracted.target_roles = [
      { role: "Kaufmann im E-Commerce", reason: "user_provided", source: "user_provided" },
    ];

    renderStep1(
      {
        fileName: "bewerbung-scanner",
        mimeType: "application/x-scanner-profile",
        sizeBytes: 0,
        cvHash: "abc123",
        analyzedAt: "2026-12-17T19:18:00.000Z",
        extracted,
      },
      "ar",
    );

    expect(screen.getByText("تم التحميل تلقائياً من ماسح الطلبات")).toBeTruthy();
    expect(screen.getAllByText("MUSTAPHA DRIF").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("Kaufmann im E-Commerce")).toBeTruthy();
    const editLinks = screen.getAllByRole("link", { name: /تعديل في ماسح الطلبات/ });
    expect(editLinks.length).toBeGreaterThanOrEqual(1);
    expect(editLinks[0]?.getAttribute("href")).toBe("/bewerbung-scanner");
  });
});
