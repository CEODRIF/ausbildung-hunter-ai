import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { PDFDocument, StandardFonts } from "pdf-lib";
import {
  computeBoundedDimensions,
  evaluateAttachmentWeight,
  isScannedPdfCandidate,
  optimizeSupportingDocument,
  shouldUseOptimizedBytes,
  toJpgFileName,
} from "@/lib/auto-bewerb/document-compress";

describe("Step 3 smart supporting-document optimizer", () => {
  it("keeps pdf-lib and pdfjs-dist lazy-loaded (zero static top-level imports)", () => {
    const src = readFileSync(
      resolve(process.cwd(), "src/lib/auto-bewerb/document-compress.ts"),
      "utf8",
    );
    expect(src).not.toMatch(/^import\s+[^type].*from\s+["']pdf-lib["']/m);
    expect(src).not.toMatch(/^import\s+[^type].*from\s+["']pdfjs-dist["']/m);
    expect(src).toContain('import("pdf-lib")');
    expect(src).toContain('import("pdfjs-dist")');
  });

  it("enforces the 10% minimum reduction safety guard", () => {
    expect(shouldUseOptimizedBytes(1_000_000, 850_000)).toBe(true);
    expect(shouldUseOptimizedBytes(1_000_000, 900_000)).toBe(true);
    expect(shouldUseOptimizedBytes(1_000_000, 950_000)).toBe(false);
    expect(shouldUseOptimizedBytes(1_000_000, 50)).toBe(false);
    expect(shouldUseOptimizedBytes(0, 0)).toBe(false);
  });

  it("distinguishes scanned PDFs from digital text PDFs without ever rasterizing text docs", () => {
    // Scanned Zeugnisse PDF: 2.0 MB over 3 pages, almost no selectable text
    expect(
      isScannedPdfCandidate({
        totalBytes: 2_000_000,
        pageCount: 3,
        avgCharsPerPage: 12,
      }),
    ).toBe(true);

    // Digital text PDF: 2.0 MB over 3 pages, rich selectable text -> NEVER rasterize
    expect(
      isScannedPdfCandidate({
        totalBytes: 2_000_000,
        pageCount: 3,
        avgCharsPerPage: 480,
      }),
    ).toBe(false);

    // Already lightweight PDF (< 220 KB/page) -> leave untouched
    expect(
      isScannedPdfCandidate({
        totalBytes: 300_000,
        pageCount: 3,
        avgCharsPerPage: 0,
      }),
    ).toBe(false);

    // Huge 40-page book -> bounded by max page guard so mobile browsers stay responsive
    expect(
      isScannedPdfCandidate({
        totalBytes: 15_000_000,
        pageCount: 40,
        avgCharsPerPage: 0,
      }),
    ).toBe(false);
  });

  it("computes bounded image dimensions preserving aspect ratio without upscaling", () => {
    expect(computeBoundedDimensions(4000, 3000, 1680)).toEqual({
      width: 1680,
      height: 1260,
    });
    expect(computeBoundedDimensions(1200, 900, 1680)).toEqual({
      width: 1200,
      height: 900,
    });
  });

  it("normalizes PNG/JPEG extensions cleanly to .jpg", () => {
    expect(toJpgFileName("zeugnis.PNG")).toBe("zeugnis.jpg");
    expect(toJpgFileName("scan.jpeg")).toBe("scan.jpg");
    expect(toJpgFileName("photo")).toBe("photo.jpg");
  });

  it("evaluates Inbox attachment weight levels accurately", () => {
    expect(evaluateAttachmentWeight([]).level).toBe("optimal");
    expect(evaluateAttachmentWeight([{ size_bytes: 900_000 }]).level).toBe("optimal");
    expect(evaluateAttachmentWeight([{ size_bytes: 3_200_000 }]).level).toBe("moderate");
    expect(evaluateAttachmentWeight([{ size_bytes: 5_100_000 }]).level).toBe("heavy");
  });

  it("leaves small files and Word documents completely untouched", async () => {
    const smallPdf = new File([new Uint8Array(40_000)], "small.pdf", {
      type: "application/pdf",
    });
    const resSmall = await optimizeSupportingDocument(smallPdf);
    expect(resSmall.mode).toBe("original");
    expect(resSmall.file).toBe(smallPdf);

    const docx = new File([new Uint8Array(600_000)], "certificate.docx", {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    });
    const resDocx = await optimizeSupportingDocument(docx);
    expect(resDocx.mode).toBe("original");
    expect(resDocx.file).toBe(docx);
  });

  it("falls back safely to the original file if a PDF is corrupted or unreadable", async () => {
    const corrupt = new File([new Uint8Array(250_000).fill(65)], "broken.pdf", {
      type: "application/pdf",
    });
    const res = await optimizeSupportingDocument(corrupt);
    expect(res.mode).toBe("original");
    expect(res.file).toBe(corrupt);
    expect(res.savedBytes).toBe(0);
  });

  it("losslessly compresses an unoptimized multi-page PDF without losing pages", async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    // Create 18 text-heavy pages saved WITHOUT object streams so object-stream
    // repacking measurably shrinks the PDF while preserving all text & pages.
    for (let i = 0; i < 18; i++) {
      const page = doc.addPage([595, 842]);
      for (let line = 0; line < 32; line++) {
        page.drawText(
          `Zeugnis Seite ${i + 1} - Zeile ${line + 1}: Sehr gute Leistungen in Mathematik, Deutsch und Pflege.`,
          { x: 40, y: 800 - line * 22, size: 11, font },
        );
      }
    }
    const raw = await doc.save({ useObjectStreams: false });
    // Only assert lossless shrink if raw exceeds MIN_BYTES_TO_OPTIMIZE; pad with
    // harmless trailing PDF comment if needed so we exercise the real pdf-lib path.
    const padding = new TextEncoder().encode(`\n%${"x".repeat(160_000)}\n`);
    const bloated = new Uint8Array(raw.byteLength + padding.byteLength);
    bloated.set(raw, 0);
    bloated.set(padding, raw.byteLength);

    const inputFile = new File([bloated], "zeugnisse.pdf", {
      type: "application/pdf",
    });
    const res = await optimizeSupportingDocument(inputFile);
    expect(res.mode).toBe("pdf_lossless");
    expect(res.finalBytes).toBeLessThan(res.originalBytes);
    expect(res.savedPercent).toBeGreaterThanOrEqual(10);

    const reloaded = await PDFDocument.load(new Uint8Array(await res.file.arrayBuffer()));
    expect(reloaded.getPageCount()).toBe(18);
  });
});
