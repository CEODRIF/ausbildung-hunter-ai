// @vitest-environment jsdom
/**
 * Tests for manual profile entry in the Bewerbung Scanner:
 *   1. UI renders the 6-section manual profile form (same fields as Step 1)
 *      without file upload inputs, pre-fills saved profile data, blocks
 *      incomplete submission, and POSTs { goal, profile } on valid scan.
 *   2. Deterministic enrichment builds evidence-based target roles, strengths,
 *      concerns, and keywords from verified manual data.
 *   3. POST /api/bewerbung-scanner/scan validates manual payloads strictly and
 *      forwards complete profiles to runManualScan.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";

const pushMock = vi.fn();

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/rate-limit", () => ({
  checkRateLimit: vi.fn(async () => ({ allowed: true })),
  tooManyRequests: vi.fn(),
}));
vi.mock("@/lib/bewerbung-scanner", () => ({
  createScan: vi.fn(),
  SCAN_PROFILE_INCOMPLETE: "SCAN_PROFILE_INCOMPLETE",
  SCAN_UNEXPECTED_FAILED: "SCAN_UNEXPECTED_FAILED",
}));
vi.mock("@/lib/bewerbung-scan", () => ({
  runScan: vi.fn(),
  runManualScan: vi.fn(async () => ({ scanId: "scan-manual-1" })),
  SCANNER_QUOTA_EXHAUSTED: "Scanner limit reached for your current plan.",
  SCANNER_FEATURE_DISABLED: "Scanner is not available on your current plan.",
  SCANNER_QUOTA_UNAVAILABLE: "Scanner quota could not be verified. Please try again later.",
}));

const { dictionaries } = await import("@/lib/i18n/dictionaries");
const makeT = () => (key: string, params?: Record<string, unknown>) => {
  let cur: unknown = dictionaries.en;
  for (const part of key.split(".")) {
    cur = (cur as Record<string, unknown> | undefined)?.[part];
  }
  let s = typeof cur === "string" ? cur : key;
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      s = s.split(`{${k}}`).join(String(v));
    }
  }
  return s;
};

vi.mock("@/lib/i18n", () => ({
  useI18n: () => ({ t: makeT(), lang: "en" }),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock }),
}));

const { createClient } = await import("@/lib/supabase/server");
const { runManualScan } = await import("@/lib/bewerbung-scan");
const { POST } = await import("@/app/api/bewerbung-scanner/scan/route");
const {
  buildDeterministicManualScanEnrichment,
  createEmptyManualProfile,
  normalizeManualProfile,
} = await import("@/lib/auto-bewerb/manual-profile");
const { BewerbungScannerUpload } = await import(
  "@/components/bewerbung-scanner-upload"
);
import type { Profile } from "@/lib/auth";
import type { CandidateProfile } from "@/lib/bewerbung-schema";

const BASE_USER_PROFILE: Profile = {
  id: "11111111-1111-4111-8111-111111111111",
  full_name: "Mustapha Drif",
  email: "mustapha@example.com",
  account_status: "active",
  selected_goal: "ausbildung",
  daily_email_limit: 50,
  created_at: "2026-09-01T00:00:00.000Z",
  updated_at: "2026-09-01T00:00:00.000Z",
};

function makeCompleteManualProfile(): CandidateProfile {
  const base = createEmptyManualProfile();
  return {
    ...base,
    goal: "ausbildung",
    candidate: {
      ...base.candidate,
      full_name: "Mustapha Drif",
      gender: "male",
      nationality: "Marokkanisch",
      date_of_birth: "12.04.2002",
      driving_license: "Klasse B",
      location: "Casablanca, Marokko",
      current_location: "Casablanca, Marokko",
      contact: {
        email: "mustapha@example.com",
        phone: "+212600000000",
        linkedin: null,
      },
    },
    summary:
      "Engagierter Bewerber mit Erfahrung im Kundenservice und starker Motivation für eine Ausbildung in Deutschland.",
    target_roles: [
      {
        role: "Kaufmann für Büromanagement",
        reason: "user_provided",
        source: "user_provided",
      },
    ],
    experience: [
      {
        job_title: "Kundenberater",
        company: "Atlas Services",
        location: "Casablanca",
        responsibilities: ["Beratung von Kunden", "Auftragsbearbeitung"],
        start_date: "01/2024",
        end_date: "06/2025",
        type: "employment",
        source: "user_provided",
      },
    ],
    education: [
      {
        school: "Lycée Ibn Sina",
        university: "Lycée Ibn Sina",
        degree: "Baccalauréat",
        field_of_study: "Wirtschaft",
        location: "Casablanca",
        start_date: "2019",
        graduation_year: 2022,
        description: null,
        education_level: null,
        source: "user_provided",
      },
    ],
    skills: {
      technical: ["Kundenbetreuung", "Organisation"],
      software_tools: ["MS Office"],
      marketing: [],
      it: ["Excel"],
      soft: ["Teamfähigkeit"],
    },
    languages: [
      {
        language: "Deutsch",
        level: "B1",
        level_is_inferred: false,
        source: "user_provided",
      },
    ],
  };
}

describe("BewerbungScannerUpload — manual profile form", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ scanId: "scan-123" }),
    }));
    vi.stubGlobal("fetch", fetchMock);
    // jsdom doesn't implement scrollIntoView
    Element.prototype.scrollIntoView = vi.fn();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("renders manual profile sections with NO file upload input and blocks incomplete submission", async () => {
    const { container } = render(
      <BewerbungScannerUpload profile={BASE_USER_PROFILE} />,
    );
    expect(container.querySelector('input[type="file"]')).toBeNull();
    expect(screen.getAllByText(/0 \/ 6/).length).toBeGreaterThan(0);

    const scanButtons = screen.getAllByRole("button", { name: /Scan application/i });
    fireEvent.click(scanButtons[0]);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(
      await screen.findByText(/Please complete all required fields/i),
    ).toBeInTheDocument();
  });

  it("pre-fills saved manual profile, posts { goal, profile } to /api/bewerbung-scanner/scan, and navigates to result page", async () => {
    const complete = makeCompleteManualProfile();
    render(
      <BewerbungScannerUpload
        profile={BASE_USER_PROFILE}
        initialProfile={complete}
      />,
    );

    expect(
      screen.getByText(/previously saved profile details were loaded/i),
    ).toBeInTheDocument();
    expect(screen.getAllByText(/6 \/ 6/).length).toBeGreaterThan(0);

    const scanButtons = screen.getAllByRole("button", { name: /Scan application/i });
    fireEvent.click(scanButtons[0]);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/bewerbung-scanner/scan");
    expect(init?.method).toBe("POST");
    const payload = JSON.parse(String(init?.body)) as {
      goal: string;
      profile: CandidateProfile;
    };
    expect(payload.goal).toBe("ausbildung");
    expect(payload.profile.candidate.full_name).toBe("Mustapha Drif");
    expect(pushMock).toHaveBeenCalledWith("/bewerbung-scanner/scan-123");
  });
});

describe("deterministic manual scan enrichment", () => {
  it("produces evidence-based target roles, strengths, and keywords", () => {
    const profile = normalizeManualProfile(makeCompleteManualProfile());
    const result = buildDeterministicManualScanEnrichment(profile, "ausbildung");
    expect(result.target_roles[0]?.role).toBe("Kaufmann für Büromanagement");
    expect(result.strengths.length).toBeGreaterThanOrEqual(3);
    expect(result.keywords).toContain("MS Office");
    expect(result.keywords).toContain("Deutsch B1");
  });
});

describe("POST /api/bewerbung-scanner/scan — manual payload mode", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(createClient).mockResolvedValue({
      auth: {
        getUser: async () => ({
          data: { user: { id: BASE_USER_PROFILE.id } },
        }),
      },
    } as never);
  });

  it("rejects incomplete manual profile with 400 before calling runManualScan", async () => {
    const res = await POST(
      new Request("http://localhost/api/bewerbung-scanner/scan", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          goal: "ausbildung",
          profile: createEmptyManualProfile(),
        }),
      }),
    );
    expect(res.status).toBe(400);
    expect(runManualScan).not.toHaveBeenCalled();
  });

  it("runs manual scan and returns scanId for a valid complete manual profile", async () => {
    const res = await POST(
      new Request("http://localhost/api/bewerbung-scanner/scan", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          goal: "arbeit",
          profile: makeCompleteManualProfile(),
        }),
      }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ scanId: "scan-manual-1" });
    expect(runManualScan).toHaveBeenCalledTimes(1);
  });
});
