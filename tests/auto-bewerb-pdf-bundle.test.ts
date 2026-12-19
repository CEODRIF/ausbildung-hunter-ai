import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import {
  buildMergedApplicationPdf,
  filterAttachmentsForBundleMode,
  isDeckblattAttachment,
  mergedBundlePdfFilename,
  normalizeAttachmentBundleMode,
  orderAttachmentsForMergedBundle,
} from "@/lib/auto-bewerb/pdf-bundle";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (relPath: string) => readFileSync(`${root}/${relPath}`, "utf8");

async function makeTaggedPdf(width: number, height: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.addPage([width, height]);
  return doc.save();
}

describe("AUTO BEWERB — Unified Application PDF Bundle", () => {
  it("merges documents in the exact required order: Deckblatt -> Lebenslauf -> Anschreiben -> Zeugnisse -> Sprachzertifikat", async () => {
    // Use distinct page widths as deterministic section fingerprints.
    const deckblattBytes = await makeTaggedPdf(501, 800);
    const cvBytes = await makeTaggedPdf(502, 800);
    const letterBytes = await makeTaggedPdf(503, 800);
    const zeugnisBytes = await makeTaggedPdf(504, 800);
    const sprachBytes = await makeTaggedPdf(505, 800);

    const result = await buildMergedApplicationPdf({
      deckblatt: [
        { filename: "Deckblatt.pdf", mimeType: "application/pdf", bytes: deckblattBytes },
      ],
      cvPdf: cvBytes,
      letterPdf: letterBytes,
      zeugnisse: [
        { filename: "Abitur.pdf", mimeType: "application/pdf", bytes: zeugnisBytes },
      ],
      sprachzertifikat: [
        { filename: "Goethe_B2.pdf", mimeType: "application/pdf", bytes: sprachBytes },
      ],
    });

    expect(result.pageCount).toBe(5);
    expect(result.includedSections).toEqual([
      "deckblatt",
      "lebenslauf",
      "anschreiben",
      "zeugnisse",
      "sprachzertifikat",
    ]);
    expect(result.unmerged).toEqual([]);

    const parsed = await PDFDocument.load(result.pdfBytes);
    expect(parsed.getPageCount()).toBe(5);
    const widths = parsed.getPages().map((p) => Math.round(p.getWidth()));
    expect(widths).toEqual([501, 502, 503, 504, 505]);
  });

  it("embeds PNG Deckblatt onto DIN A4 Page 1 and preserves non-PDF .docx in unmerged", async () => {
    // Minimal valid 1x1 transparent PNG
    const tinyPng = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
      "base64",
    );
    const cvBytes = await makeTaggedPdf(595, 842);
    const fakeDocx = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);

    const result = await buildMergedApplicationPdf({
      deckblatt: [
        { filename: "Deckblatt.png", mimeType: "image/png", bytes: tinyPng },
      ],
      cvPdf: cvBytes,
      letterPdf: null,
      zeugnisse: [
        {
          filename: "Extra.docx",
          mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          storagePath: "u1/extra.docx",
          bytes: fakeDocx,
        },
      ],
      sprachzertifikat: [],
    });

    expect(result.pageCount).toBe(2);
    expect(result.includedSections).toEqual(["deckblatt", "lebenslauf"]);
    expect(result.unmerged).toHaveLength(1);
    expect(result.unmerged[0].filename).toBe("Extra.docx");
  });

  it("strictly excludes deckblatt attachments in separate mode and includes them only in merged mode", () => {
    const items = [
      { id: "1", doc_category: "deckblatt", display_name: "Deckblatt.pdf" },
      { id: "2", doc_category: "school_certificate", display_name: "Zeugnis.pdf" },
      { id: "3", doc_category: "language_certificate", display_name: "B2.pdf" },
      { id: "4", doc_category: "reference", display_name: "Praktikum.pdf" },
    ];

    expect(isDeckblattAttachment(items[0])).toBe(true);
    expect(isDeckblattAttachment(items[1])).toBe(false);

    const sep = filterAttachmentsForBundleMode(items, "separate");
    expect(sep.map((x) => x.id)).toEqual(["2", "3", "4"]);

    const merged = filterAttachmentsForBundleMode(items, "merged");
    expect(merged.map((x) => x.id)).toEqual(["1", "2", "3", "4"]);

    const buckets = orderAttachmentsForMergedBundle(merged);
    expect(buckets.deckblatt.map((x) => x.id)).toEqual(["1"]);
    expect(buckets.zeugnisse.map((x) => x.id)).toEqual(["2", "4"]);
    expect(buckets.sprachzertifikat.map((x) => x.id)).toEqual(["3"]);
  });

  it("normalizes bundle mode safely (defaults to separate) and builds clean German filenames", () => {
    expect(normalizeAttachmentBundleMode("merged")).toBe("merged");
    expect(normalizeAttachmentBundleMode("separate")).toBe("separate");
    expect(normalizeAttachmentBundleMode("anything_else")).toBe("separate");
    expect(normalizeAttachmentBundleMode(undefined)).toBe("separate");

    expect(mergedBundlePdfFilename("Youssef El Amrani")).toBe(
      "Bewerbungsunterlagen_Youssef_El_Amrani.pdf",
    );
    expect(mergedBundlePdfFilename("Müller Straße")).toBe(
      "Bewerbungsunterlagen_Mueller_Strasse.pdf",
    );
    expect(mergedBundlePdfFilename("")).toBe("Bewerbungsunterlagen.pdf");
  });

  it("wires Step 1 conditional Deckblatt UI, Step 3 exclusion, Step 6/7 views, and batch shared-doc byte cache", () => {
    const step1 = read("src/components/auto-bewerb/step1-cv.tsx");
    expect(step1).toContain("attachmentBundleMode === \"merged\"");
    expect(step1).toContain('fd.append("category", "deckblatt")');

    const step3 = read("src/components/auto-bewerb/step3-documents.tsx");
    expect(step3).toContain("!isDeckblattAttachment(a)");

    const manifest = read("src/components/auto-bewerb/attachment-manifest.tsx");
    expect(manifest).toContain("filterAttachmentsForBundleMode");
    expect(manifest).toContain("mergedBundlePdfFilename");

    const step7 = read("src/components/auto-bewerb/step7-review.tsx");
    expect(step7).toContain('createBatchAction(ids, schedule, true, undefined, "merged")');
    expect(step7).toContain('sendCompaniesAction(inputs, "merged")');
    expect(step7).toContain('scheduleCompaniesAction(Array.from(selection), formData, "merged")');

    const engine = read("src/lib/auto-bewerb/engine.ts");
    expect(engine).toContain("autoBewerbMergedPdfStoragePath");
    expect(engine).toContain("sharedDocBytesCache");
    expect(engine).toContain("buildMergedApplicationPdf");
  });
});
