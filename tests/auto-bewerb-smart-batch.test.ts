import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AIProviderError } from "@/lib/ai-provider";
import {
  buildAutoBewerbCvBatchPrompt,
  buildAutoBewerbLetterBatchPrompt,
} from "@/lib/auto-bewerb/prompts";
import { selectBestCoverLetterTemplate } from "@/lib/auto-bewerb/letter-template-match";
import type { AdExtract } from "@/lib/auto-bewerb/schema";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/ai-service", () => ({ provider: vi.fn() }));
vi.mock("@/lib/billing/entitlement-service", () => ({
  reserveFeatureOp: vi.fn(),
  completeFeatureOp: vi.fn(),
  releaseFeatureOp: vi.fn(),
}));
vi.mock("@/lib/rate-limit", async () => {
  const { NextResponse } = await import("next/server");
  return {
    checkRateLimit: vi.fn(),
    rateLimitHeaders: vi.fn(() => ({})),
    tooManyRequests: vi.fn(() => NextResponse.json({ error: "RATE_LIMITED" }, { status: 429 })),
  };
});
vi.mock("@/lib/auto-bewerb/engine", () => ({
  getAutoBewerbCompany: vi.fn(),
  getAutoBewerbProfile: vi.fn(),
  getAutoBewerbProfilePhotoRef: vi.fn(),
}));

const { createClient } = await import("@/lib/supabase/server");
const { createAdminClient } = await import("@/lib/supabase/admin");
const { provider } = await import("@/lib/ai-service");
const {
  reserveFeatureOp,
  completeFeatureOp,
  releaseFeatureOp,
} = await import("@/lib/billing/entitlement-service");
const { checkRateLimit } = await import("@/lib/rate-limit");
const {
  getAutoBewerbCompany,
  getAutoBewerbProfile,
  getAutoBewerbProfilePhotoRef,
} = await import("@/lib/auto-bewerb/engine");

const { POST: postCv } = await import("@/app/api/auto-bewerb/generate-cv/route");
const { POST: postLetter } = await import("@/app/api/auto-bewerb/generate-letter/route");

const USER = "11111111-1111-4111-8111-111111111111";

const PROFILE = {
  extracted: {
    candidate: {
      full_name: "Mustapha Drif",
      gender: "male" as const,
      location: "Hamburg",
      country: "Deutschland",
      current_location: "Hamburg",
      target_location: [],
      contact: { email: "mustapha@example.de", phone: "+49 123", linkedin: null },
    },
    education: [
      {
        school: "Gymnasium Nord",
        university: null,
        degree: "Abitur",
        field_of_study: null,
        graduation_year: 2024,
        education_level: null,
        source: "user_provided",
      },
    ],
    experience: [
      {
        job_title: "Praktikant Kältetechnik",
        company: "Kältebau Nord GmbH",
        responsibilities: ["Montage von Kälteanlagen"],
        start_date: "03/2025",
        end_date: "08/2025",
        type: "internship",
        source: "user_provided",
      },
    ],
    skills: {
      technical: ["Löten", "Schaltpläne lesen"],
      software_tools: ["MS Excel", "MS Word"],
      soft: ["Teamfähigkeit", "Zuverlässigkeit"],
    },
    languages: [{ language: "Deutsch", level: "B2" }],
    certifications: [],
    hobbies: ["Fußball", "Schach"],
  },
};

function makeExtract(company: string, jobTitle: string, skill: string, duty: string): AdExtract {
  return {
    jobTitle,
    occupation: jobTitle,
    company,
    companyAddress: "Musterstraße 1, 20095 Hamburg",
    location: "Hamburg",
    startDate: "01.08.2026",
    applicationDeadline: "",
    requiredQualifications: ["Teamfähigkeit", skill],
    preferredQualifications: [],
    technicalSkills: [skill],
    softSkills: ["Zuverlässigkeit"],
    languageRequirements: ["Deutsch B2"],
    educationRequirement: "Mittlere Reife",
    responsibilities: [duty],
    requestedDocuments: ["Lebenslauf", "Anschreiben"],
    applicationMethod: "per E-Mail",
    contactPerson: "",
    applicationEmail: `jobs@${company.toLowerCase().replace(/[^a-z]/g, "")}.de`,
    companyNotes: [],
    missingOrAmbiguous: [],
  } as unknown as AdExtract;
}

const COMPANIES = [
  {
    id: "co-1",
    company: "Nordkälte Technik GmbH",
    ad_raw: "Wir bei Nordkälte Technik GmbH bilden Mechatroniker für Kältetechnik aus und bieten Wartung moderner Wärmepumpen.",
    ad_extracted: makeExtract("Nordkälte Technik GmbH", "Mechatroniker für Kältetechnik", "Löten", "Wartung moderner Wärmepumpen"),
    ad_analysis: { matched: [{ requirement: "Löten" }], transferable: [], missing: [] },
  },
  {
    id: "co-2",
    company: "Alster Elektro AG",
    ad_raw: "Alster Elektro AG sucht Auszubildende für Elektroniker Energie- und Gebäudetechnik mit Schwerpunkt Schaltanlagen.",
    ad_extracted: makeExtract("Alster Elektro AG", "Elektroniker Energie- und Gebäudetechnik", "Schaltpläne lesen", "Aufbau moderner Schaltanlagen"),
    ad_analysis: { matched: [{ requirement: "Schaltpläne lesen" }], transferable: [], missing: [] },
  },
  {
    id: "co-3",
    company: "Hanseatische Logistik GmbH",
    ad_raw: "Hanseatische Logistik GmbH bietet praxisnahe Ausbildung im Lager- und Versandbereich mit modernen ERP-Systemen.",
    ad_extracted: makeExtract("Hanseatische Logistik GmbH", "Fachkraft für Lagerlogistik", "MS Excel", "Bestandsführung mit ERP-Systemen"),
    ad_analysis: { matched: [{ requirement: "MS Excel" }], transferable: [], missing: [] },
  },
  {
    id: "co-4",
    company: "Elbe Metallbau KG",
    ad_raw: "Elbe Metallbau KG fertigt präzise Stahlkonstruktionen für Industrieprojekte in Norddeutschland.",
    ad_extracted: makeExtract("Elbe Metallbau KG", "Metallbauer Konstruktionstechnik", "Löten", "Fertigung von Stahlkonstruktionen"),
    ad_analysis: { matched: [{ requirement: "Löten" }], transferable: [], missing: [] },
  },
  {
    id: "co-5",
    company: "Stern IT Systeme GmbH",
    ad_raw: "Stern IT Systeme GmbH betreut Netzwerke und Cloud-Arbeitsplätze für mittelständische Betriebe.",
    ad_extracted: makeExtract("Stern IT Systeme GmbH", "Fachinformatiker Systemintegration", "MS Excel", "Betreuung von Firmennetzwerken"),
    ad_analysis: { matched: [{ requirement: "MS Excel" }], transferable: [], missing: [] },
  },
];

describe("auto-bewerb smart batch engine (Steps 4 & 5)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(createClient).mockResolvedValue({
      auth: { getUser: async () => ({ data: { user: { id: USER } } }) },
    } as never);
    vi.mocked(createAdminClient).mockReturnValue({
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: { full_name: "Mustapha Drif" } }),
          }),
        }),
      }),
    } as never);
    vi.mocked(checkRateLimit).mockResolvedValue({
      allowed: true,
      limit: 100,
      remaining: 99,
      retryAfterSeconds: 0,
    } as never);
    vi.mocked(reserveFeatureOp).mockResolvedValue({ outcome: "reserved" } as never);
    vi.mocked(completeFeatureOp).mockResolvedValue(undefined as never);
    vi.mocked(releaseFeatureOp).mockResolvedValue(undefined as never);
    vi.mocked(getAutoBewerbProfile).mockResolvedValue(PROFILE as never);
    vi.mocked(getAutoBewerbProfilePhotoRef).mockResolvedValue(null);
    vi.mocked(getAutoBewerbCompany).mockImplementation(async (_uid, id) => {
      const found = COMPANIES.find((c) => c.id === id);
      return found ? ({ company: found } as never) : null;
    });
  });

  it("buildAutoBewerbCvBatchPrompt sends profile once and restricts tailoring to PROFIL + KENNTNISSE/EDV-KENNTNISSE", () => {
    const prompt = buildAutoBewerbCvBatchPrompt({
      profileText: "KANDIDATENPROFIL: Mustapha Drif",
      gender: "male",
      companies: COMPANIES.slice(0, 3).map((c) => ({
        companyId: c.id,
        extract: c.ad_extracted,
        analysis: c.ad_analysis,
        adRaw: c.ad_raw,
      })),
    });
    expect(prompt).toContain("`summary` (PROFIL)");
    expect(prompt).toContain("`skills` (KENNTNISSE + EDV-KENNTNISSE)");
    expect(prompt).toContain("Nordkälte Technik GmbH");
    expect(prompt).toContain("Alster Elektro AG");
    expect(prompt).toContain("Hanseatische Logistik GmbH");
    expect(prompt.split("KANDIDATENPROFIL: Mustapha Drif").length - 1).toBe(1);
  });

  it("buildAutoBewerbLetterBatchPrompt enforces company-specific motivation from each ad", () => {
    const prompt = buildAutoBewerbLetterBatchPrompt({
      profileText: "KANDIDATENPROFIL: Mustapha Drif",
      candidateName: "Mustapha Drif",
      companies: COMPANIES.slice(0, 2).map((c) => ({
        companyId: c.id,
        extract: c.ad_extracted,
        analysis: c.ad_analysis,
        adRaw: c.ad_raw,
        template: selectBestCoverLetterTemplate({
          jobTitle: c.ad_extracted.jobTitle,
          occupation: c.ad_extracted.occupation,
          adRaw: c.ad_raw,
          contactPerson: "",
          hasInternshipExperience: true,
        }).template,
      })),
    });
    expect(prompt).toContain("UNTERNEHMENSBEZUG (Pflicht)");
    expect(prompt).toContain("Wartung moderner Wärmepumpen");
    expect(prompt).toContain("Aufbau moderner Schaltanlagen");
  });

  it("POST /api/auto-bewerb/generate-cv handles 5 companies in ONE AI call and keeps non-tailored fields 1:1 untouched", async () => {
    const generateText = vi.fn().mockResolvedValue(
      JSON.stringify({
        items: COMPANIES.slice(0, 4).map((c) => ({
          companyId: c.id,
          summary: `Motivierter Bewerber für die Ausbildung als ${c.ad_extracted.jobTitle} bei ${c.company} mit praktischer Erfahrung und hoher Zuverlässigkeit.`,
          skills: [c.ad_extracted.technicalSkills[0], "Teamfähigkeit", "MS Excel"],
        })),
        // Intentionally omit co-5 to verify per-company deterministic fallback!
      }),
    );
    vi.mocked(provider).mockReturnValue({ generateText } as never);

    const res = await postCv(
      new Request("http://localhost/api/auto-bewerb/generate-cv", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ companyIds: COMPANIES.map((c) => c.id) }),
      }),
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      items: Array<{
        companyId: string;
        source: string;
        cv: {
          personal: { fullName: string };
          summary: string;
          experience: unknown[];
          education: unknown[];
          languages: unknown[];
        };
      }>;
    };

    expect(generateText).toHaveBeenCalledTimes(1);
    expect(completeFeatureOp).toHaveBeenCalledTimes(1);
    expect(data.items).toHaveLength(5);

    const co1 = data.items.find((i) => i.companyId === "co-1")!;
    const co2 = data.items.find((i) => i.companyId === "co-2")!;
    const co5 = data.items.find((i) => i.companyId === "co-5")!;

    expect(co1.source).toBe("ai");
    expect(co1.cv.summary).toContain("Nordkälte Technik GmbH");
    expect(co2.cv.summary).toContain("Alster Elektro AG");
    // Omitted company fell back cleanly to deterministic tailored CV
    expect(co5.source).toBe("template");
    expect(co5.cv.summary).toContain("Stern IT Systeme GmbH");

    // Non-tailored sections stayed 1:1 from Step 1 profile
    for (const item of data.items) {
      expect(item.cv.personal.fullName).toBe("Mustapha Drif");
      expect(item.cv.experience).toHaveLength(1);
      expect(item.cv.education).toHaveLength(1);
      expect(item.cv.languages).toHaveLength(1);
    }
  });

  it("POST /api/auto-bewerb/generate-letter batches 3 companies in ONE AI call and catches cross-company leaks", async () => {
    const generateText = vi.fn().mockResolvedValue(
      JSON.stringify({
        items: [
          {
            companyId: "co-1",
            text: "Sehr geehrte Damen und Herren,\n\nmit großem Interesse bewerbe ich mich um die Ausbildung zum Mechatroniker für Kältetechnik bei Nordkälte Technik GmbH. Besonders die Wartung moderner Wärmepumpen spricht mich an, da ich im Praktikum Kältetechnik bereits fundierte Grundlagen im Löten und in der Montage erwerben konnte.\n\nÜber eine Einladung zum Gespräch freue ich mich sehr.\n\nMit freundlichen Grüßen\n\nMustapha Drif",
          },
          {
            // Simulated cross-company leak: mentions Nordkälte Technik GmbH inside co-2's letter!
            companyId: "co-2",
            text: "Sehr geehrte Damen und Herren,\n\nich bewerbe mich bei Alster Elektro AG und finde Nordkälte Technik GmbH ebenfalls sehr spannend.\n\nMit freundlichen Grüßen\n\nMustapha Drif",
          },
          {
            companyId: "co-3",
            text: "Sehr geehrte Damen und Herren,\n\nmit großer Motivation bewerbe ich mich um die Ausbildung zur Fachkraft für Lagerlogistik bei Hanseatische Logistik GmbH. Besonders die praxisnahe Bestandsführung mit modernen ERP-Systemen überzeugt mich, und meine sicheren MS-Excel-Kenntnisse sowie Zuverlässigkeit möchte ich gerne einbringen.\n\nMit freundlichen Grüßen\n\nMustapha Drif",
          },
        ],
      }),
    );
    vi.mocked(provider).mockReturnValue({ generateText } as never);

    const res = await postLetter(
      new Request("http://localhost/api/auto-bewerb/generate-letter", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ companyIds: ["co-1", "co-2", "co-3"] }),
      }),
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      items: Array<{ companyId: string; source: string; letter: { text: string } }>;
    };

    expect(generateText).toHaveBeenCalledTimes(1);
    expect(data.items).toHaveLength(3);
    const l1 = data.items.find((i) => i.companyId === "co-1")!;
    const l2 = data.items.find((i) => i.companyId === "co-2")!;
    const l3 = data.items.find((i) => i.companyId === "co-3")!;

    expect(l1.source).toBe("ai");
    expect(l1.letter.text).toContain("Nordkälte Technik GmbH");
    expect(l3.source).toBe("ai");
    expect(l3.letter.text).toContain("Hanseatische Logistik GmbH");
    // Cross-company leak rejected and replaced with clean template fallback for Alster Elektro AG!
    expect(l2.source).toBe("template");
    expect(l2.letter.text).toContain("Alster Elektro AG");
    expect(l2.letter.text).not.toContain("Nordkälte Technik GmbH");
  });

  it("batch routes fall back cleanly on transient retryable AI outage", async () => {
    const generateText = vi
      .fn()
      .mockRejectedValue(
        new AIProviderError("provider_unavailable", "The AI provider is temporarily unavailable.", {
          retryable: true,
        }),
      );
    vi.mocked(provider).mockReturnValue({ generateText } as never);

    const res = await postCv(
      new Request("http://localhost/api/auto-bewerb/generate-cv", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ companyIds: ["co-1", "co-2"] }),
      }),
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as { source: string; items: Array<{ companyId: string; source: string }> };
    expect(data.source).toBe("template");
    expect(data.items).toHaveLength(2);
    expect(releaseFeatureOp).toHaveBeenCalledTimes(1);
  });

  it("getAutoBewerbSendStats counts today in SQL without a 500-row cap", () => {
    const engineSrc = readFileSync("src/lib/auto-bewerb/engine.ts", "utf8");
    const fnStart = engineSrc.indexOf("export async function getAutoBewerbSendStats");
    const fnSlice = engineSrc.slice(fnStart, fnStart + 1800).replace(/\/\/.*$/gm, "");
    expect(fnSlice).not.toContain(".limit(500)");
    expect(fnSlice).toContain('.gte("sent_at", todayIso)');
    expect(fnSlice).toContain('.gte("created_at", todayIso)');
    expect(fnSlice).toContain('{ count: "exact", head: true }');
  });

  it("all new i18n keys exist in all 4 locales", () => {
    const dict = readFileSync("src/lib/i18n/dictionaries.ts", "utf8");
    for (const key of [
      "bulkStopButton",
      "bulkStoppedNote",
      "previewCompanyLabel",
      "unsavedEmailReminder",
      "saveAndContinueStep7",
    ]) {
      expect(dict.split(`${key}:`).length - 1, key).toBe(4);
    }
  });
});
