/**
 * AUTO BEWERB — A4 CV document renderer (functional tests).
 *
 * `generateCvPdf` renders the saved CvDocument to a real PDF in the
 * "classic reference" layout (src/lib/auto-bewerb/cv-pdf.ts):
 *
 *   - Helvetica typography only (regular / bold / oblique), black on white
 *   - CENTERED header: bold name, italic title, one centered contact line with
 *     small VECTOR icons (pin, mail, phone, globe, linkedin — in that order,
 *     placed on the shared contactIconAxis) and a centered META facts line
 *     (Geburtsdatum | Staatsangehörigkeit | Verfügbarkeit); the text is
 *     centered in the column BESIDE the photo
 *   - UPPERCASE bold INK section headings with a full-width black rule below
 *     (no header divider rule)
 *   - entries: bold "Org," + italic title on the left, "dates | location"
 *     right-aligned on the same first baseline, then "-" dash bullets
 *   - skills / languages / certificates as wrapped "  |  "-separated inline
 *     lists (languages: bold name + "(Level)")
 *   - the photo top-right, aspect preserved, plain 0.6pt RULE-colored frame
 *
 * The ONE-PAGE POLICY: the renderer measures the whole document and picks
 * the most comfortable density tier that fits exactly one A4 page — nothing
 * is ever removed to save space. If even the densest readable tier
 * overflows (the longCv fixture: 14 jobs × 5 bullets), the render throws
 * CvPdfOverflowError — an explicit, actionable validation error. Only
 * callers that opt in with `allowMultiPage: true` get the overflow
 * rendering (running header with an INK underline + subtle page numbers,
 * EVERY entry kept).
 *
 * The preview and the PDF export serve the SAME bytes, so the document
 * contract verified here holds for both: true A4 page size, exactly one page
 * for realistic profiles, the embedded photograph (when present),
 * preservation of every verified candidate fact, and German characters
 * (ä ö ü ß) without rendering errors.
 *
 * The layout assertions parse the PDF content stream (text runs with their
 * exact x/y positions, fonts, fill colors, stroked rules/frames, icon paths
 * and the image placement matrix) — they verify the actual geometry, not
 * just the presence of text.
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
  name: 25, nameLh: 1.15, title: 12.5, titleLh: 1.3, contact: 9.5, contactLh: 1.55,
  heading: 11, headingLh: 1.2, headingPadB: 3, base: 10.5, baseLh: 1.42,
  headerTitleGap: 2, headerContactGap: 9, otherGap: 1, headerBottomGap: 4,
  sectionGap: 15, sectionPadT: 6, ruleTh: 0.8, bulletTop: 1.2, bulletIndent: 19, bulletDash: 9,
  iconSize: 8.25, iconTextGap: 4.5, contactItemGap: 14,
  photoW: 92, photoH: 115, photoGap: 18,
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
    const font = body.match(/\/(Helvetica[^ ]*) ([\d.]+) Tf/);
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

let helvReg: PDFFont;
let helvBold: PDFFont;
let helvOblique: PDFFont;
let helvBoldOblique: PDFFont;

beforeAll(async () => {
  const doc = await PDFDocument.create();
  helvReg = await doc.embedFont(StandardFonts.Helvetica);
  helvBold = await doc.embedFont(StandardFonts.HelveticaBold);
  helvOblique = await doc.embedFont(StandardFonts.HelveticaOblique);
  helvBoldOblique = await doc.embedFont(StandardFonts.HelveticaBoldOblique);
});

/** Rendered width of a run (exact font metrics, per embedded font family;
 *  BoldItalic is checked before Bold/Italic — they share the "Helvetica-Bold" prefix). */
function runWidth(run: TextRun): number {
  const font = run.font.startsWith("Helvetica-BoldOblique")
    ? helvBoldOblique
    : run.font.startsWith("Helvetica-Bold")
      ? helvBold
      : run.font.startsWith("Helvetica-Oblique")
        ? helvOblique
        : helvReg;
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

/** The classic palette (cv-pdf.ts). */
const C_INK: [number, number, number] = [0, 0, 0]; // name, title, headings, rules, entry leads
const C_BODY: [number, number, number] = [17 / 255, 17 / 255, 17 / 255]; // #111 text, bullets, icons
const C_META: [number, number, number] = [64 / 255, 64 / 255, 64 / 255]; // #404040 facts line, technologies, page numbers
const C_RULE: [number, number, number] = [150 / 255, 150 / 255, 150 / 255]; // #969696 photo frame

const isBold = (r: TextRun): boolean => r.font.startsWith("Helvetica-Bold");
const isItalic = (r: TextRun): boolean => r.font.startsWith("Helvetica-Oblique") || r.font.startsWith("Helvetica-BoldOblique");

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

describe("AUTO BEWERB — one-page A4 CV renderer (classic layout)", () => {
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
    // comfortable tier name size (centered on the page) + 15mm side margin (the baseCv fixture is lean enough for it)
    expect(name.size).toBeCloseTo(T1.name, 2);
    expect(name.x + runWidth(name) / 2).toBeCloseTo(A4_WIDTH / 2, 2);
    const profil = runs.find((r) => r.text === "PROFIL")!;
    expect(profil.size).toBeCloseTo(T1.heading, 2);
    expect(profil.x).toBeCloseTo(MARGIN_X, 2);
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
    // densest tier (the last density that was tried): 19pt name, 9mm margins
    const name = pageTextRuns(pdf, 0).find((r) => r.text === "Mustapha Drif")!;
    expect(name.size).toBeCloseTo(19, 2);
    expect(name.x + runWidth(name) / 2).toBeCloseTo(A4_WIDTH / 2, 2);
    expect(pageTextRuns(pdf, 0).find((r) => r.text === "PROFIL")!.x).toBeCloseTo(9 * MM, 2);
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

describe("AUTO BEWERB — classic layout geometry", () => {
  it("uses the Helvetica family for ALL text (no Times); italic for title / entry details / technologies, bold for name / headings / leads / language names", async () => {
    const pdf = await PDFDocument.load(await generateCvPdf(richCv()));
    const runs = pageTextRuns(pdf, 0);
    expect(runs.length).toBeGreaterThan(30);
    expect(runs.filter((r) => !r.font.startsWith("Helvetica")).length).toBe(0);
    expect(runs.some((r) => r.font.startsWith("Times"))).toBe(false);
    expect(runs.some((r) => r.font.startsWith("Helvetica-BoldOblique"))).toBe(false);
    const name = runs.find((r) => r.text === "Mustapha Drif")!;
    expect(isBold(name) && !isItalic(name)).toBe(true);
    const title = runs.find((r) => r.text === "Fachinformatiker für Systemintegration — Bewerbung bei Henkel")!;
    expect(isItalic(title) && !isBold(title)).toBe(true);
    // entry: bold "Org," + italic " title"
    const lead = runs.find((r) => r.text === "Kältebau Nord GmbH,")!;
    const detail = runs.find((r) => r.text === " Praktikant Kältetechnik")!;
    expect(isBold(lead) && !isItalic(lead)).toBe(true);
    expect(isItalic(detail) && !isBold(detail)).toBe(true);
    // headings bold; languages: bold name + regular level
    expect(isBold(runs.find((r) => r.text === "BERUFSERFAHRUNG")!)).toBe(true);
    expect(isBold(runs.find((r) => r.text === "Deutsch")!)).toBe(true);
    const level = runs.find((r) => r.text === " (verhandlungssicher)")!;
    expect(isBold(level) || isItalic(level)).toBe(false);
    // the complete set of italic text
    const italic = runs.filter(isItalic).map((r) => r.text).sort();
    expect(italic).toEqual(
      [
        "Fachinformatiker für Systemintegration — Bewerbung bei Henkel",
        " Praktikant Kältetechnik",
        " Auszubildender Fachinformatiker",
        " Abitur — Gymnasium",
        " Schulvorbereitung",
        " Eigenbau",
        " Entwicklung",
        "Linux, VLAN, DNS",
        "Markdown",
      ].sort(),
    );
  });

  it("paints the classic palette: INK name/title/headings/leads/language names, BODY text, META facts line + technologies, black rules", async () => {
    const pdf = await PDFDocument.load(await generateCvPdf(richCv()));
    const runs = pageTextRuns(pdf, 0);
    const find = (t: string): TextRun => {
      const r = runs.find((x) => x.text === t);
      expect(r, `run "${t}" missing`).toBeTruthy();
      return r!;
    };
    expect(closeColor(colorOf(find("Mustapha Drif")), C_INK)).toBe(true);
    expect(closeColor(colorOf(find("Fachinformatiker für Systemintegration — Bewerbung bei Henkel")), C_INK)).toBe(true);
    const heading = find("BERUFSERFAHRUNG");
    expect(closeColor(colorOf(heading), C_INK)).toBe(true);
    expect(isBold(heading)).toBe(true);
    // contact: value BODY regular (no labels any more)
    const contact = find("mustapha.drif@example.de");
    expect(closeColor(colorOf(contact), C_BODY)).toBe(true);
    expect(isBold(contact) || isItalic(contact)).toBe(false);
    // facts line META
    const facts = runs.find((r) => r.text.startsWith("Geburtsdatum: "))!;
    expect(closeColor(colorOf(facts), C_META)).toBe(true);
    // entries: lead + detail INK, dates|location + bullets BODY
    expect(closeColor(colorOf(find("Kältebau Nord GmbH,")), C_INK)).toBe(true);
    expect(closeColor(colorOf(find(" Praktikant Kältetechnik")), C_INK)).toBe(true);
    expect(closeColor(colorOf(find("06/2025 – 08/2025 | Hamburg")), C_BODY)).toBe(true);
    expect(closeColor(colorOf(find("Montage von Heizungsanlagen")), C_BODY)).toBe(true);
    expect(closeColor(colorOf(find("-")), C_BODY)).toBe(true);
    // inline lists: items + separator BODY, language names INK
    expect(closeColor(colorOf(find("Java")), C_BODY)).toBe(true);
    expect(closeColor(colorOf(runs.find((r) => r.text === "  |  ")!), C_BODY)).toBe(true);
    expect(closeColor(colorOf(find("Deutsch")), C_INK)).toBe(true);
    expect(closeColor(colorOf(find(" (verhandlungssicher)")), C_BODY)).toBe(true);
    // project technologies META italic
    expect(closeColor(colorOf(find("Linux, VLAN, DNS")), C_META)).toBe(true);
    // every section rule is pure black
    const rules = strokeLines(pageStream(pdf, 0)).filter((l) => !closeColor(l.color, [1, 1, 1])); // (not the mail icon's white strokes)
    expect(rules.length).toBeGreaterThanOrEqual(6);
    for (const r of rules) expect(closeColor(r.color, C_INK)).toBe(true);
  });

  it("lays out a CENTERED header (bold name → italic title → icon contact line → facts line)", async () => {
    const pdf = await PDFDocument.load(await generateCvPdf(baseCv()));
    const runs = pageTextRuns(pdf, 0);
    const cx = A4_WIDTH / 2; // no photo → centered on the content column = the page
    const centre = (r: TextRun): number => r.x + runWidth(r) / 2;
    const contentTop = A4_HEIGHT - MARGIN_TOP;
    const name = runs.find((r) => r.text === "Mustapha Drif")!;
    expect(name.size).toBeCloseTo(T1.name, 2);
    expect(centre(name)).toBeCloseTo(cx, 2);
    // no photo → the name's line box starts exactly at the top margin
    expect(name.y + baselineOffset(T1.name, T1.nameLh)).toBeCloseTo(contentTop, 2);
    // title: italic, centered, headerTitleGap below the name's line box
    const title = runs.find((r) => r.text === "Fachinformatiker — Bewerbung bei Tech GmbH")!;
    expect(title.size).toBeCloseTo(T1.title, 2);
    expect(centre(title)).toBeCloseTo(cx, 2);
    const titleTop = contentTop - T1.name * T1.nameLh - T1.headerTitleGap;
    expect(title.y).toBeCloseTo(titleTop - baselineOffset(T1.title, T1.titleLh), 3);
    // contact line: pin / mail / phone items (icon + text) on ONE shared baseline, centered as a group
    const loc = runs.find((r) => r.text === "Düsseldorf, Deutschland")!;
    const mail = runs.find((r) => r.text === "mustapha.drif@example.de")!;
    const phone = runs.find((r) => r.text === "+49 151 23456789")!;
    const contactTop = titleTop - T1.title * T1.titleLh + 0 - T1.headerContactGap;
    const contactBaseline = contactTop - baselineOffset(T1.contact, T1.contactLh);
    for (const r of [loc, mail, phone]) {
      expect(r.size).toBeCloseTo(T1.contact, 2);
      expect(r.y).toBeCloseTo(contactBaseline, 3);
    }
    const iconW = T1.iconSize + T1.iconTextGap;
    const itemW = (r: TextRun): number => iconW + runWidth(r);
    const total = itemW(loc) + itemW(mail) + itemW(phone) + 2 * T1.contactItemGap;
    expect(loc.x).toBeCloseTo(cx - total / 2 + iconW, 2);
    expect(mail.x).toBeCloseTo(loc.x + runWidth(loc) + T1.contactItemGap + iconW, 2);
    expect(phone.x).toBeCloseTo(mail.x + runWidth(mail) + T1.contactItemGap + iconW, 2);
    // facts line: centered, META, otherGap below the contact line box
    const facts = runs.find((r) => r.text === "Staatsangehörigkeit: deutscher")!;
    expect(facts.size).toBeCloseTo(T1.contact, 2);
    expect(centre(facts)).toBeCloseTo(cx, 2);
    const factsTop = contactTop - T1.contact * T1.contactLh - T1.otherGap;
    expect(facts.y).toBeCloseTo(factsTop - baselineOffset(T1.contact, T1.contactLh), 3);
  });

  it("draws the contact icons as vector glyphs left of each contact item, centered on the shared contactIconAxis", async () => {
    const cv = baseCv();
    cv.personal.linkedin = "linkedin.com/in/md";
    const pdf = await PDFDocument.load(await generateCvPdf(cv));
    const runs = pageTextRuns(pdf, 0);
    const stream = pageStream(pdf, 0);
    const at = (re: RegExp): { x: number; y: number } => {
      const m = stream.match(re);
      expect(m, `icon signature ${re}`).toBeTruthy();
      return { x: Number(m![1]), y: Number(m![2]) };
    };
    const pin = at(/1 0 0 1 ([\d.]+) ([\d.]+) cm\s*1 0 0 1 0 0 cm\s*1 0 0 -1 0 0 cm\s*[\d. ]+ rg\s*\[\] 0 d\s*1\.2 0 m/);
    const mail = at(/1 0 0 1 ([\d.]+) ([\d.]+) cm\s*1 0 0 1 0 0 cm\s*1 0 0 1 0 0 cm\s*0 0 m\s*0 5\.8 l\s*8\.4 5\.8 l/);
    const phone = at(/1 0 0 1 ([\d.]+) ([\d.]+) cm\s*1 0 0 1 0 0 cm\s*1 0 0 -1 0 0 cm\s*[\d. ]+ rg\s*\[\] 0 d\s*2\.38 3\.88 m/);
    const li = at(/1 0 0 1 ([\d.]+) ([\d.]+) cm\s*1 0 0 1 0 0 cm\s*1 0 0 1 0 0 cm\s*0 0 m\s*0 7\.4 l\s*7\.4 7\.4 l/);
    const loc = runs.find((r) => r.text === "Düsseldorf, Deutschland")!;
    const mailT = runs.find((r) => r.text === "mustapha.drif@example.de")!;
    const phoneT = runs.find((r) => r.text === "+49 151 23456789")!;
    const liT = runs.find((r) => r.text === "linkedin.com/in/md")!;
    const iconW = T1.iconSize + T1.iconTextGap;
    // reference order: pin, mail, phone, (globe), linkedin — each icon sits iconSize + gap left of its text
    expect(pin.x).toBeCloseTo(loc.x - iconW, 2);
    expect(mail.x).toBeCloseTo(mailT.x - iconW, 2);
    expect(phone.x).toBeCloseTo(phoneT.x - iconW, 2);
    expect(li.x).toBeCloseTo(liT.x - iconW, 2);
    expect(pin.x).toBeLessThan(mail.x);
    expect(mail.x).toBeLessThan(phone.x);
    expect(phone.x).toBeLessThan(li.x);
    // all on the same contact line; the filled glyph boxes are centered exactly on the shared axis
    for (const t of [loc, mailT, phoneT, liT]) expect(t.y).toBeCloseTo(mailT.y, 3);
    const axis = cvPdfModule.contactIconAxis(mailT.y, T1.contact);
    expect(mail.y + 2.9).toBeCloseTo(axis, 3); // envelope: 5.8pt tall box
    expect(li.y + 3.7).toBeCloseTo(axis, 3); // LinkedIn square: 7.4pt box
    // the LinkedIn glyph carries a white bold "in", centered in its square
    const inRun = runs.find((r) => r.text === "in")!;
    expect(inRun, "linkedin 'in' glyph").toBeTruthy();
    expect(isBold(inRun)).toBe(true);
    expect(closeColor(inRun.color, [1, 1, 1])).toBe(true);
    expect(inRun.x).toBeGreaterThan(li.x);
    expect(inRun.x + runWidth(inRun)).toBeLessThan(li.x + 7.4);
    // no text labels any more
    for (const label of ["E-Mail", "Telefon", "Wohnort", "Website", "LinkedIn:"]) {
      expect(runs.some((r) => r.text.includes(label)), label).toBe(false);
    }
  });

  it("lists the contact items in the reference order (pin, mail, phone, globe, linkedin), wrapping into CENTERED lines", async () => {
    const cv = baseCv();
    cv.personal.website = "www.example.de";
    cv.personal.linkedin = "linkedin.com/in/md";
    const pdf = await PDFDocument.load(await generateCvPdf(cv));
    const runs = pageTextRuns(pdf, 0);
    const contactRuns = runs.filter((r) => r.size === T1.contact && !r.text.startsWith("Staatsangehörigkeit"));
    const header = readingText(contactRuns);
    expectInOrder(header, [
      "Düsseldorf, Deutschland",
      "mustapha.drif@example.de",
      "+49 151 23456789",
      "www.example.de",
      "linkedin.com/in/md",
    ]);
    // five items do not fit one line → they wrap into multiple lines, each centered as a group
    const lines = readingLines(contactRuns);
    expect(lines.length).toBeGreaterThanOrEqual(2);
    const iconW = T1.iconSize + T1.iconTextGap;
    for (const ln of lines) {
      const last = ln.runs[ln.runs.length - 1];
      const left = ln.runs[0].x - iconW;
      const right = last.x + runWidth(last);
      expect((left + right) / 2, `line "${ln.text}" not centered`).toBeCloseTo(A4_WIDTH / 2, 2);
      expect(left).toBeGreaterThanOrEqual(MARGIN_X - 0.01);
      expect(right).toBeLessThanOrEqual(RIGHT + 0.01);
    }
  });

  it("shows the facts line as ONE centered META line (Geburtsdatum | Staatsangehörigkeit | Verfügbarkeit)", async () => {
    const runsA = pageTextRuns(await PDFDocument.load(await generateCvPdf(richCv())), 0); // availability "ab 01.09.2026"
    const factsA = runsA.find((r) => r.text.startsWith("Geburtsdatum: "))!;
    expect(factsA.text).toBe("Geburtsdatum: 04.06.2007 | Staatsangehörigkeit: deutscher | Verfügbarkeit: ab 01.09.2026");
    expect(isBold(factsA) || isItalic(factsA)).toBe(false);
    expect(closeColor(factsA.color, C_META)).toBe(true);
    expect(factsA.x + runWidth(factsA) / 2).toBeCloseTo(A4_WIDTH / 2, 2);

    // an availability that already reads "Verfügbar …" is not labelled again
    const b = baseCv();
    b.personal.availability = "Verfügbar ab sofort";
    const runsB = pageTextRuns(await PDFDocument.load(await generateCvPdf(b)), 0);
    expect(runsB.some((r) => r.text.includes("Verfügbarkeit"))).toBe(false);
    expect(runsB.some((r) => r.text === "Staatsangehörigkeit: deutscher | Verfügbar ab sofort")).toBe(true);

    // availability alone gets its label
    const c = cvEmpty();
    c.personal.fullName = "Test Person";
    c.personal.availability = "ab 01.09.2026";
    const runsC = pageTextRuns(await PDFDocument.load(await generateCvPdf(c)), 0);
    expect(runsC.some((r) => r.text === "Verfügbarkeit: ab 01.09.2026")).toBe(true);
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

  it("frames the photo with a plain stroked 0.6pt RULE rectangle (no rounded-corner notches, drawn after the image)", async () => {
    for (const [w, h] of [[300, 400], [300, 300]] as const) {
      const cv = baseCv();
      cv.personal.photo = photoPngDataUrl(w, h);
      const pdf = await PDFDocument.load(await generateCvPdf(cv));
      const stream = pageStream(pdf, 0);
      const p = imagePlacement(stream)!;
      const rects = strokeRects(stream);
      expect(rects.length, "exactly one stroked rectangle (the frame)").toBe(1);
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
    }
  });

  it("the header carries the five vector icons (above the first section) and the photo; icons never touch the body", async () => {
    const cv = richCv();
    cv.personal.photo = photoPngDataUrl(300, 400);
    const pdf = await PDFDocument.load(await generateCvPdf(cv));
    const stream = pageStream(pdf, 0);
    const g = graphicsOnly(stream);
    expect(/[\d.]+ 0 0 -[\d.]+ 0 0 cm/.test(g), "y-flipped svg-path glyphs (pin tip, handset)").toBe(true); // scaled with the tier
    expect(/\n(f|B|f\*|B\*)\n/.test(g), "filled glyph paths present").toBe(true);
    expect((stream.match(/\/Image-[^ ]+ Do/g) ?? []).length).toBe(1);
    const runs = pageTextRuns(pdf, 0);
    const profilTop = runs.find((r) => r.text === "PROFIL")!.y + T1.heading;
    // every icon anchor (cm translation of a filled glyph) lies above the first section heading
    const anchors = [...g.matchAll(/1 0 0 1 ([\d.]+) ([\d.]+) cm\s*1 0 0 1 0 0 cm/g)].map((m) => Number(m[2]));
    expect(anchors.length).toBeGreaterThanOrEqual(5);
    for (const y of anchors) expect(y).toBeGreaterThan(profilTop);
  });

  it("right-aligns 'dates | location' at the right content edge on the lead's first baseline; dash bullets follow", async () => {
    const pdf = await PDFDocument.load(await generateCvPdf(jobCv()));
    const runs = pageTextRuns(pdf, 0);
    const lead = runs.find((r) => r.text === "Tech GmbH,")!;
    const detail = runs.find((r) => r.text === " Systemadministrator")!;
    const meta = runs.find((r) => r.text === "2022/03 – heute | Hamburg")!;
    expect(lead && detail && meta).toBeTruthy();
    expect(isBold(lead)).toBe(true);
    expect(isItalic(detail)).toBe(true);
    expect(lead.size).toBeCloseTo(T1.base, 2);
    expect(lead.x).toBeCloseTo(MARGIN_X, 2);
    expect(detail.x).toBeCloseTo(lead.x + runWidth(lead), 2); // italic title directly after "Org,"
    expect(detail.y).toBeCloseTo(lead.y, 3);
    // meta: same baseline, flush right, body size, regular
    expect(meta.y).toBeCloseTo(lead.y, 3);
    expect(meta.x + runWidth(meta)).toBeCloseTo(RIGHT, 2);
    expect(meta.size).toBeCloseTo(T1.base, 2);
    expect(isBold(meta) || isItalic(meta)).toBe(false);
    // …left text and right meta never collide
    expect(detail.x + runWidth(detail)).toBeLessThan(meta.x - 10);
    // nothing else on the lead line (no stacked sub-line any more)
    expect(runs.filter((r) => near(r.y, lead.y, 0.5)).length).toBe(3);
    // bullets: "-" at the dash column, text at the indent, first baseline one line box + bulletTop below the lead
    const b1 = runs.find((r) => r.text === "Wartung der IT-Infrastruktur")!;
    const b2 = runs.find((r) => r.text === "Betreuung der Endanwender")!;
    const lineBox = T1.base * T1.baseLh;
    expect(lead.y - b1.y).toBeCloseTo(lineBox + T1.bulletTop, 3);
    expect(b1.y - b2.y).toBeCloseTo(lineBox + T1.bulletTop, 3);
    expect(b1.x).toBeCloseTo(MARGIN_X + T1.bulletIndent, 2);
    for (const b of [b1, b2]) {
      const dash = runs.find((r) => r.text === "-" && near(r.y, b.y, 0.01))!;
      expect(dash, "dash on the bullet's baseline").toBeTruthy();
      expect(dash.x).toBeCloseTo(MARGIN_X + T1.bulletDash, 2);
    }
    expect(runs.some((r) => r.text === "•")).toBe(false);
  });

  it("joins only the provided parts of 'dates | location' and hides them via customization", async () => {
    const cv = jobCv();
    cv.experience[0].location = "";
    let runs = pageTextRuns(await PDFDocument.load(await generateCvPdf(cv)), 0);
    expect(runs.some((r) => r.text === "2022/03 – heute")).toBe(true); // no dangling " | "
    expect(runs.some((r) => /^2022\/03 – heute \|/.test(r.text) || r.text.endsWith(" |"))).toBe(false);

    const noDates = jobCv();
    noDates.experience[0].start = "";
    noDates.experience[0].isCurrent = false;
    runs = pageTextRuns(await PDFDocument.load(await generateCvPdf(noDates)), 0);
    expect(runs.some((r) => r.text === "Hamburg")).toBe(true); // location only, no leading " | "

    const hidden = jobCv();
    const s = defaultCvCustomization();
    s.entries.showDates = false;
    s.entries.showLocation = false;
    hidden.customization = s;
    runs = pageTextRuns(await PDFDocument.load(await generateCvPdf(hidden)), 0);
    expect(runs.some((r) => r.text.includes("2022/03"))).toBe(false);
    expect(runs.some((r) => r.text.includes("Hamburg"))).toBe(false);
    expect(runs.some((r) => r.text === "Tech GmbH,")).toBe(true);
  });

  it("renders skills as ONE inline flow in reading order with '  |  ' separators", async () => {
    const cv = baseCv(); // 5 short skills → one line
    const pdf = await PDFDocument.load(await generateCvPdf(cv));
    const runs = pageTextRuns(pdf, 0);
    const heading = runs.find((r) => r.text === "KENNTNISSE")!;
    const java = runs.find((r) => r.text === "Java")!;
    expect(java.x).toBeCloseTo(MARGIN_X, 2); // no bullet indent, no grid column
    expect(java.y).toBeLessThan(heading.y);
    const line = readingLines(runs).find((l) => near(l.y, java.y, 0.01))!;
    expect(line.text).toBe(cv.skills.join("  |  "));
    // contiguous runs: skill, sep, skill, sep … each starting where the previous ends
    expect(line.runs.map((r) => r.text)).toEqual(cv.skills.flatMap((sk, i) => (i ? ["  |  ", sk] : [sk])));
    for (let i = 1; i < line.runs.length; i += 1) {
      const prev = line.runs[i - 1];
      expect(line.runs[i].x).toBeCloseTo(prev.x + runWidth(prev), 2);
    }
    for (const r of line.runs) {
      expect(r.size).toBeCloseTo(T1.base, 2);
      expect(closeColor(r.color, C_BODY)).toBe(true);
      expect(isBold(r) || isItalic(r)).toBe(false);
    }
  });

  it("wraps a long skills list into further full-width lines without splitting items or dangling separators", async () => {
    const cv = baseCv();
    cv.skills = Array.from({ length: 24 }, (_, i) => `Kompetenzbereich ${i + 1}`);
    const pdf = await PDFDocument.load(await generateCvPdf(cv));
    const runs = pageTextRuns(pdf, 0);
    const left = runs.find((r) => r.text === "KENNTNISSE")!.x;
    const contentRight = A4_WIDTH - left;
    const skillLines = readingLines(runs).filter((l) => l.runs.some((r) => /^Kompetenzbereich \d+$/.test(r.text)));
    expect(skillLines.length).toBeGreaterThanOrEqual(2);
    for (const ln of skillLines) {
      expect(ln.runs[0].x).toBeCloseTo(left, 2); // each line starts at the left margin
      expect(ln.runs[0].text).not.toBe("  |  ");
      expect(ln.runs[ln.runs.length - 1].text).not.toBe("  |  ");
      const last = ln.runs[ln.runs.length - 1];
      expect(last.x + runWidth(last)).toBeLessThanOrEqual(contentRight + 0.01);
    }
    // reading order = document order, every item whole
    expect(skillLines.map((l) => l.text).join("  |  ")).toBe(cv.skills.join("  |  "));
  });

  it("renders languages inline as bold 'Sprache' + regular '(Level)' ('Deutsch (verhandlungssicher)')", async () => {
    const pdf = await PDFDocument.load(await generateCvPdf(richCv()));
    const runs = pageTextRuns(pdf, 0);
    const de = runs.find((r) => r.text === "Deutsch")!;
    const deLevel = runs.find((r) => r.text === " (verhandlungssicher)")!;
    expect(isBold(de)).toBe(true);
    expect(closeColor(de.color, C_INK)).toBe(true);
    expect(isBold(deLevel) || isItalic(deLevel)).toBe(false);
    expect(closeColor(deLevel.color, C_BODY)).toBe(true);
    expect(deLevel.y).toBeCloseTo(de.y, 3);
    expect(deLevel.x).toBeCloseTo(de.x + runWidth(de), 2);
    expect(de.x).toBeCloseTo(runs.find((r) => r.text === "SPRACHEN")!.x, 2);
    const line = readingLines(runs).find((l) => near(l.y, de.y, 0.01))!;
    expect(line.text).toBe("Deutsch (verhandlungssicher)  |  Englisch (sehr gut)  |  Arabisch (Muttersprache)");
    // a language without a level renders as the bold name alone
    const cv = baseCv();
    cv.languages = [{ id: "l1", language: "Türkisch", level: "" }, { id: "l2", language: "Deutsch", level: "C1" }];
    const runs2 = pageTextRuns(await PDFDocument.load(await generateCvPdf(cv)), 0);
    const tr = runs2.find((r) => r.text === "Türkisch")!;
    expect(isBold(tr)).toBe(true);
    expect(readingText(runs2)).toContain("Türkisch  |  Deutsch (C1)");
  });

  it("renders certificates as a wrapped '  |  ' list with the FULL fact set ('Name, Aussteller (Datum)')", async () => {
    const pdf = await PDFDocument.load(await generateCvPdf(richCv()));
    const runs = pageTextRuns(pdf, 0);
    const certs = ["IT-Support-Zertifikat, Tech Süd AG (2025)", "Kältetechnik-Grundkurs, Kältebau Nord (2025)", "Erste Hilfe, DRK (2024)"];
    const left = runs.find((r) => r.text === "ZERTIFIKATE")!.x;
    const certRuns = certs.map((c) => {
      const r = runs.find((x) => x.text === c);
      expect(r, `certificate "${c}" missing`).toBeTruthy();
      expect(isBold(r!) || isItalic(r!)).toBe(false);
      expect(closeColor(r!.color, C_BODY)).toBe(true);
      return r!;
    });
    // reading order, each item whole (never split across lines), no bullets
    for (let i = 1; i < certRuns.length; i += 1) {
      const a = certRuns[i - 1];
      const b = certRuns[i];
      expect(b.y < a.y || (near(b.y, a.y, 0.01) && b.x > a.x)).toBe(true);
    }
    const lines = readingLines(runs).filter((l) => l.runs.some((r) => certs.includes(r.text)));
    expect(lines.length).toBeGreaterThanOrEqual(1);
    for (const ln of lines) {
      expect(ln.runs[0].x).toBeCloseTo(left, 2); // every line starts at the left margin
      expect(ln.runs[0].text).not.toBe("  |  ");
      expect(ln.runs[ln.runs.length - 1].text).not.toBe("  |  ");
    }
    expect(lines.map((l) => l.text).join("  |  ")).toBe(certs.join("  |  "));
    expect(runs.some((r) => r.text === "•")).toBe(false);
  });

  it("renders UPPERCASE bold INK headings, each with a full-width black rule directly below", async () => {
    const pdf = await PDFDocument.load(await generateCvPdf(baseCv()));
    const runs = pageTextRuns(pdf, 0);
    const stream = pageStream(pdf, 0);
    const rules = strokeLines(stream).filter((l) => closeColor(l.color, C_INK));
    const headings = ["PROFIL", "KENNTNISSE", "SPRACHEN"];
    expect(rules.length).toBe(headings.length);
    // heading baseline → rule: line box (11 × 1.2) + padB 3 − baseline offset
    const drop = T1.heading * T1.headingLh + T1.headingPadB - baselineOffset(T1.heading, T1.headingLh);
    for (const h of headings) {
      const r = runs.find((x) => x.text === h)!;
      expect(r, `heading ${h} missing`).toBeTruthy();
      expect(isBold(r)).toBe(true);
      expect(closeColor(r.color, C_INK)).toBe(true);
      expect(r.size).toBeCloseTo(T1.heading, 2);
      expect(r.x).toBeCloseTo(MARGIN_X, 2);
      const rule = rules.find((l) => near(l.y0, r.y - drop, 0.01));
      expect(rule, `rule under ${h}`).toBeTruthy();
      expect(rule!.y1).toBeCloseTo(rule!.y0, 6); // horizontal
      expect(rule!.width).toBeCloseTo(T1.ruleTh, 3);
      expect(rule!.x0).toBeCloseTo(MARGIN_X, 2);
      expect(rule!.x1).toBeCloseTo(RIGHT, 2);
    }
    // mixed-case section titles are gone
    for (const old of ["Profil", "Kenntnisse", "Sprachen"]) expect(runs.some((r) => r.text === old)).toBe(false);
  });

  it("reading order: text sorted top-to-bottom yields every section in document order, no column interleaving", async () => {
    const pdf = await PDFDocument.load(await generateCvPdf(richCv()));
    const runs = pageTextRuns(pdf, 0);
    const lines = readingLines(runs);
    // within each visual line, runs never overlap (one column; the dates are the only right-side item)
    for (const ln of lines) {
      for (let i = 1; i < ln.runs.length; i += 1) {
        const prev = ln.runs[i - 1];
        expect(prev.x + runWidth(prev), `overlap on line "${ln.text}"`).toBeLessThanOrEqual(ln.runs[i].x + 0.01);
      }
    }
    // below the centered header every line starts at the left margin or inside the dash-bullet indent — no second column
    const profil = runs.find((r) => r.text === "PROFIL")!;
    const left = profil.x; // left margin of the chosen tier
    for (const ln of lines.filter((l) => l.y <= profil.y)) {
      expect(ln.runs[0].x - left, `line "${ln.text}" starts in a column`).toBeLessThan(T1.bulletIndent + 0.01);
      expect(ln.runs[0].x).toBeGreaterThanOrEqual(left - 0.01);
    }
    expectInOrder(lines.map((l) => l.text).join("\n"), [
      "Mustapha Drif",
      "Fachinformatiker für Systemintegration — Bewerbung bei Henkel",
      "mustapha.drif@example.de",
      "Geburtsdatum: 04.06.2007",
      "PROFIL",
      "Motivierter Fachinformatiker",
      "BERUFSERFAHRUNG",
      "Kältebau Nord GmbH, Praktikant Kältetechnik 06/2025 – 08/2025 | Hamburg",
      "- Montage von Heizungsanlagen",
      "- Wartung der IT-Infrastruktur",
      "- Erfassung von Schaltplänen",
      "- Eigenständige Abnahme einer Anlage",
      "Tech Süd AG, Auszubildender Fachinformatiker 09/2023 – heute | Düsseldorf",
      "- Systemintegration kleiner Netzwerke",
      "- Support der Endanwender",
      "AUSBILDUNG & STUDIUM",
      "Berthold-Brecht-Schule, Abitur — Gymnasium 2022 – 2025 | Düsseldorf",
      "Fächer: Mathematik, Informatik, Physik.",
      "Realschule, Schulvorbereitung 2022 | Düsseldorf",
      "KENNTNISSE",
      "Java  |  Netzwerktechnik  |  Systemintegration",
      "SPRACHEN",
      "Deutsch (verhandlungssicher)  |  Englisch (sehr gut)  |  Arabisch (Muttersprache)",
      "ZERTIFIKATE",
      "IT-Support-Zertifikat, Tech Süd AG (2025)",
      "Kältetechnik-Grundkurs, Kältebau Nord (2025)",
      "Erste Hilfe, DRK (2024)",
      "PROJEKTE",
      "Heimnetzwerk, Eigenbau 2024",
      "Aufbau und Konfiguration eines Heimnetzwerks.",
      "Linux, VLAN, DNS",
      "Schul-Wiki, Entwicklung 2023",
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
      expect(text).toContain(`Firma ${i} GmbH,`);
      expect(text).toContain("2020 – 2024 | Berlin");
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
    // exactly one section rule (PROFIL)
    expect(strokeLines(pageStream(pdf, 0)).filter((l) => closeColor(l.color, C_INK)).length).toBe(1);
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
    // …underlined by a thin INK rule
    const rule = strokeLines(pageStream(pdf, 1)).find((l) => closeColor(l.color, C_INK));
    expect(rule).toBeTruthy();
    expect(rule!.width).toBeCloseTo(0.7, 3);
    expect(rule!.y0).toBeLessThan(running.y);
  });
});

/* ------------------------------------------------------------------ */
/* Header band: divider rule + vertical centering against the photo    */
/* ------------------------------------------------------------------ */

describe("AUTO BEWERB — header band (centered text beside the photo, no divider rule)", () => {
  it("has NO header divider rule: the first stroked rule is the first section heading's rule, below the photo band", async () => {
    const cv = baseCv();
    cv.personal.photo = photoPngDataUrl(300, 400);
    const pdf = await PDFDocument.load(await generateCvPdf(cv));
    const runs = pageTextRuns(pdf, 0);
    const name = runs.find((r) => r.text === "Mustapha Drif")!;
    expect(name.size).toBeCloseTo(T1.name, 2); // comfortable tier (lean profile)
    const stream = pageStream(pdf, 0);
    const placement = imagePlacement(stream)!;
    // only the three section rules (PROFIL / KENNTNISSE / SPRACHEN), all INK — no header divider
    // (the white envelope strokes of the mail icon are not rules)
    const rules = strokeLines(stream).filter((l) => !closeColor(l.color, [1, 1, 1]));
    expect(rules.length).toBe(3);
    for (const r of rules) {
      expect(closeColor(r.color, C_INK)).toBe(true);
      expect(r.width).toBeCloseTo(T1.ruleTh, 3);
    }
    // the first heading sits headerBottomGap + sectionGap below the photo's bottom edge
    const profil = runs.find((r) => r.text === "PROFIL")!;
    const headingTop = placement.y - T1.headerBottomGap - T1.sectionGap;
    expect(profil.y).toBeCloseTo(headingTop - baselineOffset(T1.heading, T1.headingLh), 2);
    // …and below every header text line
    const nat = runs.find((r) => r.text.startsWith("Staatsangehörigkeit: "))!;
    expect(profil.y + T1.heading * 0.72).toBeLessThan(nat.y);
  });

  it("centers the header text in the column BESIDE the photo (horizontally) and against the photo band (vertically)", async () => {
    const cv = baseCv();
    cv.personal.photo = photoPngDataUrl(300, 400);
    const pdf = await PDFDocument.load(await generateCvPdf(cv));
    const runs = pageTextRuns(pdf, 0);
    const placement = imagePlacement(pageStream(pdf, 0))!;
    // horizontal: centre of the column left of the photo (photoGap 18pt)
    const colCx = MARGIN_X + (RIGHT - placement.w - T1.photoGap - MARGIN_X) / 2;
    const name = runs.find((r) => r.text === "Mustapha Drif")!;
    const title = runs.find((r) => r.text === "Fachinformatiker — Bewerbung bei Tech GmbH")!;
    const other = runs.find((r) => r.text.startsWith("Staatsangehörigkeit: "))!;
    for (const r of [name, title, other]) expect(r.x + runWidth(r) / 2, `"${r.text}" centre`).toBeCloseTo(colCx, 2);
    // vertical: line-box edges via the renderer's math (name top … facts bottom)
    const nameTop = name.y + baselineOffset(T1.name, T1.nameLh);
    const otherBottom = other.y + baselineOffset(T1.contact, T1.contactLh) - T1.contact * T1.contactLh;
    const textCenter = (nameTop + otherBottom) / 2;
    const photoCenter = placement.y + placement.h / 2;
    expect(Math.abs(textCenter - photoCenter), `text ${textCenter} vs photo ${photoCenter}`).toBeLessThan(0.05);
    // the text block stays left of the photo (photoGap 18pt)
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
    // (a) without a photo: the name starts at the very top, centered on the page.
    const a = await PDFDocument.load(await generateCvPdf(baseCv()));
    expect(nameTopOf(a)).toBeCloseTo(contentTop, 2);
    const nameA = pageTextRuns(a, 0).find((r) => r.text === "Mustapha Drif")!;
    expect(nameA.x + runWidth(nameA) / 2).toBeCloseTo(A4_WIDTH / 2, 2);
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
    // the first section then follows the TEXT block (not the photo band)
    const placement = imagePlacement(pageStream(b, 0))!;
    const profil = pageTextRuns(b, 0).find((r) => r.text === "PROFIL")!;
    expect(profil.y + T1.heading * 0.72).toBeLessThan(placement.y - T1.headerBottomGap);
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
      "Erste Hilfe, DRK (2024)",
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

describe("AUTO BEWERB — classic renderer contract (module + source)", () => {
  const readSource = (p: string): string =>
    readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
  const source = readSource("src/lib/auto-bewerb/cv-pdf.ts");

  it("exports the contact-icon axis helper again (contactIconAxis) and nothing else beyond the public API", () => {
    expect(Object.keys(cvPdfModule).sort()).toEqual(["CvPdfOverflowError", "contactIconAxis", "cvPdfFilename", "generateCvPdf"]);
    // optical center of a contact line: baseline + 0.22 · contact size
    expect(cvPdfModule.contactIconAxis(100, 10)).toBeCloseTo(102.2, 6);
    expect(cvPdfModule.contactIconAxis(0, 9.5)).toBeCloseTo(9.5 * 0.22, 6);
  });

  it("is the classic Helvetica renderer: Helvetica family only (no Times), vector contact icons", () => {
    for (const f of ["Helvetica", "HelveticaBold", "HelveticaOblique", "HelveticaBoldOblique"]) expect(source).toContain(`StandardFonts.${f}`);
    expect(source).not.toContain("StandardFonts.Times");
    // the five contact icons are vector glyphs
    for (const api of ["drawSvgPath", "drawCircle", "drawRectangle"]) expect(source).toContain(api);
  });

  it("the template identity honors an explicit user photo shape (keep() guard)", () => {
    const shared = readSource("src/components/cv-templates/shared.tsx");
    expect(shared).toMatch(/identity\.photoShape\s*\?\s*keep\(s\.photo\.shape, d\.photo\.shape, identity\.photoShape\)\s*:\s*s\.photo\.shape/);
  });
});
