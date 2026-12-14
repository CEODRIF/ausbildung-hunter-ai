/**
 * AUTO BEWERB — deterministic tailored-CV → PDF renderer (pdf-lib).
 *
 * The tailored CVs are stored as structured CvDocument JSON (user-reviewed).
 * This module renders that SAME document to a clean, ATS-friendly German
 * Lebenslauf PDF ("ATS Klassisch" layout):
 *
 *   - ONE column, top-to-bottom reading order — no side columns, no tables,
 *     no multi-column grids (applicant tracking systems read the text in
 *     exactly the order it is drawn)
 *   - no icons or graphics carrying information: the contact line uses
 *     plain-text labels ("E-Mail:", "Telefon:", "Wohnort:", "LinkedIn:",
 *     "Website:") and the personal facts are labelled the same way
 *     ("Geburtsdatum:", "Staatsangehörigkeit:", "Verfügbarkeit:")
 *   - standard German section headings in UPPERCASE bold with a thin rule
 *     ("PROFIL", "BERUFSERFAHRUNG", "AUSBILDUNG & STUDIUM", "KENNTNISSE",
 *     "SPRACHEN", "ZERTIFIKATE", "PROJEKTE", "INTERESSEN")
 *   - entries: bold position/degree with the date range right-aligned on the
 *     SAME line, then "Unternehmen, Ort" on the next line, then simple "•"
 *     bullet points
 *   - skills and languages as wrapped inline lists ("•"-separated), so the
 *     text order is identical for a human reader and a parser
 *   - one dark-navy accent for the name and headings, near-black body text,
 *     standard Helvetica (real, extractable text — WinAnsiEncoding, reliable
 *     ä ö ü ß in every viewer, no binary font files to ship)
 *   - the candidate's photograph (when available) top-right, aspect
 *     preserved, plain rectangle with a thin grey frame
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
import { PDFDocument, PDFImage, PDFFont, StandardFonts, rgb, type Color } from "pdf-lib";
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

/* The ATS layout's palette — high contrast, one restrained accent ------ */
const ACCENT: Color = rgb(30 / 255, 58 / 255, 95 / 255); // #1e3a5f name, headings, header rule
const INK: Color = rgb(17 / 255, 24 / 255, 39 / 255); // #111827 entry titles, labels
const BODY: Color = rgb(31 / 255, 41 / 255, 55 / 255); // #1f2937 body text + bullets
const META: Color = rgb(75 / 255, 85 / 255, 99 / 255); // #4b5563 title, dates, company/location
const RULE: Color = rgb(156 / 255, 163 / 255, 175 / 255); // #9ca3af section hairline, separators, photo frame

/** Standard German section titles (rendered UPPERCASE as ATS headings). */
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

/** Separator between inline list items (contact line, skills, languages). */
const INLINE_SEP = "  •  ";
const CONTACT_SEP = "   |   ";

/* ------------------------------------------------------------------ */
/* Density tiers — the adaptive one-page fit system                    */
/* ------------------------------------------------------------------ */

/** All values in PDF points. Tier 1 is the generous default; tier 3 keeps
 *  the previous renderer's densest geometry (9 mm margins, 8.5 pt body) so
 *  every document that fitted one page before still fits one page. */
interface Tier {
  ml: number;
  mt: number;
  mb: number;
  name: number;
  title: number;
  contact: number;
  heading: number;
  entry: number;
  base: number;
  sub: number;
  nameLh: number;
  titleLh: number;
  contactLh: number;
  baseLh: number;
  entryLh: number;
  subLh: number;
  headerTitleGap: number;
  headerContactGap: number;
  otherGap: number;
  sectionGap: number;
  headingLh: number;
  headingPadB: number;
  sectionPadT: number;
  ruleTh: number;
  spaceBetween: number;
  bulletTop: number;
  bulletIndent: number;
  photoW: number;
  photoH: number;
  photoGap: number;
  /** Space between the header band and its divider rule. */
  headerRuleGap: number;
  descGap: number;
  techGap: number;
}

const COMFORTABLE: Tier = {
  ml: 15 * MM, mt: 14 * MM, mb: 12 * MM,
  name: 22, title: 11.5, contact: 9, heading: 10.5, entry: 10.5, base: 9.5, sub: 9.5,
  nameLh: 1.15, titleLh: 1.3, contactLh: 1.5, baseLh: 1.45, entryLh: 1.3, subLh: 1.35,
  headerTitleGap: 3, headerContactGap: 8, otherGap: 1.5,
  sectionGap: 13, headingLh: 1.2, headingPadB: 2.5, sectionPadT: 6, ruleTh: 0.6,
  spaceBetween: 8, bulletTop: 1.5, bulletIndent: 11,
  photoW: 92, photoH: 115, photoGap: 18, headerRuleGap: 9,
  descGap: 1.5, techGap: 1,
};

const COMPACT: Tier = {
  ml: 12.5 * MM, mt: 12 * MM, mb: 10 * MM,
  name: 20, title: 11, contact: 8.6, heading: 10, entry: 10, base: 9, sub: 9,
  nameLh: 1.12, titleLh: 1.25, contactLh: 1.45, baseLh: 1.4, entryLh: 1.28, subLh: 1.3,
  headerTitleGap: 2.5, headerContactGap: 6.5, otherGap: 1.25,
  sectionGap: 11, headingLh: 1.15, headingPadB: 2.25, sectionPadT: 5, ruleTh: 0.6,
  spaceBetween: 6.5, bulletTop: 1.2, bulletIndent: 10.5,
  photoW: 88, photoH: 110, photoGap: 16, headerRuleGap: 7.5,
  descGap: 1.25, techGap: 1,
};

const DENSE: Tier = {
  ml: 9 * MM, mt: 10 * MM, mb: 9 * MM,
  name: 18, title: 10.5, contact: 8, heading: 9.5, entry: 9.5, base: 8.5, sub: 8.5,
  nameLh: 1.1, titleLh: 1.2, contactLh: 1.35, baseLh: 1.34, entryLh: 1.24, subLh: 1.26,
  headerTitleGap: 2, headerContactGap: 5, otherGap: 1,
  sectionGap: 9, headingLh: 1.12, headingPadB: 2, sectionPadT: 4, ruleTh: 0.55,
  spaceBetween: 5, bulletTop: 1, bulletIndent: 10,
  photoW: 80, photoH: 100, photoGap: 14, headerRuleGap: 6,
  descGap: 1, techGap: 1,
};

const TIERS: readonly Tier[] = [COMFORTABLE, COMPACT, DENSE];

/* ------------------------------------------------------------------ */
/* Layout plan (measure-then-draw)                                     */
/* ------------------------------------------------------------------ */

interface Fonts {
  reg: PDFFont;
  bold: PDFFont;
  obi: PDFFont;
}

type PlanItem =
  | { kind: "text"; x: number; y: number; font: PDFFont; size: number; color: Color; text: string; keepThrough?: number }
  | { kind: "rule"; y: number; thickness: number; color: Color; x0: number; x1: number }
  | { kind: "photo"; x: number; y: number; w: number; h: number; img: PDFImage };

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

const segsWidth = (segs: Seg[], size: number): number =>
  segs.reduce((w, s) => w + s.font.widthOfTextAtSize(s.text, size), 0);

/* ------------------------------------------------------------------ */
/* Header facts (plain-text labels — no icons)                         */
/* ------------------------------------------------------------------ */

interface LabelledFact {
  label: string;
  text: string;
}

/** email / phone / location / website / linkedin — the same order and the
 *  same "only what the candidate provided" rule as the builder. */
function buildContactItems(cv: CvDocument): LabelledFact[] {
  const { personal } = cv;
  const items: LabelledFact[] = [];
  if (personal.email.trim()) items.push({ label: "E-Mail", text: personal.email.trim() });
  if (personal.phone.trim()) items.push({ label: "Telefon", text: personal.phone.trim() });
  if (personal.location.trim()) items.push({ label: "Wohnort", text: personal.location.trim() });
  if (personal.website.trim()) items.push({ label: "Website", text: personal.website.trim() });
  if (personal.linkedin.trim()) items.push({ label: "LinkedIn", text: personal.linkedin.trim() });
  return items;
}

/** date of birth | nationality | availability (may be empty). The
 *  availability value is shown as-is when it already reads as a sentence
 *  ("Verfügbar ab …"), otherwise it gets the "Verfügbarkeit:" label. */
function buildOtherItems(cv: CvDocument): LabelledFact[] {
  const { personal } = cv;
  const items: LabelledFact[] = [];
  if (personal.dateOfBirth.trim()) items.push({ label: "Geburtsdatum", text: personal.dateOfBirth.trim() });
  if (personal.nationality.trim()) items.push({ label: "Staatsangehörigkeit", text: personal.nationality.trim() });
  const avail = personal.availability.trim();
  if (avail) items.push(/^verfügbar/i.test(avail) ? { label: "", text: avail } : { label: "Verfügbarkeit", text: avail });
  return items;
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

  /** Draw one line of styled segments starting at x; returns nothing. */
  const pushSegLine = (segs: Seg[], x: number, yTop: number, size: number, lh: number): void => {
    let cx = x;
    for (const seg of segs) {
      plan.push({ kind: "text", x: cx, y: firstBaseline(yTop, size, lh), font: seg.font, size, color: seg.color, text: seg.text });
      cx += seg.font.widthOfTextAtSize(seg.text, size);
    }
  };

  /**
   * Inline list: items (each a short run of styled segments) packed into
   * lines separated by `sep`; an item never splits across lines unless it is
   * wider than the whole line on its own (then it word-wraps). Returns the
   * block height.
   */
  const inlineList = (items: Seg[][], sep: string, x0: number, maxW: number, origin: number, size: number, lh: number): number => {
    const sepW = fonts.reg.widthOfTextAtSize(sep, size);
    const lines: Seg[][][] = [];
    let line: Seg[][] = [];
    let lineW = 0;
    const flush = () => {
      if (line.length) lines.push(line);
      line = [];
      lineW = 0;
    };
    for (const item of items) {
      const w = segsWidth(item, size);
      if (w > maxW) {
        flush();
        for (const piece of wrapSegs(item, size, maxW)) lines.push([piece]);
        continue;
      }
      if (line.length && lineW + sepW + w > maxW) flush();
      lineW += (line.length ? sepW : 0) + w;
      line.push(item);
    }
    flush();
    let h = 0;
    for (const ln of lines) {
      let cx = x0;
      ln.forEach((item, i) => {
        if (i > 0) {
          plan.push({ kind: "text", x: cx, y: firstBaseline(origin + h, size, lh), font: fonts.reg, size, color: RULE, text: sep });
          cx += sepW;
        }
        pushSegLine(item, cx, origin + h, size, lh);
        cx += segsWidth(item, size);
      });
      h += lineH(size, lh);
    }
    return h;
  };

  const labelled = (f: LabelledFact): Seg[] =>
    f.label
      ? [
          { text: `${f.label}: `, font: fonts.bold, color: INK },
          { text: f.text, font: fonts.reg, color: BODY },
        ]
      : [{ text: f.text, font: fonts.reg, color: BODY }];

  // ------------------------------------------------------------------
  // Header — left text block (name / title / contact / facts) + photo
  // ------------------------------------------------------------------
  const name = cv.personal.fullName.trim();
  const title = cv.personal.professionalTitle.trim();
  let yTop = 0;
  if (name) {
    for (const line of wrapLine(fonts.bold, name, tier.name, headerW)) {
      yTop += pushText(left, yTop, fonts.bold, tier.name, ACCENT, line, tier.nameLh);
    }
  }
  if (title) {
    yTop += tier.headerTitleGap;
    for (const line of wrapLine(fonts.reg, title, tier.title, headerW)) {
      yTop += pushText(left, yTop, fonts.reg, tier.title, META, line, tier.titleLh);
    }
  }
  const contact = buildContactItems(cv);
  if (contact.length) {
    yTop += tier.headerContactGap;
    yTop += inlineList(contact.map(labelled), CONTACT_SEP, left, headerW, yTop, tier.contact, tier.contactLh);
  }
  const other = buildOtherItems(cv);
  if (other.length) {
    yTop += contact.length ? tier.otherGap : tier.headerContactGap;
    yTop += inlineList(other.map(labelled), CONTACT_SEP, left, headerW, yTop, tier.contact, tier.contactLh);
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
    plan.push({ kind: "photo", x: right - photo.w, y: 0, w: photo.w, h: photo.h, img: photo.img });
  }
  y = Math.max(yTop + 2 * headerShift, photoH);
  // Header divider rule — full content width.
  y += tier.headerRuleGap;
  plan.push({ kind: "rule", y, thickness: 1, color: ACCENT, x0: left, x1: right });
  y += 1;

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

  /** Bullet list, single column, full content width. */
  const bulletList = (bullets: string[], origin: number): number => {
    let h = 0;
    for (const b of bullets.map((x) => x.trim()).filter(Boolean)) {
      const lines = wrapLine(fonts.reg, b, tier.base, contentW - tier.bulletIndent);
      for (let i = 0; i < lines.length; i += 1) {
        const lt = origin + h + tier.bulletTop + i * lineH(tier.base, tier.baseLh);
        if (i === 0) {
          plan.push({ kind: "text", x: left + 1.5, y: firstBaseline(lt, tier.base, tier.baseLh), font: fonts.reg, size: tier.base, color: BODY, text: "•" });
        }
        plan.push({ kind: "text", x: left + tier.bulletIndent, y: firstBaseline(lt, tier.base, tier.baseLh), font: fonts.reg, size: tier.base, color: BODY, text: lines[i] });
      }
      h += tier.bulletTop + lines.length * lineH(tier.base, tier.baseLh);
    }
    return h;
  };

  /**
   * One entry:
   *   line 1  — bold title (wrapped) · date range right-aligned on the
   *             first line's baseline
   *   line 2  — "Organisation, Ort" (regular, muted)
   *   bullets — single column
   * `origin` = the current content offset; returns the entry's height.
   */
  const entry = (
    titleText: string,
    org: string | undefined,
    place: string | undefined,
    dates: string | undefined,
    bullets: string[],
    origin: number,
  ): number => {
    let h = 0;
    const datesW = dates ? fonts.reg.widthOfTextAtSize(dates, tier.sub) : 0;
    const titleLines = wrapLine(fonts.bold, titleText, tier.entry, contentW - (datesW ? datesW + 14 : 0));
    for (const line of titleLines) {
      h += pushText(left, origin + h, fonts.bold, tier.entry, INK, line, tier.entryLh);
    }
    if (dates) {
      plan.push({
        kind: "text",
        x: right - datesW,
        y: origin + firstBaseline(0, tier.entry, tier.entryLh),
        font: fonts.reg,
        size: tier.sub,
        color: META,
        text: dates,
      });
    }
    const subLine = [org, place].filter((v): v is string => Boolean(v && v.trim())).join(", ");
    if (subLine) {
      for (const line of wrapLine(fonts.reg, subLine, tier.sub, contentW)) {
        h += pushText(left, origin + h, fonts.reg, tier.sub, META, line, tier.subLh);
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
      color: ACCENT,
      text: SECTION_LABELS[key].toUpperCase(),
    });
    const ruleY = headingTop + lineH(tier.heading, tier.headingLh) + tier.headingPadB;
    plan.push({ kind: "rule", y: ruleY, thickness: tier.ruleTh, color: RULE, x0: left, x1: right });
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
            s.entries.showLocation ? x.location.trim() || undefined : undefined,
            s.entries.showDates ? dateRange(x.start, x.end, x.isCurrent) || undefined : undefined,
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
            s.entries.showLocation ? e.location.trim() || undefined : undefined,
            s.entries.showDates ? dateRange(e.start, e.end) || undefined : undefined,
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
        y += inlineList(
          skills.map((sk) => [{ text: sk, font: fonts.reg, color: BODY }]),
          INLINE_SEP,
          left,
          contentW,
          y,
          tier.base,
          tier.baseLh,
        );
        break;
      case "languages":
        y += inlineList(
          langs.map((l) => {
            const lang = l.language.trim();
            const level = l.level.trim();
            return level
              ? [
                  { text: `${lang}: `, font: fonts.bold, color: INK },
                  { text: level, font: fonts.reg, color: BODY },
                ]
              : [{ text: lang, font: fonts.bold, color: INK }];
          }),
          INLINE_SEP,
          left,
          contentW,
          y,
          tier.base,
          tier.baseLh,
        );
        break;
      case "certificates": {
        // The full verified fact set per certificate (name + issuer + date)
        // stays in the document — one bullet per certificate.
        y += bulletList(
          certs.map((c) => [c.name.trim(), c.issuer.trim(), c.date.trim()].filter(Boolean).join(" — ") || "—"),
          y,
        );
        break;
      }
      case "projects": {
        projects.forEach((p, i) => {
          const nameP = p.name.trim();
          let h = entry(
            nameP || "Projekt",
            p.role.trim() || undefined,
            undefined,
            s.entries.showDates ? p.date.trim() || undefined : undefined,
            [],
            y,
          );
          if (p.description.trim()) h += desc(p.description.trim(), tier.base, fonts.reg, BODY, tier.baseLh, tier.descGap, y + h);
          if (p.technologies.trim()) h += desc(p.technologies.trim(), tier.sub, fonts.obi, META, tier.subLh, tier.techGap, y + h);
          y += h;
          if (i < projects.length - 1) y += tier.spaceBetween;
        });
        break;
      }
      case "interests": {
        const lines = wrapLine(fonts.reg, interests.join(", "), tier.base, contentW);
        for (const line of lines) y += pushText(left, y, fonts.reg, tier.base, BODY, line, tier.baseLh);
        break;
      }
    }

    // Keep heading + rule + the first content line(s) together (no orphan
    // headings across page breaks). Item count of one first content row:
    const firstRowItems =
      key === "experience" || key === "education" || key === "projects"
        ? 3 // title + dates + organisation line
        : key === "certificates"
          ? 2 // bullet dot + text
          : key === "skills" || key === "languages"
            ? 3 // first inline items
            : 1; // summary / interests line
    const head = plan[startIdx];
    if (head.kind === "text") head.keepThrough = Math.min(plan.length - 1, startIdx + 1 + firstRowItems);
  }

  const available = A4_HEIGHT - tier.mt - tier.mb;
  return { tier, plan, totalH: y, fits: y <= available };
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
    obi: await doc.embedFont(StandardFonts.HelveticaOblique),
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
      color: ACCENT,
    });
    contentTop -= 26; // leave room for the running header
    pageStartY = originY;
  };

  /** Map a plan offset (from page-1 top) to the current page's baseline. */
  const yOf = (itemY: number): number => contentTop - (itemY - pageStartY);

  const descentOf = (item: PlanItem): number =>
    item.kind === "text" ? item.size * 0.28 : item.kind === "photo" ? item.h : item.thickness;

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
      case "photo":
        page.drawImage(item.img, { x: item.x, y: Y - item.h, width: item.w, height: item.h });
        page.drawRectangle({ x: item.x, y: Y - item.h, width: item.w, height: item.h, borderColor: RULE, borderWidth: 0.6 });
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
