import { beforeEach, describe, expect, it, vi } from "vitest";
import { AIProviderError } from "@/lib/ai-provider";
import {
  applyAntiFingerprintVariation,
  applySubjectAntiFingerprintVariation,
  detectEmailApplicationMode,
  selectAutoVariedTemplateForCompany,
} from "@/lib/auto-bewerb/deliverability";
import {
  AUTO_BEWERB_EMAIL_TEMPLATES,
  getAntiSpamEmailPoolForMode,
  getEmailTemplatesForMode,
  isBuiltInAutoEmailTemplate,
} from "@/lib/auto-bewerb/email-templates";
import { resolveIdleEmailAiKeys } from "@/lib/auto-bewerb/idle-ai-keys";
import {
  applyApplicantGenderToRole,
  cleanRoleTitle,
} from "@/lib/auto-bewerb/letter-fallback";
import {
  AUTO_BEWERB_EMAIL_DEFAULT_BODY,
  AUTO_BEWERB_EMAIL_DEFAULT_SUBJECT,
} from "@/lib/auto-bewerb/schema";
import { dictionaries } from "@/lib/i18n/dictionaries";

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
  getAutoBewerbProfile: vi.fn(),
}));

const { createClient } = await import("@/lib/supabase/server");
const { provider } = await import("@/lib/ai-service");
const { reserveFeatureOp, completeFeatureOp, releaseFeatureOp } = await import(
  "@/lib/billing/entitlement-service"
);
const { checkRateLimit } = await import("@/lib/rate-limit");
const { getAutoBewerbProfile } = await import("@/lib/auto-bewerb/engine");
const { POST: postEmail } = await import("@/app/api/auto-bewerb/generate-email/route");

const USER_ID = "11111111-1111-4111-8111-111111111111";

describe("Step 6 Automatic Anti-Spam Multi-Variant Engine (Ausbildung & Arbeit)", () => {
  it("generates distinct German HR subject lines per company for BOTH Ausbildung and Arbeit with zero AI calls", () => {
    const ausbSubjects = new Set(
      Array.from({ length: 16 }, (_, i) =>
        applySubjectAntiFingerprintVariation(
          "Bewerbung um einen Ausbildungsplatz als Fachinformatiker",
          {
            seed: `ausb-co-${i}:hr@firma${i}.de`,
            position: "Fachinformatiker",
            companyName: `Firma ${i} GmbH`,
            candidateName: "Mustapha Drif",
            mode: "ausbildung",
          },
        ),
      ),
    );
    expect(ausbSubjects.size).toBeGreaterThanOrEqual(5);
    for (const s of ausbSubjects) {
      expect(s).toContain("Fachinformatiker");
      expect(s).toMatch(/ausbildung/i);
    }

    const arbeitSubjects = new Set(
      Array.from({ length: 16 }, (_, i) =>
        applySubjectAntiFingerprintVariation("Bewerbung als Krankenpfleger", {
          seed: `job-co-${i}:recruiting@klinik${i}.de`,
          position: "Krankenpfleger",
          companyName: `Klinik ${i} GmbH`,
          candidateName: "Mustapha Drif",
          mode: "arbeit",
        }),
      ),
    );
    expect(arbeitSubjects.size).toBeGreaterThanOrEqual(5);
    for (const s of arbeitSubjects) {
      expect(s).toContain("Krankenpfleger");
      // Arbeit mode must NEVER mention Ausbildung
      expect(s).not.toMatch(/ausbildung/i);
    }
  });

  it("preserves custom non-standard subjects untouched and stays deterministic for retries", () => {
    const custom = "Initiativkontakt 2027 – Rückfrage zu Ihrem Standort";
    expect(
      applySubjectAntiFingerprintVariation(custom, {
        seed: "co-99:hr@test.de",
        position: "Koch",
        companyName: "Hotel Test",
        candidateName: "Mustapha Drif",
        mode: "arbeit",
      }),
    ).toBe(custom);

    const a = applySubjectAntiFingerprintVariation("Bewerbung als Koch", {
      seed: "co-7:hr@hotel7.de",
      position: "Koch",
      companyName: "Hotel 7",
      candidateName: "Mustapha Drif",
      mode: "arbeit",
    });
    const b = applySubjectAntiFingerprintVariation("Bewerbung als Koch", {
      seed: "co-7:hr@hotel7.de",
      position: "Koch",
      companyName: "Hotel 7",
      candidateName: "Mustapha Drif",
      mode: "arbeit",
    });
    expect(a).toBe(b);
  });

  it("rotates automatically across all 6 Ausbildung and 6 Arbeit built-in templates while preserving custom user templates", () => {
    const defaultHtml = AUTO_BEWERB_EMAIL_DEFAULT_BODY;
    expect(isBuiltInAutoEmailTemplate(defaultHtml)).toBe(true);

    const ausbIds = new Set<string>();
    const ausbBodies = new Set<string>();
    for (let i = 0; i < 24; i++) {
      const res = selectAutoVariedTemplateForCompany({
        baseSubjectTemplate: AUTO_BEWERB_EMAIL_DEFAULT_SUBJECT,
        baseBodyTemplate: defaultHtml,
        seed: `ausb-company-${i}:jobs@betrieb${i}.de`,
        mode: "ausbildung",
        enableVariation: true,
      });
      expect(res.rotatedPresetId).toBeTruthy();
      ausbIds.add(res.rotatedPresetId!);
      ausbBodies.add(
        applyAntiFingerprintVariation(res.bodyTemplate, `ausb-company-${i}:jobs@betrieb${i}.de`),
      );
    }
    expect(ausbIds.size).toBeGreaterThanOrEqual(5);
    expect(ausbBodies.size).toBeGreaterThanOrEqual(12);

    const jobPreset = getEmailTemplatesForMode("arbeit")[0];
    const jobIds = new Set<string>();
    for (let i = 0; i < 24; i++) {
      const res = selectAutoVariedTemplateForCompany({
        baseSubjectTemplate: jobPreset.subject,
        baseBodyTemplate: `<p>${jobPreset.body.replace(/\n\n/g, "</p><p>")}</p>`,
        seed: `job-company-${i}:hr@werk${i}.de`,
        mode: "arbeit",
        enableVariation: true,
      });
      expect(res.rotatedPresetId).toBeTruthy();
      expect(res.bodyTemplate).not.toMatch(/ausbildung/i);
      expect(res.subjectTemplate).not.toMatch(/ausbildung/i);
      jobIds.add(res.rotatedPresetId!);
    }
    expect(jobIds.size).toBeGreaterThanOrEqual(5);

    // Custom user-authored template is NEVER overwritten
    const customBody = "<p>{{greeting}}</p><p>Ich habe Sie auf der Karrieremesse in Köln getroffen.</p>";
    expect(isBuiltInAutoEmailTemplate(customBody)).toBe(false);
    const preserved = selectAutoVariedTemplateForCompany({
      baseSubjectTemplate: "Kennenlernen auf der Messe – {{candidate_name}}",
      baseBodyTemplate: customBody,
      seed: "co-1:hr@firma.de",
      mode: "ausbildung",
      enableVariation: true,
    });
    expect(preserved.rotatedPresetId).toBeNull();
    expect(preserved.bodyTemplate).toBe(customBody);

    // When variation is disabled (single-company exact mode), nothing rotates
    const disabled = selectAutoVariedTemplateForCompany({
      baseSubjectTemplate: AUTO_BEWERB_EMAIL_DEFAULT_SUBJECT,
      baseBodyTemplate: defaultHtml,
      seed: "co-1:hr@firma.de",
      mode: "ausbildung",
      enableVariation: false,
    });
    expect(disabled.rotatedPresetId).toBeNull();
    expect(disabled.bodyTemplate).toBe(defaultHtml);
  });

  it("detects Ausbildung vs Arbeit mode accurately — including untouched default template paired with a Job ad", () => {
    expect(detectEmailApplicationMode({ explicitMode: "arbeit", adText: "Ausbildung Koch" })).toBe("arbeit");
    expect(detectEmailApplicationMode({ explicitMode: "ausbildung", adText: "Festanstellung Koch" })).toBe("ausbildung");
    expect(detectEmailApplicationMode({ subject: "Bewerbung als Pflegefachkraft (Festanstellung)" })).toBe("arbeit");
    expect(detectEmailApplicationMode({ adText: "Wir suchen eine Fachkraft in Vollzeit (unbefristet)" })).toBe("arbeit");
    expect(
      detectEmailApplicationMode({
        subject: AUTO_BEWERB_EMAIL_DEFAULT_SUBJECT,
        body: AUTO_BEWERB_EMAIL_DEFAULT_BODY,
        adText: "Wir suchen eine Pflegefachkraft in Vollzeit (unbefristete Festanstellung).",
      }),
    ).toBe("arbeit");
    expect(detectEmailApplicationMode({ subject: "Bewerbung um einen Ausbildungsplatz als Koch" })).toBe("ausbildung");
    expect(AUTO_BEWERB_EMAIL_TEMPLATES).toHaveLength(12);
  });

  it("ships all new Step 6 automatic anti-spam i18n keys in DE, EN, FR, and AR", () => {
    const keys = [
      "step6AutoTitle",
      "step6AutoBadge",
      "step6AutoBody",
      "step6AutoContinue",
      "step6AiVariantLabel",
      "step6UniquePreviewBadge",
      "step6VariedCount",
      "step6CustomizeTitle",
    ] as const;
    for (const lang of ["de", "en", "fr", "ar"] as const) {
      for (const k of keys) {
        expect(dictionaries[lang].autoBewerb[k]).toBeTruthy();
      }
    }
  });

  it("guarantees 12 collision-free email bodies and 12 distinct subjects per 12-company batch for BOTH Ausbildung and Arbeit", () => {
    expect(getAntiSpamEmailPoolForMode("ausbildung")).toHaveLength(12);
    expect(getAntiSpamEmailPoolForMode("arbeit")).toHaveLength(12);

    for (const mode of ["ausbildung", "arbeit"] as const) {
      const basePreset = getEmailTemplatesForMode(mode)[0];
      const baseBody = `<p>${basePreset.body.replace(/\n\n/g, "</p><p>")}</p>`;
      const presetIds = new Set<string>();
      const bodies = new Set<string>();
      const subjects = new Set<string>();

      for (let idx = 0; idx < 12; idx += 1) {
        const seed = `${mode}-batch-co-${idx}:hr@company${idx}.de`;
        const varied = selectAutoVariedTemplateForCompany({
          baseSubjectTemplate: basePreset.subject,
          baseBodyTemplate: baseBody,
          seed,
          mode,
          enableVariation: true,
          companyIndex: idx,
        });
        expect(varied.rotatedPresetId).toBeTruthy();
        presetIds.add(varied.rotatedPresetId!);
        bodies.add(applyAntiFingerprintVariation(varied.bodyTemplate, seed));
        const subj = applySubjectAntiFingerprintVariation(
          mode === "ausbildung"
            ? "Bewerbung um einen Ausbildungsplatz als Pflegefachfrau"
            : "Bewerbung als Pflegefachfrau",
          {
            seed,
            position: "Pflegefachfrau",
            companyName: `Klinik ${idx + 1} GmbH`,
            candidateName: "Sara Amrani",
            mode,
            companyIndex: idx,
          },
        );
        subjects.add(subj);
        if (mode === "arbeit") {
          expect(subj).not.toMatch(/ausbildung/i);
          expect(varied.bodyTemplate).not.toMatch(/ausbildung/i);
        }
      }

      expect(presetIds.size).toBe(12);
      expect(bodies.size).toBe(12);
      expect(subjects.size).toBe(12);

      // EVERY single built-in template (all 24) MUST include BOTH {{company_name}} AND {{position}}
      // in BOTH subject AND body!
      for (const tpl of getAntiSpamEmailPoolForMode(mode)) {
        expect(tpl.subject, `${tpl.id} subject missing {{company_name}}`).toContain("{{company_name}}");
        expect(tpl.subject, `${tpl.id} subject missing {{position}}`).toContain("{{position}}");
        expect(tpl.body, `${tpl.id} body missing {{company_name}}`).toContain("{{company_name}}");
        expect(tpl.body, `${tpl.id} body missing {{position}}`).toContain("{{position}}");
      }

      // EVERY single one of the 14 subject patterns per mode MUST contain BOTH companyName AND position!
      for (let i = 0; i < 14; i += 1) {
        const subj = applySubjectAntiFingerprintVariation(
          mode === "ausbildung"
            ? "Bewerbung um einen Ausbildungsplatz als Pflegefachfrau"
            : "Bewerbung als Pflegefachfrau",
          {
            seed: `${mode}-pat-${i}:hr@klinik${i}.de`,
            position: "Pflegefachfrau",
            companyName: `Klinik Muster ${i} GmbH`,
            candidateName: "Sara Amrani",
            mode,
            companyIndex: i,
          },
        );
        expect(subj, `${mode} pattern ${i} missing position`).toContain("Pflegefachfrau");
        expect(subj, `${mode} pattern ${i} missing companyName`).toContain(`Klinik Muster ${i} GmbH`);
      }
    }
  });

  it("inflects German job and Ausbildung titles cleanly for female vs male across all major professions", () => {
    const cases: Array<[string, string, string]> = [
      ["Pflegefachmann/-frau (m/w/d)", "Pflegefachfrau", "Pflegefachmann"],
      ["Pflege Fachfrau / Pflege Fachmann", "Pflegefachfrau", "Pflegefachmann"],
      ["Pflegefachperson (m/w/d)", "Pflegefachfrau", "Pflegefachmann"],
      ["Kfz-Mechatroniker (m/w/d)", "Kfz-Mechatronikerin", "Kfz-Mechatroniker"],
      ["Fachinformatiker für Systemintegration", "Fachinformatikerin für Systemintegration", "Fachinformatiker für Systemintegration"],
      ["Physiotherapeut", "Physiotherapeutin", "Physiotherapeut"],
      ["Hotelfachmann", "Hotelfachfrau", "Hotelfachmann"],
      ["Kaufmann für Büromanagement", "Kauffrau für Büromanagement", "Kaufmann für Büromanagement"],
      ["Medizinischer Fachangestellter", "Medizinische Fachangestellte", "Medizinischer Fachangestellter"],
      ["Steuerfachangestellter", "Steuerfachangestellte", "Steuerfachangestellter"],
      ["Operationstechnischer Assistent", "Operationstechnische Assistentin", "Operationstechnischer Assistent"],
      ["Systemadministrator", "Systemadministratorin", "Systemadministrator"],
      ["Zerspanungsmechaniker", "Zerspanungsmechanikerin", "Zerspanungsmechaniker"],
      ["Bäcker", "Bäckerin", "Bäcker"],
      ["Koch", "Köchin", "Koch"],
    ];

    for (const [raw, expectedFemale, expectedMale] of cases) {
      expect(cleanRoleTitle(raw, "female")).toBe(expectedFemale);
      expect(cleanRoleTitle(raw, "male")).toBe(expectedMale);
      // Direct helper check on already-clean input
      expect(applyApplicantGenderToRole(expectedMale, "female")).toBe(expectedFemale);
      expect(applyApplicantGenderToRole(expectedFemale, "male")).toBe(expectedMale);
    }
  });

  it("routes Step 6 optional AI drafting to idle/least-loaded Gemini keys in priority order", () => {
    const prevGrounding = process.env.GEMINI_GROUNDING_API_KEY;
    const prevSmart = process.env.GEMINI_SMART_INPUT_API_KEY;
    const prevGemini = process.env.GEMINI_API_KEY;
    try {
      process.env.GEMINI_GROUNDING_API_KEY = "key-grounding-idle";
      process.env.GEMINI_SMART_INPUT_API_KEY = "key-smart-idle";
      process.env.GEMINI_API_KEY = "key-gemini-light";
      expect(resolveIdleEmailAiKeys()).toEqual([
        "key-grounding-idle",
        "key-smart-idle",
        "key-gemini-light",
      ]);

      // Deduplicates identical keys cleanly
      process.env.GEMINI_SMART_INPUT_API_KEY = "key-grounding-idle";
      expect(resolveIdleEmailAiKeys()).toEqual([
        "key-grounding-idle",
        "key-gemini-light",
      ]);

      // Returns empty array when none are configured (falls back to primary provider)
      delete process.env.GEMINI_GROUNDING_API_KEY;
      delete process.env.GEMINI_SMART_INPUT_API_KEY;
      delete process.env.GEMINI_API_KEY;
      expect(resolveIdleEmailAiKeys()).toEqual([]);
    } finally {
      if (prevGrounding === undefined) delete process.env.GEMINI_GROUNDING_API_KEY;
      else process.env.GEMINI_GROUNDING_API_KEY = prevGrounding;
      if (prevSmart === undefined) delete process.env.GEMINI_SMART_INPUT_API_KEY;
      else process.env.GEMINI_SMART_INPUT_API_KEY = prevSmart;
      if (prevGemini === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = prevGemini;
    }
  });
});

describe("Step 6 /api/auto-bewerb/generate-email multi-variant 1-call mode", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(createClient).mockResolvedValue({
      auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: USER_ID } } }) },
    } as never);
    vi.mocked(checkRateLimit).mockResolvedValue({
      allowed: true,
      count: 1,
      limit: 20,
      retryAfterSeconds: 0,
    } as never);
    vi.mocked(reserveFeatureOp).mockResolvedValue({ outcome: "reserved" } as never);
    vi.mocked(completeFeatureOp).mockResolvedValue({ outcome: "completed" } as never);
    vi.mocked(releaseFeatureOp).mockResolvedValue({ outcome: "released" } as never);
    vi.mocked(getAutoBewerbProfile).mockResolvedValue(null);
  });

  it("generates 4 distinct German variants in ONE single low-token AI call (for Arbeit mode without mentioning Ausbildung)", async () => {
    const mockGenerateText = vi.fn().mockResolvedValue(
      JSON.stringify({
        variants: [
          {
            subject: "Bewerbung als {{position}} bei {{company_name}} – {{candidate_name}}",
            body: "{{greeting}}\n\nmit großem Interesse bewerbe ich mich bei {{company_name}} als {{position}}.\n\nIm Anhang finden Sie meine Unterlagen.\n\nMit freundlichen Grüßen\n{{candidate_name}}",
          },
          {
            subject: "Ihre Stelle als {{position}} – Unterlagen von {{candidate_name}}",
            body: "{{greeting}}\n\nvielen Dank für Ihre Ausschreibung als {{position}} bei {{company_name}}.\n\nAlle Nachweise liegen bei.\n\nFreundliche Grüße\n{{candidate_name}}",
          },
          {
            subject: "Position als {{position}} ({{company_name}}) – {{candidate_name}}",
            body: "{{greeting}}\n\ngerne möchte ich Ihr Team bei {{company_name}} als {{position}} unterstützen.\n\nMeinen Lebenslauf finden Sie im Anhang.\n\nMit besten Grüßen\n{{candidate_name}}",
          },
          {
            subject: "Bewerbungsunterlagen: {{position}} bei {{company_name}}",
            body: "{{greeting}}\n\nanbei übermittle ich Ihnen meine Bewerbung auf die Stelle als {{position}} bei {{company_name}}.\n\nÜber ein Gespräch freue ich mich.\n\nMit freundlichen Grüßen\n{{candidate_name}}",
          },
        ],
      }),
    );
    vi.mocked(provider).mockReturnValue({ generateText: mockGenerateText } as never);

    const req = new Request("http://localhost/api/auto-bewerb/generate-email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        applicationMode: "arbeit",
        variantCount: 4,
        attachmentNames: ["Lebenslauf.pdf"],
      }),
    });
    const res = await postEmail(req);
    expect(res.status).toBe(200);
    const json = await res.json();

    // Only ONE single AI call!
    expect(mockGenerateText).toHaveBeenCalledTimes(1);
    const opts = mockGenerateText.mock.calls[0]?.[2] as { maxTokens?: number };
    expect(opts.maxTokens).toBeLessThanOrEqual(850);
    expect(json.variants).toHaveLength(4);
    expect(new Set(json.variants.map((v: { subject: string }) => v.subject)).size).toBe(4);
    for (const v of json.variants as Array<{ subject: string; body: string }>) {
      expect(v.subject).not.toMatch(/ausbildung/i);
      expect(v.body).not.toMatch(/ausbildung/i);
    }
    expect(json.subject).toBe(json.variants[0].subject);
    expect(json.body).toBe(json.variants[0].body);
    expect(completeFeatureOp).toHaveBeenCalledTimes(1);
  });

  it("falls back cleanly to 4 curated Ausbildung variants (releasing AI quota) on provider outage", async () => {
    const mockGenerateText = vi.fn().mockRejectedValue(
      new AIProviderError("provider_unavailable", "Provider temporarily unavailable", {
        status: 503,
        retryable: true,
      }),
    );
    vi.mocked(provider).mockReturnValue({ generateText: mockGenerateText } as never);

    const req = new Request("http://localhost/api/auto-bewerb/generate-email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        applicationMode: "ausbildung",
        variantCount: 4,
      }),
    });
    const res = await postEmail(req);
    expect(res.status).toBe(200);
    const json = await res.json();

    expect(json.source).toBe("template");
    expect(json.variants).toHaveLength(4);
    expect(new Set(json.variants.map((v: { subject: string }) => v.subject)).size).toBeGreaterThanOrEqual(3);
    expect(releaseFeatureOp).toHaveBeenCalledTimes(1);
    expect(completeFeatureOp).not.toHaveBeenCalled();
  });
});
