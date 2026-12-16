import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { translate, type Language } from "@/lib/i18n/core";
import {
  extractEmail,
  getArbeitsagenturDetails,
} from "@/lib/opportunities/providers/arbeitsagentur";
import {
  EMAIL_SCAN_PAGE_SIZE,
  scanEmailOffers,
} from "@/lib/opportunities/search";
import {
  buildActiveCompanyMatchers,
  isOpportunityAlreadySent,
  toSentOpportunityMatcherSets,
} from "@/lib/opportunities/sent-status";
import {
  baseParams,
  createAdminMock,
  jsonResponse,
  mkSearchItem,
} from "./helpers";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
const { createAdminClient } = await import("@/lib/supabase/admin");
const detailsFixture = (await import("./fixtures/ba-details-arbeit.json")) as Record<
  string,
  unknown
>;

let adminMock: Awaited<ReturnType<typeof createAdminMock>>;

beforeEach(() => {
  adminMock = createAdminMock();
  vi.mocked(createAdminClient).mockReturnValue(adminMock.admin as never);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("Upgrade 1: smart German email extraction & structured JSON contact fields", () => {
  it("extracts mailto: and German obfuscated (at) / [at] / (ät) addresses", () => {
    expect(
      extractEmail("Bitte senden Sie Ihre Unterlagen an bewerbung(at)muster-gmbh.de."),
    ).toBe("bewerbung@muster-gmbh.de");
    expect(
      extractEmail("Kontakt: ausbildung [at] technik-berlin.de"),
    ).toBe("ausbildung@technik-berlin.de");
    expect(
      extractEmail("Direkt per mailto:karriere@handwerk-nord.de?subject=Ausbildung"),
    ).toBe("karriere@handwerk-nord.de");
  });

  it("rejects datenschutz/impressum/noreply and prioritizes application emails over generic info@", () => {
    const desc = [
      "Datenschutz: datenschutz@firma-alpha.de",
      "Impressum: impressum@firma-alpha.de",
      "Allgemein: info@firma-alpha.de",
      "Bewerbungen bitte an ausbildung@firma-alpha.de",
    ].join("\n");
    expect(extractEmail(desc)).toBe("ausbildung@firma-alpha.de");

    const onlyDatenschutz = "Bei Fragen zum Datenschutz: datenschutz@firma-beta.de";
    expect(extractEmail(onlyDatenschutz)).toBeNull();
  });

  it("extracts emails from structured BA JSON contact/bewerbung fields even when description has none", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({
          ...detailsFixture,
          referenznummer: "10000-9988776655-S",
          stellenangebotsBeschreibung: "Spannende Ausbildung bei uns im Betrieb.",
          bewerbung: {
            email: "ausbildung@struktur-gmbh.de",
            telefon: "+49 30 1234567",
          },
        }),
      ),
    );
    const opp = await getArbeitsagenturDetails("10000-9988776655-S");
    expect(opp.contact?.email).toBe("ausbildung@struktur-gmbh.de");
    expect(opp.contact?.phone).toBe("+49 30 1234567");
  });
});

describe("Upgrade 2: 50-item email-scan pages & offset batch pagination", () => {
  it("uses 50-item listing pages and scans second batch cleanly via offset=200", async () => {
    expect(EMAIL_SCAN_PAGE_SIZE).toBe(50);

    const refFor = (i: number) =>
      `12016-20009999${String(i).padStart(3, "0")}-S`;
    const total = 240;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/jobdetails/")) {
          const b64 = url.split("/jobdetails/")[1] ?? "";
          const ref = Buffer.from(b64, "base64").toString("utf8");
          return jsonResponse({
            ...detailsFixture,
            referenznummer: ref,
            stellenangebotsTitel: `Stelle ${ref}`,
            stellenangebotsBeschreibung: `Bewerbung an bewerbung@firma.de (${ref})`,
          });
        }
        const page = Number(new URL(url).searchParams.get("page") ?? "1");
        const size = Number(new URL(url).searchParams.get("size") ?? "50");
        const all = Array.from({ length: total }, (_, i) =>
          mkSearchItem(refFor(i), "2026-10-01"),
        );
        const slice = all.slice((page - 1) * size, page * size);
        return jsonResponse({ ergebnisliste: slice, maxErgebnisse: total });
      }),
    );

    const first = await scanEmailOffers(baseParams(), null);
    expect(first.scanned).toBe(200);
    expect(first.exhausted).toBe(false);
    expect(first.next_offset).toBe(200);

    const second = await scanEmailOffers(baseParams(), null, { offset: 200 });
    expect(second.scanned).toBe(40);
    expect(second.results).toHaveLength(40);
    expect(second.exhausted).toBe(true);
    expect(second.next_offset).toBeNull();
    // Second batch starts at index 200 (distinct from first batch)
    expect(second.results[0].external_id).toBe(refFor(200));
  });
});

describe("Upgrade 3 & 4: active center persistence & 4-language i18n parity", () => {
  it("matches active center companies so cards stay Added across page refreshes", () => {
    const matchers = buildActiveCompanyMatchers([
      {
        id: "active-1",
        company: "endiso GmbH",
        recipient_email: "bewerbung@endiso.de",
        ad_raw:
          "Stelle\n\nQuelle: https://www.arbeitsagentur.de/jobsuche/jobdetail/10000-555555-S",
        ad_extracted: {
          jobTitle: "Ausbildung Kaufmann",
          company: "endiso GmbH",
          applicationEmail: "bewerbung@endiso.de",
        },
      },
    ]);
    const sets = toSentOpportunityMatcherSets(matchers);
    expect(
      isOpportunityAlreadySent(
        {
          source_url:
            "https://www.arbeitsagentur.de/jobsuche/jobdetail/10000-555555-S",
          application_url: null,
          company_name: "endiso GmbH",
          title: "Ausbildung Kaufmann",
          contact: { email: "bewerbung@endiso.de", phone: null, person: null },
          enrichment: null,
        },
        sets,
      ),
    ).toBe(true);
  });

  it("resolves all 5 new i18n keys in de, en, fr, ar", () => {
    const langs: Language[] = ["de", "en", "fr", "ar"];
    const keys = [
      "search.hideSentToggle",
      "search.addAllToCenter",
      "search.addingAllToCenter",
      "search.scanMoreEmailOffers",
      "search.scanningMoreEmailOffers",
    ];
    for (const lang of langs) {
      for (const key of keys) {
        const value = translate(lang, key, { count: 200, done: 1, total: 5 });
        expect(value, `${lang}:${key}`).not.toBe(key);
        expect(value.trim().length, `${lang}:${key}`).toBeGreaterThan(0);
      }
    }
  });
});
