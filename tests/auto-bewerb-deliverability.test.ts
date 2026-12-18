import { describe, expect, it } from "vitest";
import { buildMime, encodeMimeHeaderWord } from "@/lib/email-providers";
import {
  applyAntiFingerprintVariation,
  assessRecipientSyntax,
  computeBatchPacingOffsetsMs,
  countSharedDomainEmails,
  enforceSafeUserPacingMode,
  estimateBatchDurationMinutes,
  evaluateDeliverabilityShield,
  interleaveByRecipientDomain,
} from "@/lib/auto-bewerb/deliverability";

describe("1) RFC-compliant MIME encoding & From display name", () => {
  it("encodes German umlauts in Subject and attachment filenames via RFC 2047 / 2231 and uses base64 UTF-8 parts", () => {
    const mime = buildMime({
      from: "mustapha@gmail.com",
      fromName: "Mustapha Drif",
      to: "hr@bäckerei-müller.de",
      subject: "Bewerbung um eine Ausbildung als Köchin / Bürokaufmann — Größe",
      text: "Sehr geehrte Damen und Herren,\n\nGrüße aus München.",
      html: "<p>Sehr geehrte Damen und Herren,</p><p>Grüße aus München.</p>",
      attachments: [
        {
          filename: "Lebenslauf_Müller_Köchin.pdf",
          mimeType: "application/pdf",
          content: Buffer.from("%PDF-1.4 sample"),
        },
      ],
    });

    expect(mime).toContain('From: "Mustapha Drif" <mustapha@gmail.com>');
    expect(mime).toContain("Subject: =?UTF-8?B?");
    expect(mime).not.toContain("Subject: Bewerbung um eine Ausbildung als Köchin");
    expect(mime).toContain("Date: ");
    expect(mime).toContain("Message-ID: <");
    expect(mime).toContain("Content-Transfer-Encoding: base64");
    expect(mime).not.toContain("Content-Transfer-Encoding: 8bit");
    expect(mime).toContain('filename="Lebenslauf_Mueller_Koechin.pdf"');
    expect(mime).toContain("filename*=UTF-8''Lebenslauf_M%C3%BCller_K%C3%B6chin.pdf");
  });

  it("keeps pure ASCII subjects readable and RFC-2047-encodes non-ASCII names", () => {
    expect(encodeMimeHeaderWord("Bewerbung als Fachinformatiker")).toBe(
      "Bewerbung als Fachinformatiker",
    );
    expect(encodeMimeHeaderWord("Bewerbung als Köchin")).toMatch(/^=\?UTF-8\?B\?/);
  });
});

describe("2) Unified adaptive human-like pacing (single Inbox-Safe mode)", () => {
  it("starts item 0 immediately and staggers emails 2–15 by 15–28 s randomly", () => {
    const offsets = computeBatchPacingOffsetsMs(10, "safe_drip", "batch-42");
    expect(offsets).toHaveLength(10);
    expect(offsets[0]).toBe(0);
    const diffs = offsets.slice(1).map((v, i) => v - offsets[i]);
    for (const d of diffs) {
      expect(d).toBeGreaterThanOrEqual(15_000);
      expect(d).toBeLessThanOrEqual(28_000);
    }
    expect(computeBatchPacingOffsetsMs(10, "safe_drip", "batch-42")).toEqual(offsets);
    expect(new Set(diffs).size).toBeGreaterThan(1);
  });

  it("adds natural micro-pause at every 12th email and gently eases large batches", () => {
    const offsets = computeBatchPacingOffsetsMs(40, "safe_drip", "batch-99");
    expect(offsets[0]).toBe(0);
    const diff12 = offsets[12] - offsets[11];
    expect(diff12).toBeGreaterThanOrEqual(35_000); // 15–28s + 20–35s micro-pause
    const diff36 = offsets[37] - offsets[36];
    expect(diff36).toBeGreaterThanOrEqual(25_000);
    expect(diff36).toBeLessThanOrEqual(42_000);
  });

  it("locks EVERY user request to the ONE unified safe_drip mode (no multi-mode or 6s bypass)", () => {
    expect(enforceSafeUserPacingMode("standard")).toBe("safe_drip");
    expect(enforceSafeUserPacingMode("morning_spread")).toBe("safe_drip");
    expect(enforceSafeUserPacingMode(undefined)).toBe("safe_drip");
    expect(enforceSafeUserPacingMode("safe_drip")).toBe("safe_drip");
    expect(estimateBatchDurationMinutes(10)).toBeGreaterThanOrEqual(3);
    expect(estimateBatchDurationMinutes(10)).toBeLessThanOrEqual(4);
    expect(estimateBatchDurationMinutes(20)).toBeGreaterThanOrEqual(7);
    expect(estimateBatchDurationMinutes(20)).toBeLessThanOrEqual(9);
  });
});

describe("3) Anti-fingerprint German phrasing variation", () => {
  it("varies standard German closings/phrases deterministically across companies without inventing facts", () => {
    const tpl =
      "<p>Anbei sende ich Ihnen meine vollständigen Bewerbungsunterlagen.</p>" +
      "<p>Über eine Einladung zu einem persönlichen Gespräch freue ich mich sehr.</p>" +
      "<p>Mit freundlichen Grüßen<br>Mustapha Drif</p>";

    const outputs = new Set(
      Array.from({ length: 12 }, (_, i) =>
        applyAntiFingerprintVariation(tpl, `company-${i}:hr@firma${i}.de`),
      ),
    );
    expect(outputs.size).toBeGreaterThanOrEqual(3);
    // Deterministic for retries:
    expect(applyAntiFingerprintVariation(tpl, "company-3:hr@firma3.de")).toBe(
      applyAntiFingerprintVariation(tpl, "company-3:hr@firma3.de"),
    );
  });
});

describe("4 & 5) Recipient hygiene & Deliverability Shield scoring", () => {
  it("flags noreply traps, typos, and invalid syntax cleanly", () => {
    expect(assessRecipientSyntax("c1", "noreply@company.de").status).toBe("noreply_trap");
    const typo = assessRecipientSyntax("c2", "bewerbung@gamil.com");
    expect(typo.status).toBe("typo_domain");
    expect(typo.suggestedDomain).toBe("gmail.com");
    expect(assessRecipientSyntax("c3", "not-an-email").status).toBe("invalid_syntax");
    expect(assessRecipientSyntax("c4", "karriere@hotel-berlin.de").status).toBe("ok");
  });

  it("scores high for safe_drip + clean subject/attachments and flags risky recipients", () => {
    const report = evaluateDeliverabilityShield({
      pacingMode: "safe_drip",
      subject: "Bewerbung um eine Ausbildung als Koch — Mustapha Drif",
      bodyHtml: "<p>Sehr geehrte Damen und Herren, anbei meine Unterlagen.</p>",
      selectedCount: 10,
      sentToday: 2,
      sharedAttachmentBytes: 800_000,
      attachCv: true,
      attachLetter: true,
      recipientEmails: [
        { companyId: "c1", email: "hr@hotel-a.de" },
        { companyId: "c2", email: "hr@hotel-b.de" },
      ],
      mxResults: {
        c1: { companyId: "c1", email: "hr@hotel-a.de", domain: "hotel-a.de", status: "ok" },
        c2: { companyId: "c2", email: "hr@hotel-b.de", domain: "hotel-b.de", status: "ok" },
      },
    });
    expect(report.score).toBe(100);
    expect(report.grade).toBe("excellent");
    expect(report.riskyRecipientIds).toEqual([]);

    const riskyReport = evaluateDeliverabilityShield({
      pacingMode: "standard",
      subject: "DRINGEND!!! BEWERBUNG!!!",
      bodyHtml: "<p>https://a.com https://b.com https://c.com</p>",
      selectedCount: 5,
      sentToday: 0,
      sharedAttachmentBytes: 9 * 1024 * 1024,
      attachCv: true,
      attachLetter: true,
      recipientEmails: [
        { companyId: "c1", email: "noreply@firma.de" },
      ],
    });
    expect(riskyReport.score).toBeLessThan(65);
    expect(riskyReport.grade).toBe("needs_attention");
    expect(riskyReport.riskyRecipientIds).toEqual(["c1"]);
  });
});

describe("6) Domain Interleaving", () => {
  it("separates recipients sharing the same email domain so they are never sent consecutively", () => {
    const list = [
      { id: "1", email: "filiale1@edeka.de" },
      { id: "2", email: "filiale2@edeka.de" },
      { id: "3", email: "filiale3@edeka.de" },
      { id: "4", email: "hr@lidl.de" },
      { id: "5", email: "jobs@aldi.de" },
    ];
    const interleaved = interleaveByRecipientDomain(list, (x) => x.email);
    expect(interleaved).toHaveLength(5);
    expect(new Set(interleaved.map((x) => x.id)).size).toBe(5);
    for (let i = 1; i < interleaved.length; i += 1) {
      const prevDomain = interleaved[i - 1].email.split("@")[1];
      const currDomain = interleaved[i].email.split("@")[1];
      expect(currDomain).not.toBe(prevDomain);
    }
    expect(countSharedDomainEmails(list.map((x) => x.email))).toBe(3);
  });
});
