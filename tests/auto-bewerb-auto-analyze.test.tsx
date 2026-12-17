// @vitest-environment jsdom
/**
 * AUTO BEWERB — auto-analysis of offers transferred from the job search
 * ("إضافة إلى التقديم" → /auto-bewerb?auto_analyze=<id>).
 *
 * The search-page bridge stores every SOURCE-documented field; the center
 * then completes the picture with the SAME AI analysis the Analyze button
 * runs (same route, same quota, same localized errors) so the whole offer
 * lands "in its place" without another manual step. Pinned here:
 *
 *  1. mergeAutoAnalysis: the source-documented values WIN (a verified
 *     application email is never replaced by a model guess); the model
 *     only contributes what the source does not document (address, soft
 *     skills, ambiguity flags, …);
 *  2. the hand-off effect: ?auto_analyze=<id> triggers exactly ONE
 *     analyze-ad call with the row's OWN ad text + companyId, persists the
 *     merged extract + analysis via updateCompanyAction, refreshes and
 *     notifies — the param is stripped so a refresh never re-charges quota;
 *  3. a provider failure keeps the company (source fields intact) and shows
 *     the localized note — the user can retry via Analyze as usual;
 *  4. without the hand-off param nothing is analyzed automatically.
 */
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { adExtractSchema, type AdExtract } from "@/lib/auto-bewerb/schema";

vi.mock("@/app/auto-bewerb/actions", () => ({
  addCompanyAction: vi.fn(),
  deleteCompaniesBatchAction: vi.fn(),
  deleteCompanyAction: vi.fn(),
  updateCompanyAction: vi.fn(),
}));

import type { AutoBewerbCompanyRow } from "@/lib/auto-bewerb/schema";
import type { AutoBewerbContextValue } from "@/components/auto-bewerb/shared";

const { updateCompanyAction } = await import("@/app/auto-bewerb/actions");
const { I18nProvider } = await import("@/lib/i18n");
const { AutoBewerbContext } = await import("@/components/auto-bewerb/shared");
const { Step2Companies, mergeAutoAnalysis } = await import(
  "@/components/auto-bewerb/step2-companies"
);

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const baseExtract = (overrides: Partial<AdExtract> = {}): AdExtract =>
  adExtractSchema.parse({
    jobTitle: "Gestalter/in für visuelles Marketing",
    occupation: "",
    company: "SS & C GmbH",
    companyAddress: "",
    location: "Markranstädt",
    startDate: "2027-08-01",
    applicationDeadline: "",
    requiredQualifications: [],
    preferredQualifications: [],
    technicalSkills: [],
    softSkills: [],
    languageRequirements: [],
    educationRequirement: "",
    responsibilities: [],
    requestedDocuments: [],
    applicationMethod: "per E-Mail",
    contactPerson: "Frau Risse-Müller",
    applicationEmail: "risse-mueller@ssundc.de",
    companyNotes: [],
    missingOrAmbiguous: [],
    ...overrides,
  });

const AI_EXTRACT = baseExtract({
  companyAddress: "Gewerbestr. 3, 04420 Markranstädt",
  technicalSkills: ["CAD"],
  softSkills: ["Engagiert", "Kreativ"],
  applicationEmail: "", // the model did not find an email — must NOT wipe the real one
  contactPerson: "",
  company: "",
  location: "",
  startDate: "",
  applicationMethod: "",
  missingOrAmbiguous: ["Keine Angabe zur Bewerbungsfrist"],
});

const THE_ANALYSIS = {
  matchScore: 62,
  matched: [],
  missing: [],
  transferable: [],
  weaknesses: [],
  recommendations: [],
  questions: [],
};

function companyRow(overrides: Partial<AutoBewerbCompanyRow> = {}): AutoBewerbCompanyRow {
  return {
    id: "comp-1",
    user_id: "u1",
    company: "SS & C GmbH",
    company_key: "ss-c-gmbh",
    slot_no: 1,
    ad_raw:
      "Gestalter/in für visuelles Marketing bei SS & C GmbH in Markranstädt. " +
      "Beginn ab 01.08.2027, Vollzeit. Bewerbung per E-Mail an risse-mueller@ssundc.de.",
    ad_extracted: baseExtract(),
    ad_analysis: null,
    profile_snapshot: null,
    status: "draft",
    recipient_email: null,
    email_subject: null,
    email_body: null,
    email_attach_cv: true,
    email_attach_letter: true,
    email_account_id: null,
    idempotency_key: null,
    approved: true,
    approved_at: null,
    scheduled_at: null,
    schedule_timezone: null,
    sent_at: null,
    provider_message_id: null,
    last_failure_code: null,
    ad_confirmed_at: "2026-01-15T00:00:00.000Z",
    cv_reviewed_at: null,
    letter_reviewed_at: null,
    created_at: "2026-01-15T00:00:00.000Z",
    updated_at: "2026-01-15T00:00:00.000Z",
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// mergeAutoAnalysis — the merge contract (unit)
// ---------------------------------------------------------------------------

describe("mergeAutoAnalysis — source-documented fields win", () => {
  it("never replaces a verified application email with the model's extraction", () => {
    const merged = mergeAutoAnalysis(baseExtract(), AI_EXTRACT);
    expect(merged.applicationEmail).toBe("risse-mueller@ssundc.de");
    expect(merged.contactPerson).toBe("Frau Risse-Müller");
    expect(merged.applicationMethod).toBe("per E-Mail");
  });

  it("keeps the source-documented company / job / dates and takes the model's enrichment", () => {
    const merged = mergeAutoAnalysis(baseExtract(), AI_EXTRACT);
    // Source truth (documented on the official offer record):
    expect(merged.company).toBe("SS & C GmbH");
    expect(merged.location).toBe("Markranstädt");
    expect(merged.startDate).toBe("2027-08-01");
    expect(merged.jobTitle).toBe("Gestalter/in für visuelles Marketing");
    // Model enrichment (not documented by the source):
    expect(merged.companyAddress).toBe("Gewerbestr. 3, 04420 Markranstädt");
    expect(merged.technicalSkills).toEqual(["CAD"]);
    expect(merged.softSkills).toEqual(["Engagiert", "Kreativ"]);
    expect(merged.missingOrAmbiguous).toEqual(["Keine Angabe zur Bewerbungsfrist"]);
    // The result is still a valid AdExtract (strictly validated):
    expect(adExtractSchema.safeParse(merged).success).toBe(true);
  });

  it("lets the model fill fields the source left empty", () => {
    const sparseSource = baseExtract({
      company: "",
      technicalSkills: [],
      applicationMethod: "per E-Mail",
    });
    const ai = AI_EXTRACT;
    const merged = mergeAutoAnalysis(sparseSource, ai);
    // applicationMethod stays (source-documented via the email gate):
    expect(merged.applicationMethod).toBe("per E-Mail");
    // empty source array → the model's value is used:
    expect(merged.technicalSkills).toEqual(["CAD"]);
  });

  it("a company without a stored extract keeps the pure model extraction", () => {
    const merged = mergeAutoAnalysis(null, AI_EXTRACT);
    expect(merged).toEqual(AI_EXTRACT);
  });
});

// ---------------------------------------------------------------------------
// The hand-off effect — ?auto_analyze=<id>
// ---------------------------------------------------------------------------

type FetchCall = { url: string; body: Record<string, unknown> };
let fetchCalls: FetchCall[] = [];
let nextResponses: Array<{ status: number; body: Record<string, unknown> }> = [];

function jsonResponse(status: number, body: Record<string, unknown>) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

function contextWith(row: AutoBewerbCompanyRow): AutoBewerbContextValue {
  return {
    ws: {
      ready: true,
      setupIssue: null,
      profile: null,
      photoSupported: false,
      photo: null,
      companies: [
        {
          company: row,
          cv: null,
          cvVersion: null,
          cvPdfName: null,
          letter: null,
          letterVersion: null,
          letterPdfName: null,
          latestAttempt: null,
          letterTemplate: null,
          suggestedTemplate: null,
        },
      ],
      attachments: [],
      emailTemplate: "",
      emailSettings: null,
      emailSettingsSupported: false,
      emailAccounts: [],
      candidateName: "",
      batchesSupported: false,
      batches: [],
      sendStats: { sentToday: 0, scheduled: 0, processing: 0, totalToday: 0, failed: 0 },
      capacity: null,
      sendHistory: [],
      sendingWindow: { open: false, label: "07:30–10:30 Europe/Berlin", nextStartMs: null },
    },
    refresh: vi.fn().mockResolvedValue(undefined),
    step: 2,
    goToStep: vi.fn(),
    toast: null,
    notify: vi.fn(),
    dismissToast: vi.fn(),
    syncing: false,
    companyId: null,
    selectCompany: vi.fn(),
    drafts: { cv: {}, letter: {} },
    setDraft: vi.fn(),
  };
}

function renderWith(row: AutoBewerbCompanyRow) {
  const ctx = contextWith(row);
  render(
    <I18nProvider>
      <AutoBewerbContext.Provider value={ctx}>
        <Step2Companies />
      </AutoBewerbContext.Provider>
    </I18nProvider>,
  );
  return ctx;
}

beforeEach(() => {
  vi.clearAllMocks();
  fetchCalls = [];
  nextResponses = [];
  vi.mocked(updateCompanyAction).mockResolvedValue({
    ok: true,
    value: companyRow(),
  } as never);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/api/auto-bewerb/analyze-ad")) {
        const body = JSON.parse((init?.body ?? "{}") as string) as Record<string, unknown>;
        fetchCalls.push({ url, body });
        const response =
          nextResponses.length > 1 ? nextResponses.shift()! : nextResponses[0];
        return jsonResponse(response.status, response.body);
      }
      return jsonResponse(404, {});
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.pushState(null, "", "/");
});

describe("the ?auto_analyze hand-off from the job search", () => {
  it("analyzes the transferred offer once and stores the merged result", async () => {
    const row = companyRow();
    window.history.pushState(null, "", "/auto-bewerb?auto_analyze=comp-1");
    nextResponses = [
      { status: 200, body: { extract: AI_EXTRACT, analysis: THE_ANALYSIS, reused: false } },
    ];
    const ctx = renderWith(row);

    await waitFor(() => expect(fetchCalls).toHaveLength(1));
    expect(fetchCalls[0].body).toEqual({ adText: row.ad_raw, companyId: "comp-1" });

    await waitFor(() => expect(updateCompanyAction).toHaveBeenCalled());
    const [savedId, patch] = vi.mocked(updateCompanyAction).mock.calls[0] as unknown as [
      string,
      { extract: AdExtract; analysis: unknown },
    ];
    expect(savedId).toBe("comp-1");
    expect(patch.extract.applicationEmail).toBe("risse-mueller@ssundc.de");
    expect(patch.extract.companyAddress).toBe("Gewerbestr. 3, 04420 Markranstädt");
    expect(patch.analysis).toBe(THE_ANALYSIS);

    await waitFor(() => expect(ctx.refresh).toHaveBeenCalled());
    expect(ctx.notify).toHaveBeenCalledWith("success", expect.any(String));
    // The param is stripped — a refresh must never re-analyze (re-charge).
    expect(window.location.search).toBe("");
  });

  it("a provider failure keeps the company and does NOT store anything", async () => {
    const row = companyRow();
    window.history.pushState(null, "", "/auto-bewerb?auto_analyze=comp-1");
    nextResponses = [
      {
        status: 503,
        body: { error: "The AI provider is temporarily unavailable.", code: "provider_unavailable", retryable: true },
      },
    ];
    renderWith(row);

    await waitFor(() => expect(fetchCalls).toHaveLength(1));
    // Graceful: the shared, localized error note is shown (the same surface
    // the manual Analyze button uses) and nothing is stored — the company
    // keeps its source-documented fields.
    await waitFor(() =>
      expect(screen.getByText(/KI-Dienst ist gerade nicht erreichbar/)).toBeInTheDocument(),
    );
    expect(updateCompanyAction).not.toHaveBeenCalled();
  });

  it("an already-analyzed company is not analyzed again", async () => {
    const row = companyRow({ ad_analysis: THE_ANALYSIS as never });
    window.history.pushState(null, "", "/auto-bewerb?auto_analyze=comp-1");
    nextResponses = [
      { status: 200, body: { extract: AI_EXTRACT, analysis: THE_ANALYSIS } },
    ];
    renderWith(row);
    await new Promise((r) => setTimeout(r, 0));
    expect(fetchCalls).toHaveLength(0);
    expect(updateCompanyAction).not.toHaveBeenCalled();
  });

  it("without the hand-off param nothing is analyzed automatically", async () => {
    window.history.pushState(null, "", "/auto-bewerb");
    const row = companyRow();
    renderWith(row);
    await new Promise((r) => setTimeout(r, 0));
    expect(fetchCalls).toHaveLength(0);
    expect(updateCompanyAction).not.toHaveBeenCalled();
  });

  it("an unknown company id is dropped silently (no fetch, no error)", async () => {
    const row = companyRow({ id: "comp-1" });
    window.history.pushState(null, "", "/auto-bewerb?auto_analyze=other-id");
    nextResponses = [
      { status: 200, body: { extract: AI_EXTRACT, analysis: THE_ANALYSIS } },
    ];
    renderWith(row);
    await new Promise((r) => setTimeout(r, 0));
    expect(fetchCalls).toHaveLength(0);
    expect(updateCompanyAction).not.toHaveBeenCalled();
  });
});
