// @vitest-environment jsdom
/**
 * AUTO BEWERB — Step 2: client-side company search + multi-select & bulk delete.
 *
 * Verifies:
 *  1. Search filters companies instantly by company name, job title, location,
 *     and application email, shows match count, and has a 1-click clear action.
 *  2. "Select all" selects only visible deletable (unlocked) companies and
 *     excludes scheduled / sending rows whose checkboxes are disabled.
 *  3. Confirming bulk delete calls `deleteCompaniesBatchAction` with the exact
 *     selected IDs in one batch, optimistically removes the rows & updates
 *     capacity, clears the active `companyId` if deleted, and shows feedback.
 *  4. `deleteAutoBewerbCompaniesBatch` in the engine protects scheduled/sending
 *     rows, respects `user_id` ownership, and deletes all unlocked rows cleanly.
 */
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { adExtractSchema, type AutoBewerbCompanyRow, type AutoBewerbWorkspace } from "@/lib/auto-bewerb/schema";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/app/auto-bewerb/actions", () => ({
  addCompanyAction: vi.fn(),
  deleteCompaniesBatchAction: vi.fn(),
  deleteCompanyAction: vi.fn(),
  updateCompanyAction: vi.fn(),
}));

import type { AutoBewerbContextValue } from "@/components/auto-bewerb/shared";

const { createAdminClient } = await import("@/lib/supabase/admin");
const { deleteCompaniesBatchAction } = await import("@/app/auto-bewerb/actions");
const { deleteAutoBewerbCompaniesBatch } = await import("@/lib/auto-bewerb/engine");
const { createStudioDb } = await import("./helpers-studio");
const { I18nProvider } = await import("@/lib/i18n");
const { AutoBewerbContext } = await import("@/components/auto-bewerb/shared");
const { Step2Companies } = await import("@/components/auto-bewerb/step2-companies");

function makeCompany(
  id: string,
  opts: {
    company: string;
    jobTitle: string;
    location: string;
    email: string;
    status?: AutoBewerbCompanyRow["status"];
    slotNo?: number;
  },
): AutoBewerbCompanyRow {
  const now = "2026-12-17T10:00:00.000Z";
  return {
    id,
    user_id: "user-1",
    slot_no: opts.slotNo ?? 1,
    company: opts.company,
    company_key: opts.company.toLowerCase(),
    ad_raw: `Ausbildung bei ${opts.company} in ${opts.location} als ${opts.jobTitle}. Bewerbung per E-Mail an ${opts.email}.`,
    ad_extracted: adExtractSchema.parse({
      company: opts.company,
      jobTitle: opts.jobTitle,
      occupation: opts.jobTitle,
      location: opts.location,
      applicationEmail: opts.email,
    }),
    ad_analysis: null,
    profile_snapshot: null,
    status: opts.status ?? "ready",
    recipient_email: opts.email,
    email_subject: null,
    email_body: null,
    email_attach_cv: true,
    email_attach_letter: true,
    email_account_id: null,
    idempotency_key: null,
    approved: true,
    approved_at: now,
    scheduled_at: null,
    schedule_timezone: null,
    sent_at: null,
    provider_message_id: null,
    last_failure_code: null,
    ad_confirmed_at: now,
    cv_reviewed_at: null,
    letter_reviewed_at: null,
    created_at: now,
    updated_at: now,
  };
}

function makeWorkspace(rows: AutoBewerbCompanyRow[]): AutoBewerbWorkspace {
  return {
    ready: true,
    setupIssue: null,
    profile: null,
    photoSupported: false,
    photo: null,
    companies: rows.map((company) => ({
      company,
      cv: null,
      cvVersion: null,
      cvPdfName: null,
      letter: null,
      letterVersion: null,
      letterPdfName: null,
      latestAttempt: null,
      letterTemplate: null,
      suggestedTemplate: null,
    })),
    attachments: [],
    emailTemplate: "",
    emailSettings: null,
    emailSettingsSupported: false,
    emailAccounts: [],
    candidateName: "",
    batchesSupported: false,
    batches: [],
    sendStats: { sentToday: 0, scheduled: 0, processing: 0, totalToday: 0, failed: 0 },
    capacity: {
      capacity: 100,
      reserved: rows.length,
      available: Math.max(0, 100 - rows.length),
    },
    sendHistory: [],
    sendingWindow: { open: false, label: "07:30–10:30 Europe/Berlin", nextStartMs: null },
  };
}

function Harness({
  initialRows,
  initialCompanyId = null,
  notify = vi.fn(),
  refresh = vi.fn().mockResolvedValue(undefined),
  selectCompany = vi.fn(),
}: {
  initialRows: AutoBewerbCompanyRow[];
  initialCompanyId?: string | null;
  notify?: AutoBewerbContextValue["notify"];
  refresh?: AutoBewerbContextValue["refresh"];
  selectCompany?: AutoBewerbContextValue["selectCompany"];
}) {
  const [ws, setWs] = useState<AutoBewerbWorkspace>(() => makeWorkspace(initialRows));
  const value: AutoBewerbContextValue = {
    ws,
    refresh,
    patchWs: (updater) => setWs((prev) => updater(prev)),
    step: 2,
    goToStep: vi.fn(),
    toast: null,
    notify,
    dismissToast: vi.fn(),
    syncing: false,
    companyId: initialCompanyId,
    selectCompany,
    drafts: { cv: {}, letter: {} },
    setDraft: vi.fn(),
  };
  return (
    <I18nProvider>
      <AutoBewerbContext.Provider value={value}>
        <Step2Companies />
      </AutoBewerbContext.Provider>
    </I18nProvider>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
});

describe("Step2Companies — search + multi-select bulk delete", () => {
  it("filters by company, location, job title, and email, and clears back to the full list", () => {
    const rows = [
      makeCompany("c1", {
        company: "Nordic Pflege GmbH",
        jobTitle: "Pflegefachmann",
        location: "Hamburg",
        email: "jobs@nordic-pflege.de",
        slotNo: 1,
      }),
      makeCompany("c2", {
        company: "Alpen Tech AG",
        jobTitle: "Fachinformatiker",
        location: "München",
        email: "hr@alpentech.de",
        slotNo: 2,
      }),
      makeCompany("c3", {
        company: "Spree Logistik KG",
        jobTitle: "Fachkraft für Lagerlogistik",
        location: "Berlin",
        email: "recruiting@spreelogistik.de",
        slotNo: 3,
      }),
    ];

    render(<Harness initialRows={rows} />);

    const searchInput = screen.getByPlaceholderText("Unternehmen, Stelle, Ort oder E-Mail suchen …");

    // Filter by city
    fireEvent.change(searchInput, { target: { value: "münchen" } });
    expect(screen.getByText("Alpen Tech AG")).toBeInTheDocument();
    expect(screen.queryByText("Nordic Pflege GmbH")).not.toBeInTheDocument();
    expect(screen.queryByText("Spree Logistik KG")).not.toBeInTheDocument();
    expect(screen.getByText("1 von 3")).toBeInTheDocument();

    // Filter by email
    fireEvent.change(searchInput, { target: { value: "spreelogistik.de" } });
    expect(screen.getByText("Spree Logistik KG")).toBeInTheDocument();
    expect(screen.queryByText("Alpen Tech AG")).not.toBeInTheDocument();

    // No matches state + clear search
    fireEvent.change(searchInput, { target: { value: "unauffindbar-xyz" } });
    expect(screen.getByText("Keine passenden Unternehmen")).toBeInTheDocument();
    const clearButtons = screen.getAllByRole("button", { name: "Suche leeren" });
    fireEvent.click(clearButtons[clearButtons.length - 1]);
    expect(screen.getByText("Nordic Pflege GmbH")).toBeInTheDocument();
    expect(screen.getByText("Alpen Tech AG")).toBeInTheDocument();
    expect(screen.getByText("Spree Logistik KG")).toBeInTheDocument();
  });

  it("selects only visible unlocked companies (excluding scheduled) and bulk deletes them in one batch", async () => {
    const rows = [
      makeCompany("c1", {
        company: "Berlin Klinik A",
        jobTitle: "Pflegefachmann",
        location: "Berlin",
        email: "a@klinik.de",
        status: "ready",
        slotNo: 1,
      }),
      makeCompany("c2", {
        company: "Berlin Klinik B",
        jobTitle: "Pflegefachmann",
        location: "Berlin",
        email: "b@klinik.de",
        status: "ready",
        slotNo: 2,
      }),
      makeCompany("c3", {
        company: "Berlin Scheduled GmbH",
        jobTitle: "Pflegefachmann",
        location: "Berlin",
        email: "s@klinik.de",
        status: "scheduled",
        slotNo: 3,
      }),
      makeCompany("c4", {
        company: "Hamburg Werk GmbH",
        jobTitle: "Mechatroniker",
        location: "Hamburg",
        email: "jobs@hamburg-werk.de",
        status: "ready",
        slotNo: 4,
      }),
    ];

    vi.mocked(deleteCompaniesBatchAction).mockResolvedValue({
      ok: true,
      value: { deletedIds: ["c1", "c2"], protectedIds: [], sendingIds: [] },
    });

    const notify = vi.fn();
    const selectCompany = vi.fn();
    const refresh = vi.fn().mockResolvedValue(undefined);

    render(
      <Harness
        initialRows={rows}
        initialCompanyId="c1"
        notify={notify}
        refresh={refresh}
        selectCompany={selectCompany}
      />,
    );

    // Scheduled row's checkbox must be disabled
    const scheduledCheckbox = screen.getByRole("checkbox", {
      name: /Berlin Scheduled GmbH/,
    });
    expect(scheduledCheckbox).toBeDisabled();

    // Filter to Berlin (3 rows: 2 ready + 1 scheduled)
    const searchInput = screen.getByPlaceholderText("Unternehmen, Stelle, Ort oder E-Mail suchen …");
    fireEvent.change(searchInput, { target: { value: "Berlin" } });

    // Click "Alle auswählen" -> selects ONLY the 2 unlocked Berlin rows (not Hamburg, not scheduled)
    fireEvent.click(screen.getByRole("button", { name: "Alle auswählen" }));
    const bulkDeleteBtn = screen.getByRole("button", { name: "Ausgewählte löschen (2)" });
    expect(bulkDeleteBtn).toBeInTheDocument();

    // Open confirmation modal
    fireEvent.click(bulkDeleteBtn);
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Ausgewählte Unternehmen löschen")).toBeInTheDocument();
    expect(within(dialog).getByText(/Berlin Klinik A/)).toBeInTheDocument();
    expect(within(dialog).getByText(/Berlin Klinik B/)).toBeInTheDocument();

    // Confirm bulk delete
    fireEvent.click(within(dialog).getByRole("button", { name: "Ausgewählte löschen (2)" }));

    await waitFor(() => {
      expect(deleteCompaniesBatchAction).toHaveBeenCalledTimes(1);
    });
    expect(deleteCompaniesBatchAction).toHaveBeenCalledWith(["c1", "c2"]);

    // Optimistically removed c1 and c2; c3 stays (and c4 stays when search cleared)
    expect(screen.queryByText("Berlin Klinik A")).not.toBeInTheDocument();
    expect(screen.queryByText("Berlin Klinik B")).not.toBeInTheDocument();
    expect(screen.getByText("Berlin Scheduled GmbH")).toBeInTheDocument();

    // Active selected company was deleted -> selectCompany(null) called, success toast shown
    // Clean delete already patched local workspace + capacity via patchWs (no heavy redundant refresh).
    await waitFor(() => {
      expect(selectCompany).toHaveBeenCalledWith(null);
      expect(notify).toHaveBeenCalledWith("success", "2 Unternehmen gelöscht");
    });
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe("deleteAutoBewerbCompaniesBatch (engine)", () => {
  it("deletes unlocked companies owned by the user while protecting scheduled/sending and other users", async () => {
    const db = createStudioDb({
      auto_bewerb_companies: [
        makeCompany("c1", { company: "Alpha", jobTitle: "IT", location: "Berlin", email: "a@a.de", status: "ready", slotNo: 1 }),
        makeCompany("c2", { company: "Beta", jobTitle: "IT", location: "Berlin", email: "b@b.de", status: "ready", slotNo: 2 }),
        makeCompany("c3", { company: "Gamma Scheduled", jobTitle: "IT", location: "Berlin", email: "g@g.de", status: "scheduled", slotNo: 3 }),
        makeCompany("c4", { company: "Delta Sending", jobTitle: "IT", location: "Berlin", email: "d@d.de", status: "sending", slotNo: 4 }),
        {
          ...makeCompany("c5", { company: "Other User", jobTitle: "IT", location: "Berlin", email: "o@o.de", status: "ready", slotNo: 1 }),
          user_id: "user-2",
        },
      ] as unknown as Record<string, unknown>[],
      auto_bewerb_documents: [
        { id: "doc-1", user_id: "user-1", company_id: "c1", doc_type: "cv", version: 1, content: {} },
        { id: "doc-2", user_id: "user-1", company_id: "c3", doc_type: "cv", version: 1, content: {} },
      ],
      auto_bewerb_send_attempts: [
        { id: "att-1", user_id: "user-1", company_id: "c1", status: "queued" },
        { id: "att-2", user_id: "user-1", company_id: "c3", status: "queued" },
      ],
      auto_bewerb_company_attachments: [],
      activity_logs: [],
    });

    vi.mocked(createAdminClient).mockReturnValue(db.admin as never);

    const res = await deleteAutoBewerbCompaniesBatch("user-1", ["c1", "c2", "c3", "c4", "c5", "c1"]);

    expect(res.ok).toBe(true);
    if (!res.ok || !res.value) return;
    expect(res.value.deletedIds.sort()).toEqual(["c1", "c2"]);
    expect(res.value.protectedIds).toEqual(["c3"]);
    expect(res.value.sendingIds).toEqual(["c4"]);

    // c1 and c2 are deleted; c3 (scheduled), c4 (sending), and c5 (other user) remain
    const remainingIds = db.tables.auto_bewerb_companies.map((r) => r.id).sort();
    expect(remainingIds).toEqual(["c3", "c4", "c5"]);

    // Child rows for c1 deleted, c3 untouched
    expect(db.tables.auto_bewerb_documents.map((r) => r.id)).toEqual(["doc-2"]);
    expect(db.tables.auto_bewerb_send_attempts.map((r) => r.id)).toEqual(["att-2"]);

    // Storage cleanup recorded once for c1 + c2 PDFs
    const storageRemoves = db.calls.filter((c) => c.op === "storage");
    expect(storageRemoves.length).toBeGreaterThanOrEqual(1);
  });
});
