import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { scanEmailOffers } from "@/lib/opportunities/search";
import { EMAIL_SCAN_LIMIT } from "@/lib/opportunities/types";
import {
  baseParams,
  createAdminMock,
  jsonResponse,
  mkSearchItem,
} from "../helpers";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
const { createAdminClient } = await import("@/lib/supabase/admin");
const detailsFixture = (await import("../fixtures/ba-details-arbeit.json")) as Record<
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

/** Details payload for a ref — with or without a documented e-mail. */
function detailsPayload(ref: string, withEmail: boolean) {
  return {
    ...detailsFixture,
    referenznummer: ref,
    stellenangebotsTitel: `Stelle ${ref}`,
    // NOTE: not an example.* / noreply address — extractEmail rejects
    // placeholder domains by design.
    stellenangebotsBeschreibung: withEmail
      ? `Bewerbung bitte an karriere@firma-hamburg.de (Ref ${ref}).`
      : `Bewerbung nur ueber das Portal (Ref ${ref}).`,
  };
}

const refFor = (index: number) => `12016-20005438${String(600 + index).padStart(3, "0")}-S`;

/** Stub the BA source: paged search listings + per-ref details. */
function stubSource(total: number, hasEmail: (ref: string) => boolean) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/jobdetails/")) {
        const b64 = url.split("/jobdetails/")[1] ?? "";
        const ref = Buffer.from(b64, "base64").toString("utf8");
        return jsonResponse(detailsPayload(ref, hasEmail(ref)));
      }
      const page = Number(new URL(url).searchParams.get("page") ?? "1");
      const size = Number(new URL(url).searchParams.get("size") ?? "20");
      const all = Array.from({ length: total }, (_, i) =>
        mkSearchItem(refFor(i), "2026-10-01"),
      );
      const slice = all.slice((page - 1) * size, page * size);
      return jsonResponse({ ergebnisliste: slice, maxErgebnisse: total });
    }),
  );
}

describe("scanEmailOffers — the bounded 'only Add-to-application offers' scan", () => {
  it("collects ONLY the offers whose details document a real e-mail, across pages", async () => {
    // 25 results → two pages (20 + 5). Every SECOND offer has an e-mail.
    stubSource(25, (ref) => Number(ref.slice(-4, -2)) % 2 === 0);
    const res = await scanEmailOffers(baseParams(), null);
    expect(res.scanned).toBe(25);
    expect(res.total).toBe(25);
    expect(res.exhausted).toBe(true);
    const expected = Array.from({ length: 25 }, (_, i) => refFor(i)).filter(
      (ref) => Number(ref.slice(-4, -2)) % 2 === 0,
    );
    expect(res.results.map((o) => o.external_id)).toEqual(expected);
    // Every returned offer really carries the documented e-mail.
    for (const offer of res.results) {
      expect(offer.contact?.email).toBe("karriere@firma-hamburg.de");
    }
  });

  it("stops at the bound (EMAIL_SCAN_LIMIT) and reports exhausted=false", async () => {
    // 250 results — beyond the bound: only the first 200 are checked.
    stubSource(250, () => true);
    const res = await scanEmailOffers(baseParams(), null);
    expect(res.scanned).toBe(EMAIL_SCAN_LIMIT);
    expect(res.results).toHaveLength(EMAIL_SCAN_LIMIT);
    expect(res.exhausted).toBe(false);
    expect(res.total).toBe(250);
  });

  it("contact_email never filters server-side: 'available' and 'any' scan identically", async () => {
    stubSource(25, (ref) => Number(ref.slice(-4, -2)) % 2 === 0);
    const available = await scanEmailOffers(
      baseParams({ contact_email: "available" }),
      null,
    );
    stubSource(25, (ref) => Number(ref.slice(-4, -2)) % 2 === 0);
    const any = await scanEmailOffers(baseParams({ contact_email: "any" }), null);
    expect(available.results.map((o) => o.id)).toEqual(
      any.results.map((o) => o.id),
    );
  });

  it("an empty result set scans nothing and is exhausted", async () => {
    stubSource(0, () => true);
    const res = await scanEmailOffers(baseParams(), null);
    expect(res.results).toEqual([]);
    expect(res.scanned).toBe(0);
    expect(res.exhausted).toBe(true);
  });

  it("scopes email-scan queries and cache keys per specialty (keyword / role)", async () => {
    const { buildEmailScanCacheKey } = await import("@/lib/opportunities/search");
    const k1 = buildEmailScanCacheKey(
      baseParams({ goal: "ausbildung", keyword: "Mechatroniker für Kältetechnik" }),
    );
    const k2 = buildEmailScanCacheKey(
      baseParams({ goal: "ausbildung", keyword: "Fachinformatiker" }),
    );
    expect(k1).not.toBe(k2);

    const requestedUrls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        requestedUrls.push(url);
        if (url.includes("/jobdetails/")) {
          const b64 = url.split("/jobdetails/")[1] ?? "";
          const ref = Buffer.from(b64, "base64").toString("utf8");
          return jsonResponse(detailsPayload(ref, true));
        }
        return jsonResponse({
          ergebnisliste: [
            mkSearchItem(refFor(0), "2026-10-01", {
              stellenangebotsart: "AUSBILDUNG",
            }),
          ],
          maxErgebnisse: 1,
        });
      }),
    );

    const res = await scanEmailOffers(
      baseParams({ goal: "ausbildung", keyword: "Mechatroniker für Kältetechnik" }),
      null,
    );
    expect(res.results).toHaveLength(1);
    expect(requestedUrls[0]).toContain("was=Mechatroniker");
  });
});
