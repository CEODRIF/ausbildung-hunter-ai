/**
 * AUTO BEWERB — deterministic tailored-CV → PDF renderer (pdf-lib).
 *
 * The tailored CVs are stored as structured CvDocument JSON (user-reviewed).
 * This module renders that SAME document to a clean, classic, ATS-readable
 * German Lebenslauf PDF — the "Klassisch" reference layout:
 *
 *   - clean typography (Helvetica — a base-14 font every PDF viewer maps with correct metrics; Times was substituted by a wider font in browser viewers and garbled the letter spacing) in plain black on white — maximum contrast,
 *     real extractable text (WinAnsiEncoding: reliable ä ö ü ß everywhere,
 *     no binary font files to ship)
 *   - CENTERED header: large bold name, italic professional title, then one
 *     centered contact line with small icons (location, e-mail, phone,
 *     website, LinkedIn) and a centered facts line (Geburtsdatum |
 *     Staatsangehörigkeit | Führerschein | Verfügbarkeit). The candidate's
 *     photograph sits on the right side of the header (aspect preserved,
 *     rounded corners via PDF clipping path + subtle rounded frame); the
 *     centered text is centered in the space BESIDE the photo
 *   - section headings: UPPERCASE bold with a crisp full-width black rule
 *   - entries: 2-line classic executive header — bold position/degree on line 1
 *     with dates right-aligned, italic company/institution on line 2 with
 *     location right-aligned, followed by clean "•" round bullets
 *   - skills, certificates, languages and interests as crisp 2-column "•"
 *     bullet grids (row-major reading order)
 *
 * ONE-PAGE POLICY: the document is first fully MEASURED (exact word-wrap +
 * every block's height) and the largest of three density tiers
 * (comfortable → compact → dense) that fits ONE A4 page is chosen.
 * Nothing is ever removed or shortened to save space — only sizes and
 * spacing adapt, and the densest tier stays comfortably readable. A
 * generated (tailored) CV is a one-A4-page document: if even the densest
 * readable tier overflows, `generateCvPdf` throws `CvPdfOverflowError` —
 * an explicit, actionable validation error — instead of silently emitting
 * a multi-page file or shrinking text until it is unreadable. Callers that
 * genuinely need multi-page overflow (legacy/edge workflows) must opt in
 * with `options.allowMultiPage: true` (running header + subtle page
 * numbers, everything still rendered).
 *
 * Section ORDER and VISIBILITY follow the document's customization
 * (sanitizeCvCustomization defaults) — the same organization logic the CV
 * builder applies (CvSectionKeys order, per-section show/hide,
 * showDates/showLocation/showAchievements flags).
 *
 * It is the CV counterpart of the existing letter renderer
 * (src/lib/bew-letter-pdf.ts): zero external services, zero cost, and the
 * ONLY output the email send path and the A4 document preview ever use —
 * so the preview and the exported PDF are byte-identical by construction.
 * Nothing is invented here — empty sections are simply not rendered, and
 * every fact of the document is rendered (only its presentation changes).
 *
 * Photo contract: `options.photoDataUrl` (resolved, ownership-checked data
 * URL from the platform — the server ALWAYS passes this for generated CVs)
 * wins; otherwise a LEGACY inline data URL in `personal.photo` (CV Builder
 * documents) is used. The `abphoto:` reference token in `personal.photo`
 * is NEVER interpreted here directly — it is the server's job to resolve
 * it (renderer stays deterministic + owner-agnostic).
 */
import {
  PDFDocument,
  PDFImage,
  PDFPage,
  PDFFont,
  StandardFonts,
  appendBezierCurve,
  clip,
  closePath,
  endPath,
  lineTo,
  moveTo,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  setLineWidth,
  setStrokingColor,
  stroke,
  type Color,
} from "pdf-lib";
import {
  certificateVisible,
  educationVisible,
  experienceVisible,
  languageVisible,
  projectVisible,
  sanitizeCvDocument,
  type CvDocument,
} from "@/lib/templates/cv";
import { sanitizeCvCustomization, type CvSectionKey } from "@/lib/templates/cv-customization";

const A4_WIDTH = 595.28;
const A4_HEIGHT = 841.89;
const MM = 72 / 25.4; // pt per millimetre

/* The classic layout's palette — black on white, one soft grey ---------- */
const INK: Color = rgb(0, 0, 0); // name, headings, rules, entry titles
const BODY: Color = rgb(17 / 255, 17 / 255, 17 / 255); // #111 body text, bullets, icons
const META: Color = rgb(64 / 255, 64 / 255, 64 / 255); // #404040 facts line, page numbers
const RULE: Color = rgb(150 / 255, 150 / 255, 150 / 255); // #969696 photo frame

/** Standard German section titles (rendered UPPERCASE as headings). */
const SECTION_LABELS: Record<CvSectionKey, string> = {
  summary: "Profil",
  experience: "Berufserfahrung",
  education: "Ausbildung & Studium",
  skills: "Kenntnisse",
  languages: "Sprachen",
  certificates: "Zertifikate",
  projects: "Projekte",
  interests: "Interessen",
};

/** Separator between facts in the header's personal meta line. */
const META_SEP = " | ";

/* ------------------------------------------------------------------ */
/* Density tiers — the adaptive one-page fit system                    */
/* ------------------------------------------------------------------ */

/** All values in PDF points. Tier 3 keeps the previous renderers' densest
 *  geometry (9 mm margins) so every document that fitted one page before
 *  still fits one page. */
interface Tier {
  ml: number;
  mt: number;
  mb: number;
  name: number;
  title: number;
  contact: number;
  heading: number;
  base: number;
  nameLh: number;
  titleLh: number;
  contactLh: number;
  baseLh: number;
  headingLh: number;
  headerTitleGap: number;
  headerContactGap: number;
  otherGap: number;
  /** Space between the header block and the first section. */
  headerBottomGap: number;
  sectionGap: number;
  headingPadB: number;
  sectionPadT: number;
  ruleTh: number;
  spaceBetween: number;
  bulletTop: number;
  bulletIndent: number;
  bulletDash: number;
  gridColGap: number;
  gridRowGap: number;
  gridBulletX: number;
  gridTextIndent: number;
  iconSize: number;
  iconTextGap: number;
  contactItemGap: number;
  photoW: number;
  photoH: number;
  photoGap: number;
  photoRadius: number;
  descGap: number;
}

const COMFORTABLE: Tier = {
  ml: 15 * MM, mt: 14 * MM, mb: 12 * MM,
  name: 25, title: 12.5, contact: 9.5, heading: 11, base: 10.2,
  nameLh: 1.15, titleLh: 1.3, contactLh: 1.5, baseLh: 1.4, headingLh: 1.2,
  headerTitleGap: 2, headerContactGap: 8.5, otherGap: 1.5, headerBottomGap: 4,
  sectionGap: 14, headingPadB: 3, sectionPadT: 6.5, ruleTh: 1.1,
  spaceBetween: 8.5, bulletTop: 1.4, bulletIndent: 13, bulletDash: 3,
  gridColGap: 24, gridRowGap: 2.2, gridBulletX: 3, gridTextIndent: 13,
  iconSize: 8.25, iconTextGap: 4.5, contactItemGap: 14,
  photoW: 108, photoH: 135, photoGap: 18, photoRadius: 9, descGap: 1.5,
};

const COMPACT: Tier = {
  ml: 12.5 * MM, mt: 12 * MM, mb: 10 * MM,
  name: 22, title: 11.5, contact: 9, heading: 10.5, base: 9.6,
  nameLh: 1.12, titleLh: 1.25, contactLh: 1.45, baseLh: 1.34, headingLh: 1.15,
  headerTitleGap: 1.5, headerContactGap: 6.5, otherGap: 1, headerBottomGap: 3,
  sectionGap: 11, headingPadB: 2.6, sectionPadT: 5.5, ruleTh: 1.0,
  spaceBetween: 6.5, bulletTop: 1, bulletIndent: 12, bulletDash: 2.5,
  gridColGap: 20, gridRowGap: 1.5, gridBulletX: 2.5, gridTextIndent: 12,
  iconSize: 7.75, iconTextGap: 4, contactItemGap: 12,
  photoW: 100, photoH: 125, photoGap: 16, photoRadius: 8.5, descGap: 1.25,
};

const DENSE: Tier = {
  ml: 9 * MM, mt: 9.5 * MM, mb: 9 * MM,
  name: 19, title: 10.5, contact: 8.5, heading: 9.8, base: 9.0,
  nameLh: 1.1, titleLh: 1.18, contactLh: 1.38, baseLh: 1.26, headingLh: 1.12,
  headerTitleGap: 1, headerContactGap: 5, otherGap: 0.75, headerBottomGap: 2,
  sectionGap: 8.5, headingPadB: 2.2, sectionPadT: 4, ruleTh: 0.9,
  spaceBetween: 5, bulletTop: 0.7, bulletIndent: 11, bulletDash: 2,
  gridColGap: 16, gridRowGap: 0.8, gridBulletX: 2, gridTextIndent: 11,
  iconSize: 7, iconTextGap: 3.5, contactItemGap: 10,
  photoW: 90, photoH: 112, photoGap: 14, photoRadius: 8, descGap: 1,
};

const TIERS: readonly Tier[] = [COMFORTABLE, COMPACT, DENSE];

/* ------------------------------------------------------------------ */
/* Layout plan (measure-then-draw)                                     */
/* ------------------------------------------------------------------ */

interface Fonts {
  reg: PDFFont;
  bold: PDFFont;
  ital: PDFFont;
  boldItal: PDFFont;
}

type IconKind = "mail" | "phone" | "pin" | "globe" | "linkedin";

type PlanItem =
  | { kind: "text"; x: number; y: number; font: PDFFont; size: number; color: Color; text: string; keepThrough?: number }
  | { kind: "icon"; icon: IconKind; x: number; y: number; size: number }
  | { kind: "rule"; y: number; thickness: number; color: Color; x0: number; x1: number }
  | { kind: "photo"; x: number; y: number; w: number; h: number; r: number; img: PDFImage };

interface Layout {
  tier: Tier;
  plan: PlanItem[];
  /** Total content height (from the content top). */
  totalH: number;
  /** True when the content fits one A4 page of this tier. */
  fits: boolean;
}

interface PhotoBox {
  img: PDFImage;
  w: number;
  h: number;
}

/** Helvetica ascent ≈ 0.72 em — the baseline offset inside a line box. */
const firstBaseline = (lineTop: number, size: number, lh: number): number =>
  lineTop + ((size * lh - size) / 2 + size * 0.72);

/** The line-box height of one text line. */
const lineH = (size: number, lh: number): number => size * lh;

/* ------------------------------------------------------------------ */
/* Word wrapping (greedy, exact font metrics)                          */
/* ------------------------------------------------------------------ */

function breakLongWord(font: PDFFont, word: string, size: number, maxWidth: number): string[] {
  const out: string[] = [];
  let current = "";
  for (const ch of word) {
    if (current && font.widthOfTextAtSize(current + ch, size) > maxWidth) {
      out.push(current);
      current = ch;
    } else {
      current += ch;
    }
  }
  if (current) out.push(current);
  return out;
}

function wrapLine(font: PDFFont, text: string, size: number, maxWidth: number): string[] {
  if (maxWidth <= 0) maxWidth = 10;
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    if (font.widthOfTextAtSize(word, size) > maxWidth) {
      if (current) {
        lines.push(current);
        current = "";
      }
      const pieces = breakLongWord(font, word, size, maxWidth);
      lines.push(...pieces.slice(0, -1));
      current = pieces[pieces.length - 1] ?? "";
      continue;
    }
    const trial = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(trial, size) <= maxWidth) {
      current = trial;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/** A styled run of text (font + colour) inside an inline item. */
interface Seg {
  text: string;
  font: PDFFont;
  color: Color;
}

/** Wrap a line built of styled segments with exact per-segment metrics;
 *  consecutive same-style words merge. */
function wrapSegs(segs: Seg[], size: number, maxWidth: number): Seg[][] {
  if (maxWidth <= 0) maxWidth = 10;
  const words: Seg[] = [];
  for (const seg of segs) {
    for (const w of seg.text.split(/\s+/).filter(Boolean)) {
      words.push({ text: w, font: seg.font, color: seg.color });
    }
  }
  const lines: Seg[][] = [];
  let line: Seg[] = [];
  let lineW = 0;
  for (const { text: word, font, color } of words) {
    if (font.widthOfTextAtSize(word, size) > maxWidth && line.length === 0) {
      for (const piece of breakLongWord(font, word, size, maxWidth)) {
        lines.push([{ text: piece, font, color }]);
      }
      continue;
    }
    const withSpace = line.length ? ` ${word}` : word;
    const ww = font.widthOfTextAtSize(withSpace, size);
    if (line.length && lineW + ww > maxWidth) {
      lines.push(line);
      line = [{ text: word, font, color }];
      lineW = font.widthOfTextAtSize(word, size);
    } else if (line.length === 0) {
      line = [{ text: word, font, color }];
      lineW = font.widthOfTextAtSize(word, size);
    } else {
      const last = line[line.length - 1];
      if (last.font === font && last.color === color) last.text += withSpace;
      else line.push({ text: withSpace, font, color });
      lineW += ww;
    }
  }
  if (line.length) lines.push(line);
  return lines;
}

/* ------------------------------------------------------------------ */
/* Header facts                                                        */
/* ------------------------------------------------------------------ */

interface ContactItem {
  kind: IconKind;
  text: string;
}

/** location / e-mail / phone / website / linkedin — the reference order and
 *  the same "only what the candidate provided" rule as the builder. */
function buildContactItems(cv: CvDocument): ContactItem[] {
  const { personal } = cv;
  const items: ContactItem[] = [];
  if (personal.location.trim()) items.push({ kind: "pin", text: personal.location.trim() });
  if (personal.email.trim()) items.push({ kind: "mail", text: personal.email.trim() });
  if (personal.phone.trim()) items.push({ kind: "phone", text: personal.phone.trim() });
  if (personal.website.trim()) items.push({ kind: "globe", text: personal.website.trim() });
  if (personal.linkedin.trim()) items.push({ kind: "linkedin", text: personal.linkedin.trim() });
  return items;
}

/** date of birth | nationality | availability (may be empty). The
 *  availability value is shown as-is when it already reads as a sentence
 *  ("Verfügbar ab …"), otherwise it gets the "Verfügbarkeit:" label. */
function buildOtherText(cv: CvDocument): string {
  const { personal } = cv;
  const parts: string[] = [];
  if (personal.dateOfBirth.trim()) parts.push(`Geburtsdatum: ${personal.dateOfBirth.trim()}`);
  if (personal.nationality.trim()) parts.push(`Staatsangehörigkeit: ${personal.nationality.trim()}`);
  const license = (personal.drivingLicense ?? "").trim();
  if (license) parts.push(/^führerschein/i.test(license) ? license : `Führerschein: ${license}`);
  const avail = personal.availability.trim();
  if (avail) parts.push(/^verfügbar/i.test(avail) ? avail : `Verfügbarkeit: ${avail}`);
  return parts.join(META_SEP);
}

const dateRange = (start: string, end: string, isCurrent?: boolean): string => {
  const s = (start ?? "").trim();
  const e = (end ?? "").trim();
  const endShown = isCurrent ? (e || "heute") : e;
  if (!s && !endShown) return "";
  if (!s) return endShown;
  if (!endShown) return s;
  return `${s} – ${endShown}`;
};

/* ------------------------------------------------------------------ */
/* The layout builder — measures EVERYTHING before anything is drawn   */
/* ------------------------------------------------------------------ */

function buildLayout(cv: CvDocument, fonts: Fonts, photo: PhotoBox | null, tier: Tier): Layout {
  const left = tier.ml;
  const right = A4_WIDTH - tier.ml;
  const contentW = right - left;
  const headerW = photo ? contentW - photo.w - tier.photoGap : contentW;
  /** x of the centre line of the header text column (beside the photo). */
  const headerCx = left + headerW / 2;
  const plan: PlanItem[] = [];
  const s = sanitizeCvCustomization(cv.customization);
  let y = 0; // offset below the content top

  const pushText = (
    x: number,
    yTop: number,
    font: PDFFont,
    size: number,
    color: Color,
    text: string,
    lh: number,
  ): number => {
    plan.push({ kind: "text", x, y: firstBaseline(yTop, size, lh), font, size, color, text });
    return lineH(size, lh);
  };

  /** One text line centered on `cx`. */
  const pushCentered = (cx: number, yTop: number, font: PDFFont, size: number, color: Color, text: string, lh: number): number =>
    pushText(cx - font.widthOfTextAtSize(text, size) / 2, yTop, font, size, color, text, lh);

  /** Draw one line of styled segments starting at x. */
  const pushSegLine = (segs: Seg[], x: number, yTop: number, size: number, lh: number): void => {
    let cx = x;
    for (const seg of segs) {
      plan.push({ kind: "text", x: cx, y: firstBaseline(yTop, size, lh), font: seg.font, size, color: seg.color, text: seg.text });
      cx += seg.font.widthOfTextAtSize(seg.text, size);
    }
  };

  /**
   * Two-column bulleted grid (matching the classic executive reference):
   * items are placed in pairs row-by-row with crisp "•" bullets, wrapping
   * cleanly inside each column width so items never collide or clip.
   * Returns the total block height.
   */
  const bulletGrid = (items: Seg[][], x0: number, totalW: number, origin: number, size: number, lh: number): number => {
    const colGap = tier.gridColGap;
    const colW = (totalW - colGap) / 2;
    const textMaxW = colW - tier.gridTextIndent;
    const lhPt = lineH(size, lh);
    let h = 0;

    for (let i = 0; i < items.length; i += 2) {
      const leftLines = wrapSegs(items[i], size, textMaxW);
      const rightLines = i + 1 < items.length ? wrapSegs(items[i + 1], size, textMaxW) : [];
      const rowLines = Math.max(leftLines.length, rightLines.length, 1);
      const rowTop = origin + h;

      for (let ln = 0; ln < rowLines; ln += 1) {
        const lineTop = rowTop + ln * lhPt;
        if (ln < leftLines.length) {
          if (ln === 0) {
            plan.push({
              kind: "text",
              x: x0 + tier.gridBulletX,
              y: firstBaseline(lineTop, size, lh),
              font: fonts.reg,
              size,
              color: BODY,
              text: "•",
            });
          }
          pushSegLine(leftLines[ln], x0 + tier.gridTextIndent, lineTop, size, lh);
        }
        if (ln < rightLines.length) {
          const rx = x0 + colW + colGap;
          if (ln === 0) {
            plan.push({
              kind: "text",
              x: rx + tier.gridBulletX,
              y: firstBaseline(lineTop, size, lh),
              font: fonts.reg,
              size,
              color: BODY,
              text: "•",
            });
          }
          pushSegLine(rightLines[ln], rx + tier.gridTextIndent, lineTop, size, lh);
        }
      }

      h += rowLines * lhPt + (i + 2 < items.length ? tier.gridRowGap : 0);
    }
    return h;
  };

  const plain = (text: string): Seg[] => [{ text, font: fonts.reg, color: BODY }];

  // ------------------------------------------------------------------
  // Header — CENTERED text block (name / title / contact / facts) beside
  // the photo
  // ------------------------------------------------------------------
  const name = cv.personal.fullName.trim();
  const title = cv.personal.professionalTitle.trim();
  let yTop = 0;
  if (name) {
    for (const line of wrapLine(fonts.bold, name, tier.name, headerW)) {
      yTop += pushCentered(headerCx, yTop, fonts.bold, tier.name, INK, line, tier.nameLh);
    }
  }
  if (title) {
    yTop += tier.headerTitleGap;
    for (const line of wrapLine(fonts.ital, title, tier.title, headerW)) {
      yTop += pushCentered(headerCx, yTop, fonts.ital, tier.title, INK, line, tier.titleLh);
    }
  }
  const contact = buildContactItems(cv);
  if (contact.length) {
    yTop += tier.headerContactGap;
    // Pack the icon items into centered lines (an icon never splits from its text).
    const itemW = (it: ContactItem) =>
      tier.iconSize + tier.iconTextGap + fonts.reg.widthOfTextAtSize(it.text, tier.contact);
    const lines: ContactItem[][] = [];
    let line: ContactItem[] = [];
    let lineW = 0;
    for (const it of contact) {
      const w = itemW(it);
      if (line.length && lineW + tier.contactItemGap + w > headerW) {
        lines.push(line);
        line = [];
        lineW = 0;
      }
      line.push(it);
      lineW += (line.length > 1 ? tier.contactItemGap : 0) + w;
    }
    if (line.length) lines.push(line);
    for (const items of lines) {
      const total = items.reduce((w, it, i) => w + itemW(it) + (i > 0 ? tier.contactItemGap : 0), 0);
      let x = headerCx - total / 2;
      const h = lineH(tier.contact, tier.contactLh);
      const baseline = firstBaseline(yTop, tier.contact, tier.contactLh);
      for (const it of items) {
        // The icon item carries the contact line's baseline; drawContactIcon
        // centers the glyph on the line's shared optical axis from it.
        plan.push({ kind: "icon", icon: it.kind, x, y: baseline, size: tier.iconSize });
        x += tier.iconSize + tier.iconTextGap;
        pushText(x, yTop, fonts.reg, tier.contact, BODY, it.text, tier.contactLh);
        x += fonts.reg.widthOfTextAtSize(it.text, tier.contact) + tier.contactItemGap;
      }
      yTop += h;
    }
  }
  const other = buildOtherText(cv);
  if (other) {
    yTop += contact.length ? tier.otherGap : tier.headerContactGap;
    for (const line of wrapLine(fonts.reg, other, tier.contact, headerW)) {
      yTop += pushCentered(headerCx, yTop, fonts.reg, tier.contact, META, line, tier.contactLh);
    }
  }
  // When the photo is taller than the header text block, the text is
  // centered against the photo band (no dead space beside the photo). The
  // plan holds ONLY header items at this point, so every one gets the shift.
  const photoH = photo?.h ?? 0;
  const headerShift = photo ? Math.max(0, (photoH - yTop) / 2) : 0;
  if (headerShift > 0) {
    for (const item of plan) item.y += headerShift;
  }
  if (photo) {
    const r = Math.min(tier.photoRadius, photo.w * 0.14, photo.h * 0.14);
    plan.push({ kind: "photo", x: right - photo.w, y: 0, w: photo.w, h: photo.h, r, img: photo.img });
  }
  y = Math.max(yTop + 2 * headerShift, photoH);
  y += tier.headerBottomGap;

  // ------------------------------------------------------------------
  // Sections — in the document's customization order & visibility
  // ------------------------------------------------------------------
  const exp = cv.experience.filter(experienceVisible);
  const edu = cv.education.filter(educationVisible);
  const skills = cv.skills.map((x) => x.trim()).filter(Boolean);
  const langs = cv.languages.filter(languageVisible);
  const certs = cv.certificates.filter(certificateVisible);
  const projects = cv.projects.filter(projectVisible);
  const interests = cv.interests.map((x) => x.trim()).filter(Boolean);

  const sectionContent: Record<CvSectionKey, boolean> = {
    summary: Boolean(cv.summary.trim()),
    experience: exp.length > 0,
    education: edu.length > 0,
    skills: skills.length > 0,
    languages: langs.length > 0,
    certificates: certs.length > 0,
    projects: projects.length > 0,
    interests: interests.length > 0,
  };

  /** "•" round bullet list, single column, full content width. */
  const bulletList = (bullets: string[], origin: number): number => {
    let h = 0;
    for (const b of bullets.map((x) => x.trim()).filter(Boolean)) {
      const lines = wrapLine(fonts.reg, b, tier.base, contentW - tier.bulletIndent);
      for (let i = 0; i < lines.length; i += 1) {
        const lt = origin + h + tier.bulletTop + i * lineH(tier.base, tier.baseLh);
        if (i === 0) {
          plan.push({ kind: "text", x: left + tier.bulletDash, y: firstBaseline(lt, tier.base, tier.baseLh), font: fonts.reg, size: tier.base, color: BODY, text: "•" });
        }
        plan.push({ kind: "text", x: left + tier.bulletIndent, y: firstBaseline(lt, tier.base, tier.baseLh), font: fonts.reg, size: tier.base, color: BODY, text: lines[i] });
      }
      h += tier.bulletTop + lines.length * lineH(tier.base, tier.baseLh);
    }
    return h;
  };

  /**
   * One entry (classic executive 2-line header layout):
   *   line 1  — bold primary title (job title / degree / project name) on the
   *             left; dates right-aligned on the first line's baseline
   *   line 2  — italic subtitle (company / institution / role) on the left;
   *             location right-aligned on the second line's baseline
   *   bullets — "•" round-bullet list, single column
   * `origin` = the current content offset; returns the entry's height.
   */
  const entry = (
    primary: string,
    secondary: string | undefined,
    datesText: string | undefined,
    locationText: string | undefined,
    bullets: string[],
    origin: number,
  ): number => {
    let h = 0;
    const dates = s.entries.showDates ? (datesText ?? "").trim() : "";
    const loc = s.entries.showLocation ? (locationText ?? "").trim() : "";
    const sub = (secondary ?? "").trim();

    // If there is no subtitle and no dates, place location on line 1 right-side
    // so there is never an empty left column on line 2.
    const line1Right = dates || (!sub ? loc : "");
    const line2Right = dates || sub ? loc : "";
    const hasLine2 = Boolean(sub || line2Right);

    const r1W = line1Right ? fonts.reg.widthOfTextAtSize(line1Right, tier.base) : 0;
    const primaryLines = wrapLine(fonts.bold, primary, tier.base, contentW - (r1W ? r1W + 14 : 0));
    for (const ln of primaryLines) {
      pushText(left, origin + h, fonts.bold, tier.base, INK, ln, tier.baseLh);
      h += lineH(tier.base, tier.baseLh);
    }
    if (line1Right) {
      plan.push({
        kind: "text",
        x: right - r1W,
        y: origin + firstBaseline(0, tier.base, tier.baseLh),
        font: fonts.reg,
        size: tier.base,
        color: BODY,
        text: line1Right,
      });
    }

    if (hasLine2) {
      const line2Origin = origin + h;
      const r2W = line2Right ? fonts.reg.widthOfTextAtSize(line2Right, tier.base) : 0;
      if (sub) {
        const subLines = wrapLine(fonts.ital, sub, tier.base, contentW - (r2W ? r2W + 14 : 0));
        for (const ln of subLines) {
          pushText(left, origin + h, fonts.ital, tier.base, BODY, ln, tier.baseLh);
          h += lineH(tier.base, tier.baseLh);
        }
      } else {
        h += lineH(tier.base, tier.baseLh);
      }
      if (line2Right) {
        plan.push({
          kind: "text",
          x: right - r2W,
          y: line2Origin + firstBaseline(0, tier.base, tier.baseLh),
          font: fonts.reg,
          size: tier.base,
          color: BODY,
          text: line2Right,
        });
      }
    }

    h += bulletList(bullets, origin + h);
    return h;
  };

  /** Paragraph under an entry (full content width). */
  const desc = (text: string, size: number, font: PDFFont, color: Color, lh: number, gap: number, origin: number): number => {
    let h = gap;
    for (const line of wrapLine(font, text, size, contentW)) {
      h += pushText(left, origin + h, font, size, color, line, lh);
    }
    return h;
  };

  for (const key of s.layout.sectionOrder) {
    if (!s.sections.visibility[key] || !sectionContent[key]) continue;
    const startIdx = plan.length;
    y += tier.sectionGap;
    const headingTop = y;
    plan.push({
      kind: "text",
      x: left,
      y: firstBaseline(headingTop, tier.heading, tier.headingLh),
      font: fonts.bold,
      size: tier.heading,
      color: INK,
      text: SECTION_LABELS[key].toUpperCase(),
    });
    const ruleY = headingTop + lineH(tier.heading, tier.headingLh) + tier.headingPadB;
    plan.push({ kind: "rule", y: ruleY, thickness: tier.ruleTh, color: INK, x0: left, x1: right });
    y = ruleY + tier.ruleTh + tier.sectionPadT;

    switch (key) {
      case "summary": {
        const lines = wrapLine(fonts.reg, cv.summary.trim(), tier.base, contentW);
        for (const line of lines) y += pushText(left, y, fonts.reg, tier.base, BODY, line, tier.baseLh);
        break;
      }
      case "experience": {
        exp.forEach((x, i) => {
          const job = x.jobTitle.trim();
          const company = x.company.trim();
          const bullets = [
            ...x.responsibilities,
            ...(s.entries.showAchievements ? x.achievements : []),
          ];
          y += entry(
            job || company || "Erfahrung",
            job && company ? company : undefined,
            dateRange(x.start, x.end, x.isCurrent),
            x.location.trim(),
            bullets,
            y,
          );
          if (i < exp.length - 1) y += tier.spaceBetween;
        });
        break;
      }
      case "education": {
        edu.forEach((e, i) => {
          const degree = e.degree.trim();
          const institution = e.institution.trim();
          let h = entry(
            degree || institution || "Bildung",
            degree && institution ? institution : undefined,
            dateRange(e.start, e.end),
            e.location.trim(),
            [],
            y,
          );
          if (e.description.trim()) h += desc(e.description.trim(), tier.base, fonts.reg, BODY, tier.baseLh, tier.descGap, y + h);
          y += h;
          if (i < edu.length - 1) y += tier.spaceBetween;
        });
        break;
      }
      case "skills":
        y += bulletGrid(skills.map(plain), left, contentW, y, tier.base, tier.baseLh);
        break;
      case "languages":
        y += bulletGrid(
          langs.map((l) => {
            const lang = l.language.trim();
            const level = l.level.trim();
            return level
              ? [
                  { text: lang, font: fonts.bold, color: INK },
                  { text: ` (${level})`, font: fonts.reg, color: BODY },
                ]
              : [{ text: lang, font: fonts.bold, color: INK }];
          }),
          left,
          contentW,
          y,
          tier.base,
          tier.baseLh,
        );
        break;
      case "certificates": {
        // The full verified fact set per certificate (name + issuer + date)
        // stays in the document.
        y += bulletGrid(
          certs.map((c) => {
            const nm = c.name.trim();
            const issuer = c.issuer.trim();
            const date = c.date.trim();
            return plain(`${nm || "—"}${issuer ? `, ${issuer}` : ""}${date ? ` (${date})` : ""}`);
          }),
          left,
          contentW,
          y,
          tier.base,
          tier.baseLh,
        );
        break;
      }
      case "projects": {
        projects.forEach((p, i) => {
          const nameP = p.name.trim();
          let h = entry(
            nameP || "Projekt",
            p.role.trim() || undefined,
            p.date.trim() || undefined,
            undefined,
            [],
            y,
          );
          if (p.description.trim()) h += desc(p.description.trim(), tier.base, fonts.reg, BODY, tier.baseLh, tier.descGap, y + h);
          if (p.technologies.trim()) h += desc(p.technologies.trim(), tier.base, fonts.ital, META, tier.baseLh, tier.descGap, y + h);
          y += h;
          if (i < projects.length - 1) y += tier.spaceBetween;
        });
        break;
      }
      case "interests": {
        y += bulletGrid(interests.map(plain), left, contentW, y, tier.base, tier.baseLh);
        break;
      }
    }

    // Keep heading + rule + the first content row together (no orphan
    // headings across page breaks).
    const firstRowItems =
      key === "experience" || key === "education" || key === "projects"
        ? 4 // line 1 (title + dates) + line 2 (org + location)
        : key === "skills" || key === "languages" || key === "certificates" || key === "interests"
          ? 4 // first 2-column bullet row
          : 1; // summary line
    const head = plan[startIdx];
    if (head.kind === "text") head.keepThrough = Math.min(plan.length - 1, startIdx + 1 + firstRowItems);
  }

  const available = A4_HEIGHT - tier.mt - tier.mb;
  return { tier, plan, totalH: y, fits: y <= available };
}

/* ------------------------------------------------------------------ */
/* Icon drawing (carried over from the previous renderer, re-coloured) */
/* ------------------------------------------------------------------ */

/** Material "call" handset, 24px design box → scaled to the icon size. */
function scalePath(d: string, k: number): string {
  return d.replace(/-?\d*\.?\d+/g, (n) => {
    const v = Number(n) * k;
    return Number.isInteger(v) ? String(v) : v.toFixed(2);
  });
}
/** 0.36 → the handset renders at ~7 × 7 icon units (the other icons are
 *  6.2–8.4 wide), drawn with `scale: k` so it tracks the tier like the rest. */
const ICON_PHONE_PATH = scalePath(
  "M6.62 10.79c1.44 2.83 3.76 5.14 6.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1-9.39 0-17-7.61-17-17 0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02l-2.2 2.2z",
  0.36,
);
/** Vertical extent of ICON_PHONE_PATH in icon units (handset top/bottom). */
const ICON_PHONE_TOP = 2.1 * 0.36; // ≈ 0.76
const ICON_PHONE_BOTTOM = 21.4 * 0.36; // ≈ 7.7
const ICON_PHONE_CENTER = (ICON_PHONE_TOP + ICON_PHONE_BOTTOM) / 2;

/**
 * The optical center of a contact line: where EVERY icon is centered.
 * The modern template centers its icons with flex `align-items: center`
 * on a 1.5 em line box — for a 0.72-em ascent font that line-box center
 * sits at baseline + 0.22 · contactSize (independent of the line height).
 */
export function contactIconAxis(baseline: number, contactSize: number): number {
  return baseline + contactSize * 0.22;
}

/**
 * Draw a contact icon at (x, baseline), scaled to `size`, with its
 * optical center EXACTLY on the shared contact-line axis
 * (contactIconAxis) — the previous renderer anchored each icon to a
 * different point (and the handset did not scale with the tier at all),
 * which is what made the icon row look misaligned.
 */
function drawContactIcon(page: PDFPage, kind: IconKind, x: number, baseline: number, size: number, inFont: PDFFont, contactSize: number): void {
  const k = size / 8.25;
  const axis = contactIconAxis(baseline, contactSize);
  const white = rgb(1, 1, 1);
  switch (kind) {
    case "pin":
      // Circle sits slightly above the axis; the tip extends below, so
      // the whole glyph (circle + tip) is centered on the axis.
      // (drawCircle's `size` is the RADIUS, not the diameter.)
      page.drawCircle({ x: x + 3.5 * k, y: axis + 0.7 * k, size: 3.1 * k, color: BODY });
      page.drawSvgPath("M1.2 0 L5.8 0 L3.5 3.2 Z", { x, y: axis - 2.4 * k, scale: k, color: BODY });
      page.drawCircle({ x: x + 3.5 * k, y: axis + 0.7 * k, size: 1.3 * k, color: white });
      break;
    case "mail":
      page.drawRectangle({ x, y: axis - 2.9 * k, width: 8.4 * k, height: 5.8 * k, color: BODY });
      page.drawLine({ start: { x: x + 0.7 * k, y: axis + 2.2 * k }, end: { x: x + 4.2 * k, y: axis - 0.5 * k }, thickness: 0.9 * k, color: white });
      page.drawLine({ start: { x: x + 4.2 * k, y: axis - 0.5 * k }, end: { x: x + 7.7 * k, y: axis + 2.2 * k }, thickness: 0.9 * k, color: white });
      break;
    case "phone":
      // The anchor is the icon's TOP edge: the (scaled, y-flipped) path
      // spans anchor − (0.76…7.7)·k, so centering on the axis puts the
      // anchor at axis + center·k.
      page.drawSvgPath(ICON_PHONE_PATH, { x, y: axis + ICON_PHONE_CENTER * k, scale: k, color: BODY });
      break;
    case "linkedin":
      page.drawRectangle({ x, y: axis - 3.7 * k, width: 7.4 * k, height: 7.4 * k, color: BODY });
      const w = inFont.widthOfTextAtSize("in", 5.4 * k);
      page.drawText("in", { x: x + ((7.4 * k - w) / 2), y: axis - 1.9 * k, size: 5.4 * k, font: inFont, color: white });
      break;
    case "globe": {
      const c = 3.7 * k;
      const cx = x + c;
      const cy = axis;
      page.drawCircle({ x: cx, y: cy, size: c, color: BODY });
      page.drawCircle({ x: cx, y: cy, size: c * 0.62, color: white });
      page.drawCircle({ x: cx, y: cy, size: c * 0.3, color: BODY });
      break;
    }
  }
}

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

export interface GenerateCvPdfOptions {
  /**
   * The candidate's photograph as a data URL (PNG/JPEG), already resolved
   * and ownership-verified by the caller (export route / send preparation).
   * `null` = render without a photo. Legacy documents without this option
   * fall back to an inline data URL stored in `personal.photo`.
   */
  photoDataUrl?: string | null;
  /**
   * ONE-PAGE POLICY escape hatch: when the densest readable tier still
   * overflows, the render throws `CvPdfOverflowError` (the default,
   * required for generated CVs). Opt in explicitly to fall back to
   * multi-page overflow rendering instead.
   */
  allowMultiPage?: boolean;
}

/**
 * The document cannot fit ONE A4 page even at the densest readable tier.
 * The caller must surface this (actionable message + code `cv_overflow`)
 * — a generated CV is never silently emitted as multiple pages.
 */
export class CvPdfOverflowError extends Error {
  readonly code = "cv_overflow" as const;
  constructor() {
    super(
      "Der Lebenslauf ist zu umfangreich für eine A4-Seite (selbst im kompaktesten, gut lesbaren Layout). " +
        "Bitte kürzen Sie ältere Tätigkeiten oder einzelne Angaben in Ihrem Lebenslauf und erzeugen Sie das Dokument neu.",
    );
    this.name = "CvPdfOverflowError";
  }
}

/**
 * Render the given (already user-reviewed) CV document to A4 PDF bytes.
 * ONE A4 page by policy: overflow throws `CvPdfOverflowError` unless
 * `options.allowMultiPage` is explicitly set.
 */
export async function generateCvPdf(cv: CvDocument, options: GenerateCvPdfOptions = {}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle("Lebenslauf");
  if (cv.personal.fullName) doc.setAuthor(cv.personal.fullName);

  const fonts: Fonts = {
    reg: await doc.embedFont(StandardFonts.Helvetica),
    bold: await doc.embedFont(StandardFonts.HelveticaBold),
    ital: await doc.embedFont(StandardFonts.HelveticaOblique),
    boldItal: await doc.embedFont(StandardFonts.HelveticaBoldOblique),
  };

  // Defensive re-sanitization (documents arrive from the DB; a valid
  // document is unchanged — idempotent).
  const clean = sanitizeCvDocument(cv) ?? cv;

  // Optional candidate photograph — the standard German-CV position
  // (header's upper-right, aspect preserved, never stretched). An
  // unreadable image never fails the render; the CV simply appears
  // without it.
  const photoSource =
    options.photoDataUrl ??
    (clean.personal.photo?.startsWith("data:image/") ? clean.personal.photo : null);
  let img: PDFImage | null = null;
  const photoMatch = (photoSource ?? "").match(/^data:image\/(png|jpe?g);base64,([A-Za-z0-9+/=]+)$/);
  if (photoMatch) {
    try {
      const bytes = Uint8Array.from(atob(photoMatch[2]), (c) => c.charCodeAt(0));
      img = photoMatch[1] === "png" ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
    } catch {
      img = null;
    }
  }

  // Measure every tier, then draw the largest one that fits a single page.
  let layout: Layout | null = null;
  for (const tier of TIERS) {
    const box = img
      ? (() => {
          let w = tier.photoW;
          let h = (w * img.height) / img.width;
          if (h > tier.photoH) {
            h = tier.photoH;
            w = (h * img.width) / img.height;
          }
          return { img, w, h };
        })()
      : null;
    layout = buildLayout(clean, fonts, box, tier);
    if (layout.fits) break; // the most comfortable tier that fits one page
  }
  const chosen = layout!;

  // ONE-PAGE POLICY: an overflowing document is a validation error, not a
  // silent multi-page file (nothing is deleted, nothing clipped, nothing
  // shrunk unreadable — the content must be trimmed at the source instead).
  if (!chosen.fits && !options.allowMultiPage) throw new CvPdfOverflowError();

  // ------------------------------------------------------------------
  // Draw the plan (page 1 = the header page; further pages only when
  // `allowMultiPage` was explicitly opted in, with a running header +
  // subtle page numbers).
  // ------------------------------------------------------------------
  let page = doc.addPage([A4_WIDTH, A4_HEIGHT]);
  const t = chosen.tier;
  const runningLabel = clean.personal.fullName ? `${clean.personal.fullName} — Lebenslauf` : "Lebenslauf";

  // Plan items carry `y` as an absolute offset from PAGE-1's content top.
  // On continuation pages we re-baseline against `pageStartY` (the offset of
  // the first item drawn on the page) so every item lands at the right place.
  let contentTop = A4_HEIGHT - t.mt; // page coordinate the current origin maps to
  let pageStartY = 0;

  const startNewPage = (originY: number): void => {
    page = doc.addPage([A4_WIDTH, A4_HEIGHT]);
    contentTop = A4_HEIGHT - t.mt;
    page.drawText(runningLabel, { x: t.ml, y: contentTop - 10, size: 8.5, font: fonts.reg, color: META });
    page.drawLine({
      start: { x: t.ml, y: contentTop - 16 },
      end: { x: A4_WIDTH - t.ml, y: contentTop - 16 },
      thickness: 0.7,
      color: INK,
    });
    contentTop -= 26; // leave room for the running header
    pageStartY = originY;
  };

  /** Map a plan offset (from page-1 top) to the current page's baseline. */
  const yOf = (itemY: number): number => contentTop - (itemY - pageStartY);

  const descentOf = (item: PlanItem): number =>
    item.kind === "text" ? item.size * 0.28 : item.kind === "photo" ? item.h : item.kind === "rule" ? item.thickness : item.size;

  // Keep-together chunks (heading + rule + first content line) are checked
  // as a unit at their head; items inside a checked chunk only draw.
  let checkedChunkUntil = -1;
  for (let idx = 0; idx < chosen.plan.length; idx += 1) {
    const item = chosen.plan[idx];
    if (idx >= checkedChunkUntil) {
      if (item.kind === "text" && typeof item.keepThrough === "number") {
        const last = chosen.plan[Math.min(item.keepThrough, chosen.plan.length - 1)];
        if (yOf(last.y) - descentOf(last) < t.mb) startNewPage(item.y);
        checkedChunkUntil = Math.min(item.keepThrough, chosen.plan.length - 1) + 1;
      } else if (yOf(item.y) - descentOf(item) < t.mb) {
        startNewPage(item.y);
      }
    }
    const Y = yOf(item.y);
    switch (item.kind) {
      case "text":
        page.drawText(item.text, { x: item.x, y: Y, size: item.size, font: item.font, color: item.color });
        break;
      case "rule":
        page.drawLine({ start: { x: item.x0, y: Y }, end: { x: item.x1, y: Y }, thickness: item.thickness, color: item.color });
        break;
      case "icon":
        drawContactIcon(page, item.icon, item.x, Y, item.size, fonts.bold, t.contact);
        break;
      case "photo":
        drawRoundedPhoto(page, item.img, item.x, Y - item.h, item.w, item.h, item.r);
        break;
    }
  }

  // Subtle page numbers (multi-page documents only).
  const pageCount = doc.getPageCount();
  if (pageCount > 1) {
    for (let i = 0; i < pageCount; i += 1) {
      const pg = doc.getPage(i);
      const label = `Seite ${i + 1} von ${pageCount}`;
      const w = fonts.reg.widthOfTextAtSize(label, 8.5);
      pg.drawText(label, { x: (A4_WIDTH - w) / 2, y: t.mb - 10, size: 8.5, font: fonts.reg, color: META });
    }
  }

  return doc.save();
}

/**
 * Cubic-Bezier rounded rectangle PDF path operators (clockwise from
 * bottom-left corner). Used both to clip the candidate photo to smooth
 * rounded corners and to stroke its matching rounded border.
 */
function roundedRectOps(x: number, y: number, w: number, h: number, radius: number) {
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));
  const k = 0.5522847498 * r;
  return [
    moveTo(x + r, y),
    lineTo(x + w - r, y),
    appendBezierCurve(x + w - r + k, y, x + w, y + r - k, x + w, y + r),
    lineTo(x + w, y + h - r),
    appendBezierCurve(x + w, y + h - r + k, x + w - r + k, y + h, x + w - r, y + h),
    lineTo(x + r, y + h),
    appendBezierCurve(x + r - k, y + h, x, y + h - r + k, x, y + h - r),
    lineTo(x, y + r),
    appendBezierCurve(x, y + r - k, x + r - k, y, x + r, y),
    closePath(),
  ];
}

function drawRoundedPhoto(
  page: PDFPage,
  img: PDFImage,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const pathOps = roundedRectOps(x, y, w, h, r);
  page.pushOperators(pushGraphicsState(), ...pathOps, clip(), endPath());
  page.drawImage(img, { x, y, width: w, height: h });
  page.pushOperators(popGraphicsState());
  page.pushOperators(
    pushGraphicsState(),
    setStrokingColor(RULE),
    setLineWidth(0.75),
    ...pathOps,
    stroke(),
    popGraphicsState(),
  );
}

/** `Lebenslauf_Mustermann.pdf` — ASCII-safe (MIME header), deterministic. */
export function cvPdfFilename(name: string | null | undefined): string {
  const part = (name ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ß/g, "ss")
    .replace(/[^A-Za-z0-9._ -]+/g, " ")
    .replace(/\s+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/\.+/, ".")
    .slice(0, 60)
    .replace(/\.+$/g, "");
  return `Lebenslauf_${part || "Bewerbung"}.pdf`;
}
