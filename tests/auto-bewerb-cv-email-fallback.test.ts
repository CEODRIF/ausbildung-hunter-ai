import { beforeEach, describe, expect, it, vi } from "vitest";
import { AIProviderError } from "@/lib/ai-provider";
import { buildDeterministicEmailDraft } from "@/lib/auto-bewerb/email-fallback";
import { AUTO_BEWERB_EMAIL_SYSTEM_PROMPT } from "@/lib/auto-bewerb/prompts";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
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

const { POST: postCv, maxDuration: cvMaxDuration } = await import(
  "@/app/api/auto-bewerb/generate-cv/route"
);
const { POST: postEmail, maxDuration: emailMaxDuration } = await import(
  "@/app/api/auto-bewerb/generate-email/route"
);

const USER = "11111111-1111-4111-8111-111111111111";

const PROFILE = {
  extracted: {
    candidate: {
      full_name: "Mustapha Drif",
      gender: "male",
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
      software_tools: ["MS Excel"],
      marketing: [],
      it: [],
      soft: ["Zuverlässigkeit"],
    },
    languages: [
      { language: "Deutsch", level: "B2", level_is_inferred: false, source: "user_provided" },
    ],
    training: [],
    projects: [],
    interests: ["Elektronik"],
    preferences: { target: "ausbildung", preferred_job_titles: [], preferred_industries: [], preferred_locations: [] },
    target_roles: [{ role: "Mechatroniker für Kältetechnik" }],
  },
} as never;

const COMPANY_BUNDLE = {
  company: {
    id: "comp-1",
    ad_raw: "Ausbildung zum Mechatroniker für Kältetechnik bei Kar Kälte Technik e.Kfm.",
    ad_extracted: {
      jobTitle: "Ausbildung zum Mechatroniker für Kältetechnik (m/w/d)",
      occupation: "Mechatroniker für Kältetechnik",
      company: "Kar Kälte Technik e.Kfm",
      companyAddress: "",
      location: "München",
      startDate: "01.09.2027",
      applicationDeadline: "",
      requiredQualifications: ["Handwerkliches Geschick"],
      preferredQualifications: [],
      technicalSkills: ["Schaltpläne lesen", "Kältekreisläufe"],
      softSkills: ["Teamfähigkeit"],
      languageRequirements: ["Deutsch B1"],
      educationRequirement: "",
      responsibilities: [],
      requestedDocuments: [],
      applicationMethod: "",
      contactPerson: "",
      applicationEmail: "",
      companyNotes: [],
      missingOrAmbiguous: [],
    },
    ad_analysis: {
      matched: [{ requirement: "Schaltpläne lesen" }],
      transferable: [],
      missing: [{ requirement: "Kältekreisläufe" }],
    },
  },
} as never;

const VALID_CV_JSON = JSON.stringify({
  version: 1,
  templateId: "classic",
  personal: { fullName: "Mustapha Drif", photo: null },
  summary: "Zuverlässiger Bewerber für die Ausbildung als Mechatroniker für Kältetechnik bei Kar Kälte Technik e.Kfm mit Erfahrung aus dem Praktikum.",
  education: [],
  experience: [],
  skills: ["Schaltpläne lesen", "Löten"],
  languages: [],
  certificates: [],
  projects: [],
  interests: ["Elektronik"],
});

const VALID_EMAIL_JSON = JSON.stringify({
  subject: "Bewerbung um einen Ausbildungsplatz bei {{company_name}}",
  body: "{{greeting}}\n\nhiermit bewerbe ich mich um einen Ausbildungsplatz bei {{company_name}}.\n\nMeine Unterlagen finden Sie im Anhang.\n\nMit freundlichen Grüßen\n{{candidate_name}}",
});

const generateText = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  (createClient as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
    auth: { getUser: async () => ({ data: { user: { id: USER } } }) },
  } as never);
  (provider as unknown as ReturnType<typeof vi.fn>).mockReturnValue({ generateText });
  (checkRateLimit as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
    allowed: true,
    count: 1,
    limit: 30,
    retryAfterSeconds: 0,
  });
  (reserveFeatureOp as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ outcome: "reserved" });
  (completeFeatureOp as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ outcome: "completed" });
  (releaseFeatureOp as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ outcome: "released" });
  (getAutoBewerbCompany as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(COMPANY_BUNDLE);
  (getAutoBewerbProfile as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(PROFILE);
  (getAutoBewerbProfilePhotoRef as unknown as ReturnType<typeof vi.fn>).mockResolvedValue("abphoto:u1/p.jpg");
});

describe("Step 4 generate-cv — low tokens, automatic retry, and zero-AI-cost deterministic fallback", () => {
  it("exports maxDuration >= 60 and caps completion tokens via maxTokens", async () => {
    expect(cvMaxDuration).toBeGreaterThanOrEqual(60);
    generateText.mockResolvedValueOnce(VALID_CV_JSON);
    const res = await postCv(
      new Request("http://localhost/api/auto-bewerb/generate-cv", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ companyId: "comp-1", templateId: "classic" }),
      }),
    );
    expect(res.status).toBe(200);
    const opts = (generateText.mock.calls as unknown[][])[0]?.[2] as { maxTokens?: number };
    expect(opts?.maxTokens).toBeGreaterThanOrEqual(800);
    expect(opts?.maxTokens).toBeLessThanOrEqual(1500);
  });

  it("retries once on transient 5xx and succeeds", async () => {
    generateText
      .mockRejectedValueOnce(
        new AIProviderError("provider_unavailable", "The AI provider is temporarily unavailable.", {
          status: 503,
          retryable: true,
        }),
      )
      .mockResolvedValueOnce(VALID_CV_JSON);
    const res = await postCv(
      new Request("http://localhost/api/auto-bewerb/generate-cv", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ companyId: "comp-1", templateId: "classic" }),
      }),
    );
    expect(res.status).toBe(200);
    expect(generateText).toHaveBeenCalledTimes(2);
    expect(completeFeatureOp).toHaveBeenCalledTimes(1);
    expect(releaseFeatureOp).not.toHaveBeenCalled();
  });

  it("falls back to deterministic tailored CV (releasing AI quota) when AI provider stays unavailable", async () => {
    generateText.mockRejectedValue(
      new AIProviderError("provider_unavailable", "The AI provider is temporarily unavailable.", {
        status: 503,
        retryable: true,
      }),
    );
    const res = await postCv(
      new Request("http://localhost/api/auto-bewerb/generate-cv", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ companyId: "comp-1", templateId: "classic" }),
      }),
    );
    expect(res.status).toBe(200);
    expect(generateText).toHaveBeenCalledTimes(2);
    // Zero AI quota charged on fallback:
    expect(releaseFeatureOp).toHaveBeenCalledTimes(1);
    expect(completeFeatureOp).not.toHaveBeenCalled();
    const json = (await res.json()) as {
      cv: {
        templateId: string;
        summary: string;
        skills: string[];
        personal: { photo: string | null };
        tailoring?: { addedFromAd?: string[] };
      };
      source?: string;
      verification?: unknown;
    };
    expect(json.source).toBe("template");
    expect(json.cv.templateId).toBe("classic-serif");
    expect(json.cv.personal.photo).toBe("abphoto:u1/p.jpg");
    // Prioritized matched skill appears first, and ad requirement is covered:
    expect(json.cv.skills[0]).toBe("Schaltpläne lesen");
    expect(json.cv.skills).toContain("Kältekreisläufe");
    // Tailored gendered summary mentions the company & occupation:
    expect(json.cv.summary).toContain("Kar Kälte Technik e.Kfm");
    expect(json.cv.summary).toContain("Mechatroniker für Kältetechnik");
    expect(json.verification).toBeTruthy();
  });
});

describe("Step 6 generate-email — low tokens, automatic retry, and zero-AI-cost deterministic fallback", () => {
  it("exports maxDuration >= 60, uses compact systemPrompt, and caps maxTokens", async () => {
    expect(emailMaxDuration).toBeGreaterThanOrEqual(60);
    generateText.mockResolvedValueOnce(VALID_EMAIL_JSON);
    const res = await postEmail(
      new Request("http://localhost/api/auto-bewerb/generate-email", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ attachmentNames: ["Abiturzeugnis.pdf"] }),
      }),
    );
    expect(res.status).toBe(200);
    const opts = (generateText.mock.calls as unknown[][])[0]?.[2] as {
      maxTokens?: number;
      systemPrompt?: string;
    };
    expect(opts?.systemPrompt).toBe(AUTO_BEWERB_EMAIL_SYSTEM_PROMPT);
    expect(opts?.maxTokens).toBeLessThanOrEqual(450);
  });

  it("falls back to deterministic tokenized German email (releasing AI quota) when AI provider is down", async () => {
    generateText.mockRejectedValue(
      new AIProviderError("provider_unavailable", "The AI provider is temporarily unavailable.", {
        status: 503,
        retryable: true,
      }),
    );
    const res = await postEmail(
      new Request("http://localhost/api/auto-bewerb/generate-email", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ attachmentNames: ["Abiturzeugnis.pdf"] }),
      }),
    );
    expect(res.status).toBe(200);
    expect(generateText).toHaveBeenCalledTimes(2);
    expect(releaseFeatureOp).toHaveBeenCalledTimes(1);
    expect(completeFeatureOp).not.toHaveBeenCalled();
    const json = (await res.json()) as { subject: string; body: string; source?: string };
    expect(json.source).toBe("template");
    expect(json.subject).toContain("{{company_name}}");
    expect(json.body).toContain("{{greeting}}");
    expect(json.body).toContain("{{company_name}}");
    expect(json.body).toContain("{{candidate_name}}");
    expect(json.body).toContain("Abiturzeugnis");
  });

  it("buildDeterministicEmailDraft degrades cleanly when profile is null", () => {
    const draft = buildDeterministicEmailDraft({
      profile: null,
      sharedAttachmentNames: [],
    });
    expect(draft.subject).toContain("{{company_name}}");
    expect(draft.body).toContain("{{greeting}}");
    expect(draft.body).toContain("{{candidate_name}}");
    expect(draft.body).toContain("Lebenslauf und mein Anschreiben");
  });
});
