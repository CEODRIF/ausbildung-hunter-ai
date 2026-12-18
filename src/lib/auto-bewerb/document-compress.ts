/**
 * Client-side smart document optimizer for Step 3 (Supporting Documents).
 *
 * Goals:
 *  - Shrink heavy scanned PDFs (e.g. phone-scanned Zeugnisse / certificates)
 *    and large photos (PNG/JPEG) right in the user's browser BEFORE upload
 *    so emails stay lightweight, pass German HR mail-server size gates, and
 *    maximize Inbox deliverability — at ZERO server CPU cost.
 *  - Preserve 100% of selectable digital text and vector sharpness: digital
 *    text PDFs are NEVER rasterized (only losslessly re-packed via pdf-lib
 *    object streams).
 *  - Safety guard: if optimization does not achieve at least a 10% real size
 *    reduction (or hits any edge case such as encrypted PDFs), the original
 *    File is returned untouched so uploads can never fail or degrade.
 *
 * Bundle invariant:
 *  - `pdf-lib` and `pdfjs-dist` are ONLY loaded via dynamic `import(...)`
 *    when a qualifying PDF is actually uploaded. Zero initial bundle impact.
 */

export type CompressionMode = "image" | "pdf_lossless" | "pdf_scanned" | "original";

export interface DocumentOptimizationResult {
  file: File;
  originalBytes: number;
  finalBytes: number;
  savedBytes: number;
  savedPercent: number;
  mode: CompressionMode;
}

export type AttachmentWeightLevel = "optimal" | "moderate" | "heavy";

export interface AttachmentWeightStatus {
  docsBytes: number;
  /** Estimated combined size including tailored CV + Cover Letter PDFs (~280 KB). */
  estimatedTotalBytes: number;
  level: AttachmentWeightLevel;
  /** 0..100 fill ratio against the 5 MB safe-deliverability ceiling. */
  meterPercent: number;
}

/** Files smaller than 120 KB are already optimal for email delivery. */
export const MIN_BYTES_TO_OPTIMIZE = 120 * 1024;

/** Minimum real reduction required before replacing the original file (10%). */
export const MIN_SAVINGS_RATIO = 0.1;

/** Max pixel dimension for images / scanned A4 pages (~165–190 DPI on A4). */
export const MAX_DOCUMENT_IMAGE_PX = 1680;

/** High-readability JPEG quality for certificates, seals, and signatures. */
export const DOCUMENT_JPEG_QUALITY = 0.82;

/** Scanned-PDF detection thresholds. */
export const SCANNED_PDF_MIN_TOTAL_BYTES = 400 * 1024;
export const SCANNED_PDF_MIN_BYTES_PER_PAGE = 220 * 1024;
export const SCANNED_PDF_MAX_PAGES = 20;
/**
 * Pages averaging >= 120 non-whitespace characters are treated as digital text
 * PDFs and are NEVER rasterized (only lossless object-stream compression runs).
 */
export const DIGITAL_PDF_MIN_CHARS_PER_PAGE = 120;

/** Deliverability thresholds for total email attachment weight. */
export const ESTIMATED_GENERATED_DOCS_BYTES = 280 * 1024;
export const SAFE_INBOX_BYTES = 3 * 1024 * 1024; // 3 MB
export const HEAVY_INBOX_BYTES = 5 * 1024 * 1024; // 5 MB

/** Evaluates how inbox-friendly the user's current supporting document set is. */
export function evaluateAttachmentWeight(
  attachments: ReadonlyArray<{ size_bytes: number }>,
): AttachmentWeightStatus {
  const docsBytes = attachments.reduce(
    (sum, item) => sum + (Number.isFinite(item.size_bytes) && item.size_bytes > 0 ? item.size_bytes : 0),
    0,
  );
  const estimatedTotalBytes = docsBytes + (docsBytes > 0 ? ESTIMATED_GENERATED_DOCS_BYTES : 0);
  const level: AttachmentWeightLevel =
    estimatedTotalBytes > HEAVY_INBOX_BYTES
      ? "heavy"
      : estimatedTotalBytes > SAFE_INBOX_BYTES
        ? "moderate"
        : "optimal";
  const meterPercent = Math.min(100, Math.round((estimatedTotalBytes / HEAVY_INBOX_BYTES) * 100));
  return { docsBytes, estimatedTotalBytes, level, meterPercent };
}

/** Pure decision helper: returns true iff candidate is at least 10% smaller. */
export function shouldUseOptimizedBytes(originalBytes: number, candidateBytes: number): boolean {
  if (originalBytes <= 0 || candidateBytes <= 100) return false;
  return candidateBytes <= originalBytes * (1 - MIN_SAVINGS_RATIO);
}

/** Pure decision helper: determines whether a PDF qualifies for scanned-page recompression. */
export function isScannedPdfCandidate(params: {
  totalBytes: number;
  pageCount: number;
  avgCharsPerPage: number;
}): boolean {
  if (params.pageCount < 1 || params.pageCount > SCANNED_PDF_MAX_PAGES) return false;
  if (params.totalBytes < SCANNED_PDF_MIN_TOTAL_BYTES) return false;
  const bytesPerPage = params.totalBytes / params.pageCount;
  if (bytesPerPage < SCANNED_PDF_MIN_BYTES_PER_PAGE) return false;
  return params.avgCharsPerPage < DIGITAL_PDF_MIN_CHARS_PER_PAGE;
}

/** Computes target canvas dimensions bounded by `maxDimension` without upscaling. */
export function computeBoundedDimensions(
  width: number,
  height: number,
  maxDimension: number = MAX_DOCUMENT_IMAGE_PX,
): { width: number; height: number } {
  if (width <= 0 || height <= 0) return { width: 1, height: 1 };
  const longest = Math.max(width, height);
  if (longest <= maxDimension) {
    return { width: Math.round(width), height: Math.round(height) };
  }
  const ratio = maxDimension / longest;
  return {
    width: Math.max(1, Math.round(width * ratio)),
    height: Math.max(1, Math.round(height * ratio)),
  };
}

/** Replaces `.png` / `.jpeg` extension with `.jpg` when re-encoded as JPEG. */
export function toJpgFileName(name: string): string {
  const trimmed = name.trim() || "document.jpg";
  if (/\.(png|jpe?g)$/i.test(trimmed)) {
    return trimmed.replace(/\.(png|jpe?g)$/i, ".jpg");
  }
  return `${trimmed}.jpg`;
}

function makeUnchangedResult(file: File): DocumentOptimizationResult {
  return {
    file,
    originalBytes: file.size,
    finalBytes: file.size,
    savedBytes: 0,
    savedPercent: 0,
    mode: "original",
  };
}

function makeOptimizedResult(
  file: File,
  originalBytes: number,
  mode: Exclude<CompressionMode, "original">,
): DocumentOptimizationResult {
  const savedBytes = Math.max(0, originalBytes - file.size);
  const savedPercent = originalBytes > 0 ? Math.round((savedBytes / originalBytes) * 100) : 0;
  return {
    file,
    originalBytes,
    finalBytes: file.size,
    savedBytes,
    savedPercent,
    mode,
  };
}

function canvasToJpegBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), "image/jpeg", quality);
  });
}

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

async function optimizeImageFile(file: File): Promise<DocumentOptimizationResult> {
  if (typeof document === "undefined") return makeUnchangedResult(file);
  const img = await loadImageFromFile(file);
  const { width, height } = computeBoundedDimensions(
    img.naturalWidth || img.width,
    img.naturalHeight || img.height,
    MAX_DOCUMENT_IMAGE_PX,
  );
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return makeUnchangedResult(file);

  // Fill white behind transparent PNGs so certificates stay clean in JPEG.
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, width, height);

  const blob = await canvasToJpegBlob(canvas, DOCUMENT_JPEG_QUALITY);
  // Release GPU/canvas backing store promptly.
  canvas.width = 0;
  canvas.height = 0;

  if (!blob || !shouldUseOptimizedBytes(file.size, blob.size)) {
    return makeUnchangedResult(file);
  }

  const optimized = new File([blob], toJpgFileName(file.name), {
    type: "image/jpeg",
    lastModified: file.lastModified,
  });
  return makeOptimizedResult(optimized, file.size, "image");
}

async function optimizePdfFile(file: File): Promise<DocumentOptimizationResult> {
  const rawBytes = new Uint8Array(await file.arrayBuffer());
  const originalBytes = rawBytes.byteLength;

  // Step 1: Always attempt fast, 100% lossless pdf-lib object-stream repacking.
  const { PDFDocument } = await import("pdf-lib");
  let losslessBytes: Uint8Array | null = null;
  let pageCount = 0;
  try {
    const srcDoc = await PDFDocument.load(rawBytes, {
      ignoreEncryption: false,
      updateMetadata: false,
    });
    pageCount = srcDoc.getPageCount();
    const repacked = await srcDoc.save({
      useObjectStreams: true,
      addDefaultPage: false,
      updateFieldAppearances: false,
    });
    if (repacked.byteLength > 100) {
      losslessBytes = repacked;
    }
  } catch {
    // Password-protected or non-standard PDF — leave untouched.
    return makeUnchangedResult(file);
  }

  let bestBytes: Uint8Array = rawBytes;
  let bestMode: CompressionMode = "original";
  if (losslessBytes && shouldUseOptimizedBytes(originalBytes, losslessBytes.byteLength)) {
    bestBytes = losslessBytes;
    bestMode = "pdf_lossless";
  }

  // Step 2: Check whether this is a heavy scanned/image PDF (no digital text loss).
  const currentBytes = bestBytes.byteLength;
  const couldBeScanned =
    typeof document !== "undefined" &&
    pageCount >= 1 &&
    pageCount <= SCANNED_PDF_MAX_PAGES &&
    currentBytes >= SCANNED_PDF_MIN_TOTAL_BYTES &&
    currentBytes / pageCount >= SCANNED_PDF_MIN_BYTES_PER_PAGE;

  if (couldBeScanned) {
    let pdfProxy: import("pdfjs-dist").PDFDocumentProxy | null = null;
    try {
      // Load worker module first (same main-thread deterministic pattern as letter-pdf-preview).
      await import("pdfjs-dist/build/pdf.worker.min.mjs");
      const pdfjs = await import("pdfjs-dist");
      pdfProxy = await pdfjs.getDocument({
        data: rawBytes.slice(),
        isEvalSupported: false,
        standardFontDataUrl: "/pdfjs/standard_fonts/",
        useSystemFonts: false,
      }).promise;

      const sampleCount = Math.min(pdfProxy.numPages, 5);
      let sampledChars = 0;
      for (let i = 1; i <= sampleCount; i++) {
        const page = await pdfProxy.getPage(i);
        const textContent = await page.getTextContent();
        for (const item of textContent.items) {
          if ("str" in item && typeof item.str === "string") {
            sampledChars += item.str.replace(/\s+/g, "").length;
          }
        }
      }
      const avgCharsPerPage = sampleCount > 0 ? sampledChars / sampleCount : 0;

      if (
        isScannedPdfCandidate({
          totalBytes: currentBytes,
          pageCount: pdfProxy.numPages,
          avgCharsPerPage,
        })
      ) {
        const rebuilt = await PDFDocument.create();
        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d");

        if (ctx) {
          for (let i = 1; i <= pdfProxy.numPages; i++) {
            const page = await pdfProxy.getPage(i);
            const baseViewport = page.getViewport({ scale: 1 });
            const longestBase = Math.max(baseViewport.width, baseViewport.height);
            // Target ~1650px on the longest edge (~195 DPI for A4), capped at 2.2x.
            const renderScale = Math.min(2.2, Math.max(1.25, MAX_DOCUMENT_IMAGE_PX / Math.max(1, longestBase)));
            const renderViewport = page.getViewport({ scale: renderScale });

            canvas.width = Math.max(1, Math.round(renderViewport.width));
            canvas.height = Math.max(1, Math.round(renderViewport.height));
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, canvas.width, canvas.height);

            await page.render({
              canvas,
              canvasContext: ctx,
              viewport: renderViewport,
            }).promise;

            const jpgBlob = await canvasToJpegBlob(canvas, 0.8);
            if (!jpgBlob) throw new Error("Canvas JPEG encoding failed");
            const jpgBytes = new Uint8Array(await jpgBlob.arrayBuffer());
            const embedded = await rebuilt.embedJpg(jpgBytes);
            // Preserve exact original page dimensions in PDF points (e.g. DIN A4).
            const outPage = rebuilt.addPage([baseViewport.width, baseViewport.height]);
            outPage.drawImage(embedded, {
              x: 0,
              y: 0,
              width: baseViewport.width,
              height: baseViewport.height,
            });
          }

          canvas.width = 0;
          canvas.height = 0;

          const scannedBytes = await rebuilt.save({
            useObjectStreams: true,
            addDefaultPage: false,
            updateFieldAppearances: false,
          });
          if (
            scannedBytes.byteLength < bestBytes.byteLength &&
            shouldUseOptimizedBytes(originalBytes, scannedBytes.byteLength)
          ) {
            bestBytes = scannedBytes;
            bestMode = "pdf_scanned";
          }
        }
      }
    } catch {
      // Fall back safely to losslessBytes or originalBytes.
    } finally {
      if (pdfProxy) {
        await pdfProxy.destroy().catch(() => undefined);
      }
    }
  }

  if (bestMode === "original") {
    return makeUnchangedResult(file);
  }

  const copy = new Uint8Array(bestBytes.byteLength);
  copy.set(bestBytes);
  const optimized = new File([copy.buffer], file.name, {
    type: "application/pdf",
    lastModified: file.lastModified,
  });
  return makeOptimizedResult(optimized, originalBytes, bestMode);
}

/**
 * Optimizes a single supporting document client-side before uploading to Step 3.
 * Never throws: any unexpected failure cleanly returns the original file.
 */
export async function optimizeSupportingDocument(file: File): Promise<DocumentOptimizationResult> {
  if (file.size < MIN_BYTES_TO_OPTIMIZE) {
    return makeUnchangedResult(file);
  }

  const lowerName = file.name.toLowerCase();
  const mime = (file.type || "").toLowerCase();

  try {
    if (
      mime === "image/jpeg" ||
      mime === "image/png" ||
      lowerName.endsWith(".jpg") ||
      lowerName.endsWith(".jpeg") ||
      lowerName.endsWith(".png")
    ) {
      return await optimizeImageFile(file);
    }

    if (mime === "application/pdf" || lowerName.endsWith(".pdf")) {
      return await optimizePdfFile(file);
    }
  } catch {
    // Graceful fallback — never block an upload due to browser compression issues.
  }

  return makeUnchangedResult(file);
}
