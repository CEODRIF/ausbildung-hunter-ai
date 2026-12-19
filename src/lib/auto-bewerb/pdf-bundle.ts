/**
 * AUTO BEWERB — Unified Application PDF Bundle (`Bewerbungsmappe`).
 *
 * Merges a company's application documents into ONE cleanly ordered German
 * application PDF using `pdf-lib` (zero extra dependencies, runs purely in
 * memory with lossless object-stream packing to keep Vercel CPU/RAM and
 * Supabase Storage writes minimal).
 *
 * Canonical German order (user-mandated):
 *   1. Deckblatt       (doc_category = "deckblatt" — ONLY used in merged mode)
 *   2. Lebenslauf      (company's tailored CV PDF)
 *   3. Anschreiben     (company's tailored DIN 5008 cover letter PDF)
 *   4. Zeugnisse       (school_certificate, professional_qualification, reference, other)
 *   5. Sprachzertifikat (language_certificate)
 *
 * Design guarantees:
 *   - Separate mode NEVER includes `doc_category === "deckblatt"` files.
 *   - Supports merging both PDFs and raster images (PNG / JPEG → clean A4 page).
 *   - Any non-mergeable file (e.g. `.doc`/`.docx` or damaged encrypted PDF) is
 *     returned in `unmerged` so nothing is silently lost.
 */

export type AttachmentBundleMode = "separate" | "merged";

export const DEFAULT_ATTACHMENT_BUNDLE_MODE: AttachmentBundleMode = "separate";

export function normalizeAttachmentBundleMode(value: unknown): AttachmentBundleMode {
  return value === "merged" ? "merged" : "separate";
}

export function isDeckblattAttachment(att: { doc_category?: string | null }): boolean {
  return att.doc_category === "deckblatt";
}

/**
 * Filter user supporting attachments according to the active bundle mode.
 *
 * CRITICAL: `deckblatt` files exist EXCLUSIVELY for unified (`merged`) sending
 * and are completely hidden/excluded in normal (`separate`) mode.
 */
export function filterAttachmentsForBundleMode<T extends { doc_category?: string | null }>(
  attachments: readonly T[],
  mode: AttachmentBundleMode,
): T[] {
  if (mode === "merged") return [...attachments];
  return attachments.filter((att) => !isDeckblattAttachment(att));
}

export interface OrderedBundleBuckets<T> {
  deckblatt: T[];
  zeugnisse: T[];
  sprachzertifikat: T[];
}

/**
 * Partition supporting documents into the exact canonical buckets for merged
 * sending:
 *   - `deckblatt`        → Position 1 (before Lebenslauf)
 *   - `zeugnisse`        → Position 4 (after Anschreiben; school & professional
 *                          certificates first, then references/other)
 *   - `sprachzertifikat` → Position 5 (final section)
 */
export function orderAttachmentsForMergedBundle<
  T extends { doc_category?: string | null },
>(attachments: readonly T[]): OrderedBundleBuckets<T> {
  const deckblatt: T[] = [];
  const primaryCertificates: T[] = [];
  const otherSupporting: T[] = [];
  const sprachzertifikat: T[] = [];

  for (const att of attachments) {
    const cat = (att.doc_category ?? "other").trim();
    if (cat === "deckblatt") {
      deckblatt.push(att);
    } else if (cat === "language_certificate") {
      sprachzertifikat.push(att);
    } else if (cat === "school_certificate" || cat === "professional_qualification") {
      primaryCertificates.push(att);
    } else {
      otherSupporting.push(att);
    }
  }

  return {
    deckblatt,
    zeugnisse: [...primaryCertificates, ...otherSupporting],
    sprachzertifikat,
  };
}

/**
 * Clean, deterministic German filename for the unified application PDF.
 * Example: `Bewerbungsunterlagen_Youssef_El_Amrani.pdf`
 */
export function mergedBundlePdfFilename(candidateName?: string | null): string {
  const cleaned = (candidateName ?? "")
    .normalize("NFKC")
    .trim()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/Ä/g, "Ae")
    .replace(/Ö/g, "Oe")
    .replace(/Ü/g, "Ue")
    .replace(/ß/g, "ss")
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 60);

  return cleaned ? `Bewerbungsunterlagen_${cleaned}.pdf` : "Bewerbungsunterlagen.pdf";
}

export type MergeableDocument = {
  filename: string;
  mimeType: string;
  storagePath?: string;
  bytes: Uint8Array;
};

export interface MergedPdfInput {
  deckblatt: readonly MergeableDocument[];
  cvPdf: Uint8Array | null;
  letterPdf: Uint8Array | null;
  zeugnisse: readonly MergeableDocument[];
  sprachzertifikat: readonly MergeableDocument[];
}

export type MergedSectionKey =
  | "deckblatt"
  | "lebenslauf"
  | "anschreiben"
  | "zeugnisse"
  | "sprachzertifikat";

export interface MergedPdfResult {
  pdfBytes: Uint8Array;
  pageCount: number;
  includedSections: MergedSectionKey[];
  /** Files that could not be merged into PDF (e.g. `.doc`/`.docx`) and should
   *  stay attached separately so zero user documents are ever lost. */
  unmerged: MergeableDocument[];
}

// Standard DIN A4 in PDF points (210 × 297 mm).
const A4_WIDTH_PT = 595.28;
const A4_HEIGHT_PT = 841.89;
const IMAGE_MARGIN_PT = 24;

function isPdfBytes(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x25 && // %
    bytes[1] === 0x50 && // P
    bytes[2] === 0x44 && // D
    bytes[3] === 0x46 // F
  );
}

function isPngBytes(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  );
}

function isJpegBytes(bytes: Uint8Array): boolean {
  return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

/**
 * Merge all provided application sections into a single ordered A4 PDF in the
 * exact sequence:
 *   1. Deckblatt
 *   2. Lebenslauf
 *   3. Anschreiben
 *   4. Zeugnisse
 *   5. Sprachzertifikat
 */
export async function buildMergedApplicationPdf(
  input: MergedPdfInput,
): Promise<MergedPdfResult> {
  const { PDFDocument } = await import("pdf-lib");
  const merged = await PDFDocument.create();
  const includedSections: MergedSectionKey[] = [];
  const unmerged: MergeableDocument[] = [];

  const appendPdfBytes = async (bytes: Uint8Array): Promise<boolean> => {
    try {
      const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
      const indices = src.getPageIndices();
      if (indices.length === 0) return false;
      const pages = await merged.copyPages(src, indices);
      for (const page of pages) {
        merged.addPage(page);
      }
      return true;
    } catch {
      return false;
    }
  };

  const appendImageBytes = async (
    bytes: Uint8Array,
    fullBleed: boolean,
  ): Promise<boolean> => {
    try {
      const img = isPngBytes(bytes)
        ? await merged.embedPng(bytes)
        : isJpegBytes(bytes)
          ? await merged.embedJpg(bytes)
          : null;
      if (!img) return false;

      const margin = fullBleed ? 0 : IMAGE_MARGIN_PT;
      const maxW = A4_WIDTH_PT - margin * 2;
      const maxH = A4_HEIGHT_PT - margin * 2;
      const scale = Math.min(maxW / img.width, maxH / img.height);
      const drawW = img.width * scale;
      const drawH = img.height * scale;
      const page = merged.addPage([A4_WIDTH_PT, A4_HEIGHT_PT]);
      page.drawImage(img, {
        x: (A4_WIDTH_PT - drawW) / 2,
        y: (A4_HEIGHT_PT - drawH) / 2,
        width: drawW,
        height: drawH,
      });
      return true;
    } catch {
      return false;
    }
  };

  const appendDocuments = async (
    docs: readonly MergeableDocument[],
    section: MergedSectionKey,
    fullBleedImages: boolean,
  ) => {
    let addedAny = false;
    for (const doc of docs) {
      let ok = false;
      if (isPdfBytes(doc.bytes) || doc.mimeType === "application/pdf") {
        ok = await appendPdfBytes(doc.bytes);
      } else if (
        isPngBytes(doc.bytes) ||
        isJpegBytes(doc.bytes) ||
        doc.mimeType === "image/png" ||
        doc.mimeType === "image/jpeg"
      ) {
        ok = await appendImageBytes(doc.bytes, fullBleedImages);
      }
      if (ok) {
        addedAny = true;
      } else {
        unmerged.push(doc);
      }
    }
    if (addedAny) includedSections.push(section);
  };

  // 1. FIRST: Deckblatt (full-bleed on A4 if uploaded as PNG/JPEG)
  if (input.deckblatt.length > 0) {
    await appendDocuments(input.deckblatt, "deckblatt", true);
  }

  // 2. SECOND: Lebenslauf (tailored CV PDF)
  if (input.cvPdf && input.cvPdf.length > 0) {
    if (await appendPdfBytes(input.cvPdf)) {
      includedSections.push("lebenslauf");
    }
  }

  // 3. THIRD: Anschreiben (tailored DIN 5008 cover letter PDF)
  if (input.letterPdf && input.letterPdf.length > 0) {
    if (await appendPdfBytes(input.letterPdf)) {
      includedSections.push("anschreiben");
    }
  }

  // 4. FOURTH: Zeugnisse (school / professional certificates & references)
  if (input.zeugnisse.length > 0) {
    await appendDocuments(input.zeugnisse, "zeugnisse", false);
  }

  // 5. FIFTH: Sprachzertifikat (language certificates)
  if (input.sprachzertifikat.length > 0) {
    await appendDocuments(input.sprachzertifikat, "sprachzertifikat", false);
  }

  const pageCount = merged.getPageCount();
  const pdfBytes =
    pageCount > 0
      ? await merged.save({ useObjectStreams: true })
      : new Uint8Array(0);

  return {
    pdfBytes,
    pageCount,
    includedSections,
    unmerged,
  };
}

/** Check whether a supporting attachment is directly mergeable into a PDF. */
export function isMergeableIntoPdf(mimeType: string): boolean {
  const m = (mimeType || "").toLowerCase();
  return m === "application/pdf" || m === "image/png" || m === "image/jpeg";
}
