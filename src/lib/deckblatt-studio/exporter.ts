/**
 * Agency-Grade DIN A4 Canvas Renderer & Direct PDF Exporter for Deckblatt Studio.
 *
 * Renders all 20 sector-paired German Deckblatt templates across 8 distinct
 * architectural layouts at crisp print resolution (1240 × 1754 px, 150 DPI):
 *  - Bespoke vector motifs tailored to each of the 10 German career sectors
 *  - Wide-tracked European editorial eyebrows & auto-fitted display typography
 *  - Studio portrait framing (double-ring halo, offset accent block, arch, portrait)
 *  - Vector icon-prefixed contact rows (mail, phone, pin, calendar, globe)
 *  - Styled Kernkompetenzen badges & editorial numbered Anlagen (01 / 02 / 03)
 *  - Optional subtle AI-generated backdrop texture blended harmoniously
 *  - Direct lossless DIN A4 PDF export via `pdf-lib` (595.28 × 841.89 pt)
 */
import {
  DECKBLATT_A4_HEIGHT,
  DECKBLATT_A4_WIDTH,
  type DeckblattMotif,
  type DeckblattPhotoShape,
  type DeckblattStudioTemplate,
} from "./templates";

export interface DeckblattStudioPayload {
  template: DeckblattStudioTemplate;
  fullName: string;
  profession: string;
  headline: string;
  tagline: string;
  targetCompany: string;
  email: string;
  phone: string;
  location: string;
  nationality: string;
  dateOfBirth: string;
  highlights: string[];
  anlagen: string[];
  photoDataUrl: string | null;
  backdropDataUrl: string | null;
}

const A4_PT_WIDTH = 595.28;
const A4_PT_HEIGHT = 841.89;

type ContactIconKind = "email" | "phone" | "location" | "dob" | "nationality";

interface ContactRow {
  kind: ContactIconKind;
  label: string;
  value: string;
}

function loadImageElement(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function drawPhotoClipPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  shape: DeckblattPhotoShape,
): void {
  ctx.beginPath();
  if (shape === "circle") {
    const radius = Math.min(w, h) / 2;
    ctx.arc(x + w / 2, y + h / 2, radius, 0, Math.PI * 2);
  } else if (shape === "arch") {
    const rad = w / 2;
    ctx.moveTo(x, y + h - 18);
    ctx.lineTo(x, y + rad);
    ctx.arc(x + rad, y + rad, rad, Math.PI, 0, false);
    ctx.lineTo(x + w, y + h - 18);
    ctx.quadraticCurveTo(x + w, y + h, x + w - 18, y + h);
    ctx.lineTo(x + 18, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - 18);
  } else if (shape === "rounded") {
    drawRoundedRectPath(ctx, x, y, w, h, 38);
    return;
  } else {
    drawRoundedRectPath(ctx, x, y, w, h, 14);
    return;
  }
  ctx.closePath();
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
  alignTopBias = 0.2,
): void {
  const imgRatio = img.naturalWidth / Math.max(1, img.naturalHeight);
  const boxRatio = w / Math.max(1, h);
  let sx = 0;
  let sy = 0;
  let sw = img.naturalWidth;
  let sh = img.naturalHeight;
  if (imgRatio > boxRatio) {
    sw = img.naturalHeight * boxRatio;
    sx = (img.naturalWidth - sw) / 2;
  } else {
    sh = img.naturalWidth / boxRatio;
    sy = (img.naturalHeight - sh) * alignTopBias;
  }
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}

/** Draw wide-tracked uppercase editorial typography (signature German print look). */
function drawTrackedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  tracking: number,
  align: "left" | "center" | "right" = "left",
): void {
  const chars = Array.from(text);
  if (chars.length === 0) return;
  const widths = chars.map((ch) => ctx.measureText(ch).width);
  const totalWidth =
    widths.reduce((a, b) => a + b, 0) + tracking * Math.max(0, chars.length - 1);
  let curX =
    align === "center"
      ? x - totalWidth / 2
      : align === "right"
        ? x - totalWidth
        : x;
  const prevAlign = ctx.textAlign;
  ctx.textAlign = "left";
  for (let i = 0; i < chars.length; i++) {
    ctx.fillText(chars[i], curX, y);
    curX += widths[i] + tracking;
  }
  ctx.textAlign = prevAlign;
}

function fitFontSize(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxSize: number,
  minSize: number,
  weight: string,
  family: string,
): number {
  let size = maxSize;
  while (size > minSize) {
    ctx.font = `${weight} ${size}px ${family}`;
    if (ctx.measureText(text).width <= maxWidth) return size;
    size -= 2;
  }
  return minSize;
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];
  for (let i = 1; i < words.length; i++) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
      if (lines.length === maxLines - 1) {
        // Append remaining words onto final line (ellipsis if still too wide)
        const rest = [current, ...words.slice(i + 1)].join(" ");
        let trimmed = rest;
        while (
          trimmed.length > 4 &&
          ctx.measureText(`${trimmed}…`).width > maxWidth
        ) {
          trimmed = trimmed.slice(0, -1).trimEnd();
        }
        lines.push(trimmed === rest ? rest : `${trimmed}…`);
        return lines.slice(0, maxLines);
      }
    }
  }
  lines.push(current);
  return lines.slice(0, maxLines);
}

function initialsOf(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "BW";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

/** Crisp vector contact icons drawn natively on canvas (zero font-glyph drift). */
function drawContactIcon(
  ctx: CanvasRenderingContext2D,
  kind: ContactIconKind,
  cx: number,
  cy: number,
  color: string,
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 2.2;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (kind === "email") {
    ctx.strokeRect(cx - 9, cy - 6.5, 18, 13);
    ctx.beginPath();
    ctx.moveTo(cx - 9, cy - 6.5);
    ctx.lineTo(cx, cy + 1.5);
    ctx.lineTo(cx + 9, cy - 6.5);
    ctx.stroke();
  } else if (kind === "phone") {
    ctx.beginPath();
    ctx.moveTo(cx - 5.5, cy - 8);
    ctx.lineTo(cx - 2, cy - 8);
    ctx.lineTo(cx - 0.5, cy - 3.5);
    ctx.lineTo(cx - 3, cy - 1.5);
    ctx.quadraticCurveTo(cx - 1, cy + 2.5, cx + 1.5, cy + 3);
    ctx.lineTo(cx + 3.5, cy + 0.5);
    ctx.lineTo(cx + 8, cy + 2);
    ctx.lineTo(cx + 8, cy + 5.5);
    ctx.quadraticCurveTo(cx + 8, cy + 8.5, cx + 4.5, cy + 8.5);
    ctx.quadraticCurveTo(cx - 8.5, cy + 6.5, cx - 8.5, cy - 4.5);
    ctx.quadraticCurveTo(cx - 8.5, cy - 8, cx - 5.5, cy - 8);
    ctx.stroke();
  } else if (kind === "location") {
    ctx.beginPath();
    ctx.arc(cx, cy - 2.5, 6.2, Math.PI, 0, false);
    ctx.lineTo(cx, cy + 9);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy - 2.5, 2.2, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === "dob") {
    ctx.strokeRect(cx - 8, cy - 6, 16, 14);
    ctx.beginPath();
    ctx.moveTo(cx - 8, cy - 1.5);
    ctx.lineTo(cx + 8, cy - 1.5);
    ctx.moveTo(cx - 4, cy - 9);
    ctx.lineTo(cx - 4, cy - 4.5);
    ctx.moveTo(cx + 4, cy - 9);
    ctx.lineTo(cx + 4, cy - 4.5);
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.arc(cx, cy, 8, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(cx, cy, 3.8, 8, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - 8, cy);
    ctx.lineTo(cx + 8, cy);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Draw bespoke, subtle sector-specific vector graphic artwork inside a hero
 * or panel region — gives each of the 10 sectors genuine bespoke identity.
 */
function drawSectorMotif(
  ctx: CanvasRenderingContext2D,
  motif: DeckblattMotif,
  x: number,
  y: number,
  w: number,
  h: number,
  inkColor: string,
  accentColor: string,
  initials: string,
): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  // Soft ambient studio radial glow
  const glow = ctx.createRadialGradient(
    x + w * 0.78,
    y + h * 0.22,
    20,
    x + w * 0.78,
    y + h * 0.22,
    Math.max(w, h) * 0.75,
  );
  glow.addColorStop(0, "rgba(255,255,255,0.16)");
  glow.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(x, y, w, h);

  ctx.strokeStyle = inkColor;
  ctx.fillStyle = inkColor;

  switch (motif) {
    case "medical-pulse": {
      ctx.globalAlpha = 0.2;
      ctx.lineWidth = 3;
      ctx.beginPath();
      const py = y + h * 0.72;
      ctx.moveTo(x, py);
      ctx.lineTo(x + w * 0.24, py);
      ctx.lineTo(x + w * 0.28, py - 48);
      ctx.lineTo(x + w * 0.32, py + 26);
      ctx.lineTo(x + w * 0.36, py - 86);
      ctx.lineTo(x + w * 0.4, py + 34);
      ctx.lineTo(x + w * 0.44, py);
      ctx.lineTo(x + w, py);
      ctx.stroke();

      ctx.globalAlpha = 0.08;
      ctx.lineWidth = 2;
      for (const r of [140, 220, 310]) {
        ctx.beginPath();
        ctx.arc(x + w * 0.88, y + h * 0.25, r, 0, Math.PI * 2);
        ctx.stroke();
      }
      break;
    }
    case "medical-cross": {
      ctx.globalAlpha = 0.09;
      const cx = x + w * 0.82;
      const cy = y + h * 0.84;
      drawRoundedRectPath(ctx, cx - 22, cy - 78, 44, 156, 10);
      ctx.fill();
      drawRoundedRectPath(ctx, cx - 78, cy - 22, 156, 44, 10);
      ctx.fill();

      ctx.globalAlpha = 0.14;
      for (let gx = x + 36; gx < x + w; gx += 46) {
        for (let gy = y + 36; gy < y + 260; gy += 46) {
          ctx.beginPath();
          ctx.arc(gx, gy, 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      break;
    }
    case "hospitality-diamond": {
      ctx.strokeStyle = accentColor;
      ctx.globalAlpha = 0.22;
      ctx.lineWidth = 1.6;
      const step = 74;
      for (let gx = x - h; gx < x + w + h; gx += step) {
        ctx.beginPath();
        ctx.moveTo(gx, y);
        ctx.lineTo(gx + h, y + h);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(gx + h, y);
        ctx.lineTo(gx, y + h);
        ctx.stroke();
      }
      break;
    }
    case "culinary-ornament": {
      ctx.strokeStyle = accentColor;
      ctx.globalAlpha = 0.24;
      ctx.lineWidth = 2;
      for (const r of [120, 185, 250, 320]) {
        ctx.beginPath();
        ctx.arc(x + w * 0.12, y + h * 0.18, r, 0, Math.PI * 2);
        ctx.stroke();
      }
      break;
    }
    case "it-circuit": {
      ctx.strokeStyle = accentColor;
      ctx.fillStyle = accentColor;
      ctx.globalAlpha = 0.24;
      ctx.lineWidth = 2;
      const paths: Array<Array<[number, number]>> = [
        [
          [x + w * 0.06, y + h * 0.22],
          [x + w * 0.18, y + h * 0.22],
          [x + w * 0.22, y + h * 0.34],
          [x + w * 0.34, y + h * 0.34],
        ],
        [
          [x + w * 0.94, y + h * 0.18],
          [x + w * 0.8, y + h * 0.18],
          [x + w * 0.76, y + h * 0.32],
          [x + w * 0.68, y + h * 0.32],
        ],
        [
          [x + w * 0.88, y + h * 0.72],
          [x + w * 0.75, y + h * 0.72],
          [x + w * 0.7, y + h * 0.56],
        ],
      ];
      for (const pts of paths) {
        ctx.beginPath();
        pts.forEach(([px, py], idx) =>
          idx === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py),
        );
        ctx.stroke();
        const [ex, ey] = pts[pts.length - 1];
        ctx.beginPath();
        ctx.arc(ex, ey, 6, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case "it-dotgrid": {
      ctx.globalAlpha = 0.18;
      for (let gx = x + 30; gx < x + w; gx += 34) {
        for (let gy = y + 30; gy < y + h; gy += 34) {
          ctx.beginPath();
          ctx.arc(gx, gy, 2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      break;
    }
    case "cad-blueprint": {
      ctx.globalAlpha = 0.12;
      ctx.lineWidth = 1.2;
      for (let gx = x; gx < x + w; gx += 48) {
        ctx.beginPath();
        ctx.moveTo(gx, y);
        ctx.lineTo(gx, y + h);
        ctx.stroke();
      }
      for (let gy = y; gy < y + h; gy += 48) {
        ctx.beginPath();
        ctx.moveTo(x, gy);
        ctx.lineTo(x + w, gy);
        ctx.stroke();
      }
      ctx.globalAlpha = 0.24;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x + w * 0.84, y + h * 0.5, 165, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x + w * 0.84, y + h * 0.5, 110, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x + w * 0.84 - 200, y + h * 0.5);
      ctx.lineTo(x + w * 0.84 + 200, y + h * 0.5);
      ctx.moveTo(x + w * 0.84, y + h * 0.5 - 200);
      ctx.lineTo(x + w * 0.84, y + h * 0.5 + 200);
      ctx.stroke();
      break;
    }
    case "gear-precision": {
      ctx.strokeStyle = accentColor;
      ctx.globalAlpha = 0.22;
      ctx.lineWidth = 2;
      const cx = x + w * 0.85;
      const cy = y + h * 0.18;
      for (const r of [90, 145, 210]) {
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();
      }
      for (let a = 0; a < 12; a++) {
        const ang = (a * Math.PI) / 6;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(ang) * 130, cy + Math.sin(ang) * 130);
        ctx.lineTo(cx + Math.cos(ang) * 165, cy + Math.sin(ang) * 165);
        ctx.stroke();
      }
      break;
    }
    case "architect-elevation": {
      ctx.strokeStyle = accentColor;
      ctx.globalAlpha = 0.22;
      ctx.lineWidth = 1.8;
      for (let i = 0; i < 6; i++) {
        ctx.strokeRect(
          x + 36 + i * 26,
          y + h - 320 + i * 24,
          w - 72 - i * 32,
          280 - i * 20,
        );
      }
      break;
    }
    case "bauhaus-blocks": {
      ctx.globalAlpha = 0.14;
      ctx.fillStyle = accentColor;
      ctx.beginPath();
      ctx.arc(x + w, y, 240, Math.PI * 0.5, Math.PI);
      ctx.lineTo(x + w, y);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 0.1;
      ctx.fillStyle = inkColor;
      ctx.fillRect(x + w - 160, y + 240, 160, 18);
      break;
    }
    case "executive-pinstripe": {
      ctx.strokeStyle = accentColor;
      ctx.globalAlpha = 0.13;
      ctx.lineWidth = 1.4;
      for (let gx = x - h; gx < x + w; gx += 26) {
        ctx.beginPath();
        ctx.moveTo(gx, y);
        ctx.lineTo(gx + h * 0.45, y + h);
        ctx.stroke();
      }
      break;
    }
    case "corporate-crest": {
      ctx.strokeStyle = accentColor;
      ctx.globalAlpha = 0.2;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(x + w * 0.5, y + h * 0.5, 190, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x + w * 0.5, y + h * 0.5, 225, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
    case "logistics-routes": {
      ctx.strokeStyle = accentColor;
      ctx.fillStyle = accentColor;
      ctx.globalAlpha = 0.28;
      ctx.lineWidth = 2.4;
      for (let i = 0; i < 4; i++) {
        const yy = y + 90 + i * 54;
        ctx.beginPath();
        ctx.moveTo(x + w * 0.55, yy);
        ctx.lineTo(x + w * (0.85 + i * 0.03), yy - 24);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x + w * 0.55, yy, 5, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case "supply-grid": {
      ctx.globalAlpha = 0.1;
      ctx.lineWidth = 1.6;
      for (let gy = y + 40; gy < y + h; gy += 64) {
        ctx.beginPath();
        ctx.moveTo(x + 28, gy);
        ctx.lineTo(x + w - 28, gy);
        ctx.stroke();
      }
      break;
    }
    case "botanical-arcs": {
      ctx.globalAlpha = 0.16;
      ctx.lineWidth = 2.4;
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.arc(
          x + w * 0.15,
          y + h * 0.9,
          170 + i * 58,
          Math.PI * 1.15,
          Math.PI * 1.95,
        );
        ctx.stroke();
      }
      break;
    }
    case "pedagogy-rings": {
      ctx.strokeStyle = accentColor;
      ctx.globalAlpha = 0.22;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x + 120, y + h * 0.5, 95, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x + w - 120, y + h * 0.5, 95, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
    case "editorial-monogram": {
      ctx.globalAlpha = 0.06;
      ctx.fillStyle = inkColor;
      ctx.font = '700 320px Georgia, "Times New Roman", serif';
      ctx.textAlign = "right";
      ctx.fillText(initials, x + w - 34, y + 300);
      break;
    }
    case "luxury-medallion": {
      ctx.strokeStyle = accentColor;
      ctx.globalAlpha = 0.22;
      ctx.lineWidth = 1.8;
      for (const r of [130, 175, 220]) {
        ctx.beginPath();
        ctx.arc(x + w * 0.85, y + h * 0.3, r, 0, Math.PI * 2);
        ctx.stroke();
      }
      break;
    }
    case "royal-chevron": {
      ctx.strokeStyle = accentColor;
      ctx.globalAlpha = 0.18;
      ctx.lineWidth = 2;
      for (let i = 0; i < 4; i++) {
        const oy = y + 80 + i * 70;
        ctx.beginPath();
        ctx.moveTo(x, oy);
        ctx.lineTo(x + w / 2, oy + 110);
        ctx.lineTo(x + w, oy);
        ctx.stroke();
      }
      break;
    }
    case "swiss-ruler": {
      ctx.strokeStyle = accentColor;
      ctx.globalAlpha = 0.3;
      ctx.lineWidth = 2;
      for (let gy = y + 40; gy < y + h - 40; gy += 36) {
        const len = gy % 144 === 40 ? 22 : 10;
        ctx.beginPath();
        ctx.moveTo(x + w - len, gy);
        ctx.lineTo(x + w, gy);
        ctx.stroke();
      }
      break;
    }
  }

  ctx.restore();
}

/** Studio-grade portrait frame with multi-layer soft shadow + double accent ring. */
function drawStudioPortrait(
  ctx: CanvasRenderingContext2D,
  photo: HTMLImageElement | null,
  x: number,
  y: number,
  w: number,
  h: number,
  shape: DeckblattPhotoShape,
  outerRing: string,
  accentRing: string,
  placeholderBg: string,
  initials: string,
  initialsColor: string,
  offsetBackdropColor?: string,
): void {
  // Optional architectural offset accent block (for portrait/rounded frames)
  if (offsetBackdropColor && shape !== "circle") {
    ctx.save();
    drawPhotoClipPath(ctx, x + 18, y + 18, w, h, shape);
    ctx.fillStyle = offsetBackdropColor;
    ctx.globalAlpha = 0.2;
    ctx.fill();
    ctx.restore();
  }

  // Deep studio ambient shadow (multi-depth agency gallery feel)
  ctx.save();
  ctx.shadowColor = "rgba(15, 23, 42, 0.24)";
  ctx.shadowBlur = 54;
  ctx.shadowOffsetY = 22;
  drawPhotoClipPath(ctx, x, y, w, h, shape);
  ctx.fillStyle = outerRing;
  ctx.fill();
  ctx.restore();

  // Clipped photo or monogram fallback
  const inset = 10;
  ctx.save();
  drawPhotoClipPath(
    ctx,
    x + inset,
    y + inset,
    w - inset * 2,
    h - inset * 2,
    shape,
  );
  ctx.clip();
  if (photo) {
    drawCoverImage(
      ctx,
      photo,
      x + inset,
      y + inset,
      w - inset * 2,
      h - inset * 2,
      0.16,
    );
  } else {
    ctx.fillStyle = placeholderBg;
    ctx.fillRect(x + inset, y + inset, w - inset * 2, h - inset * 2);
    ctx.fillStyle = initialsColor;
    ctx.font = '700 108px "Rubik", "Helvetica Neue", Arial, sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(initials, x + w / 2, y + h / 2);
  }
  ctx.restore();

  // Crisp inner white mat border + delicate outer accent halo
  ctx.save();
  drawPhotoClipPath(ctx, x, y, w, h, shape);
  ctx.lineWidth = 9;
  ctx.strokeStyle = outerRing;
  ctx.stroke();

  drawPhotoClipPath(ctx, x - 6, y - 6, w + 12, h + 12, shape);
  ctx.lineWidth = 2.2;
  ctx.strokeStyle = accentRing;
  ctx.globalAlpha = 0.72;
  ctx.stroke();
  ctx.restore();
}

/** Draw clean icon-prefixed contact rows (works on light or dark surfaces). */
function drawContactList(
  ctx: CanvasRenderingContext2D,
  items: ContactRow[],
  x: number,
  startY: number,
  maxWidth: number,
  opts: {
    textColor: string;
    iconColor: string;
    badgeBg: string;
    bodyFont: string;
    rowStep?: number;
    fontSize?: number;
  },
): void {
  const rowStep = opts.rowStep ?? 46;
  const fontSize = opts.fontSize ?? 21;
  let y = startY;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";

  for (const item of items) {
    // Tinted icon circle
    ctx.fillStyle = opts.badgeBg;
    ctx.beginPath();
    ctx.arc(x + 16, y - 7, 16, 0, Math.PI * 2);
    ctx.fill();
    drawContactIcon(ctx, item.kind, x + 16, y - 7, opts.iconColor);

    // Value text (trimmed cleanly to fit)
    ctx.fillStyle = opts.textColor;
    ctx.font = `500 ${fontSize}px ${opts.bodyFont}`;
    const lines = wrapLines(ctx, item.value, maxWidth - 48, 1);
    ctx.fillText(lines[0] ?? item.value, x + 44, y);
    y += rowStep;
  }
}

/** Draw editorial numbered Anlagen list (01 / 02 / 03). */
function drawNumberedAnlagen(
  ctx: CanvasRenderingContext2D,
  anlagen: string[],
  x: number,
  startY: number,
  maxWidth: number,
  opts: {
    indexColor: string;
    textColor: string;
    dividerColor: string;
    bodyFont: string;
    rowStep?: number;
    fontSize?: number;
  },
): void {
  const rowStep = opts.rowStep ?? 48;
  const fontSize = opts.fontSize ?? 21;
  let y = startY;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";

  anlagen.slice(0, 4).forEach((entry, idx) => {
    const num = String(idx + 1).padStart(2, "0");
    ctx.fillStyle = opts.indexColor;
    ctx.font = `700 ${fontSize - 2}px ${opts.bodyFont}`;
    ctx.fillText(num, x, y);

    ctx.fillStyle = opts.textColor;
    ctx.font = `500 ${fontSize}px ${opts.bodyFont}`;
    const lines = wrapLines(ctx, entry, maxWidth - 46, 1);
    ctx.fillText(lines[0] ?? entry, x + 42, y);

    if (idx < Math.min(anlagen.length, 4) - 1) {
      ctx.fillStyle = opts.dividerColor;
      ctx.fillRect(x, y + 16, maxWidth, 1);
    }
    y += rowStep;
  });
}

/** Draw 3 styled pill chips (centered) for Kernkompetenzen. */
function drawCenteredHighlightPills(
  ctx: CanvasRenderingContext2D,
  highlights: string[],
  centerX: number,
  y: number,
  maxTotalWidth: number,
  opts: {
    pillBg: string;
    pillBorder: string;
    dotColor: string;
    textColor: string;
    bodyFont: string;
  },
): void {
  const items = highlights.map((h) => h.trim()).filter(Boolean).slice(0, 3);
  if (items.length === 0) return;

  ctx.font = `600 19px ${opts.bodyFont}`;
  const padX = 22;
  const pillH = 44;
  const gap = 14;

  // Compute rows (wrap to 2 rows if combined width exceeds maxTotalWidth)
  const measured = items.map((label) => ({
    label,
    w: Math.min(ctx.measureText(label).width + padX * 2 + 16, maxTotalWidth),
  }));

  const rows: Array<Array<{ label: string; w: number }>> = [];
  let curRow: Array<{ label: string; w: number }> = [];
  let curW = 0;
  for (const m of measured) {
    if (curRow.length > 0 && curW + gap + m.w > maxTotalWidth) {
      rows.push(curRow);
      curRow = [m];
      curW = m.w;
    } else {
      curW += (curRow.length > 0 ? gap : 0) + m.w;
      curRow.push(m);
    }
  }
  if (curRow.length > 0) rows.push(curRow);

  let rowY = y;
  for (const row of rows) {
    const totalW =
      row.reduce((sum, r) => sum + r.w, 0) + gap * Math.max(0, row.length - 1);
    let rx = centerX - totalW / 2;
    for (const pill of row) {
      drawRoundedRectPath(ctx, rx, rowY, pill.w, pillH, 22);
      ctx.fillStyle = opts.pillBg;
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = opts.pillBorder;
      ctx.stroke();

      ctx.fillStyle = opts.dotColor;
      ctx.beginPath();
      ctx.arc(rx + 18, rowY + pillH / 2, 4.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = opts.textColor;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(pill.label, rx + 32, rowY + pillH / 2 + 1);
      rx += pill.w + gap;
    }
    rowY += pillH + 12;
  }
  ctx.textBaseline = "alphabetic";
}

/** Shared structured two-column bottom executive card (Kontakt + Anlagen). */
function drawBottomExecutiveCard(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  contactItems: ContactRow[],
  anlagen: string[],
  template: DeckblattStudioTemplate,
  bodyFont: string,
): void {
  const p = template.palette;
  // Subtle elevation shadow
  ctx.save();
  ctx.shadowColor = "rgba(15, 23, 42, 0.06)";
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  drawRoundedRectPath(ctx, x, y, w, h, 24);
  ctx.fillStyle = p.cardBg;
  ctx.fill();
  ctx.restore();

  drawRoundedRectPath(ctx, x, y, w, h, 24);
  ctx.lineWidth = 1.8;
  ctx.strokeStyle = p.border;
  ctx.stroke();

  // Top fine accent bar inside card
  ctx.fillStyle = p.accent;
  drawRoundedRectPath(ctx, x + 40, y, 88, 5, 3);
  ctx.fill();

  const colW = w / 2 - 64;
  ctx.fillStyle = p.primary;
  ctx.font = `700 16px ${bodyFont}`;
  drawTrackedText(ctx, "KONTAKTDATEN", x + 42, y + 48, 3.2, "left");

  drawContactList(ctx, contactItems.slice(0, 4), x + 42, y + 96, colW, {
    textColor: p.text,
    iconColor: p.primary,
    badgeBg: p.accentSoft,
    bodyFont,
    rowStep: 48,
    fontSize: 20,
  });

  // Vertical divider
  ctx.fillStyle = p.border;
  ctx.fillRect(x + w / 2, y + 34, 1.5, h - 68);

  const col2X = x + w / 2 + 38;
  ctx.fillStyle = p.primary;
  ctx.font = `700 16px ${bodyFont}`;
  drawTrackedText(ctx, "ANLAGEN", col2X, y + 48, 3.2, "left");

  drawNumberedAnlagen(ctx, anlagen, col2X, y + 96, colW, {
    indexColor: p.accent,
    textColor: p.text,
    dividerColor: p.border,
    bodyFont,
    rowStep: 48,
    fontSize: 20,
  });
}

/**
 * Render any of the 20 sector-paired Deckblatt designs to a crisp DIN A4 PNG
 * data URL (1240 × 1754 px).
 */
export async function renderDeckblattStudioPng(
  payload: DeckblattStudioPayload,
): Promise<string> {
  const canvas = document.createElement("canvas");
  canvas.width = DECKBLATT_A4_WIDTH;
  canvas.height = DECKBLATT_A4_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  const { template } = payload;
  const p = template.palette;
  const W = DECKBLATT_A4_WIDTH;
  const H = DECKBLATT_A4_HEIGHT;
  const displayFont = template.serifTitle
    ? 'Georgia, "Times New Roman", serif'
    : '"Rubik", "Helvetica Neue", Arial, sans-serif';
  const bodyFont = '"Rubik", "Helvetica Neue", Arial, sans-serif';

  const [photoImg, backdropImg] = await Promise.all([
    payload.photoDataUrl
      ? loadImageElement(payload.photoDataUrl)
      : Promise.resolve(null),
    payload.backdropDataUrl
      ? loadImageElement(payload.backdropDataUrl)
      : Promise.resolve(null),
  ]);

  // Base A4 sheet
  ctx.fillStyle = p.pageBg;
  ctx.fillRect(0, 0, W, H);

  const safeName = payload.fullName.trim() || "Vorname Nachname";
  const initials = initialsOf(safeName);

  const contactItems: ContactRow[] = [
    payload.email
      ? { kind: "email", label: "E-Mail", value: payload.email.trim() }
      : null,
    payload.phone
      ? { kind: "phone", label: "Telefon", value: payload.phone.trim() }
      : null,
    payload.location
      ? { kind: "location", label: "Wohnort", value: payload.location.trim() }
      : null,
    payload.dateOfBirth
      ? { kind: "dob", label: "Geburtsdatum", value: payload.dateOfBirth.trim() }
      : null,
    payload.nationality
      ? {
          kind: "nationality",
          label: "Staatsangehörigkeit",
          value: payload.nationality.trim(),
        }
      : null,
  ].filter((x): x is ContactRow => x !== null);

  const fillRichPanel = (
    rx: number,
    ry: number,
    rw: number,
    rh: number,
    backdropStrength = 0.34,
  ) => {
    const grad = ctx.createLinearGradient(rx, ry, rx + rw, ry + rh);
    grad.addColorStop(0, p.primary);
    grad.addColorStop(1, p.primaryDeep);
    ctx.fillStyle = grad;
    ctx.fillRect(rx, ry, rw, rh);

    if (backdropImg) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(rx, ry, rw, rh);
      ctx.clip();
      ctx.globalAlpha = backdropStrength;
      drawCoverImage(ctx, backdropImg, rx, ry, rw, rh, 0.5);
      ctx.restore();
    }

    drawSectorMotif(
      ctx,
      template.motif,
      rx,
      ry,
      rw,
      rh,
      p.onPrimary,
      p.accent,
      initials,
    );
  };

  // =========================================================================
  // 8 DISTINCT AGENCY-GRADE A4 ARCHITECTURES
  // =========================================================================

  if (template.layout === "curved-canopy") {
    // Sweeping organic curved hero canopy (Health / Education / Beauty)
    const canopyH = 480;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(W, 0);
    ctx.lineTo(W, canopyH - 70);
    ctx.quadraticCurveTo(W * 0.5, canopyH + 78, 0, canopyH - 70);
    ctx.closePath();
    ctx.clip();
    fillRichPanel(0, 0, W, canopyH + 84, 0.35);
    ctx.restore();

    // Fine accent curve underneath canopy
    ctx.save();
    ctx.strokeStyle = p.accent;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(0, canopyH - 64);
    ctx.quadraticCurveTo(W * 0.5, canopyH + 84, W, canopyH - 64);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = p.accentSoft;
    ctx.font = `700 18px ${bodyFont}`;
    drawTrackedText(ctx, "BEWERBUNGSUNTERLAGEN", W / 2, 86, 5.5, "center");

    const nameSize = fitFontSize(
      ctx,
      safeName,
      W - 180,
      68,
      44,
      "700",
      displayFont,
    );
    ctx.fillStyle = p.onPrimary;
    ctx.font = `700 ${nameSize}px ${displayFont}`;
    ctx.textAlign = "center";
    ctx.fillText(safeName, W / 2, 166);

    // Large centered studio portrait overlapping curve apex
    const pW = template.photoShape === "circle" ? 450 : 420;
    const pH = template.photoShape === "circle" ? 450 : 520;
    const photoTopY = 210;
    drawStudioPortrait(
      ctx,
      photoImg,
      (W - pW) / 2,
      photoTopY,
      pW,
      pH,
      template.photoShape,
      "#FFFFFF",
      p.accent,
      p.cardBg,
      initials,
      p.primary,
    );

    let y = photoTopY + pH + 62;
    ctx.textAlign = "center";
    ctx.fillStyle = p.primary;
    ctx.font = `700 35px ${displayFont}`;
    for (const line of wrapLines(ctx, payload.headline, W - 180, 2)) {
      ctx.fillText(line, W / 2, y);
      y += 46;
    }

    if (payload.targetCompany.trim()) {
      y += 6;
      ctx.fillStyle = p.accent;
      ctx.font = `700 23px ${bodyFont}`;
      ctx.fillText(`bei ${payload.targetCompany.trim()}`, W / 2, y);
      y += 34;
    }

    // Subtle divider diamond ornament
    ctx.fillStyle = p.border;
    ctx.fillRect(W / 2 - 110, y + 6, 92, 2);
    ctx.fillRect(W / 2 + 18, y + 6, 92, 2);
    ctx.fillStyle = p.accent;
    ctx.save();
    ctx.translate(W / 2, y + 7);
    ctx.rotate(Math.PI / 4);
    ctx.fillRect(-5, -5, 10, 10);
    ctx.restore();
    y += 42;

    ctx.fillStyle = p.muted;
    ctx.font = `400 23px ${bodyFont}`;
    for (const line of wrapLines(ctx, payload.tagline, W - 220, 2)) {
      ctx.fillText(line, W / 2, y);
      y += 34;
    }

    drawCenteredHighlightPills(
      ctx,
      payload.highlights,
      W / 2,
      y + 12,
      W - 160,
      {
        pillBg: p.cardBg,
        pillBorder: p.border,
        dotColor: p.accent,
        textColor: p.text,
        bodyFont,
      },
    );

    drawBottomExecutiveCard(
      ctx,
      90,
      H - 368,
      W - 180,
      292,
      contactItems,
      payload.anlagen,
      template,
      bodyFont,
    );
  } else if (template.layout === "executive-sidebar") {
    // Full-height structured left architectural rail (widened for commanding portrait)
    const railW = 476;
    fillRichPanel(0, 0, railW, H, 0.3);

    // Metallic accent edge
    ctx.fillStyle = p.accent;
    ctx.fillRect(railW, 0, 8, H);

    const pW = template.photoShape === "circle" ? 386 : 380;
    const pH = template.photoShape === "circle" ? 386 : 482;
    const photoTopY = 92;
    drawStudioPortrait(
      ctx,
      photoImg,
      (railW - pW) / 2,
      photoTopY,
      pW,
      pH,
      template.photoShape,
      "#FFFFFF",
      p.accent,
      p.cardBg,
      initials,
      p.primary,
    );

    // Contact section inside left rail with crisp translucent badges
    const cyStart = photoTopY + pH + 74;
    ctx.fillStyle = p.accent;
    ctx.font = `700 16px ${bodyFont}`;
    drawTrackedText(ctx, "KONTAKT", 48, cyStart, 4, "left");
    ctx.fillStyle = "rgba(255,255,255,0.18)";
    ctx.fillRect(48, cyStart + 18, railW - 96, 1.5);

    drawContactList(
      ctx,
      contactItems.slice(0, 5),
      48,
      cyStart + 66,
      railW - 96,
      {
        textColor: p.onPrimary,
        iconColor: p.accent,
        badgeBg: "rgba(255,255,255,0.12)",
        bodyFont,
        rowStep: 56,
        fontSize: 19,
      },
    );

    // Subtle bottom monogram stamp in left rail
    ctx.fillStyle = "rgba(255,255,255,0.14)";
    ctx.fillRect(48, H - 130, railW - 96, 1.5);
    ctx.fillStyle = "rgba(255,255,255,0.6)";
    ctx.font = `600 15px ${bodyFont}`;
    drawTrackedText(ctx, "BEWERBUNGSMAPPE", 48, H - 84, 3.8, "left");

    // Right clean editorial workspace
    const rx = railW + 68;
    const rw = W - rx - 68;

    ctx.fillStyle = p.accent;
    ctx.font = `700 17px ${bodyFont}`;
    drawTrackedText(ctx, "BEWERBUNG", rx, 168, 5, "left");

    const nameSize = fitFontSize(ctx, safeName, rw, 64, 42, "700", displayFont);
    ctx.fillStyle = p.text;
    ctx.font = `700 ${nameSize}px ${displayFont}`;
    let ry = 252;
    for (const line of wrapLines(ctx, safeName, rw, 2)) {
      ctx.fillText(line, rx, ry);
      ry += nameSize + 12;
    }

    ctx.fillStyle = p.accent;
    drawRoundedRectPath(ctx, rx, ry - 4, 108, 6, 3);
    ctx.fill();
    ry += 54;

    ctx.fillStyle = p.primary;
    ctx.font = `700 31px ${bodyFont}`;
    for (const line of wrapLines(ctx, payload.headline, rw, 3)) {
      ctx.fillText(line, rx, ry);
      ry += 43;
    }

    if (payload.targetCompany.trim()) {
      ry += 12;
      drawRoundedRectPath(ctx, rx, ry - 30, Math.min(rw, 480), 44, 12);
      ctx.fillStyle = p.accentSoft;
      ctx.fill();
      ctx.fillStyle = p.primary;
      ctx.font = `700 20px ${bodyFont}`;
      ctx.fillText(`Zielunternehmen: ${payload.targetCompany.trim()}`, rx + 18, ry);
      ry += 40;
    }

    ry += 16;
    ctx.fillStyle = p.muted;
    ctx.font = `400 23px ${bodyFont}`;
    for (const line of wrapLines(ctx, payload.tagline, rw, 3)) {
      ctx.fillText(line, rx, ry);
      ry += 35;
    }

    // Structured Kernkompetenzen card
    const hlY = Math.max(ry + 44, 860);
    drawRoundedRectPath(ctx, rx, hlY, rw, 294, 24);
    ctx.fillStyle = p.cardBg;
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = p.border;
    ctx.stroke();

    ctx.fillStyle = p.primary;
    ctx.font = `700 16px ${bodyFont}`;
    drawTrackedText(ctx, "KERNKOMPETENZEN", rx + 36, hlY + 50, 3.5, "left");

    let hy = hlY + 104;
    for (const hl of payload.highlights.slice(0, 3)) {
      ctx.fillStyle = p.accentSoft;
      ctx.beginPath();
      ctx.arc(rx + 48, hy - 8, 13, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = p.primary;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(rx + 42, hy - 8);
      ctx.lineTo(rx + 46.5, hy - 3.5);
      ctx.lineTo(rx + 54.5, hy - 13);
      ctx.stroke();

      ctx.fillStyle = p.text;
      ctx.font = `600 22px ${bodyFont}`;
      ctx.fillText(hl, rx + 76, hy);
      hy += 58;
    }

    // Editorial numbered Anlagen
    const ay = H - 360;
    ctx.fillStyle = p.primary;
    ctx.font = `700 16px ${bodyFont}`;
    drawTrackedText(ctx, "ANLAGEN", rx, ay, 3.5, "left");
    ctx.fillStyle = p.border;
    ctx.fillRect(rx, ay + 18, rw, 1.5);
    drawNumberedAnlagen(ctx, payload.anlagen, rx, ay + 66, rw, {
      indexColor: p.accent,
      textColor: p.text,
      dividerColor: p.border,
      bodyFont,
      rowStep: 52,
      fontSize: 21,
    });
  } else if (template.layout === "luxury-frame") {
    // Double metallic hairline frame + prestigious header crest (Hospitality / Business / Education)
    const pad = 48;
    const headerH = 232;
    fillRichPanel(pad, pad, W - pad * 2, headerH, 0.34);

    // Outer double luxury border
    ctx.strokeStyle = p.border;
    ctx.lineWidth = 2.5;
    ctx.strokeRect(pad, pad, W - pad * 2, H - pad * 2);
    ctx.strokeStyle = p.accent;
    ctx.lineWidth = 1.6;
    ctx.strokeRect(pad + 12, pad + 12, W - (pad + 12) * 2, H - (pad + 12) * 2);

    ctx.fillStyle = p.accentSoft;
    ctx.font = `700 17px ${bodyFont}`;
    drawTrackedText(ctx, "BEWERBUNGSMAPPE", W / 2, 114, 6, "center");

    const nameSize = fitFontSize(
      ctx,
      safeName,
      W - 220,
      62,
      40,
      "700",
      displayFont,
    );
    ctx.fillStyle = p.onPrimary;
    ctx.font = `700 ${nameSize}px ${displayFont}`;
    ctx.textAlign = "center";
    ctx.fillText(safeName, W / 2, 198);

    // Fine accent bar under top header
    ctx.fillStyle = p.accent;
    ctx.fillRect(pad, pad + headerH, W - pad * 2, 6);

    // Large centered prestige portrait
    const pW = template.photoShape === "circle" ? 444 : 418;
    const pH = template.photoShape === "circle" ? 444 : 516;
    const photoTopY = 320;
    drawStudioPortrait(
      ctx,
      photoImg,
      (W - pW) / 2,
      photoTopY,
      pW,
      pH,
      template.photoShape,
      "#FFFFFF",
      p.accent,
      p.cardBg,
      initials,
      p.primary,
    );

    let y = photoTopY + pH + 62;
    ctx.textAlign = "center";
    ctx.fillStyle = p.primary;
    ctx.font = `700 34px ${displayFont}`;
    for (const line of wrapLines(ctx, payload.headline, W - 220, 2)) {
      ctx.fillText(line, W / 2, y);
      y += 44;
    }

    if (payload.targetCompany.trim()) {
      y += 6;
      ctx.fillStyle = p.accent;
      ctx.font = `700 22px ${bodyFont}`;
      ctx.fillText(payload.targetCompany.trim(), W / 2, y);
      y += 32;
    }

    ctx.fillStyle = p.accent;
    ctx.fillRect(W / 2 - 54, y + 4, 108, 3);
    y += 38;

    ctx.fillStyle = p.muted;
    ctx.font = `400 22px ${bodyFont}`;
    for (const line of wrapLines(ctx, payload.tagline, W - 240, 2)) {
      ctx.fillText(line, W / 2, y);
      y += 33;
    }

    drawCenteredHighlightPills(
      ctx,
      payload.highlights,
      W / 2,
      y + 10,
      W - 200,
      {
        pillBg: p.cardBg,
        pillBorder: p.border,
        dotColor: p.accent,
        textColor: p.text,
        bodyFont,
      },
    );

    drawBottomExecutiveCard(
      ctx,
      104,
      H - 384,
      W - 208,
      290,
      contactItems,
      payload.anlagen,
      template,
      bodyFont,
    );
  } else if (template.layout === "diagonal-sweep") {
    // Dynamic angled sweep hero (Logistics / Hospitality Warm)
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(W, 0);
    ctx.lineTo(W, 535);
    ctx.lineTo(0, 710);
    ctx.closePath();
    ctx.clip();
    fillRichPanel(0, 0, W, 720, 0.34);
    ctx.restore();

    // Dual angled accent ribbon
    ctx.strokeStyle = p.accent;
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(0, 710);
    ctx.lineTo(W, 535);
    ctx.stroke();

    ctx.strokeStyle = p.accentSoft;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, 728);
    ctx.lineTo(W, 553);
    ctx.stroke();

    // Left hero title block
    ctx.fillStyle = p.accentSoft;
    ctx.font = `700 17px ${bodyFont}`;
    drawTrackedText(ctx, "BEWERBUNG", 82, 124, 5, "left");

    const nameSize = fitFontSize(ctx, safeName, 580, 64, 42, "700", displayFont);
    ctx.fillStyle = p.onPrimary;
    ctx.font = `700 ${nameSize}px ${displayFont}`;
    let ty = 212;
    for (const line of wrapLines(ctx, safeName, 580, 2)) {
      ctx.fillText(line, 82, ty);
      ty += nameSize + 10;
    }

    ctx.fillStyle = "rgba(255,255,255,0.92)";
    ctx.font = `500 28px ${bodyFont}`;
    ty += 12;
    for (const line of wrapLines(ctx, payload.headline, 570, 3)) {
      ctx.fillText(line, 82, ty);
      ty += 40;
    }

    // Large commanding offset studio portrait right
    const pW = template.photoShape === "circle" ? 444 : 426;
    const pH = template.photoShape === "circle" ? 444 : 532;
    drawStudioPortrait(
      ctx,
      photoImg,
      W - pW - 76,
      146,
      pW,
      pH,
      template.photoShape,
      "#FFFFFF",
      p.accent,
      p.cardBg,
      initials,
      p.primary,
      p.accent,
    );

    let by = 786;
    if (payload.targetCompany.trim()) {
      ctx.fillStyle = p.accent;
      ctx.font = `700 22px ${bodyFont}`;
      drawTrackedText(
        ctx,
        `ZIELUNTERNEHMEN · ${payload.targetCompany.trim().toUpperCase()}`,
        86,
        by,
        2.5,
        "left",
      );
      by += 46;
    }

    ctx.textAlign = "left";
    ctx.fillStyle = p.muted;
    ctx.font = `400 25px ${bodyFont}`;
    for (const line of wrapLines(ctx, payload.tagline, W - 172, 2)) {
      ctx.fillText(line, 86, by);
      by += 37;
    }

    // 3 structured highlight mini-cards side by side
    by += 28;
    const gap = 22;
    const tileW = (W - 172 - gap * 2) / 3;
    payload.highlights.slice(0, 3).forEach((hl, idx) => {
      const tx = 86 + idx * (tileW + gap);
      drawRoundedRectPath(ctx, tx, by, tileW, 136, 20);
      ctx.fillStyle = p.cardBg;
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = p.border;
      ctx.stroke();

      ctx.fillStyle = p.accent;
      drawRoundedRectPath(ctx, tx + 24, by, 54, 5, 3);
      ctx.fill();

      ctx.fillStyle = p.accent;
      ctx.font = `700 15px ${bodyFont}`;
      ctx.fillText(`0${idx + 1}`, tx + 24, by + 40);

      ctx.fillStyle = p.text;
      ctx.font = `600 20px ${bodyFont}`;
      let ly = by + 76;
      for (const l of wrapLines(ctx, hl, tileW - 44, 2)) {
        ctx.fillText(l, tx + 24, ly);
        ly += 28;
      }
    });

    drawBottomExecutiveCard(
      ctx,
      86,
      H - 376,
      W - 172,
      296,
      contactItems,
      payload.anlagen,
      template,
      bodyFont,
    );
  } else if (template.layout === "midnight-glass") {
    // Dramatic executive dark upper half + luminous hairline + crisp lower studio
    const heroH = 668;
    fillRichPanel(0, 0, W, heroH, 0.36);

    // Luminous gradient accent bar
    const barGrad = ctx.createLinearGradient(0, heroH, W, heroH);
    barGrad.addColorStop(0, p.primaryDeep);
    barGrad.addColorStop(0.5, p.accent);
    barGrad.addColorStop(1, p.primaryDeep);
    ctx.fillStyle = barGrad;
    ctx.fillRect(0, heroH, W, 8);

    ctx.fillStyle = p.accent;
    ctx.font = `700 18px ${bodyFont}`;
    drawTrackedText(ctx, "BEWERBUNG", W / 2, 88, 6.5, "center");

    const nameSize = fitFontSize(
      ctx,
      safeName,
      W - 180,
      70,
      44,
      "700",
      displayFont,
    );
    ctx.fillStyle = p.onPrimary;
    ctx.font = `700 ${nameSize}px ${displayFont}`;
    ctx.textAlign = "center";
    ctx.fillText(safeName, W / 2, 168);

    ctx.fillStyle = "rgba(255,255,255,0.88)";
    ctx.font = `500 29px ${bodyFont}`;
    let ty = 224;
    for (const line of wrapLines(ctx, payload.headline, W - 180, 2)) {
      ctx.fillText(line, W / 2, ty);
      ty += 40;
    }

    if (payload.targetCompany.trim()) {
      ty += 6;
      ctx.fillStyle = p.accent;
      ctx.font = `700 22px ${bodyFont}`;
      ctx.fillText(payload.targetCompany.trim(), W / 2, ty);
    }

    // Large floating overlapping portrait
    const pW = template.photoShape === "circle" ? 452 : 424;
    const pH = template.photoShape === "circle" ? 452 : 526;
    const photoTopY = Math.max(ty + 28, heroH - pH * 0.56);
    drawStudioPortrait(
      ctx,
      photoImg,
      (W - pW) / 2,
      photoTopY,
      pW,
      pH,
      template.photoShape,
      "#FFFFFF",
      p.accent,
      p.cardBg,
      initials,
      p.primary,
    );

    let y = photoTopY + pH + 68;
    ctx.textAlign = "center";
    ctx.fillStyle = p.muted;
    ctx.font = `400 24px ${bodyFont}`;
    for (const line of wrapLines(ctx, payload.tagline, W - 220, 2)) {
      ctx.fillText(line, W / 2, y);
      y += 35;
    }

    drawCenteredHighlightPills(
      ctx,
      payload.highlights,
      W / 2,
      y + 14,
      W - 160,
      {
        pillBg: p.cardBg,
        pillBorder: p.border,
        dotColor: p.accent,
        textColor: p.text,
        bodyFont,
      },
    );

    drawBottomExecutiveCard(
      ctx,
      90,
      H - 376,
      W - 180,
      296,
      contactItems,
      payload.anlagen,
      template,
      bodyFont,
    );
  } else if (template.layout === "blueprint-split") {
    // Technical CAD / IT architectural upper banner + large split portrait & structured strengths
    const topH = 384;
    fillRichPanel(0, 0, W, topH, 0.32);
    ctx.fillStyle = p.accent;
    ctx.fillRect(0, topH, W, 8);

    // Subtle technical corner coordinates
    ctx.fillStyle = "rgba(255,255,255,0.55)";
    ctx.font = `600 14px ${bodyFont}`;
    drawTrackedText(ctx, "DIN A4 · BEWERBUNG", 82, 78, 4, "left");

    const nameSize = fitFontSize(
      ctx,
      safeName,
      W - 164,
      68,
      44,
      "700",
      displayFont,
    );
    ctx.fillStyle = p.onPrimary;
    ctx.font = `700 ${nameSize}px ${displayFont}`;
    ctx.textAlign = "left";
    ctx.fillText(safeName, 82, 168);

    ctx.fillStyle = p.accentSoft;
    ctx.font = `600 30px ${bodyFont}`;
    let hy = 228;
    for (const line of wrapLines(ctx, payload.headline, W - 164, 2)) {
      ctx.fillText(line, 82, hy);
      hy += 42;
    }

    if (payload.targetCompany.trim()) {
      ctx.fillStyle = "rgba(255,255,255,0.85)";
      ctx.font = `600 22px ${bodyFont}`;
      ctx.fillText(`→  ${payload.targetCompany.trim()}`, 82, hy + 8);
    }

    // Middle split: large studio portrait left + tagline & 3 technical cards right
    const midY = topH + 74;
    const pW = 456;
    const pH = template.photoShape === "circle" ? 456 : 576;
    drawStudioPortrait(
      ctx,
      photoImg,
      82,
      midY,
      pW,
      pH,
      template.photoShape,
      "#FFFFFF",
      p.accent,
      p.cardBg,
      initials,
      p.primary,
      p.accent,
    );

    const rx = 82 + pW + 58;
    const rw = W - rx - 82;
    ctx.textAlign = "left";
    ctx.fillStyle = p.accent;
    ctx.font = `700 16px ${bodyFont}`;
    drawTrackedText(ctx, "PROFIL", rx, midY + 34, 4, "left");

    ctx.fillStyle = p.muted;
    ctx.font = `400 23px ${bodyFont}`;
    let iy = midY + 78;
    for (const line of wrapLines(ctx, payload.tagline, rw, 4)) {
      ctx.fillText(line, rx, iy);
      iy += 35;
    }

    iy += 34;
    ctx.fillStyle = p.primary;
    ctx.font = `700 16px ${bodyFont}`;
    drawTrackedText(ctx, "KERNKOMPETENZEN", rx, iy, 3.5, "left");
    iy += 28;

    for (const hl of payload.highlights.slice(0, 3)) {
      drawRoundedRectPath(ctx, rx, iy, rw, 60, 14);
      ctx.fillStyle = p.cardBg;
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = p.border;
      ctx.stroke();

      ctx.fillStyle = p.accent;
      ctx.fillRect(rx, iy + 15, 5, 30);

      ctx.fillStyle = p.text;
      ctx.font = `600 21px ${bodyFont}`;
      ctx.fillText(hl, rx + 24, iy + 38);
      iy += 74;
    }

    drawBottomExecutiveCard(
      ctx,
      82,
      H - 376,
      W - 164,
      296,
      contactItems,
      payload.anlagen,
      template,
      bodyFont,
    );
  } else if (template.layout === "editorial-magazine") {
    // High-fashion Vogue / Swiss Editorial Cover (Beauty Noir / Zürich Timeless)
    if (backdropImg) {
      ctx.save();
      ctx.globalAlpha = 0.08;
      drawCoverImage(ctx, backdropImg, 0, 0, W, 620, 0.5);
      ctx.restore();
    }
    drawSectorMotif(
      ctx,
      template.motif,
      0,
      0,
      W,
      620,
      p.primary,
      p.accent,
      initials,
    );

    // Top gallery editorial rule
    ctx.fillStyle = p.primary;
    ctx.fillRect(82, 72, W - 164, 4);
    ctx.fillStyle = p.accent;
    ctx.fillRect(82, 82, 120, 3);

    ctx.fillStyle = p.muted;
    ctx.font = `700 16px ${bodyFont}`;
    drawTrackedText(ctx, "BEWERBUNG", 82, 130, 6, "left");
    if (payload.targetCompany.trim()) {
      ctx.fillStyle = p.accent;
      drawTrackedText(
        ctx,
        payload.targetCompany.trim().toUpperCase(),
        W - 82,
        130,
        3,
        "right",
      );
    }

    // Monumental typographic name
    const nameSize = fitFontSize(
      ctx,
      safeName,
      W - 164,
      76,
      46,
      "700",
      displayFont,
    );
    ctx.fillStyle = p.text;
    ctx.font = `700 ${nameSize}px ${displayFont}`;
    ctx.textAlign = "left";
    ctx.fillText(safeName, 82, 232);

    ctx.fillStyle = p.primary;
    ctx.font = `500 31px ${bodyFont}`;
    let hy = 292;
    for (const line of wrapLines(ctx, payload.headline, W - 164, 2)) {
      ctx.fillText(line, 82, hy);
      hy += 42;
    }

    ctx.fillStyle = p.border;
    ctx.fillRect(82, hy + 14, W - 164, 1.5);

    // Editorial asymmetric spread: HUGE gallery portrait right, refined profile left
    const spreadY = hy + 68;
    const pW = 476;
    const pH = template.photoShape === "circle" ? 476 : 604;
    drawStudioPortrait(
      ctx,
      photoImg,
      W - pW - 82,
      spreadY,
      pW,
      pH,
      template.photoShape,
      "#FFFFFF",
      p.accent,
      p.cardBg,
      initials,
      p.primary,
      p.primary,
    );

    const leftW = W - pW - 220;
    ctx.fillStyle = p.accent;
    ctx.font = `700 16px ${bodyFont}`;
    drawTrackedText(ctx, "PROFIL", 82, spreadY + 34, 4.5, "left");

    ctx.fillStyle = p.text;
    ctx.font = `400 24px ${bodyFont}`;
    let ly = spreadY + 80;
    for (const line of wrapLines(ctx, payload.tagline, leftW, 4)) {
      ctx.fillText(line, 82, ly);
      ly += 38;
    }

    ly += 38;
    ctx.fillStyle = p.primary;
    ctx.font = `700 16px ${bodyFont}`;
    drawTrackedText(ctx, "STÄRKEN", 82, ly, 4.5, "left");
    ly += 46;

    for (const hl of payload.highlights.slice(0, 3)) {
      ctx.fillStyle = p.accent;
      ctx.fillRect(82, ly - 15, 22, 3);
      ctx.fillStyle = p.text;
      ctx.font = `600 22px ${bodyFont}`;
      for (const l of wrapLines(ctx, hl, leftW - 36, 2)) {
        ctx.fillText(l, 116, ly);
        ly += 34;
      }
      ly += 22;
    }

    drawBottomExecutiveCard(
      ctx,
      82,
      H - 376,
      W - 164,
      296,
      contactItems,
      payload.anlagen,
      template,
      bodyFont,
    );
  } else {
    // "swiss-corridor": Bauhaus / Industrial Precision with bold left corridor
    fillRichPanel(0, 0, 74, H, 0.35);
    ctx.fillStyle = p.accent;
    ctx.fillRect(74, 0, 12, H);

    // Subtle right corner motif watermark
    drawSectorMotif(
      ctx,
      template.motif,
      W - 420,
      0,
      420,
      420,
      p.primary,
      p.accent,
      initials,
    );

    const lx = 136;
    const lw = W - lx - 82;

    ctx.fillStyle = p.accent;
    ctx.font = `700 17px ${bodyFont}`;
    drawTrackedText(ctx, "BEWERBUNGSUNTERLAGEN", lx, 118, 5, "left");

    const nameSize = fitFontSize(ctx, safeName, lw, 68, 44, "700", displayFont);
    ctx.fillStyle = p.text;
    ctx.font = `700 ${nameSize}px ${displayFont}`;
    ctx.textAlign = "left";
    ctx.fillText(safeName, lx, 206);

    ctx.fillStyle = p.primary;
    ctx.font = `700 32px ${bodyFont}`;
    let y = 266;
    for (const line of wrapLines(ctx, payload.headline, lw, 2)) {
      ctx.fillText(line, lx, y);
      y += 44;
    }

    if (payload.targetCompany.trim()) {
      y += 6;
      ctx.fillStyle = p.muted;
      ctx.font = `600 23px ${bodyFont}`;
      ctx.fillText(`Unternehmen: ${payload.targetCompany.trim()}`, lx, y);
      y += 32;
    }

    ctx.fillStyle = p.accent;
    ctx.fillRect(lx, y + 8, 128, 6);
    ctx.fillStyle = p.border;
    ctx.fillRect(lx + 138, y + 10, lw - 138, 2);

    // Middle split: large studio portrait left + structured profile right
    const midY = Math.max(y + 62, 444);
    const pW = 446;
    const pH = template.photoShape === "circle" ? 446 : 562;
    drawStudioPortrait(
      ctx,
      photoImg,
      lx,
      midY,
      pW,
      pH,
      template.photoShape,
      "#FFFFFF",
      p.accent,
      p.cardBg,
      initials,
      p.primary,
      p.primary,
    );

    const infoX = lx + pW + 56;
    const infoW = W - infoX - 82;
    ctx.fillStyle = p.muted;
    ctx.font = `400 23px ${bodyFont}`;
    let iy = midY + 38;
    for (const line of wrapLines(ctx, payload.tagline, infoW, 4)) {
      ctx.fillText(line, infoX, iy);
      iy += 35;
    }

    iy += 34;
    ctx.fillStyle = p.primary;
    ctx.font = `700 16px ${bodyFont}`;
    drawTrackedText(ctx, "KERNKOMPETENZEN", infoX, iy, 3.8, "left");
    iy += 28;

    for (const hl of payload.highlights.slice(0, 3)) {
      drawRoundedRectPath(ctx, infoX, iy, infoW, 60, 14);
      ctx.fillStyle = p.cardBg;
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = p.border;
      ctx.stroke();

      ctx.fillStyle = p.accent;
      ctx.beginPath();
      ctx.arc(infoX + 24, iy + 30, 5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = p.text;
      ctx.font = `600 21px ${bodyFont}`;
      ctx.fillText(hl, infoX + 42, iy + 38);
      iy += 74;
    }

    drawBottomExecutiveCard(
      ctx,
      lx,
      H - 376,
      lw,
      296,
      contactItems,
      payload.anlagen,
      template,
      bodyFont,
    );
  }

  // Subtle bottom anchor rule grounding the A4 content area cleanly
  const ruleStartX =
    template.layout === "executive-sidebar"
      ? 512
      : template.layout === "swiss-corridor"
        ? 140
        : 86;
  const ruleWidth = W - ruleStartX - 86;
  ctx.fillStyle = p.border;
  ctx.fillRect(ruleStartX, H - 46, ruleWidth, 1.5);
  ctx.fillStyle = p.accent;
  ctx.fillRect(ruleStartX + ruleWidth / 2 - 42, H - 47.5, 84, 4);

  return canvas.toDataURL("image/png");
}

/**
 * Export the rendered A4 Deckblatt directly as a genuine single-page DIN A4
 * PDF (`595.28 × 841.89 pt`) using `pdf-lib`.
 */
export async function exportDeckblattStudioPdf(
  payload: DeckblattStudioPayload,
): Promise<Uint8Array> {
  const pngDataUrl = await renderDeckblattStudioPng(payload);
  const base64 = pngDataUrl.split(",")[1] ?? "";
  const binaryString = atob(base64);
  const pngBytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    pngBytes[i] = binaryString.charCodeAt(i);
  }

  const { PDFDocument } = await import("pdf-lib");
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(`Deckblatt — ${payload.fullName || "Bewerbung"}`);
  pdfDoc.setAuthor(payload.fullName || "AusbildungsWeg");
  pdfDoc.setCreator("AusbildungsWeg Deckblatt Studio");

  const embedded = await pdfDoc.embedPng(pngBytes);
  const page = pdfDoc.addPage([A4_PT_WIDTH, A4_PT_HEIGHT]);
  page.drawImage(embedded, {
    x: 0,
    y: 0,
    width: A4_PT_WIDTH,
    height: A4_PT_HEIGHT,
  });

  return pdfDoc.save();
}
