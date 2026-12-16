import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { translate, type Language } from "@/lib/i18n/core";
import {
  EMPTY_SENT_OPPORTUNITY_MATCHERS,
  buildSentOpportunityMatchers,
  extractSourceUrlFromAdRaw,
  isOpportunityAlreadySent,
  toSentOpportunityMatcherSets,
  type AutoBewerbDocTypeRow,
  type CompletedSentCompanyInput,
} from "@/lib/opportunities/sent-status";

const fromMock = vi.fn();

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: fromMock,
  }),
}));

const { getCompletedSentOpportunityMatchers } = await import(
  "@/lib/opportunities/sent-status-server"
);

const BASE_OPP = {
  source_url: "https://www.arbeitsagentur.de/jobsuche/jobdetail/10000-111111-S",
  application_url: null,
  company_name: "endiso GmbH",
  title: "Ausbildung Kauffrau/-mann für Digitalisierungsmanagement",
  contact: {
    email: "bewerbung@endiso.de",
    phone: null,
    person: null,
    website: null,
  },
  enrichment: null,
};

describe("sent-status matcher — strict CV + cover letter + sent rule", () => {
  it("extracts and normalizes Quelle URL from ad_raw", () => {
    const adRaw =
      "Ausbildung\n\nArbeitgeber: endiso GmbH\n\nQuelle: HTTPS://www.arbeitsagentur.de/jobsuche/jobdetail/10000-111111-S/\n";
    expect(extractSourceUrlFromAdRaw(adRaw)).toBe(
      "https://www.arbeitsagentur.de/jobsuche/jobdetail/10000-111111-s",
    );
  });

  it("matches ONLY when sent_at is set AND both CV and cover_letter exist", () => {
    const sentCompanies: CompletedSentCompanyInput[] = [
      {
        id: "comp-complete",
        company: "endiso GmbH",
        recipient_email: "bewerbung@endiso.de",
        ad_raw:
          "Stelle\n\nQuelle: https://www.arbeitsagentur.de/jobsuche/jobdetail/10000-111111-S",
        ad_extracted: {
          jobTitle: "Ausbildung Kauffrau/-mann für Digitalisierungsmanagement",
          company: "endiso GmbH",
          applicationEmail: "bewerbung@endiso.de",
        },
        sent_at: "2026-12-16T10:00:00.000Z",
      },
      {
        id: "comp-cv-only",
        company: "Beta AG",
        recipient_email: "jobs@beta.de",
        ad_raw:
          "Quelle: https://www.arbeitsagentur.de/jobsuche/jobdetail/10000-222222-S",
        ad_extracted: {
          jobTitle: "Fachinformatiker",
          company: "Beta AG",
          applicationEmail: "jobs@beta.de",
        },
        sent_at: "2026-12-16T10:05:00.000Z",
      },
      {
        id: "comp-letter-only",
        company: "Gamma KG",
        recipient_email: "jobs@gamma.de",
        ad_raw:
          "Quelle: https://www.arbeitsagentur.de/jobsuche/jobdetail/10000-333333-S",
        ad_extracted: {
          jobTitle: "Mechatroniker",
          company: "Gamma KG",
          applicationEmail: "jobs@gamma.de",
        },
        sent_at: "2026-12-16T10:10:00.000Z",
      },
      {
        id: "comp-not-sent",
        company: "Delta GmbH",
        recipient_email: "jobs@delta.de",
        ad_raw:
          "Quelle: https://www.arbeitsagentur.de/jobsuche/jobdetail/10000-444444-S",
        ad_extracted: {
          jobTitle: "Industriekaufmann",
          company: "Delta GmbH",
          applicationEmail: "jobs@delta.de",
        },
        sent_at: null,
      },
    ];

    const docs: AutoBewerbDocTypeRow[] = [
      { company_id: "comp-complete", doc_type: "cv" },
      { company_id: "comp-complete", doc_type: "cover_letter" },
      { company_id: "comp-cv-only", doc_type: "cv" },
      { company_id: "comp-letter-only", doc_type: "cover_letter" },
      { company_id: "comp-not-sent", doc_type: "cv" },
      { company_id: "comp-not-sent", doc_type: "cover_letter" },
    ];

    const matchers = buildSentOpportunityMatchers(sentCompanies, docs);
    const sets = toSentOpportunityMatcherSets(matchers);

    // Complete (CV + cover letter + sent) -> TRUE
    expect(isOpportunityAlreadySent(BASE_OPP, sets)).toBe(true);

    // CV only -> FALSE
    expect(
      isOpportunityAlreadySent(
        {
          ...BASE_OPP,
          source_url:
            "https://www.arbeitsagentur.de/jobsuche/jobdetail/10000-222222-S",
          company_name: "Beta AG",
          title: "Fachinformatiker",
          contact: { ...BASE_OPP.contact, email: "jobs@beta.de" },
        },
        sets,
      ),
    ).toBe(false);

    // Cover letter only -> FALSE
    expect(
      isOpportunityAlreadySent(
        {
          ...BASE_OPP,
          source_url:
            "https://www.arbeitsagentur.de/jobsuche/jobdetail/10000-333333-S",
          company_name: "Gamma KG",
          title: "Mechatroniker",
          contact: { ...BASE_OPP.contact, email: "jobs@gamma.de" },
        },
        sets,
      ),
    ).toBe(false);

    // Not sent -> FALSE
    expect(
      isOpportunityAlreadySent(
        {
          ...BASE_OPP,
          source_url:
            "https://www.arbeitsagentur.de/jobsuche/jobdetail/10000-444444-S",
          company_name: "Delta GmbH",
          title: "Industriekaufmann",
          contact: { ...BASE_OPP.contact, email: "jobs@delta.de" },
        },
        sets,
      ),
    ).toBe(false);

    // Different job title at the same company & same HR email -> FALSE (no false positive)
    expect(
      isOpportunityAlreadySent(
        {
          ...BASE_OPP,
          source_url:
            "https://www.arbeitsagentur.de/jobsuche/jobdetail/10000-999999-S",
          title: "Ausbildung Fachinformatiker für Systemintegration",
        },
        sets,
      ),
    ).toBe(false);
  });

  it("matches by company+title or email+title even if source_url changed", () => {
    const matchers = buildSentOpportunityMatchers(
      [
        {
          id: "c1",
          company: "endiso GmbH",
          recipient_email: "bewerbung@endiso.de",
          ad_raw: "Manual ad without source url",
          ad_extracted: {
            jobTitle: "Ausbildung Kauffrau/-mann für Digitalisierungsmanagement",
            company: "endiso GmbH",
            applicationEmail: "bewerbung@endiso.de",
          },
          sent_at: "2026-12-16T11:00:00.000Z",
        },
      ],
      [
        { company_id: "c1", doc_type: "cv" },
        { company_id: "c1", doc_type: "cover_letter" },
      ],
    );
    const sets = toSentOpportunityMatcherSets(matchers);

    expect(
      isOpportunityAlreadySent(
        {
          ...BASE_OPP,
          source_url: "https://example.org/different-url",
        },
        sets,
      ),
    ).toBe(true);
  });
});

describe("getCompletedSentOpportunityMatchers — server loader", () => {
  beforeEach(() => {
    fromMock.mockReset();
  });

  it("loads sent companies and CV/cover_letter docs in parallel and filters strictly", async () => {
    fromMock.mockImplementation((table: string) => {
      if (table === "auto_bewerb_companies") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                not: vi.fn().mockResolvedValue({
                  data: [
                    {
                      id: "row-1",
                      company: "endiso GmbH",
                      recipient_email: "bewerbung@endiso.de",
                      ad_raw:
                        "Quelle: https://www.arbeitsagentur.de/jobsuche/jobdetail/10000-111111-S",
                      ad_extracted: {
                        jobTitle: "Ausbildung Digitalisierungsmanagement",
                        company: "endiso GmbH",
                        applicationEmail: "bewerbung@endiso.de",
                      },
                      sent_at: "2026-12-16T12:00:00.000Z",
                    },
                  ],
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      if (table === "auto_bewerb_documents") {
        return {
          select: () => ({
            eq: () => ({
              in: vi.fn().mockResolvedValue({
                data: [
                  { company_id: "row-1", doc_type: "cv" },
                  { company_id: "row-1", doc_type: "cover_letter" },
                ],
                error: null,
              }),
            }),
          }),
        };
      }
      throw new Error(`Unexpected table ${table}`);
    });

    const matchers = await getCompletedSentOpportunityMatchers("user-1");
    expect(matchers.sourceUrls).toContain(
      "https://www.arbeitsagentur.de/jobsuche/jobdetail/10000-111111-s",
    );
  });

  it("degrades silently to empty matchers if DB query fails", async () => {
    fromMock.mockImplementation(() => {
      throw new Error("table missing");
    });
    const matchers = await getCompletedSentOpportunityMatchers("user-1");
    expect(matchers).toEqual(EMPTY_SENT_OPPORTUNITY_MATCHERS);
  });
});

describe("opportunities UI wiring & 4-language parity", () => {
  it("resolves search.alreadySentBefore in de, en, fr, ar", () => {
    const langs: Language[] = ["de", "en", "fr", "ar"];
    for (const lang of langs) {
      const value = translate(lang, "search.alreadySentBefore");
      expect(value, lang).not.toBe("search.alreadySentBefore");
      expect(value.trim().length, lang).toBeGreaterThan(0);
    }
  });

  it("renders the red already-sent banner inside opportunity-search.tsx and passes matchers from page.tsx", () => {
    const root = join(__dirname, "..");
    const page = readFileSync(
      join(root, "src/app/opportunities/page.tsx"),
      "utf8",
    );
    const search = readFileSync(
      join(root, "src/components/opportunity-search.tsx"),
      "utf8",
    );

    expect(page).toContain("getOpportunityUserContext");
    expect(page).toContain("sentOpportunities={sentOpportunities}");
    expect(page).toContain("activeCenterOpportunities={activeCenterOpportunities}");
    expect(page).toContain("initialSavedKeys={savedOpportunityKeys}");
    expect(search).toContain("isOpportunityAlreadySent");
    expect(search).toContain('t("search.alreadySentBefore")');
    expect(search).toContain("text-danger");
  });
});
