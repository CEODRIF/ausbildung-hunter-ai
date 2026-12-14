/**
 * AUTO BEWERB — A4 CV document renderer (functional tests).
 *
 * `generateCvPdf` renders the saved CvDocument to a real PDF in the
 * ATS-friendly "ATS Klassisch" layout (src/lib/auto-bewerb/cv-pdf.ts):
 *
 *   - ONE column, strict top-to-bottom reading order — no side columns,
 *     tables or multi-column grids, so a parser reads the text exactly in
 *     the order a human does
 *   - NO icons / vector glyphs: the contact line is plain text
 *     ("E-Mail: …   |   Telefon: …   |   Wohnort: …"), the personal facts are
 *     labelled the same way ("Geburtsdatum:", "Staatsangehörigkeit:",
 *     "Verfügbarkeit:" unless the value already reads "Verfügbar …")
 *   - dark-navy ACCENT (#1e3a5f) name, UPPERCASE bold section headings with
 *     a grey hairline, a 1pt full-width header divider; INK (#111827) entry
 *     titles + labels, BODY (#1f2937) text, META (#4b5563) title / dates /
 *     "Organisation, Ort", RULE (#9ca3af) hairlines, separators, photo frame
 *   - entries: bold title with the date range right-aligned on the first
 *     title baseline, "Organisation, Ort" on the next line, then
 *     single-column "•" bullets
 *   - skills and languages as wrapped inline lists ("  •  "-separated,
 *     languages as bold "Sprache: " + level); certificates one bullet each
 *   - the photo top-right, aspect preserved, plain rectangle with a thin
 *     0.6pt RULE-colored stroked frame (no rounded corners)
 *
 * The ONE-PAGE POLICY: the renderer measures the whole document and picks
 * the most comfortable density tier that fits exactly one A4 page — nothing
 * is ever removed to save space. If even the densest readable tier
 * overflows (the longCv fixture: 14 jobs × 5 bullets), the render throws
 * CvPdfOverflowError — an explicit, actionable validation error. Only
 * callers that opt in with `allowMultiPage: true` get the legacy overflow
 * rendering (running header + subtle page numbers, EVERY entry kept).
 *
 * The preview and the PDF export serve the SAME bytes, so the document
 * contract verified here holds for both: true A4 page size, exactly one page
 * for realistic profiles, the embedded photograph (when present),
 * preservation of every verified candidate fact, and German characters
 * (ä ö ü ß) without rendering errors.
 *
 * The layout assertions parse the PDF content stream (text runs with their
 * exact x/y positions, fonts, fill colors, stroked rules/frames and the image
 * placement matrix) — they verify the actual geometry, not just the presence
 * of text.
 */
import { readFileSync } from "node:fs";
import { deflateSync, inflateSync } from "node:zlib";
import { beforeAll, describe, expect, it } from "vitest";
import { PDFDocument, StandardFonts, type PDFFont } from "pdf-lib";
import * as cvPdfModule from "@/lib/auto-bewerb/cv-pdf";
import { CvPdfOverflowError, cvPdfFilename, generateCvPdf } from "@/lib/auto-bewerb/cv-pdf";
import {
  cvEmpty,
  emptyEducation,
  emptyExperience,
  emptyProject,
  type CvDocument,
} from "@/lib/templates/cv";
import { defaultCvCustomization } from "@/lib/templates/cv-customization";

/* Layout constants — mirror the tiers in src/lib/auto-bewerb/cv-pdf.ts. */
const A4_WIDTH = 595.28;
const A4_HEIGHT = 841.89;
const MM = 72 / 25.4;
/** comfortable tier margins (the largest tier a lean profile uses). */
const MARGIN_X = 15 * MM;
const MARGIN_TOP = 14 * MM;
const RIGHT = A4_WIDTH - MARGIN_X;
/** densest tier margins — the outer bound every run must respect. */
const OUTER_LEFT = 9 * MM - 1.5;
const OUTER_RIGHT = A4_WIDTH - 9 * MM + 1.5;

/** Comfortable tier typography (sizes in pt, line-heights as factors). */
const T1 = {
  name: 22, nameLh: 1.15, title: 11.5, contact: 9, contactLh: 1.5,
  heading: 10.5, headingLh: 1.2, headingPadB: 2.5,
  entry: 10.5, entryLh: 1.3, base: 9.5, sub: 9.5, subLh: 1.35,
  bulletIndent: 11, photoW: 92, photoH: 115, photoGap: 18, headerRuleGap: 9,
};

/** Baseline offset inside a line box (renderer's firstBaseline, 0.72 em ascent). */
const baselineOffset = (size: number, lh: number): number => (size * lh - size) / 2 + size * 0.72;

const near = (a: number, b: number, tol: number): boolean => Math.abs(a - b) <= tol;

/** Smallest valid 1×1 PNG (data-URI) — the schema only accepts data: images. */
const TINY_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

/* ------------------------------------------------------------------ */
/* Test photo with KNOWN dimensions (solid-color PNG, generated here) */
/* ------------------------------------------------------------------ */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

/** Solid RGB PNG with exact pixel dimensions, as a data URL. */
function photoPngDataUrl(w: number, h: number): string {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type: truecolor RGB
  const raw = Buffer.alloc(h * (1 + w * 3));
  for (let y = 0; y < h; y += 1) {
    const row = y * (1 + w * 3);
    raw[row] = 0; // filter: none
    for (let x = 0; x < w; x += 1) {
      raw[row + 1 + x * 3] = 120;
      raw[row + 2 + x * 3] = 100;
      raw[row + 3 + x * 3] = 80;
    }
  }
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
  return `data:image/png;base64,${png.toString("base64")}`;
}

/* ------------------------------------------------------------------ */
/* Content-stream parsing (positions, fonts, colors, image placement) */
/* ------------------------------------------------------------------ */

function pageStream(pdf: PDFDocument, pageIndex: number): string {
  const node = pdf.getPage(pageIndex).node as unknown as { Contents: () => unknown };
  const arr = node.Contents() as unknown as { size: () => number; get: (i: number) => unknown };
  const ctx = (pdf as unknown as { context: { lookup: (r: unknown) => unknown } }).context;
  let stream = "";
  for (let i = 0; i < arr.size(); i += 1) {
    const item = arr.get(i);
    const s =
      item && typeof item === "object" && (item as { constructor?: { name?: string } }).constructor?.name === "PDFRef"
        ? ctx.lookup(item)
        : item;
    const raw = (s as { getContents: () => Uint8Array }).getContents();
    try {
      stream += inflateSync(raw).toString("latin1");
    } catch {
      stream += Buffer.from(raw).toString("latin1");
    }
  }
  return stream;
}

/** Standard 14 fonts use WinAnsiEncoding — map the 0x80–0x9F block. */
const WINANSI: Record<number, string> = {
  0x80: "€", 0x82: "‘", 0x83: "‚", 0x84: "„", 0x85: "…", 0x86: "†", 0x87: "‡",
  0x88: "ˆ", 0x89: "‰", 0x8a: "Š", 0x8b: "‹", 0x8c: "Œ", 0x8e: "Ž", 0x91: "‘",
  0x92: "’", 0x93: "“", 0x94: "”", 0x95: "•", 0x96: "–", 0x97: "—", 0x98: "˜",
  0x99: "™", 0x9a: "š", 0x9b: "›", 0x9c: "œ", 0x9e: "ž", 0x9f: "Ÿ",
};

function decodeWinAnsiHex(hex: string): string {
  const buf = Buffer.from(hex, "hex");
  let out = "";
  for (const b of buf) out += b >= 0x80 && b <= 0x9f && WINANSI[b] ? WINANSI[b] : String.fromCharCode(b);
  return out;
}

interface TextRun {
  x: number;
  y: number;
  size: number;
  font: string;
  text: string;
  /** Fill color (rgb 0–1) active for the run, when present in the stream. */
  color: [number, number, number] | null;
}

function pageTextRuns(pdf: PDFDocument, pageIndex: number): TextRun[] {
  const stream = pageStream(pdf, pageIndex);
  const runs: TextRun[] = [];
  for (const block of stream.matchAll(/BT([\s\S]*?)ET/g)) {
    const body = block[1];
    const font = body.match(/\/(Helvetica[^ ]*|Times[^ ]*) ([\d.]+) Tf/);
    const pos = body.match(/1 0 0 1 ([\d.]+) ([\d.]+) Tm/);
    const hex = body.match(/<([0-9A-Fa-f]+)> Tj/);
    if (!pos || !hex) continue;
    const colorMatch = body.match(/([0-9.]+) ([0-9.]+) ([0-9.]+) rg/);
    runs.push({
      x: Number(pos[1]),
      y: Number(pos[2]),
      size: font ? Number(font[2]) : 0,
      font: font?.[1] ?? "",
      text: decodeWinAnsiHex(hex[1]),
      color: colorMatch ? [Number(colorMatch[1]), Number(colorMatch[2]), Number(colorMatch[3])] : null,
    });
  }
  return runs;
}

const pageText = (pdf: PDFDocument, pageIndex: number): string =>
  pageTextRuns(pdf, pageIndex).map((r) => r.text).join(" ");

/** All text of the document, space-joined — line wrapping re-assembles the
 *  original strings exactly (wraps happen at word boundaries). */
const fullText = (pdf: PDFDocument): string => {
  const parts: string[] = [];
  for (let i = 0; i < pdf.getPageCount(); i += 1) parts.push(pageText(pdf, i));
  return parts.join(" ");
};

/** The `w 0 0 h x y cm` image placement matrix of the (single) photo. */
function imagePlacement(stream: string): { x: number; y: number; w: number; h: number } | null {
  const m = stream.match(
    /1 0 0 1 ([\d.]+) ([\d.]+) cm\s*1 0 0 1 0 0 cm\s*([\d.]+) 0 0 ([\d.]+) 0 0 cm\s*1 0 0 1 0 0 cm\s*\/Image-/,
  );
  return m ? { x: Number(m[1]), y: Number(m[2]), w: Number(m[3]), h: Number(m[4]) } : null;
}

/* ------------------------------------------------------------------ */
/* Fixtures + scratch fonts for width math                            */
/* ------------------------------------------------------------------ */

function baseCv(): CvDocument {
  const cv = cvEmpty();
  cv.personal = {
    ...cv.personal,
    fullName: "Mustapha Drif",
    professionalTitle: "Fachinformatiker — Bewerbung bei Tech GmbH",
    email: "mustapha.drif@example.de",
    phone: "+49 151 23456789",
    location: "Düsseldorf, Deutschland",
    nationality: "deutscher",
  };
  cv.summary =
    "Motivierter Fachinformatiker mit Erfahrung in Systemintegration und Netzwerktechnik — zuverlässig, strukturiert, teamfähig.";
  cv.skills = ["Java", "Netzwerktechnik", "Systemintegration", "Kubernetes", "Bewerbung"];
  cv.languages = [
    { id: "l1", language: "Deutsch", level: "verhandlungssicher" },
    { id: "l2", language: "Englisch", level: "sehr gut" },
  ];
  return cv;
}

/** A realistic, content-rich profile (every section filled) — the shape of
 *  a real AUTO BEWERB CV and the "must fit one page" test case. */
function richCv(): CvDocument {
  const cv = baseCv();
  cv.personal = {
    ...cv.personal,
    professionalTitle: "Fachinformatiker für Systemintegration — Bewerbung bei Henkel",
    linkedin: "linkedin.com/in/mustapha-drif",
    website: "www.mustapha-drif.de",
    dateOfBirth: "04.06.2007",
    availability: "ab 01.09.2026",
  };
  const e1 = emptyExperience();
  e1.jobTitle = "Praktikant Kältetechnik";
  e1.company = "Kältebau Nord GmbH";
  e1.location = "Hamburg";
  e1.start = "06/2025";
  e1.end = "08/2025";
  e1.responsibilities = ["Montage von Heizungsanlagen", "Wartung der IT-Infrastruktur", "Erfassung von Schaltplänen"];
  e1.achievements = ["Eigenständige Abnahme einer Anlage"];
  const e2 = emptyExperience();
  e2.jobTitle = "Auszubildender Fachinformatiker";
  e2.company = "Tech Süd AG";
  e2.location = "Düsseldorf";
  e2.start = "09/2023";
  e2.isCurrent = true;
  e2.responsibilities = ["Systemintegration kleiner Netzwerke", "Support der Endanwender"];
  cv.experience = [e1, e2];
  const ed1 = emptyEducation();
  ed1.degree = "Abitur — Gymnasium";
  ed1.institution = "Berthold-Brecht-Schule";
  ed1.location = "Düsseldorf";
  ed1.start = "2022";
  ed1.end = "2025";
  ed1.description = "Fächer: Mathematik, Informatik, Physik.";
  const ed2 = emptyEducation();
  ed2.degree = "Schulvorbereitung";
  ed2.institution = "Realschule";
  ed2.location = "Düsseldorf";
  ed2.end = "2022";
  cv.education = [ed1, ed2];
  cv.skills = ["Java", "Netzwerktechnik", "Systemintegration", "Kubernetes", "Linux", "Bewerbung", "Schaltpläne lesen", "Teamarbeit"];
  cv.languages = [
    { id: "l1", language: "Deutsch", level: "verhandlungssicher" },
    { id: "l2", language: "Englisch", level: "sehr gut" },
    { id: "l3", language: "Arabisch", level: "Muttersprache" },
  ];
  cv.certificates = [
    { id: "c1", name: "IT-Support-Zertifikat", issuer: "Tech Süd AG", date: "2025", description: "" },
    { id: "c2", name: "Kältetechnik-Grundkurs", issuer: "Kältebau Nord", date: "2025", description: "" },
    { id: "c3", name: "Erste Hilfe", issuer: "DRK", date: "2024", description: "" },
  ];
  const p1 = emptyProject();
  p1.name = "Heimnetzwerk";
  p1.role = "Eigenbau";
  p1.date = "2024";
  p1.description = "Aufbau und Konfiguration eines Heimnetzwerks.";
  p1.technologies = "Linux, VLAN, DNS";
  const p2 = emptyProject();
  p2.name = "Schul-Wiki";
  p2.role = "Entwicklung";
  p2.date = "2023";
  p2.description = "Dokumentation der Schul-IT.";
  p2.technologies = "Markdown";
  cv.projects = [p1, p2];
  cv.interests = ["IT-Projekte", "Fußball", "Musik"];
  return cv;
}

/** Long CV that overflows even the densest tier (shared by several tests). */
function longCv(): CvDocument {
  const cv = richCv();
  cv.summary = "Langes Profil. ";
  const entries = Array.from({ length: 14 }, (_, i) => {
    const e = emptyExperience();
    e.jobTitle = `Systemadministrator (${i + 1})`;
    e.company = `Firma ${i + 1} GmbH`;
    e.location = "Berlin";
    e.start = "2020";
    e.end = "2024";
    e.responsibilities = Array.from({ length: 5 }, (_, j) => `Verantwortungsbereich ${j + 1}: Wartung, Betrieb und Ausweitung der IT-Infrastruktur inklusive Netzwerk, Server und Endgeräte.`);
    return e;
  });
  cv.experience = entries;
  return cv;
}

let helvetica: PDFFont;
let helveticaBold: PDFFont;
let helveticaOblique: PDFFont;

beforeAll(async () => {
  const doc = await PDFDocument.create();
  helvetica = await doc.embedFont(StandardFonts.Helvetica);
  helveticaBold = await doc.embedFont(StandardFonts.HelveticaBold);
  helveticaOblique = await doc.embedFont(StandardFonts.HelveticaOblique);
});

/** Rendered width of a run (exact font metrics, per embedded font family). */
function runWidth(run: TextRun): number {
  const font = run.font.startsWith("Helvetica-Bold")
    ? helveticaBold
    : run.font.startsWith("Helvetica-Oblique")
      ? helveticaOblique
      : helvetica;
  return font.widthOfTextAtSize(run.text, run.size);
}

function hasImage(bytes: Uint8Array): boolean {
  return new TextDecoder("latin1").decode(bytes).includes("/Image");
}


const colorOf = (run: TextRun): [number, number, number] | null => run.color;

/** Approximate RGB comparison (pdf-lib serialises with many decimals). */
const closeColor = (c: [number, number, number] | null, target: [number, number, number]): boolean =>
  Boolean(c) &&
  Math.abs(c![0] - target[0]) < 0.01 &&
  Math.abs(c![1] - target[1]) < 0.01 &&
  Math.abs(c![2] - target[2]) < 0.01;

/** The ATS palette (cv-pdf.ts). */
const C_ACCENT: [number, number, number] = [30 / 255, 58 / 255, 95 / 255]; // #1e3a5f
const C_INK: [number, number, number] = [17 / 255, 24 / 255, 39 / 255]; // #111827
const C_BODY: [number, number, number] = [31 / 255, 41 / 255, 55 / 255]; // #1f2937
const C_META: [number, number, number] = [75 / 255, 85 / 255, 99 / 255]; // #4b5563
const C_RULE: [number, number, number] = [156 / 255, 163 / 255, 175 / 255]; // #9ca3af

const isBold = (r: TextRun): boolean => r.font.startsWith("Helvetica-Bold");
const isOblique = (r: TextRun): boolean => r.font.startsWith("Helvetica-Oblique");

/** A stroked straight line (drawLine): color, width, endpoints. */
interface StrokeLine {
  color: [number, number, number];
  width: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

function strokeLines(stream: string): StrokeLine[] {
  const out: StrokeLine[] = [];
  const re =
    /q\s*([\d.]+) ([\d.]+) ([\d.]+) RG\s*([\d.]+) w\s*\[\] 0 d\s*([\d.]+) ([\d.]+) m\s*[\d.]+ [\d.]+ m\s*([\d.]+) ([\d.]+) l\s*S\s*Q/g;
  for (const m of stream.matchAll(re)) {
    out.push({
      color: [Number(m[1]), Number(m[2]), Number(m[3])],
      width: Number(m[4]),
      x0: Number(m[5]),
      y0: Number(m[6]),
      x1: Number(m[7]),
      y1: Number(m[8]),
    });
  }
  return out;
}

/** A stroked rectangle (drawRectangle with border only), in page coords. */
interface StrokeRect {
  color: [number, number, number];
  width: number;
  x: number;
  y: number;
  w: number;
  h: number;
  filled: boolean;
}

function strokeRects(stream: string): StrokeRect[] {
  const out: StrokeRect[] = [];
  const re =
    /q\s*(?:([\d.]+) ([\d.]+) ([\d.]+) rg\s*)?([\d.]+) ([\d.]+) ([\d.]+) RG\s*([\d.]+) w\s*\[\] 0 d\s*1 0 0 1 ([\d.]+) ([\d.]+) cm\s*(?:1 0 0 1 0 0 cm\s*)*0 0 m\s*0 ([\d.]+) l\s*([\d.]+) ([\d.]+) l\s*([\d.]+) 0 l\s*h\s*(S|B|f)\s*Q/g;
  for (const m of stream.matchAll(re)) {
    const h = Number(m[10]);
    const w = Number(m[11]);
    // the four corners must form an axis-aligned rectangle
    if (Number(m[12]) !== h || Number(m[13]) !== w) continue;
    out.push({
      color: [Number(m[4]), Number(m[5]), Number(m[6])],
      width: Number(m[7]),
      x: Number(m[8]),
      y: Number(m[9]),
      w,
      h,
      filled: m[14] !== "S" || m[1] !== undefined,
    });
  }
  return out;
}

/** The content stream WITHOUT the text objects (vector graphics only). */
const graphicsOnly = (stream: string): string => stream.replace(/BT[\s\S]*?ET/g, "");

/** One visual line of the page: runs sharing a baseline, left → right. */
interface Line {
  y: number;
  runs: TextRun[];
  text: string;
}

/**
 * ATS reading order: runs sorted top → bottom, then left → right, grouped
 * into lines. Adjacent runs (no gap) are concatenated directly, visually
 * separated runs (e.g. the right-aligned date) with a single space.
 */
function readingLines(runs: TextRun[]): Line[] {
  const sorted = [...runs].sort((a, b) => (Math.abs(a.y - b.y) < 0.5 ? a.x - b.x : b.y - a.y));
  const lines: Line[] = [];
  for (const r of sorted) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(last.y - r.y) < 0.5) last.runs.push(r);
    else lines.push({ y: r.y, runs: [r], text: "" });
  }
  for (const ln of lines) {
    ln.runs.sort((a, b) => a.x - b.x);
    ln.text = ln.runs
      .map((r, i) => {
        if (i === 0) return r.text;
        const prev = ln.runs[i - 1];
        const gap = r.x - (prev.x + runWidth(prev));
        return (gap > 1 ? " " : "") + r.text;
      })
      .join("");
  }
  return lines;
}

const readingText = (runs: TextRun[]): string => readingLines(runs).map((l) => l.text).join("\n");

/** Assert `fragments` appear in `text` strictly in the given order. */
function expectInOrder(text: string, fragments: string[]): void {
  let from = 0;
  for (const f of fragments) {
    const idx = text.indexOf(f, from);
    expect(idx, `"${f}" missing or out of reading order (searched from ${from})`).toBeGreaterThanOrEqual(0);
    from = idx + f.length;
  }
}

/** baseCv + one fully specified job (the entry-geometry fixture). */
function jobCv(): CvDocument {
  const cv = baseCv();
  const e = emptyExperience();
  e.jobTitle = "Systemadministrator";
  e.company = "Tech GmbH";
  e.location = "Hamburg";
  e.start = "2022/03";
  e.isCurrent = true;
  e.responsibilities = ["Wartung der IT-Infrastruktur", "Betreuung der Endanwender"];
  cv.experience = [e];
  return cv;
}

/* ------------------------------------------------------------------ */
/* Core document contract                                              */
/* ------------------------------------------------------------------ */

describe("AUTO BEWERB — one-page A4 CV renderer (ATS layout)", () => {
  it("renders true A4 page dimensions with German document metadata", async () => {
    const pdf = await PDFDocument.load(await generateCvPdf(baseCv()));
    expect(pdf.getPageCount()).toBe(1);
    const { width, height } = pdf.getPage(0).getSize();
    // A4 in PDF points: 210mm × 297mm
    expect(width).toBeCloseTo(595.28, 0);
    expect(height).toBeCloseTo(841.89, 0);
    expect(pdf.getTitle()).toBe("Lebenslauf");
    expect(pdf.getAuthor()).toBe("Mustapha Drif");
  });

  it("fits a realistic content-rich profile on EXACTLY one page", async () => {
    const pdf = await PDFDocument.load(await generateCvPdf(richCv()));
    expect(pdf.getPageCount()).toBe(1);
  });

  it("fits the rich profile on one page even with a photograph", async () => {
    const cv = richCv();
    cv.personal.photo = photoPngDataUrl(300, 400);
    const pdf = await PDFDocument.load(await generateCvPdf(cv));
    expect(pdf.getPageCount()).toBe(1);
    expect(hasImage(await generateCvPdf(cv))).toBe(true);
  });

  it("keeps a modest profile on one page at the most comfortable tier", async () => {
    const pdf = await PDFDocument.load(await generateCvPdf(baseCv()));
    expect(pdf.getPageCount()).toBe(1);
    const runs = pageTextRuns(pdf, 0);
    const name = runs.find((r) => r.text === "Mustapha Drif")!;
    // comfortable tier name size + 15mm side margin (the baseCv fixture is lean enough for it)
    expect(name.size).toBeCloseTo(T1.name, 2);
    expect(name.x).toBeCloseTo(MARGIN_X, 2);
    expect(runs.find((r) => r.text === "PROFIL")!.size).toBeCloseTo(T1.heading, 2);
  });

  it("ONE-PAGE POLICY: an overflowing document is an explicit, actionable error (never a silent multi-page file)", async () => {
    const cv = longCv();
    await expect(generateCvPdf(cv)).rejects.toBeInstanceOf(CvPdfOverflowError);
    await expect(generateCvPdf(cv)).rejects.toMatchObject({ code: "cv_overflow" });
    // actionable: tells the user WHAT to do (trim the source content)
    await expect(generateCvPdf(cv)).rejects.toThrow(/A4-Seite/);
    // …and only for content that genuinely cannot fit one readable page.
    expect((await PDFDocument.load(await generateCvPdf(richCv()))).getPageCount()).toBe(1);
  });

  it("flows to further pages ONLY on EXPLICIT opt-in (allowMultiPage) — and loses nothing", async () => {
    const cv = longCv();
    const pdf = await PDFDocument.load(await generateCvPdf(cv, { allowMultiPage: true }));
    expect(pdf.getPageCount()).toBeGreaterThanOrEqual(2);
    // every page is A4
    for (let i = 0; i < pdf.getPageCount(); i += 1) {
      const { width, height } = pdf.getPage(i).getSize();
      expect(width).toBeCloseTo(595.28, 0);
      expect(height).toBeCloseTo(841.89, 0);
    }
    // all 14 experience entries survive the overflow
    const all = fullText(pdf);
    for (let i = 1; i <= 14; i += 1) expect(all).toContain(`Systemadministrator (${i})`);
    // densest tier (the last density that was tried): 18pt name, 9mm margins
    const name = pageTextRuns(pdf, 0).find((r) => r.text === "Mustapha Drif")!;
    expect(name.size).toBeCloseTo(18, 2);
    expect(name.x).toBeCloseTo(9 * MM, 2);
  });

  it("embeds the candidate photograph top-right when present", async () => {
    const cv = baseCv();
    cv.personal.photo = TINY_PNG;
    const bytes = await generateCvPdf(cv);
    expect(hasImage(bytes)).toBe(true);
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(1);
    const placement = imagePlacement(pageStream(pdf, 0))!;
    expect(placement).toBeTruthy();
    expect(placement.x + placement.w).toBeCloseTo(RIGHT, 2);
    expect(placement.y + placement.h).toBeCloseTo(A4_HEIGHT - MARGIN_TOP, 2);
  });

  it("lets options.photoDataUrl win over a legacy inline photo", async () => {
    const cv = baseCv();
    cv.personal.photo = TINY_PNG; // 1×1 — would render square if used
    const pdf = await PDFDocument.load(await generateCvPdf(cv, { photoDataUrl: photoPngDataUrl(300, 400) }));
    const placement = imagePlacement(pageStream(pdf, 0));
    expect(placement).toBeTruthy();
    // the 300×400 (3:4) photo is used, not the 1×1
    expect(placement!.w / placement!.h).toBeCloseTo(300 / 400, 2);
  });

  it("ignores an unreadable photo instead of failing the render", async () => {
    const cv = baseCv();
    cv.personal.photo = "data:image/png;base64,not-a-real-png";
    const bytes = await generateCvPdf(cv);
    expect(hasImage(bytes)).toBe(false);
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(1);
    // no photo → no frame either
    expect(strokeRects(pageStream(pdf, 0)).length).toBe(0);
  });

  it("never interprets an abphoto: reference itself (server's job)", async () => {
    const cv = baseCv();
    cv.personal.photo = "abphoto:v1:0123456789abcdef:png";
    const bytes = await generateCvPdf(cv);
    expect(hasImage(bytes)).toBe(false);
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
  });

  it("renders German characters (ä ö ü ß) without errors", async () => {
    // drawText throws for characters the font encoding cannot represent —
    // a completed render with these strings is the proof.
    const cv = baseCv();
    cv.personal.fullName = "Größe Müller";
    cv.personal.professionalTitle = "Überwachung & Steuerung — Größe, Höhe, Breite";
    cv.summary = "Übung: ä ö ü ß Ä Ö Ü — Deutschland, Düsseldorf, München.";
    const pdf = await PDFDocument.load(await generateCvPdf(cv));
    expect(pdf.getAuthor()).toBe("Größe Müller");
    expect(pdf.getPageCount()).toBe(1);
    const text = fullText(pdf);
    expect(text).toContain("Größe Müller");
    expect(text).toContain("Überwachung & Steuerung");
    expect(text).toContain("ä ö ü ß Ä Ö Ü");
    // the umlaut label of the facts line is real text too
    expect(text).toContain("Staatsangehörigkeit: ");
  });

  it("produces a deterministic, diacritic-safe filename", () => {
    expect(cvPdfFilename("Mustapha Drif")).toBe("Lebenslauf_Mustapha_Drif.pdf");
    expect(cvPdfFilename("Größe Müller")).toBe("Lebenslauf_Grosse_Muller.pdf");
  });

  it("emits a COMPLETE document: %PDF- head, xref + startxref + %%EOF tail (no truncation)", async () => {
    for (const withPhoto of [false, true]) {
      const cv = baseCv();
      if (withPhoto) cv.personal.photo = TINY_PNG;
      const bytes = await generateCvPdf(cv);
      const text = new TextDecoder("latin1").decode(bytes);
      expect(text.startsWith("%PDF-")).toBe(true);
      expect(text).toContain("xref");
      expect(text).toContain("startxref");
      // %%EOF is the LAST marker of the file (trailer present, not cut off).
      expect(text.trimEnd().endsWith("%%EOF")).toBe(true);
      const pdf = await PDFDocument.load(bytes);
      expect(pdf.getPageCount()).toBe(1);
    }
  });
});

/* ------------------------------------------------------------------ */
/* ATS design (typography, color, geometry)                            */
/* ------------------------------------------------------------------ */

describe("AUTO BEWERB — ATS layout geometry", () => {
  it("uses the Helvetica family for ALL text (no serif anywhere); oblique ONLY for project technologies", async () => {
    const pdf = await PDFDocument.load(await generateCvPdf(richCv()));
    const runs = pageTextRuns(pdf, 0);
    expect(runs.length).toBeGreaterThan(30);
    const nonSans = runs.filter((r) => !r.font.startsWith("Helvetica"));
    expect(nonSans.length).toBe(0);
    expect(isBold(runs.find((r) => r.text === "Mustapha Drif")!)).toBe(true);
    // The "Organisation, Ort" sub-line is REGULAR (not oblique, not bold).
    const company = runs.find((r) => r.text === "Kältebau Nord GmbH, Hamburg")!;
    expect(company, "sub-line 'Kältebau Nord GmbH, Hamburg' missing").toBeTruthy();
    expect(isOblique(company) || isBold(company)).toBe(false);
    // Contact labels are bold real text (no icon glyphs).
    const label = runs.find((r) => r.text === "E-Mail: ")!;
    expect(isBold(label)).toBe(true);
    // The only oblique text is the project technologies line.
    const oblique = runs.filter(isOblique).map((r) => r.text);
    expect(oblique.sort()).toEqual(["Linux, VLAN, DNS", "Markdown"]);
  });

  it("paints the ATS palette: navy name + headings, META title/dates/sub-line, INK titles/labels, BODY text, RULE separators", async () => {
    const pdf = await PDFDocument.load(await generateCvPdf(richCv()));
    const runs = pageTextRuns(pdf, 0);
    const find = (t: string): TextRun => {
      const r = runs.find((x) => x.text === t);
      expect(r, `run "${t}" missing`).toBeTruthy();
      return r!;
    };
    expect(closeColor(colorOf(find("Mustapha Drif")), C_ACCENT)).toBe(true);
    expect(closeColor(colorOf(find("Fachinformatiker für Systemintegration — Bewerbung bei Henkel")), C_META)).toBe(true);
    const heading = find("BERUFSERFAHRUNG");
    expect(closeColor(colorOf(heading), C_ACCENT)).toBe(true);
    expect(isBold(heading)).toBe(true);
    // contact: label INK bold, value BODY regular, separator RULE
    const label = find("E-Mail: ");
    expect(closeColor(colorOf(label), C_INK)).toBe(true);
    const contact = find("mustapha.drif@example.de");
    expect(closeColor(colorOf(contact), C_BODY)).toBe(true);
    expect(isBold(contact)).toBe(false);
    const sep = find("   |   ");
    expect(closeColor(colorOf(sep), C_RULE)).toBe(true);
    // entries: title INK bold, dates + sub-line META, bullets BODY
    const job = find("Praktikant Kältetechnik");
    expect(closeColor(colorOf(job), C_INK)).toBe(true);
    expect(isBold(job)).toBe(true);
    expect(closeColor(colorOf(find("06/2025 – 08/2025")), C_META)).toBe(true);
    expect(closeColor(colorOf(find("Kältebau Nord GmbH, Hamburg")), C_META)).toBe(true);
    expect(closeColor(colorOf(find("Montage von Heizungsanlagen")), C_BODY)).toBe(true);
    // inline-list separator in RULE
    const dot = runs.find((r) => r.text === "  •  ")!;
    expect(closeColor(colorOf(dot), C_RULE)).toBe(true);
    // facts label INK
    expect(closeColor(colorOf(find("Geburtsdatum: ")), C_INK)).toBe(true);
  });

  it("lays out a LEFT-aligned header (name → title → labelled contact line → labelled facts line)", async () => {
    const pdf = await PDFDocument.load(await generateCvPdf(baseCv()));
    const runs = pageTextRuns(pdf, 0);
    const name = runs.find((r) => r.text === "Mustapha Drif")!;
    expect(name.x).toBeCloseTo(MARGIN_X, 2); // left edge, not centered
    // no photo → the name's line box starts exactly at the top margin
    expect(name.y + baselineOffset(T1.name, T1.nameLh)).toBeCloseTo(A4_HEIGHT - MARGIN_TOP, 2);
    const title = runs.find((r) => r.text === "Fachinformatiker — Bewerbung bei Tech GmbH")!;
    expect(title.y).toBeLessThan(name.y); // below the name
    expect(title.x).toBeCloseTo(MARGIN_X, 2);
    expect(title.size).toBeCloseTo(T1.title, 2);
    // contact line: "E-Mail: " label at the left margin, value directly after it
    const mailLabel = runs.find((r) => r.text === "E-Mail: ")!;
    const email = runs.find((r) => r.text === "mustapha.drif@example.de")!;
    expect(mailLabel.y).toBeLessThan(title.y);
    expect(mailLabel.x).toBeCloseTo(MARGIN_X, 2);
    expect(email.y).toBeCloseTo(mailLabel.y, 3);
    expect(email.x).toBeCloseTo(mailLabel.x + runWidth(mailLabel), 2);
    expect(email.size).toBeCloseTo(T1.contact, 2);
    // "   |   " separator, then the phone label + value on the same line
    const sep = runs.find((r) => r.text === "   |   " && near(r.y, email.y, 0.01))!;
    expect(sep.x).toBeCloseTo(email.x + runWidth(email), 2);
    const phoneLabel = runs.find((r) => r.text === "Telefon: ")!;
    const phone = runs.find((r) => r.text === "+49 151 23456789")!;
    expect(phoneLabel.x).toBeCloseTo(sep.x + runWidth(sep), 2);
    expect(phone.x).toBeCloseTo(phoneLabel.x + runWidth(phoneLabel), 2);
    expect(phone.y).toBeCloseTo(email.y, 3);
    // the facts line (nationality) sits one contact line below, labelled
    const natLabel = runs.find((r) => r.text === "Staatsangehörigkeit: ")!;
    const nat = runs.find((r) => r.text === "deutscher")!;
    expect(natLabel.x).toBeCloseTo(MARGIN_X, 2);
    expect(isBold(natLabel)).toBe(true);
    expect(nat.x).toBeCloseTo(natLabel.x + runWidth(natLabel), 2);
    // contact lines: 9pt × 1.5 line box (+ the location may wrap to a second
    // contact line) → nationality is a whole number of contact lines + 1.5pt gap below.
    const lastContactY = Math.min(
      ...runs.filter((r) => ["Wohnort: ", "Düsseldorf, Deutschland", "+49 151 23456789"].includes(r.text)).map((r) => r.y),
    );
    expect(lastContactY - nat.y).toBeCloseTo(T1.contact * T1.contactLh + 1.5, 2);
  });

  it("lists the contact items in the builder's order (email, phone, location, website, linkedin) as `Label: value` pairs", async () => {
    const cv = baseCv();
    cv.personal.website = "www.example.de";
    cv.personal.linkedin = "linkedin.com/in/md";
    const pdf = await PDFDocument.load(await generateCvPdf(cv));
    const runs = pageTextRuns(pdf, 0);
    const header = readingText(runs.filter((r) => r.size === T1.contact)).replace(/\n/g, "   |   ");
    expectInOrder(header, [
      "E-Mail: mustapha.drif@example.de",
      "   |   ",
      "Telefon: +49 151 23456789",
      "   |   ",
      "Wohnort: Düsseldorf, Deutschland",
      "   |   ",
      "Website: www.example.de",
      "   |   ",
      "LinkedIn: linkedin.com/in/md",
    ]);
    // every label is bold INK, every value regular BODY
    for (const label of ["E-Mail: ", "Telefon: ", "Wohnort: ", "Website: ", "LinkedIn: "]) {
      const r = runs.find((x) => x.text === label)!;
      expect(r, `label ${label} missing`).toBeTruthy();
      expect(isBold(r)).toBe(true);
      expect(closeColor(r.color, C_INK)).toBe(true);
    }
    // no line starts or ends with a separator
    for (const ln of readingLines(runs.filter((r) => r.size === T1.contact))) {
      expect(ln.runs[0].text).not.toBe("   |   ");
      expect(ln.runs[ln.runs.length - 1].text).not.toBe("   |   ");
    }
  });

  it("labels availability 'Verfügbarkeit:' — unless the value already reads 'Verfügbar …'", async () => {
    const a = richCv(); // availability "ab 01.09.2026"
    const runsA = pageTextRuns(await PDFDocument.load(await generateCvPdf(a)), 0);
    const lab = runsA.find((r) => r.text === "Verfügbarkeit: ")!;
    const val = runsA.find((r) => r.text === "ab 01.09.2026")!;
    expect(lab, "'Verfügbarkeit: ' label missing").toBeTruthy();
    expect(isBold(lab)).toBe(true);
    expect(val.y).toBeCloseTo(lab.y, 3);
    expect(val.x).toBeCloseTo(lab.x + runWidth(lab), 2);
    expect(readingText(runsA)).toContain("Geburtsdatum: 04.06.2007   |   Staatsangehörigkeit: deutscher   |   Verfügbarkeit: ab 01.09.2026");

    const b = baseCv();
    b.personal.availability = "Verfügbar ab sofort";
    const runsB = pageTextRuns(await PDFDocument.load(await generateCvPdf(b)), 0);
    expect(runsB.some((r) => r.text.startsWith("Verfügbarkeit"))).toBe(false);
    const plain = runsB.find((r) => r.text === "Verfügbar ab sofort")!;
    expect(plain).toBeTruthy();
    expect(isBold(plain)).toBe(false);
    expect(closeColor(plain.color, C_BODY)).toBe(true);
    expect(readingText(runsB)).toContain("Staatsangehörigkeit: deutscher   |   Verfügbar ab sofort");
  });

  it("places the photo flush in the upper-right with its aspect ratio preserved (never stretched)", async () => {
    // Portrait 3:4 (standard Bewerbungsfoto), landscape 4:3 and square.
    for (const [w, h] of [[300, 400], [400, 300], [300, 300]] as const) {
      const cv = baseCv();
      cv.personal.photo = photoPngDataUrl(w, h);
      const pdf = await PDFDocument.load(await generateCvPdf(cv));
      const placement = imagePlacement(pageStream(pdf, 0));
      expect(placement).toBeTruthy();
      // Top-right: the photo's top edge touches the top margin and its right
      // edge touches the right margin (photo-bearing baseCv is lean →
      // comfortable tier, mt 14mm, ml 15mm).
      expect(placement!.y + placement!.h).toBeCloseTo(A4_HEIGHT - MARGIN_TOP, 2);
      expect(placement!.x + placement!.w).toBeCloseTo(RIGHT, 2);
      // Aspect ratio preserved inside the 92×115pt box, touching it on one side.
      expect(placement!.w / placement!.h).toBeCloseTo(w / h, 2);
      expect(placement!.w).toBeLessThanOrEqual(T1.photoW + 0.01);
      expect(placement!.h).toBeLessThanOrEqual(T1.photoH + 0.01);
      expect(near(placement!.w, T1.photoW, 0.01) || near(placement!.h, T1.photoH, 0.01)).toBe(true);
    }
  });

  it("frames the photo with a plain stroked 0.6pt RULE rectangle (no rounded-corner notches, no curves)", async () => {
    for (const [w, h] of [[300, 400], [300, 300]] as const) {
      const cv = baseCv();
      cv.personal.photo = photoPngDataUrl(w, h);
      const pdf = await PDFDocument.load(await generateCvPdf(cv));
      const stream = pageStream(pdf, 0);
      const p = imagePlacement(stream)!;
      const rects = strokeRects(stream);
      expect(rects.length, "exactly one rectangle (the frame)").toBe(1);
      const frame = rects[0];
      expect(frame.filled, "the frame is stroked, never filled over the photo").toBe(false);
      expect(closeColor(frame.color, C_RULE)).toBe(true);
      expect(frame.width).toBeCloseTo(0.6, 3);
      // exactly the placed photo rect
      expect(frame.x).toBeCloseTo(p.x, 3);
      expect(frame.y).toBeCloseTo(p.y, 3);
      expect(frame.w).toBeCloseTo(p.w, 3);
      expect(frame.h).toBeCloseTo(p.h, 3);
      // the frame is drawn AFTER the image (sits on top of its edge)
      expect(stream.indexOf("/Image-")).toBeLessThan(stream.search(/0\.6 w\s*\[\] 0 d\s*1 0 0 1/));
      // plain rectangle: no bezier curves (rounded notches) and no white fills anywhere
      const g = graphicsOnly(stream);
      expect(/[\d.]+ [\d.]+ [\d.]+ [\d.]+ [\d.]+ [\d.]+ c\s/.test(g), "no curve segments").toBe(false);
      expect(/\b1 1 1 rg/.test(g), "no white corner masks").toBe(false);
    }
  });

  it("the header has NO icon vector paths: only text, the photo, its frame and the divider rule", async () => {
    const cv = richCv();
    cv.personal.photo = photoPngDataUrl(300, 400);
    const pdf = await PDFDocument.load(await generateCvPdf(cv));
    const stream = pageStream(pdf, 0);
    const g = graphicsOnly(stream);
    // no filled vector shapes (icons were filled paths/circles) and no svg flips
    expect(/\n(f|B|f\*|B\*)\n/.test(g), "no filled paths").toBe(false);
    expect(g).not.toContain("1 0 0 -1 0 0 cm");
    // every graphics group is either the image, a straight stroked line, or the frame
    const groups = g.split(/\nQ\n?/).map((s) => s.trim()).filter((s) => s.length > 0 && s !== "q");
    const lines = strokeLines(stream);
    const rects = strokeRects(stream);
    const images = (stream.match(/\/Image-[^ ]+ Do/g) ?? []).length;
    expect(images).toBe(1);
    expect(groups.length).toBe(lines.length + rects.length + images);
    // labelled contact text instead of glyphs
    const runs = pageTextRuns(pdf, 0);
    for (const label of ["E-Mail: ", "Telefon: ", "Wohnort: ", "Website: ", "LinkedIn: "]) {
      expect(runs.some((r) => r.text === label), `label ${label}`).toBe(true);
    }
    expect(runs.some((r) => r.text === "in")).toBe(false); // the old LinkedIn glyph
  });

  it("right-aligns the date at the right content edge on the title baseline; 'Organisation, Ort' one line below at the left margin", async () => {
    const pdf = await PDFDocument.load(await generateCvPdf(jobCv()));
    const runs = pageTextRuns(pdf, 0);
    const title = runs.find((r) => r.text === "Systemadministrator")!;
    const date = runs.find((r) => r.text === "2022/03 – heute")!;
    const sub = runs.find((r) => r.text === "Tech GmbH, Hamburg")!;
    expect(sub, "'Tech GmbH, Hamburg' sub-line missing").toBeTruthy();
    expect(isBold(title)).toBe(true);
    expect(title.size).toBeCloseTo(T1.entry, 2);
    expect(title.x).toBeCloseTo(MARGIN_X, 2);
    // Date on the SAME baseline as the title, flush right, sub-size, regular.
    expect(date.y).toBeCloseTo(title.y, 3);
    expect(date.x + runWidth(date)).toBeCloseTo(RIGHT, 2);
    expect(date.size).toBeCloseTo(T1.sub, 2);
    expect(isBold(date)).toBe(false);
    // …date and title never collide.
    expect(title.x + runWidth(title)).toBeLessThan(date.x - 10);
    // Sub-line: exactly one title line box below (title lh 1.3, sub lh 1.35), left margin.
    expect(sub.x).toBeCloseTo(MARGIN_X, 2);
    const expectedDrop =
      T1.entry * T1.entryLh - baselineOffset(T1.entry, T1.entryLh) + baselineOffset(T1.sub, T1.subLh);
    expect(title.y - sub.y).toBeCloseTo(expectedDrop, 3);
    // No other run shares the sub-line (nothing stacked top-right any more).
    expect(runs.filter((r) => near(r.y, sub.y, 0.5)).length).toBe(1);
    // Bullets follow below the sub-line: "•" at left+1.5, text at the indent.
    const b1 = runs.find((r) => r.text === "Wartung der IT-Infrastruktur")!;
    expect(b1.y).toBeLessThan(sub.y);
    expect(b1.x).toBeCloseTo(MARGIN_X + T1.bulletIndent, 2);
    const dot = runs.find((r) => r.text === "•" && near(r.y, b1.y, 0.01))!;
    expect(dot, "bullet dot on the bullet's baseline").toBeTruthy();
    expect(dot.x).toBeCloseTo(MARGIN_X + 1.5, 2);
  });

  it("joins only the provided parts of 'Organisation, Ort' and hides dates/location via customization", async () => {
    const cv = jobCv();
    cv.experience[0].location = "";
    let runs = pageTextRuns(await PDFDocument.load(await generateCvPdf(cv)), 0);
    expect(runs.some((r) => r.text === "Tech GmbH")).toBe(true);
    expect(runs.some((r) => r.text.startsWith("Tech GmbH,"))).toBe(false);

    const hidden = jobCv();
    const s = defaultCvCustomization();
    s.entries.showDates = false;
    s.entries.showLocation = false;
    hidden.customization = s;
    runs = pageTextRuns(await PDFDocument.load(await generateCvPdf(hidden)), 0);
    expect(runs.some((r) => r.text.includes("2022/03"))).toBe(false);
    expect(runs.some((r) => r.text === "Tech GmbH")).toBe(true);
    expect(runs.some((r) => r.text.includes("Hamburg"))).toBe(false);
  });

  it("renders skills as ONE inline flow in reading order with '  •  ' separators", async () => {
    const cv = baseCv(); // 5 short skills → one line
    const pdf = await PDFDocument.load(await generateCvPdf(cv));
    const runs = pageTextRuns(pdf, 0);
    const heading = runs.find((r) => r.text === "KENNTNISSE")!;
    const java = runs.find((r) => r.text === "Java")!;
    expect(java.x).toBeCloseTo(MARGIN_X, 2); // no bullet indent, no grid column
    expect(java.y).toBeLessThan(heading.y);
    const line = readingLines(runs).find((l) => near(l.y, java.y, 0.01))!;
    expect(line.text).toBe(cv.skills.join("  •  "));
    // contiguous runs: skill, sep, skill, sep … each starting where the previous ends
    expect(line.runs.map((r) => r.text)).toEqual(cv.skills.flatMap((sk, i) => (i ? ["  •  ", sk] : [sk])));
    for (let i = 1; i < line.runs.length; i += 1) {
      const prev = line.runs[i - 1];
      expect(line.runs[i].x).toBeCloseTo(prev.x + runWidth(prev), 2);
    }
    for (const r of line.runs) {
      expect(r.size).toBeCloseTo(T1.base, 2);
      expect(closeColor(r.color, r.text === "  •  " ? C_RULE : C_BODY)).toBe(true);
    }
  });

  it("wraps a long skills list into further full-width lines without splitting items or dangling separators", async () => {
    const cv = baseCv();
    cv.skills = Array.from({ length: 24 }, (_, i) => `Kompetenzbereich ${i + 1}`);
    const pdf = await PDFDocument.load(await generateCvPdf(cv));
    const runs = pageTextRuns(pdf, 0);
    const skillLines = readingLines(runs).filter((l) => l.runs.some((r) => /^Kompetenzbereich \d+$/.test(r.text)));
    expect(skillLines.length).toBeGreaterThanOrEqual(2);
    const contentRight = A4_WIDTH - pageTextRuns(pdf, 0).find((r) => r.text === "Mustapha Drif")!.x;
    for (const ln of skillLines) {
      expect(ln.runs[0].x).toBeCloseTo(A4_WIDTH - contentRight, 2); // each line starts at the left margin
      expect(ln.runs[0].text).not.toBe("  •  ");
      expect(ln.runs[ln.runs.length - 1].text).not.toBe("  •  ");
      const last = ln.runs[ln.runs.length - 1];
      expect(last.x + runWidth(last)).toBeLessThanOrEqual(contentRight + 0.01);
    }
    // reading order = document order, every item whole
    expect(skillLines.map((l) => l.text).join("  •  ")).toBe(cv.skills.join("  •  "));
  });

  it("renders languages inline as bold 'Sprache: ' + regular level ('Deutsch: verhandlungssicher')", async () => {
    const pdf = await PDFDocument.load(await generateCvPdf(richCv()));
    const runs = pageTextRuns(pdf, 0);
    const de = runs.find((r) => r.text === "Deutsch: ")!;
    const deLevel = runs.find((r) => r.text === "verhandlungssicher")!;
    expect(isBold(de)).toBe(true);
    expect(closeColor(de.color, C_INK)).toBe(true);
    expect(isBold(deLevel) || isOblique(deLevel)).toBe(false);
    expect(closeColor(deLevel.color, C_BODY)).toBe(true);
    expect(deLevel.y).toBeCloseTo(de.y, 3);
    expect(deLevel.x).toBeCloseTo(de.x + runWidth(de), 2);
    const left = runs.find((r) => r.text === "Mustapha Drif")!.x;
    expect(de.x).toBeCloseTo(left, 2);
    const line = readingLines(runs).find((l) => near(l.y, de.y, 0.01))!;
    expect(line.text).toBe("Deutsch: verhandlungssicher  •  Englisch: sehr gut  •  Arabisch: Muttersprache");
    // a language without a level renders as the bold name alone
    const cv = baseCv();
    cv.languages = [{ id: "l1", language: "Türkisch", level: "" }, { id: "l2", language: "Deutsch", level: "C1" }];
    const runs2 = pageTextRuns(await PDFDocument.load(await generateCvPdf(cv)), 0);
    const tr = runs2.find((r) => r.text === "Türkisch")!;
    expect(isBold(tr)).toBe(true);
    expect(readingText(runs2)).toContain("Türkisch  •  Deutsch: C1");
  });

  it("renders certificates as a single-column bullet list with the FULL fact set (name — issuer — date)", async () => {
    const pdf = await PDFDocument.load(await generateCvPdf(richCv()));
    const runs = pageTextRuns(pdf, 0);
    const certs = ["IT-Support-Zertifikat — Tech Süd AG — 2025", "Kältetechnik-Grundkurs — Kältebau Nord — 2025", "Erste Hilfe — DRK — 2024"];
    const certRuns = certs.map((c) => {
      const r = runs.find((x) => x.text === c);
      expect(r, `certificate "${c}" missing`).toBeTruthy();
      return r!;
    });
    // one column: identical x, strictly descending baselines, each with its own "•"
    for (let i = 0; i < certRuns.length; i += 1) {
      expect(certRuns[i].x).toBeCloseTo(certRuns[0].x, 3);
      if (i) expect(certRuns[i].y).toBeLessThan(certRuns[i - 1].y);
      const dot = runs.find((r) => r.text === "•" && near(r.y, certRuns[i].y, 0.01));
      expect(dot, `bullet for ${certs[i]}`).toBeTruthy();
      expect(dot!.x).toBeLessThan(certRuns[i].x);
      expect(runs.filter((r) => near(r.y, certRuns[i].y, 0.01)).length).toBe(2); // dot + text only
    }
  });

  it("renders UPPERCASE ACCENT bold headings, each with a full-width RULE hairline directly below", async () => {
    const pdf = await PDFDocument.load(await generateCvPdf(baseCv()));
    const runs = pageTextRuns(pdf, 0);
    const stream = pageStream(pdf, 0);
    const hairlines = strokeLines(stream).filter((l) => closeColor(l.color, C_RULE));
    const headings = ["PROFIL", "KENNTNISSE", "SPRACHEN"];
    expect(hairlines.length).toBe(headings.length);
    // heading baseline → hairline: line box (10.5 × 1.2) + padB 2.5 − baseline offset
    const drop = T1.heading * T1.headingLh + T1.headingPadB - baselineOffset(T1.heading, T1.headingLh);
    for (const h of headings) {
      const r = runs.find((x) => x.text === h)!;
      expect(r, `heading ${h} missing`).toBeTruthy();
      expect(isBold(r)).toBe(true);
      expect(closeColor(r.color, C_ACCENT)).toBe(true);
      expect(r.size).toBeCloseTo(T1.heading, 2);
      expect(r.x).toBeCloseTo(MARGIN_X, 2);
      const rule = hairlines.find((l) => near(l.y0, r.y - drop, 0.01));
      expect(rule, `hairline under ${h}`).toBeTruthy();
      expect(rule!.y1).toBeCloseTo(rule!.y0, 6); // horizontal
      expect(rule!.width).toBeCloseTo(0.6, 3);
      expect(rule!.x0).toBeCloseTo(MARGIN_X, 2);
      expect(rule!.x1).toBeCloseTo(RIGHT, 2);
    }
    // mixed-case section titles are gone
    for (const old of ["Profil", "Kenntnisse", "Sprachen"]) expect(runs.some((r) => r.text === old)).toBe(false);
  });

  it("ATS reading order: text sorted top-to-bottom yields every section in document order, no column interleaving", async () => {
    const pdf = await PDFDocument.load(await generateCvPdf(richCv()));
    const runs = pageTextRuns(pdf, 0);
    const lines = readingLines(runs);
    // within each visual line, runs never overlap (one column; the date is the only right-side item)
    for (const ln of lines) {
      for (let i = 1; i < ln.runs.length; i += 1) {
        const prev = ln.runs[i - 1];
        expect(prev.x + runWidth(prev), `overlap on line "${ln.text}"`).toBeLessThanOrEqual(ln.runs[i].x + 0.01);
      }
    }
    // body lines all start at the left margin (or the bullet indent) — no second column
    const left = runs.find((r) => r.text === "Mustapha Drif")!.x;
    const headerRule = strokeLines(pageStream(pdf, 0)).find((l) => closeColor(l.color, C_ACCENT))!;
    for (const ln of lines.filter((l) => l.y < headerRule.y0)) {
      expect(ln.runs[0].x - left, `line "${ln.text}" starts in a column`).toBeLessThan(12);
      expect(ln.runs[0].x).toBeGreaterThanOrEqual(left - 0.01);
    }
    expectInOrder(lines.map((l) => l.text).join("\n"), [
      "Mustapha Drif",
      "Fachinformatiker für Systemintegration — Bewerbung bei Henkel",
      "E-Mail: mustapha.drif@example.de",
      "Geburtsdatum: 04.06.2007",
      "PROFIL",
      "Motivierter Fachinformatiker",
      "BERUFSERFAHRUNG",
      "Praktikant Kältetechnik 06/2025 – 08/2025",
      "Kältebau Nord GmbH, Hamburg",
      "Montage von Heizungsanlagen",
      "Wartung der IT-Infrastruktur",
      "Erfassung von Schaltplänen",
      "Eigenständige Abnahme einer Anlage",
      "Auszubildender Fachinformatiker 09/2023 – heute",
      "Tech Süd AG, Düsseldorf",
      "Systemintegration kleiner Netzwerke",
      "Support der Endanwender",
      "AUSBILDUNG & STUDIUM",
      "Abitur — Gymnasium 2022 – 2025",
      "Berthold-Brecht-Schule, Düsseldorf",
      "Fächer: Mathematik, Informatik, Physik.",
      "Schulvorbereitung 2022",
      "Realschule, Düsseldorf",
      "KENNTNISSE",
      "Java  •  Netzwerktechnik  •  Systemintegration",
      "SPRACHEN",
      "Deutsch: verhandlungssicher  •  Englisch: sehr gut  •  Arabisch: Muttersprache",
      "ZERTIFIKATE",
      "IT-Support-Zertifikat — Tech Süd AG — 2025",
      "Kältetechnik-Grundkurs — Kältebau Nord — 2025",
      "Erste Hilfe — DRK — 2024",
      "PROJEKTE",
      "Heimnetzwerk 2024",
      "Eigenbau",
      "Aufbau und Konfiguration eines Heimnetzwerks.",
      "Linux, VLAN, DNS",
      "Schul-Wiki 2023",
      "Entwicklung",
      "Dokumentation der Schul-IT.",
      "Markdown",
      "INTERESSEN",
      "IT-Projekte, Fußball, Musik",
    ]);
  });
});

/* ------------------------------------------------------------------ */
/* Information preservation (the top-priority contract)                */
/* ------------------------------------------------------------------ */

describe("AUTO BEWERB — candidate-information preservation", () => {
  it("keeps EVERY verified fact of a rich profile on the single page", async () => {
    const pdf = await PDFDocument.load(await generateCvPdf(richCv()));
    expect(pdf.getPageCount()).toBe(1);
    const text = fullText(pdf);
    // personal header
    for (const fact of [
      "Mustapha Drif",
      "Fachinformatiker für Systemintegration — Bewerbung bei Henkel",
      "mustapha.drif@example.de",
      "+49 151 23456789",
      "Düsseldorf, Deutschland",
      "www.mustapha-drif.de",
      "linkedin.com/in/mustapha-drif",
      "deutscher",
      "04.06.2007",
      "ab 01.09.2026",
    ]) expect(text, `missing: ${fact}`).toContain(fact);
    // profile
    expect(text).toContain("Motivierter Fachinformatiker mit Erfahrung in Systemintegration und Netzwerktechnik");
    // experience 1 (dates, place, ALL responsibilities + achievement)
    for (const fact of [
      "Praktikant Kältetechnik",
      "Kältebau Nord GmbH",
      "06/2025 – 08/2025",
      "Hamburg",
      "Montage von Heizungsanlagen",
      "Wartung der IT-Infrastruktur",
      "Erfassung von Schaltplänen",
      "Eigenständige Abnahme einer Anlage",
    ]) expect(text, `missing: ${fact}`).toContain(fact);
    // experience 2 (open-ended date preserved verbatim)
    for (const fact of [
      "Auszubildender Fachinformatiker",
      "Tech Süd AG",
      "09/2023 – heute",
      "Systemintegration kleiner Netzwerke",
      "Support der Endanwender",
    ]) expect(text, `missing: ${fact}`).toContain(fact);
    // education (both entries, dates, description)
    for (const fact of [
      "Abitur — Gymnasium",
      "Berthold-Brecht-Schule",
      "2022 – 2025",
      "Fächer: Mathematik, Informatik, Physik.",
      "Schulvorbereitung",
      "Realschule",
    ]) expect(text, `missing: ${fact}`).toContain(fact);
    // every skill, every language with its level
    for (const fact of ["Java", "Netzwerktechnik", "Systemintegration", "Kubernetes", "Linux", "Bewerbung", "Schaltpläne lesen", "Teamarbeit",
      "Deutsch", "verhandlungssicher", "Englisch", "sehr gut", "Arabisch", "Muttersprache"]) {
      expect(text, `missing: ${fact}`).toContain(fact);
    }
    // projects (name, role, date, description, technologies)
    for (const fact of [
      "Heimnetzwerk", "Eigenbau", "Aufbau und Konfiguration eines Heimnetzwerks.", "Linux, VLAN, DNS",
      "Schul-Wiki", "Entwicklung", "Dokumentation der Schul-IT.", "Markdown",
    ]) expect(text, `missing: ${fact}`).toContain(fact);
    // interests
    for (const fact of ["IT-Projekte", "Fußball", "Musik"]) expect(text).toContain(fact);
  });

  it("keeps every entry of an overflowing profile (nothing deleted, no clipping, explicit opt-in)", async () => {
    const pdf = await PDFDocument.load(await generateCvPdf(longCv(), { allowMultiPage: true }));
    const text = fullText(pdf);
    for (let i = 1; i <= 14; i += 1) {
      expect(text).toContain(`Systemadministrator (${i})`);
      expect(text).toContain(`Firma ${i} GmbH, Berlin`);
    }
    // every bullet line of the last entry is present
    for (let j = 1; j <= 5; j += 1) expect(text).toContain(`Verantwortungsbereich ${j}: Wartung, Betrieb und Ausweitung`);
    // every run stays inside the page (no clipping beyond the outer margin)
    for (let i = 0; i < pdf.getPageCount(); i += 1) {
      const runs = pageTextRuns(pdf, i);
      expect(runs.length).toBeGreaterThan(0);
      for (const run of runs) {
        expect(run.x, `page ${i + 1}: "${run.text}" starts at ${run.x}`).toBeGreaterThanOrEqual(OUTER_LEFT);
        expect(run.x + runWidth(run), `page ${i + 1}: "${run.text}" ends at ${run.x + runWidth(run)}`).toBeLessThanOrEqual(OUTER_RIGHT);
        expect(run.y, `page ${i + 1}: "${run.text}" too low`).toBeLessThanOrEqual(A4_HEIGHT - OUTER_LEFT + 1);
        expect(run.y, `page ${i + 1}: "${run.text}" too high`).toBeGreaterThanOrEqual(14);
      }
    }
  });

  it("omits sections that have no content (nothing is invented)", async () => {
    const cv = cvEmpty();
    cv.personal.fullName = "Test Person";
    cv.summary = "Kurzprofil.";
    const pdf = await PDFDocument.load(await generateCvPdf(cv));
    const runs = pageTextRuns(pdf, 0);
    const text = fullText(pdf);
    expect(runs.some((r) => r.text === "PROFIL")).toBe(true);
    for (const heading of ["BERUFSERFAHRUNG", "AUSBILDUNG & STUDIUM", "KENNTNISSE", "ZERTIFIKATE", "SPRACHEN", "PROJEKTE", "INTERESSEN"]) {
      expect(text).not.toContain(heading);
    }
    // no empty contact/facts lines either (no labels without values)
    for (const label of ["E-Mail: ", "Telefon: ", "Wohnort: ", "Geburtsdatum: ", "Staatsangehörigkeit: ", "Verfügbarkeit: "]) {
      expect(runs.some((r) => r.text === label), label).toBe(false);
    }
    // exactly one section hairline (PROFIL)
    expect(strokeLines(pageStream(pdf, 0)).filter((l) => closeColor(l.color, C_RULE)).length).toBe(1);
  });

  it("honors the document's section order (builder's organization logic)", async () => {
    const cv = richCv();
    const s = defaultCvCustomization();
    s.layout.sectionOrder = ["experience", "education", "summary", "skills", "languages", "certificates", "projects", "interests"];
    cv.customization = s;
    const pdf = await PDFDocument.load(await generateCvPdf(cv));
    const runs = pageTextRuns(pdf, 0);
    const exp = runs.find((r) => r.text === "BERUFSERFAHRUNG")!;
    const edu = runs.find((r) => r.text === "AUSBILDUNG & STUDIUM")!;
    const sum = runs.find((r) => r.text === "PROFIL")!;
    expect(exp.y).toBeGreaterThan(edu.y); // experience now sits above education
    expect(edu.y).toBeGreaterThan(sum.y);
    expectInOrder(readingText(runs), [
      "BERUFSERFAHRUNG", "Praktikant Kältetechnik", "AUSBILDUNG & STUDIUM", "Abitur — Gymnasium",
      "PROFIL", "Motivierter Fachinformatiker", "KENNTNISSE", "SPRACHEN", "ZERTIFIKATE", "PROJEKTE", "INTERESSEN",
    ]);
  });

  it("honors per-section visibility (hidden sections are not rendered)", async () => {
    const cv = richCv();
    const s = defaultCvCustomization();
    s.sections.visibility.skills = false;
    cv.customization = s;
    const pdf = await PDFDocument.load(await generateCvPdf(cv));
    const runs = pageTextRuns(pdf, 0);
    const text = fullText(pdf);
    expect(runs.some((r) => r.text === "KENNTNISSE")).toBe(false);
    expect(text).not.toContain("Java");
    // the rest is still there
    expect(runs.some((r) => r.text === "BERUFSERFAHRUNG")).toBe(true);
    expect(runs.some((r) => r.text === "SPRACHEN")).toBe(true);
  });

  it("renders company-specific content: the layout is shared, the document per company", async () => {
    const mk = (title: string, company: string): CvDocument => {
      const cv = baseCv();
      cv.personal.professionalTitle = title;
      const e = emptyExperience();
      e.jobTitle = "Auszubildende:r Anlagenmechaniker SHK";
      e.company = company;
      e.start = "08/2026";
      e.responsibilities = ["Montage von Heizungsanlagen"];
      cv.experience = [e];
      return cv;
    };
    const pdfA = await PDFDocument.load(await generateCvPdf(mk("Kältebau Nord — Anlagenmechaniker SHK", "Kältebau Nord GmbH")));
    const pdfB = await PDFDocument.load(await generateCvPdf(mk("Tech Süd — Systemintegration", "Tech Süd AG")));
    const textA = fullText(pdfA);
    const textB = fullText(pdfB);
    expect(textA).toContain("Kältebau Nord GmbH");
    expect(textA).not.toContain("Tech Süd AG");
    expect(textB).toContain("Tech Süd AG");
    expect(textB).not.toContain("Kältebau Nord GmbH");
    // Same section structure for both companies.
    for (const heading of ["PROFIL", "BERUFSERFAHRUNG", "KENNTNISSE", "SPRACHEN"]) {
      expect(textA).toContain(heading);
      expect(textB).toContain(heading);
    }
  });

  it("numbers multi-page documents subtly and leaves single-page documents unnumbered (opt-in overflow)", async () => {
    const pdf = await PDFDocument.load(await generateCvPdf(longCv(), { allowMultiPage: true }));
    const n = pdf.getPageCount();
    expect(n).toBeGreaterThanOrEqual(2);
    for (let i = 0; i < n; i += 1) {
      const label = pageTextRuns(pdf, i).find((r) => r.text === `Seite ${i + 1} von ${n}`)!;
      expect(label, `page number on page ${i + 1}`).toBeTruthy();
      // subtle: small META text, horizontally centered
      expect(label.size).toBeCloseTo(8.5, 2);
      expect(closeColor(label.color, C_META)).toBe(true);
      expect(label.x + runWidth(label) / 2).toBeCloseTo(A4_WIDTH / 2, 1);
    }
    const single = await PDFDocument.load(await generateCvPdf(richCv()));
    expect(single.getPageCount()).toBe(1);
    expect(pageText(single, 0)).not.toContain("Seite 1 von 1");
  });

  it("continuation pages carry a running header with the candidate's name (opt-in overflow)", async () => {
    const pdf = await PDFDocument.load(await generateCvPdf(longCv(), { allowMultiPage: true }));
    expect(pdf.getPageCount()).toBeGreaterThanOrEqual(2);
    expect(pageText(pdf, 1)).toContain("Mustapha Drif — Lebenslauf");
    const running = pageTextRuns(pdf, 1).find((r) => r.text === "Mustapha Drif — Lebenslauf")!;
    expect(running.x).toBeCloseTo(9 * MM, 2); // dense tier left margin
    expect(closeColor(running.color, C_META)).toBe(true);
    // …underlined by a thin ACCENT rule
    const rule = strokeLines(pageStream(pdf, 1)).find((l) => closeColor(l.color, C_ACCENT));
    expect(rule).toBeTruthy();
    expect(rule!.y0).toBeLessThan(running.y);
  });
});

/* ------------------------------------------------------------------ */
/* Header band: divider rule + vertical centering against the photo    */
/* ------------------------------------------------------------------ */

describe("AUTO BEWERB — header band (divider rule, centering against the photo)", () => {
  it("separates the header from the body with a 1pt full-width ACCENT divider rule", async () => {
    const cv = baseCv();
    cv.personal.photo = photoPngDataUrl(300, 400);
    const pdf = await PDFDocument.load(await generateCvPdf(cv));
    const runs = pageTextRuns(pdf, 0);
    const name = runs.find((r) => r.text === "Mustapha Drif")!;
    expect(name.size).toBeCloseTo(T1.name, 2); // comfortable tier (lean profile)
    const stream = pageStream(pdf, 0);
    const placement = imagePlacement(stream)!;
    const accentRules = strokeLines(stream).filter((l) => closeColor(l.color, C_ACCENT));
    expect(accentRules.length, "exactly one header divider").toBe(1);
    const rule = accentRules[0];
    expect(rule.width).toBeCloseTo(1, 3);
    expect(rule.x0).toBeCloseTo(MARGIN_X, 2); // full width: left margin …
    expect(rule.x1).toBeCloseTo(RIGHT, 2); // … to right margin
    expect(rule.y1).toBeCloseTo(rule.y0, 6);
    // … headerRuleGap (9pt) below the photo's bottom edge,
    expect(rule.y0).toBeCloseTo(placement.y - T1.headerRuleGap, 2);
    // below every header text line, and above the first section heading.
    const nat = runs.find((r) => r.text === "deutscher")!;
    expect(rule.y0).toBeLessThan(nat.y - 4);
    const profil = runs.find((r) => r.text === "PROFIL")!;
    expect(profil.y + T1.heading * 0.72).toBeLessThan(rule.y0);
  });

  it("vertically centers the header text block against the photo band (no dead space beside the photo)", async () => {
    const cv = baseCv();
    cv.personal.photo = photoPngDataUrl(300, 400);
    const pdf = await PDFDocument.load(await generateCvPdf(cv));
    const runs = pageTextRuns(pdf, 0);
    const name = runs.find((r) => r.text === "Mustapha Drif")!;
    const other = runs.find((r) => r.text === "deutscher")!;
    // Line-box edges via the renderer's math: top of the name line box,
    // bottom of the last (facts) line box.
    const nameTop = name.y + baselineOffset(T1.name, T1.nameLh);
    const otherBottom = other.y + baselineOffset(T1.contact, T1.contactLh) - T1.contact * T1.contactLh;
    const textCenter = (nameTop + otherBottom) / 2;
    const placement = imagePlacement(pageStream(pdf, 0))!;
    const photoCenter = placement.y + placement.h / 2;
    expect(Math.abs(textCenter - photoCenter), `text ${textCenter} vs photo ${photoCenter}`).toBeLessThan(0.05);
    // and the text block stays left of the photo (photoGap 18pt)
    for (const r of runs.filter((x) => x.y > placement.y)) {
      expect(r.x + runWidth(r), `"${r.text}" runs into the photo column`).toBeLessThanOrEqual(placement.x - T1.photoGap + 0.01);
    }
  });

  it("applies NO header shift without a photo, and none when the text is taller than the photo", async () => {
    const contentTop = A4_HEIGHT - MARGIN_TOP; // comfortable tier
    const nameTopOf = (pdf: PDFDocument): number => {
      const name = pageTextRuns(pdf, 0).find((r) => r.text === "Mustapha Drif")!;
      return name.y + baselineOffset(T1.name, T1.nameLh);
    };
    // (a) without a photo: the name starts at the very top.
    const a = await PDFDocument.load(await generateCvPdf(baseCv()));
    expect(nameTopOf(a)).toBeCloseTo(contentTop, 2);
    // (b) photo + a header text block TALLER than the 115pt photo band: no shift.
    const cv = baseCv();
    cv.personal.photo = photoPngDataUrl(300, 400);
    cv.personal.professionalTitle =
      "Fachinformatiker für Systemintegration und Vernetzte Systeme — Bewerbung als Auszubildender in der Fachrichtung " +
      "Informaticstechniker für Daten- und Systemanalyse bei der sehr sehr sehr sehr sehr langen Unternehmensname " +
      "GmbH & Co. KG mit Sitz in einem überregional bedeutenden Wirtschaftsstandort";
    const b = await PDFDocument.load(await generateCvPdf(cv));
    const titleRuns = pageTextRuns(b, 0).filter((r) => r.size === T1.title);
    expect(titleRuns.length).toBeGreaterThanOrEqual(4); // the title really wraps into several lines
    expect(nameTopOf(b)).toBeCloseTo(contentTop, 2);
    // the divider then follows the TEXT block (not the photo)
    const placement = imagePlacement(pageStream(b, 0))!;
    const rule = strokeLines(pageStream(b, 0)).find((l) => closeColor(l.color, C_ACCENT))!;
    expect(rule.y0).toBeLessThan(placement.y - T1.headerRuleGap - 1);
  });
});

describe("AUTO BEWERB — exact page count: normal, long, stress, oversized (one-page policy)", () => {
  it("normal, long-but-realistic and photo variants render EXACTLY one page; oversized input errors explicitly", async () => {
    // normal
    expect((await PDFDocument.load(await generateCvPdf(baseCv()))).getPageCount()).toBe(1);
    // content-rich (every section filled)
    expect((await PDFDocument.load(await generateCvPdf(richCv()))).getPageCount()).toBe(1);
    // long-but-realistic (near-max PROFIL, all sections, 3:4 photo)
    const cv = richCv();
    cv.personal.photo = photoPngDataUrl(300, 400);
    cv.summary = "Langer, aber realistischer Profiltext. ".repeat(12);
    expect((await PDFDocument.load(await generateCvPdf(cv))).getPageCount()).toBe(1);
    // oversized (pathologically long): an explicit, actionable validation
    // error — NEVER a silent second page.
    await expect(generateCvPdf(longCv())).rejects.toBeInstanceOf(CvPdfOverflowError);
    await expect(generateCvPdf(longCv())).rejects.toMatchObject({ code: "cv_overflow" });
    await expect(generateCvPdf(longCv())).rejects.toThrow(/A4-Seite/);
  });
});

describe("AUTO BEWERB — one-page contract under long content", () => {
  /**
   * Long-but-realistic profile: a ~4-line PROFIL (the 900-char cap keeps
   * longer ones honest), every contact field, 2 jobs × 3-4 bullets +
   * achievement, 2 educations, 8 skills, 3 languages, 3 certificates,
   * 2 projects with descriptions, 3 interests + a 3:4 photo.
   */
  function stressCv(): CvDocument {
    const cv = richCv();
    cv.personal.photo = photoPngDataUrl(300, 400);
    cv.summary =
      "Motivierter und zuverlässiger Fachinformatiker für Systemintegration mit Erfahrung im Aufbau und Betrieb " +
      "kleiner Netzwerke: Systemintegration, Netzwerktechnik, Linux-Betriebssysteme und Kubernetes-Administration. " +
      "Gewohnt, strukturiert und eigenständig zu arbeiten, komplexe Zusammenhänge verständlich zu dokumentieren " +
      "und technische Lösungen sorgfältig zu planen, umzusetzen und abzunehmen — möchte die eigene Erfahrung " +
      "jetzt in einem engagierten Team einbringen und Verantwortung übernehmen.";
    cv.skills = ["Java", "Netzwerktechnik", "Systemintegration", "Kubernetes", "Linux", "Bewerbung", "Schaltpläne lesen", "Teamarbeit"];
    return cv;
  }

  it("fits long-but-realistic content on EXACTLY one A4 page", async () => {
    const pdf = await PDFDocument.load(await generateCvPdf(stressCv()));
    expect(pdf.getPageCount(), "the one-page contract must hold for realistic content").toBe(1);
    // …and nothing is lost: every fact of the stress profile is present.
    const text = fullText(pdf);
    for (const fact of [
      "Mustapha Drif",
      "Praktikant Kältetechnik",
      "Auszubildender Fachinformatiker",
      "Abitur — Gymnasium",
      "Schulvorbereitung",
      "Java",
      "Netzwerktechnik",
      "Schaltpläne lesen",
      "Deutsch",
      "verhandlungssicher",
      "Arabisch",
      "IT-Support-Zertifikat",
      "Erste Hilfe — DRK — 2024",
      "Heimnetzwerk",
      "Schul-Wiki",
      "IT-Projekte",
      "Fußball",
      "Musik",
      "Verantwortung übernehmen", // end of the long PROFIL
    ]) {
      expect(text, `missing: ${fact}`).toContain(fact);
    }
  });

  it("long words and long text wrap without clipping the page, overlapping the photo or overlapping each other", async () => {
    const cv = stressCv();
    // A word far longer than any line width (character-level wrap kicks in).
    cv.personal.website = "www.unser-sehr-langes-unternehmens-webportal-mit-einem-sehr-langem-domain-namen.example";
    const pdf = await PDFDocument.load(await generateCvPdf(cv));
    expect(pdf.getPageCount()).toBe(1);
    const placement = imagePlacement(pageStream(pdf, 0));
    for (let i = 0; i < pdf.getPageCount(); i += 1) {
      const runs = pageTextRuns(pdf, i);
      expect(runs.length).toBeGreaterThan(0);
      for (const run of runs) {
        const w = runWidth(run);
        expect(run.x, `p${i + 1} "${run.text}" left of page`).toBeGreaterThanOrEqual(OUTER_LEFT);
        expect(run.x + w, `p${i + 1} "${run.text}" right of page`).toBeLessThanOrEqual(OUTER_RIGHT);
        expect(run.y - run.size * 0.28, `p${i + 1} "${run.text}" clipped below`).toBeGreaterThanOrEqual(9 * MM - 1.5);
        expect(run.y + run.size * 0.72, `p${i + 1} "${run.text}" clipped above`).toBeLessThanOrEqual(A4_HEIGHT - 9 * MM + 1.5);
        // No text run may intersect the photograph.
        if (placement) {
          const topEdge = run.y + run.size * 0.72;
          const bottomEdge = run.y - run.size * 0.28;
          const intersects =
            run.x < placement.x + placement.w + 1 &&
            run.x + w > placement.x - 1 &&
            topEdge > placement.y + 1 &&
            bottomEdge < placement.y + placement.h - 1;
          expect(intersects, `p${i + 1} "${run.text}" overlaps the photo`).toBe(false);
        }
      }
      // No two runs overlap each other (same-line collisions or line-box overlap).
      for (let a = 0; a < runs.length; a += 1) {
        for (let b = a + 1; b < runs.length; b += 1) {
          const ra = runs[a];
          const rb = runs[b];
          const hOverlap = ra.x < rb.x + runWidth(rb) - 0.01 && rb.x < ra.x + runWidth(ra) - 0.01;
          const vOverlap =
            ra.y - ra.size * 0.2 < rb.y + rb.size * 0.7 && rb.y - rb.size * 0.2 < ra.y + ra.size * 0.7;
          expect(hOverlap && vOverlap, `p${i + 1} "${ra.text}" overlaps "${rb.text}"`).toBe(false);
        }
      }
    }
  });
});

/* ------------------------------------------------------------------ */
/* Static contract of the renderer module                               */
/* ------------------------------------------------------------------ */

describe("AUTO BEWERB — ATS renderer contract (module + source)", () => {
  const readSource = (p: string): string =>
    readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
  const source = readSource("src/lib/auto-bewerb/cv-pdf.ts");

  it("exports no icon helpers any more (contactIconAxis removed)", () => {
    expect("contactIconAxis" in cvPdfModule).toBe(false);
    expect(Object.keys(cvPdfModule).sort()).toEqual(["CvPdfOverflowError", "cvPdfFilename", "generateCvPdf"]);
  });

  it("draws no vector glyphs: no SVG paths, circles or ellipses in the renderer", () => {
    for (const api of ["drawSvgPath", "drawCircle", "drawEllipse"]) expect(source).not.toContain(api);
  });

  it("the template identity honors an explicit user photo shape (keep() guard)", () => {
    const shared = readSource("src/components/cv-templates/shared.tsx");
    expect(shared).toMatch(/identity\.photoShape\s*\?\s*keep\(s\.photo\.shape, d\.photo\.shape, identity\.photoShape\)\s*:\s*s\.photo\.shape/);
  });
});
