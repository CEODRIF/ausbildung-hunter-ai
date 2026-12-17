// @vitest-environment jsdom
/**
 * Upgrades #2, #5, #6 for /auto-bewerb:
 *  - #2: saveAutoBewerbDocumentsBatch persists a batch of CVs/letters in ONE
 *        bulk insert with ownership check, validation, versioning, and review reset;
 *  - #5: buildSendHistoryCsv produces UTF-8 BOM RFC-4180 CSV with spreadsheet
 *        formula-injection neutralization; Step 7 renders 1-click Select Failed
 *        and Export CSV controls;
 *  - #6: auto-bewerb-client skips 15s background polling when idle on Steps 1–6;
 *  - i18n parity across de, en, fr, ar.
 */
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStudioDb } from "./helpers-studio";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/email-providers", () => ({ createEmailProvider: vi.fn() }));
vi.mock("next/link", async () => {
  const React = await import("react");
  return {
    default: (props: { href: string; children?: React.ReactNode; className?: string }) =>
      React.createElement("a", { href: props.href, className: props.className }, props.children),
  };
});
vi.mock("@/app/auto-bewerb/actions", () => ({
  cancelSendAction: vi.fn(),
  createBatchAction: vi.fn(),
  scheduleCompaniesAction: vi.fn(),
  sendCompaniesAction: vi.fn(),
}));

const { createAdminClient } = await import("@/lib/supabase/admin");
const { saveAutoBewerbDocumentsBatch } = await import("@/lib/auto-bewerb/engine");
const { AUTO_BEWERB_TABLES } = await import("@/lib/auto-bewerb/schema");
const { buildSendHistoryCsv, escapeCsvCell } = await import(
  "@/lib/auto-bewerb/send-history-csv"
);
const { translate } = await import("@/lib/i18n/core");
const { I18nProvider } = await import("@/lib/i18n");
const { AutoBewerbContext } = await import("@/components/auto-bewerb/shared");
const { Step7Review } = await import("@/components/auto-bewerb/step7-review");

const USER = "11111111-1111-4111-8111-111111111111";

function mkValidCv(name: string) {
  return {
    template: "classic" as const,
    name,
    role: "Auszubildender Fachinformatiker",
    contact: {
      email: "max@example.de",
      phone: "+49 30 123456",
      location: "Berlin",
    },
    summary: "Motivierter Bewerber mit starker IT-Affinität.",
    experience: [],
    education: [
      {
        school: "Gymnasium Berlin",
        degree: "Abitur",
        period: "2020 – 2023",
      },
    ],
    skills: ["TypeScript", "Linux"],
    languages: ["Deutsch (B2)", "Englisch (B2)"],
    certificates: [],
  };
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("#2: saveAutoBewerbDocumentsBatch — fast single-roundtrip document save", () => {
  it("persists valid CVs in ONE bulk insert, increments versions, and isolates invalid/unowned rows", async () => {
    const db = createStudioDb({
      ...Object.fromEntries(AUTO_BEWERB_TABLES.map((t) => [t, []])),
      auto_bewerb_companies: [
        { id: "c1", user_id: USER, company: "Alpha", status: "draft", cv_reviewed_at: "2026-01-01T00:00:00Z" },
        { id: "c2", user_id: USER, company: "Beta", status: "draft", cv_reviewed_at: "2026-01-01T00:00:00Z" },
        { id: "c3", user_id: USER, company: "Gamma", status: "draft", cv_reviewed_at: null },
        { id: "other", user_id: "22222222-2222-4222-8222-222222222222", company: "Foreign", status: "draft" },
      ],
      auto_bewerb_documents: [
        { id: "doc-old", user_id: USER, company_id: "c1", doc_type: "cv", version: 2, content: mkValidCv("Old") },
      ],
    });
    vi.mocked(createAdminClient).mockReturnValue(db.admin as never);

    const res = await saveAutoBewerbDocumentsBatch(USER, "cv", [
      { companyId: "c1", content: mkValidCv("Max v3") },
      { companyId: "c2", content: mkValidCv("Max v1") },
      { companyId: "c3", content: { invalid: true } },
      { companyId: "other", content: mkValidCv("Should fail") },
    ]);

    expect(res.ok).toBe(true);
    if (!res.ok || !res.value) return;

    expect(res.value.saved).toEqual({
      c1: { version: 3 },
      c2: { version: 1 },
    });
    expect(res.value.failed).toEqual({
      c3: "invalid_document",
      other: "not_found",
    });

    // Only ONE bulk insert call to auto_bewerb_documents
    const docInserts = db.calls.filter(
      (c) => c.table === "auto_bewerb_documents" && c.op === "insert",
    );
    expect(docInserts).toHaveLength(1);
    expect(Array.isArray(docInserts[0].args[0])).toBe(true);

    // Reviewed timestamps cleared on saved companies
    const c1 = db.tables.auto_bewerb_companies.find((r) => r.id === "c1");
    expect(c1?.cv_reviewed_at).toBeNull();
  });

  it("batch-saves cover letters cleanly with schema validation", async () => {
    const db = createStudioDb({
      ...Object.fromEntries(AUTO_BEWERB_TABLES.map((t) => [t, []])),
      auto_bewerb_companies: [
        { id: "c1", user_id: USER, company: "Alpha", status: "draft" },
        { id: "c2", user_id: USER, company: "Beta", status: "draft" },
      ],
    });
    vi.mocked(createAdminClient).mockReturnValue(db.admin as never);

    const res = await saveAutoBewerbDocumentsBatch(USER, "cover_letter", [
      { companyId: "c1", content: { text: "Sehr geehrte Damen und Herren, ich bewerbe mich bei Alpha GmbH.", tone: "formal" } },
      { companyId: "c2", content: { text: "Sehr geehrte Damen und Herren, ich bewerbe mich bei Beta GmbH.", tone: "formal" } },
    ]);

    expect(res.ok).toBe(true);
    if (!res.ok || !res.value) return;
    expect(res.value.saved).toEqual({ c1: { version: 1 }, c2: { version: 1 } });
    expect(res.value.failed).toEqual({});
  });
});

describe("#5: Step 7 Send History CSV export & 1-click Select Failed", () => {
  it("neutralizes spreadsheet formulas and emits UTF-8 BOM RFC-4180 CSV", () => {
    expect(escapeCsvCell("=SUM(A1:A2)")).toBe("'=SUM(A1:A2)");
    expect(escapeCsvCell("+49 30 123")).toBe("'+49 30 123");
    expect(escapeCsvCell('Alpha, "GmbH"')).toBe('"Alpha, ""GmbH"""');

    const csv = buildSendHistoryCsv(
      [
        {
          companyId: "h1",
          company: "Müller & Söhne, GmbH",
          position: "Ausbildung Fachinformatiker",
          recipient: "hr@mueller.de",
          status: "sent",
          sentAt: "2026-12-17T09:15:00.000Z",
          accountId: "acc1",
          accountEmail: "me@gmail.com",
          batchId: "b1",
        },
      ],
      {
        company: "Unternehmen",
        position: "Stelle",
        recipient: "E-Mail",
        status: "Status",
        sentAt: "Gesendet am",
        account: "Absender",
        statusSent: "Gesendet",
        statusCancelled: "Abgebrochen",
      },
      "de-DE",
    );

    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("Unternehmen,Stelle,E-Mail,Status,Gesendet am,Absender");
    expect(csv).toContain('"Müller & Söhne, GmbH"');
    expect(csv).toContain("hr@mueller.de");
    expect(csv).toContain("Gesendet");
  });

  it("renders Select Failed button (selects failed companies) and Export CSV button in Step 7", () => {
    const notify = vi.fn();
    const createObjectURL = vi.fn(() => "blob:mock-csv");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", { ...URL, createObjectURL, revokeObjectURL });
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});

    const ws = {
      ready: true,
      profile: null,
      candidateName: "Max Mustermann",
      companies: [
        {
          company: {
            id: "c-ok",
            user_id: USER,
            company: "Alpha GmbH",
            company_key: "alpha",
            slot_no: 1,
            ad_raw: "Anzeige Alpha",
            ad_extracted: { company: "Alpha GmbH", jobTitle: "IT", applicationEmail: "a@alpha.de" },
            ad_analysis: null,
            status: "ready",
            recipient_email: "a@alpha.de",
            approved: true,
            sent_at: null,
            scheduled_at: null,
            last_failure_code: null,
          },
          cv: mkValidCv("Max"),
          cvVersion: 1,
          letter: { text: "Hallo", tone: "formal" },
          letterVersion: 1,
          lastAttempt: null,
        },
        {
          company: {
            id: "c-fail",
            user_id: USER,
            company: "Beta GmbH",
            company_key: "beta",
            slot_no: 2,
            ad_raw: "Anzeige Beta",
            ad_extracted: { company: "Beta GmbH", jobTitle: "IT", applicationEmail: "b@beta.de" },
            ad_analysis: null,
            status: "failed",
            recipient_email: "b@beta.de",
            approved: true,
            sent_at: null,
            scheduled_at: null,
            last_failure_code: "provider_temporary",
          },
          cv: mkValidCv("Max"),
          cvVersion: 1,
          letter: { text: "Hallo", tone: "formal" },
          letterVersion: 1,
          lastAttempt: null,
        },
      ],
      attachments: [],
      emailTemplate: "<p>Bewerbung</p>",
      emailSettingsSupported: true,
      emailSettings: {
        body: "<p>Bewerbung</p>",
        subject: "Bewerbung",
        recipient: "",
        accountId: "acc1",
        attachCv: true,
        attachLetter: true,
      },
      emailAccounts: [
        {
          id: "acc1",
          email: "me@gmail.com",
          provider: "gmail",
          is_active: true,
          requires_reconnect: false,
        },
      ],
      batches: [],
      sendHistory: [
        {
          companyId: "h1",
          company: "Gamma GmbH",
          position: "Ausbildung",
          recipient: "hr@gamma.de",
          status: "sent",
          sentAt: "2026-12-17T08:00:00.000Z",
          accountId: "acc1",
          accountEmail: "me@gmail.com",
          batchId: null,
        },
      ],
      sendStats: { sentToday: 1, sentTotal: 1, scheduledNow: 0, sendingNow: 0, failedNow: 1, dailyLimit: 100 },
      capacity: { reserved: 2, capacity: 100 },
      sendingWindow: { open: true, label: "07:30–10:30", nextStartMs: null },
    };

    const { getByTestId, container } = render(
      <I18nProvider>
        <AutoBewerbContext.Provider
          value={{
            ws: ws as never,
            refresh: vi.fn(async () => {}),
            step: 7,
            goToStep: vi.fn(),
            toast: null,
            notify,
            dismissToast: vi.fn(),
            syncing: false,
            companyId: "c-ok",
            selectCompany: vi.fn(),
            drafts: { cv: {}, letter: {} },
            setDraft: vi.fn(),
            patchWs: undefined,
            applicationMode: "ausbildung",
            setApplicationMode: vi.fn(),
            applyingFromAbroad: false,
            setApplyingFromAbroad: vi.fn(),
          }}
        >
          <Step7Review />
        </AutoBewerbContext.Provider>
      </I18nProvider>,
    );

    // 1-click Select Failed selects the 1 failed company and filters to failed
    const selectFailedBtn = getByTestId("step7-select-failed");
    fireEvent.click(selectFailedBtn);
    expect(container.textContent).toContain("1 / 2");

    // 1-click Export CSV downloads the file and notifies user
    const exportBtn = getByTestId("step7-export-history-csv");
    fireEvent.click(exportBtn);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith("success", expect.any(String));

    clickSpy.mockRestore();
  });
});

describe("#6 & i18n: smart idle polling & 4-locale parity", () => {
  it("gates the 15s background refresh on hasActiveBackgroundWork", () => {
    const src = readFileSync(
      resolve(process.cwd(), "src/components/auto-bewerb/auto-bewerb-client.tsx"),
      "utf8",
    );
    expect(src).toContain("hasActiveBackgroundWork");
    expect(src).toContain("if (!wsReady || step === 7 || !hasActiveBackgroundWork) return;");
  });

  it("translates all 4 new autoBewerb keys across de, en, fr, ar", () => {
    const keys = [
      "autoBewerb.retryFailedButton",
      "autoBewerb.selectFailedButton",
      "autoBewerb.historyExportCsv",
      "autoBewerb.historyExportedNote",
    ];
    for (const lang of ["de", "en", "fr", "ar"] as const) {
      for (const key of keys) {
        const val = translate(lang, key, { count: 3 });
        expect(val, `${lang}:${key}`).not.toBe(key);
        expect(val.trim().length, `${lang}:${key}`).toBeGreaterThan(2);
      }
    }
  });
});
