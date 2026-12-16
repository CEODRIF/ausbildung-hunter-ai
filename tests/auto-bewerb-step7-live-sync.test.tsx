// @vitest-environment jsdom
/**
 * AUTO BEWERB — Step 7 live 2-second sync, per-company delivery badges,
 * list search/filtering, and GET /api/auto-bewerb/send-status auth contract.
 */
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import React, { useState } from "react";
import { I18nProvider } from "@/lib/i18n";
import { Step7Review } from "@/components/auto-bewerb/step7-review";
import { AutoBewerbContext, type AutoBewerbContextValue } from "@/components/auto-bewerb/shared";
import type { AutoBewerbWorkspace } from "@/lib/auto-bewerb/schema";

vi.mock("@/app/auto-bewerb/actions", () => ({
  cancelSendAction: vi.fn(),
  createBatchAction: vi.fn(),
  scheduleCompaniesAction: vi.fn(),
  sendCompaniesAction: vi.fn(),
}));

const TS = "2026-12-16T08:00:00.000Z";

function makeCompany(id: string, name: string, email: string, status: "ready" | "sending" | "failed" = "ready") {
  return {
    company: {
      id,
      user_id: "u1",
      company: name,
      company_key: name.toLowerCase(),
      slot_no: 1,
      ad_raw: "x".repeat(40),
      ad_extracted: {
        jobTitle: "Mechatroniker",
        occupation: "Mechatroniker",
        company: name,
        companyAddress: "",
        location: "Berlin",
        startDate: "",
        applicationDeadline: "",
        requiredQualifications: [],
        preferredQualifications: [],
        technicalSkills: [],
        softSkills: [],
        languageRequirements: [],
        educationRequirement: "",
        responsibilities: [],
        requestedDocuments: [],
        applicationMethod: "",
        contactPerson: "",
        applicationEmail: email,
        companyNotes: [],
        missingOrAmbiguous: [],
      },
      ad_analysis: null,
      profile_snapshot: null,
      status,
      recipient_email: email,
      email_subject: null,
      email_body: null,
      email_attach_cv: true,
      email_attach_letter: true,
      email_account_id: null,
      idempotency_key: null,
      approved: true,
      approved_at: TS,
      scheduled_at: null,
      schedule_timezone: null,
      sent_at: null,
      provider_message_id: null,
      last_failure_code: status === "failed" ? "provider_rejected" : null,
      ad_confirmed_at: TS,
      cv_reviewed_at: null,
      letter_reviewed_at: null,
      created_at: TS,
      updated_at: TS,
    },
    cv: { id: `cv-${id}` },
    cvVersion: 1,
    cvPdfName: `Lebenslauf_${name}.pdf`,
    letter: { id: `letter-${id}`, text: "…", tone: "professional" },
    letterVersion: 1,
    letterPdfName: `Anschreiben_${name}.pdf`,
    latestAttempt: null,
    letterTemplate: null,
    suggestedTemplate: null,
  };
}

function makeInitialWs(): AutoBewerbWorkspace {
  return {
    ready: true,
    setupIssue: null,
    profile: null,
    photoSupported: false,
    photo: null,
    companies: [
      makeCompany("c1", "Alpha Tech GmbH", "jobs@alpha.de", "ready"),
      makeCompany("c2", "Beta Industrie AG", "hr@beta.de", "sending"),
      makeCompany("c3", "Gamma Bau GmbH", "info@gamma.de", "failed"),
    ] as unknown as AutoBewerbWorkspace["companies"],
    attachments: [],
    emailTemplate: "<p>Body</p>",
    emailSettings: {
      body: "<p>Body</p>",
      recipient: "",
      subject: "Bewerbung",
      accountId: "acct1",
      attachCv: true,
      attachLetter: true,
    },
    emailSettingsSupported: true,
    emailAccounts: [
      { id: "acct1", provider: "gmail", email: "user@example.de", is_active: true, requires_reconnect: false },
    ],
    candidateName: "Mustapha Drif",
    batchesSupported: true,
    batches: [],
    sendHistory: [],
    sendStats: { sentToday: 0, scheduled: 0, processing: 1, totalToday: 1, failed: 1 },
    capacity: { reserved: 3, capacity: 100, available: 97 },
  } as unknown as AutoBewerbWorkspace;
}

function Step7Harness({ initial }: { initial: AutoBewerbWorkspace }) {
  const [ws, setWs] = useState(initial);
  const ctx: AutoBewerbContextValue = {
    ws,
    refresh: vi.fn(async () => {}),
    step: 7,
    goToStep: vi.fn(),
    toast: null,
    notify: vi.fn(),
    dismissToast: vi.fn(),
    syncing: false,
    companyId: ws.companies[0]?.company.id ?? null,
    selectCompany: vi.fn(),
    drafts: { cv: {}, letter: {} },
    setDraft: vi.fn(),
    patchWs: (updater) => setWs((prev) => updater(prev)),
  };
  return (
    <I18nProvider>
      <AutoBewerbContext.Provider value={ctx}>
        <Step7Review />
      </AutoBewerbContext.Provider>
    </I18nProvider>
  );
}

describe("Step 7 — per-company badges, search/filter, and 2-second live updates", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("shows clear delivery status next to every company and supports instant search/filtering", () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false })));
    render(<Step7Harness initial={makeInitialWs()} />);

    // Clear per-company delivery badges:
    expect(screen.getByText("Noch nicht gesendet")).toBeInTheDocument();
    expect(screen.getByText("Wird gesendet")).toBeInTheDocument();
    expect(screen.getAllByText("Fehlgeschlagen").length).toBeGreaterThanOrEqual(1);

    // Search narrows the list cleanly:
    const searchInput = screen.getByPlaceholderText("Unternehmen oder E-Mail suchen…");
    fireEvent.change(searchInput, { target: { value: "Alpha" } });
    expect(screen.getByText("Alpha Tech GmbH")).toBeInTheDocument();
    expect(screen.queryByText("Beta Industrie AG")).toBeNull();
    expect(screen.queryByText("Gamma Bau GmbH")).toBeNull();

    // Clear search and filter by failed:
    fireEvent.change(searchInput, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: /^Fehlgeschlagen\s*1$/ }));
    expect(screen.getByText("Gamma Bau GmbH")).toBeInTheDocument();
    expect(screen.queryByText("Alpha Tech GmbH")).toBeNull();
  });

  it("polls /api/auto-bewerb/send-status every 2 seconds and updates both company status and stats live without page reload", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        companies: [
          { id: "c1", status: "ready", sent_at: null, scheduled_at: null, last_failure_code: null },
          { id: "c3", status: "failed", sent_at: null, scheduled_at: null, last_failure_code: "provider_rejected" },
        ],
        sendStats: { sentToday: 4, scheduled: 0, processing: 0, totalToday: 5, failed: 1 },
        sendHistory: [
          {
            companyId: "c2",
            company: "Beta Industrie AG",
            position: "Mechatroniker",
            recipient: "hr@beta.de",
            status: "sent",
            sentAt: TS,
            accountId: "acct1",
            accountEmail: "user@example.de",
            batchId: "b1",
          },
        ],
        capacity: { reserved: 2, capacity: 100, available: 98 },
        sendingWindow: { open: true, label: "07:30–10:30 Europe/Berlin", nextStartMs: null },
        checkedAt: TS,
      }),
    }));
    vi.stubGlobal("fetch", fetchMock);

    render(<Step7Harness initial={makeInitialWs()} />);
    expect(fetchMock).not.toHaveBeenCalled();

    // Advance 2 seconds → background poll fires automatically:
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_050);
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith("/api/auto-bewerb/send-status", {
      method: "GET",
      cache: "no-store",
    });

    // Beta Industrie AG transitioned live from "sending" to green "Gesendet" badge in the list:
    expect(screen.getByText("Beta Industrie AG")).toBeInTheDocument();
    expect(screen.getAllByText("Gesendet").length).toBeGreaterThanOrEqual(2); // filter pill + live row badge
    // Live statistics updated in place (sentToday = 4, capacity = 2 / 100):
    expect(screen.getByText("4")).toBeInTheDocument();
    expect(screen.getByText("2 / 100")).toBeInTheDocument();
  });
});
