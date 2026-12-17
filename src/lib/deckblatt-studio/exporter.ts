/**
 * Precision DIN A4 Canvas Renderer & Direct PDF Exporter for Deckblatt Studio.
 *
 * Renders any of the 20 professional Deckblatt templates at print-grade A4
 * resolution (1240 × 1754 px, 150 DPI) locally in the browser, compositing:
 *  - the template's exact architecture (6 layout variants × 20 palettes)
 *  - optional subtle AI-generated background accent texture
 *  - the user's exact uploaded portrait photo (sharp cover-fit, never distorted)
 *  - verified personal info & German cover copy
 *
 * Exports BOTH:
 *  - PNG data URL (`renderDeckblattStudioPng`)
 *  - Genuine single-page DIN A4 PDF via `pdf-lib` (`exportDeckblattStudioPdf`)
 */
import { PDFDocument } from "pdf-lib";
import {
  DECKBLATT_A4_HEIGHT,
  DECKBLATT_A4_WIDTH,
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
    drawRoundedRectPath(ctx, x, y, w, h, 36);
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
  alignTopBias = 0.25,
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
      if (lines.length === maxLines - 1) break;
    }
  }
  lines.push(current);
  return lines.slice(0, maxLines);
}

function drawPortrait(
  ctx: CanvasRenderingContext2D,
  photo: HTMLImageElement | null,
  x: number,
  y: number,
  w: number,
  h: number,
  shape: DeckblattPhotoShape,
  borderColor: string,
  placeholderBg: string,
  initials: string,
  initialsColor: string,
): void {
  // Subtle elevation shadow
  ctx.save();
  ctx.shadowColor = "rgba(15, 23, 42, 0.20)";
  ctx.shadowBlur = 34;
  ctx.shadowOffsetY = 14;
  drawPhotoClipPath(ctx, x, y, w, h, shape);
  ctx.fillStyle = borderColor;
  ctx.fill();
  ctx.restore();

  // Inner clipped photo
  ctx.save();
  drawPhotoClipPath(ctx, x + 7, y + 7, w - 14, h - 14, shape);
  ctx.clip();
  if (photo) {
    drawCoverImage(ctx, photo, x + 7, y + 7, w - 14, h - 14, 0.2);
  } else {
    ctx.fillStyle = placeholderBg;
    ctx.fillRect(x + 7, y + 7, w - 14, h - 14);
    ctx.fillStyle = initialsColor;
    ctx.font = '700 84px "Rubik", "Helvetica Neue", Arial, sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(initials, x + w / 2, y + h / 2);
  }
  ctx.restore();

  // Outer crisp ring
  ctx.save();
  drawPhotoClipPath(ctx, x, y, w, h, shape);
  ctx.lineWidth = 8;
  ctx.strokeStyle = borderColor;
  ctx.stroke();
  ctx.restore();
}

function initialsOf(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "BW";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

/**
 * Render the Deckblatt Studio design to a high-res DIN A4 PNG data URL
 * (1240 × 1754 px).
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
    payload.photoDataUrl ? loadImageElement(payload.photoDataUrl) : Promise.resolve(null),
    payload.backdropDataUrl ? loadImageElement(payload.backdropDataUrl) : Promise.resolve(null),
  ]);

  // 1. Page base
  ctx.fillStyle = p.pageBg;
  ctx.fillRect(0, 0, W, H);

  const drawBackdropInRect = (
    rx: number,
    ry: number,
    rw: number,
    rh: number,
    overlayAlpha = 0.62,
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
      ctx.globalAlpha = 1 - overlayAlpha;
      drawCoverImage(ctx, backdropImg, rx, ry, rw, rh, 0.5);
      ctx.restore();
    }
  };

  const contactItems = [
    payload.email ? { label: "E-Mail", value: payload.email } : null,
    payload.phone ? { label: "Telefon", value: payload.phone } : null,
    payload.location ? { label: "Wohnort", value: payload.location } : null,
    payload.dateOfBirth ? { label: "Geburtsdatum", value: payload.dateOfBirth } : null,
    payload.nationality ? { label: "Staatsangehörigkeit", value: payload.nationality } : null,
  ].filter((x): x is { label: string; value: string } => x !== null);

  const safeName = payload.fullName.trim() || "Vorname Nachname";
  const initials = initialsOf(safeName);

  // 2. Layout-specific rendering (all 6 architectures)
  if (template.layout === "left-rail") {
    const railW = 430;
    drawBackdropInRect(0, 0, railW, H, 0.58);

    // Subtle accent stripe
    ctx.fillStyle = p.accent;
    ctx.fillRect(railW, 0, 10, H);

    // Portrait inside left rail
    const pSize = 290;
    const pH = template.photoShape === "circle" ? pSize : 340;
    drawPortrait(
      ctx,
      photoImg,
      (railW - pSize) / 2,
      140,
      pSize,
      pH,
      template.photoShape,
      "#FFFFFF",
      "rgba(255,255,255,0.16)",
      initials,
      p.onPrimary,
    );

    // Contact block in left rail
    let cy = 140 + pH + 86;
    ctx.fillStyle = p.accent;
    ctx.font = `700 18px ${bodyFont}`;
    ctx.textAlign = "left";
    ctx.fillText("KONTAKT", 56, cy);
    cy += 18;
    ctx.fillStyle = "rgba(255,255,255,0.22)";
    ctx.fillRect(56, cy, railW - 112, 2);
    cy += 42;

    for (const item of contactItems.slice(0, 5)) {
      ctx.fillStyle = "rgba(255,255,255,0.68)";
      ctx.font = `600 16px ${bodyFont}`;
      ctx.fillText(item.label.toUpperCase(), 56, cy);
      cy += 28;
      ctx.fillStyle = p.onPrimary;
      ctx.font = `500 22px ${bodyFont}`;
      const lines = wrapLines(ctx, item.value, railW - 112, 2);
      for (const l of lines) {
        ctx.fillText(l, 56, cy);
        cy += 30;
      }
      cy += 22;
    }

    // Right editorial column
    const rx = railW + 78;
    const rw = W - rx - 72;

    ctx.fillStyle = p.accent;
    ctx.font = `700 20px ${bodyFont}`;
    ctx.fillText("BEWERBUNGSUNTERLAGEN", rx, 190);

    ctx.fillStyle = p.text;
    ctx.font = `700 66px ${displayFont}`;
    let ry = 278;
    for (const line of wrapLines(ctx, safeName, rw, 2)) {
      ctx.fillText(line, rx, ry);
      ry += 78;
    }

    ctx.fillStyle = p.accent;
    ctx.fillRect(rx, ry + 4, 110, 6);
    ry += 58;

    ctx.fillStyle = p.primary;
    ctx.font = `600 32px ${bodyFont}`;
    for (const line of wrapLines(ctx, payload.headline, rw, 3)) {
      ctx.fillText(line, rx, ry);
      ry += 44;
    }

    if (payload.targetCompany.trim()) {
      ry += 14;
      ctx.fillStyle = p.muted;
      ctx.font = `600 24px ${bodyFont}`;
      ctx.fillText(`Unternehmen: ${payload.targetCompany.trim()}`, rx, ry);
      ry += 38;
    }

    ry += 22;
    ctx.fillStyle = p.muted;
    ctx.font = `400 24px ${bodyFont}`;
    for (const line of wrapLines(ctx, payload.tagline, rw, 3)) {
      ctx.fillText(line, rx, ry);
      ry += 36;
    }

    // Highlights card
    ry = Math.max(ry + 54, 920);
    drawRoundedRectPath(ctx, rx, ry, rw, 290, 24);
    ctx.fillStyle = p.cardBg;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = p.border;
    ctx.stroke();

    ctx.fillStyle = p.primary;
    ctx.font = `700 20px ${bodyFont}`;
    ctx.fillText("KERNKOMPETENZEN", rx + 36, ry + 54);
    let hy = ry + 106;
    for (const hl of payload.highlights.slice(0, 3)) {
      ctx.fillStyle = p.accent;
      ctx.beginPath();
      ctx.arc(rx + 46, hy - 7, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = p.text;
      ctx.font = `500 24px ${bodyFont}`;
      ctx.fillText(hl, rx + 70, hy);
      hy += 56;
    }

    // Anlagen section at bottom
    const ay = H - 350;
    ctx.fillStyle = p.primary;
    ctx.font = `700 20px ${bodyFont}`;
    ctx.fillText("ANLAGEN", rx, ay);
    ctx.fillStyle = p.border;
    ctx.fillRect(rx, ay + 16, rw, 2);
    let aItemY = ay + 62;
    for (const a of payload.anlagen.slice(0, 4)) {
      ctx.fillStyle = p.muted;
      ctx.font = `500 23px ${bodyFont}`;
      ctx.fillText(`•  ${a}`, rx, aItemY);
      aItemY += 42;
    }
  } else if (template.layout === "dark-hero") {
    const heroH = 740;
    drawBackdropInRect(0, 0, W, heroH, 0.56);

    // Accent bar along hero bottom
    ctx.fillStyle = p.accent;
    ctx.fillRect(0, heroH, W, 10);

    ctx.textAlign = "center";
    ctx.fillStyle = p.accent;
    ctx.font = `700 20px ${bodyFont}`;
    ctx.fillText("BEWERBUNG", W / 2, 118);

    ctx.fillStyle = p.onPrimary;
    ctx.font = `700 68px ${displayFont}`;
    let ty = 204;
    for (const line of wrapLines(ctx, safeName, W - 180, 2)) {
      ctx.fillText(line, W / 2, ty);
      ty += 78;
    }

    ctx.fillStyle = "rgba(255,255,255,0.88)";
    ctx.font = `500 30px ${bodyFont}`;
    ty += 12;
    for (const line of wrapLines(ctx, payload.headline, W - 200, 2)) {
      ctx.fillText(line, W / 2, ty);
      ty += 42;
    }

    if (payload.targetCompany.trim()) {
      ty += 10;
      ctx.fillStyle = p.accent;
      ctx.font = `600 24px ${bodyFont}`;
      ctx.fillText(payload.targetCompany.trim(), W / 2, ty);
    }

    // Portrait overlapping hero boundary
    const pSize = 330;
    const pH = template.photoShape === "circle" ? pSize : 380;
    drawPortrait(
      ctx,
      photoImg,
      (W - pSize) / 2,
      heroH - pH / 2 + 20,
      pSize,
      pH,
      template.photoShape,
      "#FFFFFF",
      p.cardBg,
      initials,
      p.primary,
    );

    // Tagline below photo
    let bodyY = heroH + pH / 2 + 82;
    ctx.textAlign = "center";
    ctx.fillStyle = p.muted;
    ctx.font = `400 25px ${bodyFont}`;
    for (const line of wrapLines(ctx, payload.tagline, W - 220, 2)) {
      ctx.fillText(line, W / 2, bodyY);
      bodyY += 38;
    }

    // Highlights pills centered
    bodyY += 26;
    const hlText = payload.highlights.slice(0, 3).join("   ·   ");
    ctx.fillStyle = p.primary;
    ctx.font = `600 22px ${bodyFont}`;
    for (const line of wrapLines(ctx, hlText, W - 180, 2)) {
      ctx.fillText(line, W / 2, bodyY);
      bodyY += 34;
    }

    // Two-column bottom card (Contact + Anlagen)
    const cardY = H - 390;
    const cardX = 96;
    const cardW = W - 192;
    drawRoundedRectPath(ctx, cardX, cardY, cardW, 295, 26);
    ctx.fillStyle = p.cardBg;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = p.border;
    ctx.stroke();

    ctx.textAlign = "left";
    ctx.fillStyle = p.primary;
    ctx.font = `700 20px ${bodyFont}`;
    ctx.fillText("KONTAKTDATEN", cardX + 46, cardY + 54);
    let cy = cardY + 98;
    for (const item of contactItems.slice(0, 4)) {
      ctx.fillStyle = p.text;
      ctx.font = `500 22px ${bodyFont}`;
      ctx.fillText(`${item.label}: ${item.value}`, cardX + 46, cy);
      cy += 42;
    }

    const col2X = cardX + cardW / 2 + 30;
    ctx.fillStyle = p.border;
    ctx.fillRect(cardX + cardW / 2, cardY + 34, 2, 226);
    ctx.fillStyle = p.primary;
    ctx.font = `700 20px ${bodyFont}`;
    ctx.fillText("ANLAGEN", col2X, cardY + 54);
    let ay = cardY + 98;
    for (const a of payload.anlagen.slice(0, 4)) {
      ctx.fillStyle = p.muted;
      ctx.font = `500 22px ${bodyFont}`;
      ctx.fillText(`•  ${a}`, col2X, ay);
      ay += 42;
    }
  } else if (template.layout === "split-diagonal") {
    // Diagonal hero sweep
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(W, 0);
    ctx.lineTo(W, 560);
    ctx.lineTo(0, 720);
    ctx.closePath();
    ctx.clip();
    drawBackdropInRect(0, 0, W, 740, 0.56);
    ctx.restore();

    // Accent diagonal ribbon
    ctx.strokeStyle = p.accent;
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(0, 720);
    ctx.lineTo(W, 560);
    ctx.stroke();

    // Top-left identity text
    ctx.textAlign = "left";
    ctx.fillStyle = p.accent;
    ctx.font = `700 20px ${bodyFont}`;
    ctx.fillText("BEWERBUNG", 88, 130);

    ctx.fillStyle = p.onPrimary;
    ctx.font = `700 66px ${displayFont}`;
    let ty = 216;
    for (const line of wrapLines(ctx, safeName, 670, 2)) {
      ctx.fillText(line, 88, ty);
      ty += 76;
    }

    ctx.fillStyle = "rgba(255,255,255,0.90)";
    ctx.font = `500 30px ${bodyFont}`;
    ty += 12;
    for (const line of wrapLines(ctx, payload.headline, 650, 3)) {
      ctx.fillText(line, 88, ty);
      ty += 42;
    }

    // Right overlapping portrait
    const pSize = 330;
    const pH = template.photoShape === "circle" ? pSize : 390;
    drawPortrait(
      ctx,
      photoImg,
      W - pSize - 88,
      245,
      pSize,
      pH,
      template.photoShape,
      "#FFFFFF",
      p.cardBg,
      initials,
      p.primary,
    );

    // Lower body content
    let by = 820;
    if (payload.targetCompany.trim()) {
      ctx.fillStyle = p.primary;
      ctx.font = `700 26px ${bodyFont}`;
      ctx.fillText(`Zielunternehmen: ${payload.targetCompany.trim()}`, 88, by);
      by += 48;
    }
    ctx.fillStyle = p.muted;
    ctx.font = `400 26px ${bodyFont}`;
    for (const line of wrapLines(ctx, payload.tagline, W - 176, 2)) {
      ctx.fillText(line, 88, by);
      by += 40;
    }

    // Highlights chips block
    by += 36;
    drawRoundedRectPath(ctx, 88, by, W - 176, 250, 24);
    ctx.fillStyle = p.cardBg;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = p.border;
    ctx.stroke();

    ctx.fillStyle = p.primary;
    ctx.font = `700 20px ${bodyFont}`;
    ctx.fillText("PROFIL-HIGHLIGHTS", 126, by + 50);
    let hy = by + 100;
    for (const hl of payload.highlights.slice(0, 3)) {
      ctx.fillStyle = p.accent;
      ctx.fillRect(126, hy - 16, 10, 10);
      ctx.fillStyle = p.text;
      ctx.font = `500 24px ${bodyFont}`;
      ctx.fillText(hl, 152, hy);
      hy += 48;
    }

    // Bottom split footer
    const fy = H - 360;
    ctx.fillStyle = p.border;
    ctx.fillRect(88, fy - 24, W - 176, 2);

    ctx.fillStyle = p.primary;
    ctx.font = `700 20px ${bodyFont}`;
    ctx.fillText("KONTAKT", 88, fy + 24);
    let cy = fy + 68;
    for (const item of contactItems.slice(0, 4)) {
      ctx.fillStyle = p.text;
      ctx.font = `500 22px ${bodyFont}`;
      ctx.fillText(`${item.label}: ${item.value}`, 88, cy);
      cy += 42;
    }

    const col2 = W / 2 + 40;
    ctx.fillStyle = p.primary;
    ctx.font = `700 20px ${bodyFont}`;
    ctx.fillText("ANLAGEN", col2, fy + 24);
    let ay = fy + 68;
    for (const a of payload.anlagen.slice(0, 4)) {
      ctx.fillStyle = p.muted;
      ctx.font = `500 22px ${bodyFont}`;
      ctx.fillText(`•  ${a}`, col2, ay);
      ay += 42;
    }
  } else if (template.layout === "framed-editorial") {
    // Elegant full-page editorial border + soft header tint
    drawBackdropInRect(54, 54, W - 108, 250, 0.72);
    ctx.strokeStyle = p.border;
    ctx.lineWidth = 3;
    ctx.strokeRect(54, 54, W - 108, H - 108);
    ctx.strokeStyle = p.accent;
    ctx.lineWidth = 2;
    ctx.strokeRect(66, 66, W - 132, H - 132);

    ctx.textAlign = "center";
    ctx.fillStyle = p.onPrimary;
    ctx.font = `700 20px ${bodyFont}`;
    ctx.fillText("BEWERBUNGSMAPPE", W / 2, 134);

    ctx.fillStyle = p.onPrimary;
    ctx.font = `700 58px ${displayFont}`;
    ctx.fillText(safeName, W / 2, 224);

    const pSize = 330;
    const pH = template.photoShape === "circle" ? pSize : 390;
    drawPortrait(
      ctx,
      photoImg,
      (W - pSize) / 2,
      366,
      pSize,
      pH,
      template.photoShape,
      p.accent,
      p.cardBg,
      initials,
      p.primary,
    );

    let y = 366 + pH + 86;
    ctx.textAlign = "center";
    ctx.fillStyle = p.primary;
    ctx.font = `700 34px ${displayFont}`;
    for (const line of wrapLines(ctx, payload.headline, W - 240, 2)) {
      ctx.fillText(line, W / 2, y);
      y += 48;
    }

    if (payload.targetCompany.trim()) {
      y += 8;
      ctx.fillStyle = p.accent;
      ctx.font = `600 25px ${bodyFont}`;
      ctx.fillText(payload.targetCompany.trim(), W / 2, y);
      y += 40;
    }

    ctx.fillStyle = p.accent;
    ctx.fillRect(W / 2 - 60, y + 6, 120, 4);
    y += 48;

    ctx.fillStyle = p.muted;
    ctx.font = `400 25px ${bodyFont}`;
    for (const line of wrapLines(ctx, payload.tagline, W - 260, 2)) {
      ctx.fillText(line, W / 2, y);
      y += 38;
    }

    y += 28;
    ctx.fillStyle = p.text;
    ctx.font = `600 22px ${bodyFont}`;
    for (const line of wrapLines(
      ctx,
      payload.highlights.slice(0, 3).join("  •  "),
      W - 220,
      2,
    )) {
      ctx.fillText(line, W / 2, y);
      y += 34;
    }

    // Contact + Anlagen card inside frame
    const cardY = H - 410;
    drawRoundedRectPath(ctx, 118, cardY, W - 236, 290, 20);
    ctx.fillStyle = p.cardBg;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = p.border;
    ctx.stroke();

    ctx.textAlign = "left";
    ctx.fillStyle = p.primary;
    ctx.font = `700 19px ${bodyFont}`;
    ctx.fillText("KONTAKT", 160, cardY + 52);
    let cy = cardY + 94;
    for (const item of contactItems.slice(0, 4)) {
      ctx.fillStyle = p.text;
      ctx.font = `500 21px ${bodyFont}`;
      ctx.fillText(`${item.label}: ${item.value}`, 160, cy);
      cy += 40;
    }

    const col2 = W / 2 + 28;
    ctx.fillStyle = p.border;
    ctx.fillRect(W / 2, cardY + 34, 2, 222);
    ctx.fillStyle = p.primary;
    ctx.font = `700 19px ${bodyFont}`;
    ctx.fillText("ANLAGEN", col2, cardY + 52);
    let ay = cardY + 94;
    for (const a of payload.anlagen.slice(0, 4)) {
      ctx.fillStyle = p.muted;
      ctx.font = `500 21px ${bodyFont}`;
      ctx.fillText(`•  ${a}`, col2, ay);
      ay += 40;
    }
  } else if (template.layout === "side-stripe") {
    // Bold vertical Swiss dual stripe on left + soft accent strip at top
    drawBackdropInRect(0, 0, 56, H, 0.45);
    ctx.fillStyle = p.accent;
    ctx.fillRect(56, 0, 14, H);

    // Subtle header card top right
    drawBackdropInRect(110, 86, W - 180, 16, 0.35);

    const lx = 128;
    const lw = W - lx - 84;
    ctx.textAlign = "left";

    ctx.fillStyle = p.accent;
    ctx.font = `700 20px ${bodyFont}`;
    ctx.fillText("BEWERBUNG", lx, 166);

    ctx.fillStyle = p.text;
    ctx.font = `700 68px ${displayFont}`;
    let y = 256;
    for (const line of wrapLines(ctx, safeName, lw, 2)) {
      ctx.fillText(line, lx, y);
      y += 78;
    }

    ctx.fillStyle = p.primary;
    ctx.font = `600 33px ${bodyFont}`;
    y += 10;
    for (const line of wrapLines(ctx, payload.headline, lw, 2)) {
      ctx.fillText(line, lx, y);
      y += 46;
    }

    if (payload.targetCompany.trim()) {
      y += 8;
      ctx.fillStyle = p.muted;
      ctx.font = `600 24px ${bodyFont}`;
      ctx.fillText(payload.targetCompany.trim(), lx, y);
      y += 36;
    }

    // Middle split: photo on left, tagline + highlights on right
    const midY = Math.max(y + 44, 520);
    const pSize = 330;
    const pH = template.photoShape === "circle" ? pSize : 400;
    drawPortrait(
      ctx,
      photoImg,
      lx,
      midY,
      pSize,
      pH,
      template.photoShape,
      p.border,
      p.cardBg,
      initials,
      p.primary,
    );

    const infoX = lx + pSize + 64;
    const infoW = W - infoX - 84;
    ctx.fillStyle = p.muted;
    ctx.font = `400 25px ${bodyFont}`;
    let iy = midY + 46;
    for (const line of wrapLines(ctx, payload.tagline, infoW, 4)) {
      ctx.fillText(line, infoX, iy);
      iy += 38;
    }

    iy += 34;
    ctx.fillStyle = p.primary;
    ctx.font = `700 19px ${bodyFont}`;
    ctx.fillText("STÄRKEN", infoX, iy);
    iy += 42;
    for (const hl of payload.highlights.slice(0, 3)) {
      ctx.fillStyle = p.accent;
      ctx.fillRect(infoX, iy - 16, 8, 16);
      ctx.fillStyle = p.text;
      ctx.font = `600 23px ${bodyFont}`;
      for (const line of wrapLines(ctx, hl, infoW - 24, 2)) {
        ctx.fillText(line, infoX + 22, iy);
        iy += 34;
      }
      iy += 16;
    }

    // Bottom contact & Anlagen card
    const cardY = H - 410;
    drawRoundedRectPath(ctx, lx, cardY, lw, 305, 22);
    ctx.fillStyle = p.cardBg;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = p.border;
    ctx.stroke();

    ctx.fillStyle = p.primary;
    ctx.font = `700 20px ${bodyFont}`;
    ctx.fillText("KONTAKTDATEN", lx + 42, cardY + 54);
    let cy = cardY + 98;
    for (const item of contactItems.slice(0, 4)) {
      ctx.fillStyle = p.text;
      ctx.font = `500 22px ${bodyFont}`;
      ctx.fillText(`${item.label}: ${item.value}`, lx + 42, cy);
      cy += 42;
    }

    const col2 = lx + lw / 2 + 28;
    ctx.fillStyle = p.border;
    ctx.fillRect(lx + lw / 2, cardY + 34, 2, 236);
    ctx.fillStyle = p.primary;
    ctx.font = `700 20px ${bodyFont}`;
    ctx.fillText("ANLAGEN", col2, cardY + 54);
    let ay = cardY + 98;
    for (const a of payload.anlagen.slice(0, 4)) {
      ctx.fillStyle = p.muted;
      ctx.font = `500 22px ${bodyFont}`;
      ctx.fillText(`•  ${a}`, col2, ay);
      ay += 42;
    }
  } else {
    // Default: "top-banner"
    const bannerH = 440;
    drawBackdropInRect(0, 0, W, bannerH, 0.56);
    ctx.fillStyle = p.accent;
    ctx.fillRect(0, bannerH, W, 10);

    ctx.textAlign = "center";
    ctx.fillStyle = p.accent;
    ctx.font = `700 21px ${bodyFont}`;
    ctx.fillText("BEWERBUNG", W / 2, 114);

    ctx.fillStyle = p.onPrimary;
    ctx.font = `700 66px ${displayFont}`;
    let ty = 198;
    for (const line of wrapLines(ctx, safeName, W - 180, 2)) {
      ctx.fillText(line, W / 2, ty);
      ty += 76;
    }

    // Centered portrait overlapping banner
    const pSize = 330;
    const pH = template.photoShape === "circle" ? pSize : 380;
    drawPortrait(
      ctx,
      photoImg,
      (W - pSize) / 2,
      bannerH - pH / 2 + 24,
      pSize,
      pH,
      template.photoShape,
      "#FFFFFF",
      p.cardBg,
      initials,
      p.primary,
    );

    let y = bannerH + pH / 2 + 94;
    ctx.textAlign = "center";
    ctx.fillStyle = p.primary;
    ctx.font = `700 35px ${displayFont}`;
    for (const line of wrapLines(ctx, payload.headline, W - 200, 2)) {
      ctx.fillText(line, W / 2, y);
      y += 48;
    }

    if (payload.targetCompany.trim()) {
      y += 10;
      ctx.fillStyle = p.accent;
      ctx.font = `600 25px ${bodyFont}`;
      ctx.fillText(payload.targetCompany.trim(), W / 2, y);
      y += 38;
    }

    ctx.fillStyle = p.accent;
    ctx.fillRect(W / 2 - 58, y + 6, 116, 5);
    y += 50;

    ctx.fillStyle = p.muted;
    ctx.font = `400 25px ${bodyFont}`;
    for (const line of wrapLines(ctx, payload.tagline, W - 220, 2)) {
      ctx.fillText(line, W / 2, y);
      y += 38;
    }

    // Highlights pills
    y += 28;
    ctx.fillStyle = p.text;
    ctx.font = `600 22px ${bodyFont}`;
    for (const line of wrapLines(
      ctx,
      payload.highlights.slice(0, 3).join("   ·   "),
      W - 180,
      2,
    )) {
      ctx.fillText(line, W / 2, y);
      y += 34;
    }

    // Bottom structured card
    const cardY = H - 410;
    drawRoundedRectPath(ctx, 96, cardY, W - 192, 305, 26);
    ctx.fillStyle = p.cardBg;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = p.border;
    ctx.stroke();

    ctx.textAlign = "left";
    ctx.fillStyle = p.primary;
    ctx.font = `700 20px ${bodyFont}`;
    ctx.fillText("KONTAKTDATEN", 142, cardY + 56);
    let cy = cardY + 100;
    for (const item of contactItems.slice(0, 4)) {
      ctx.fillStyle = p.text;
      ctx.font = `500 22px ${bodyFont}`;
      ctx.fillText(`${item.label}: ${item.value}`, 142, cy);
      cy += 42;
    }

    const col2 = W / 2 + 30;
    ctx.fillStyle = p.border;
    ctx.fillRect(W / 2, cardY + 34, 2, 236);
    ctx.fillStyle = p.primary;
    ctx.font = `700 20px ${bodyFont}`;
    ctx.fillText("ANLAGEN", col2, cardY + 56);
    let ay = cardY + 100;
    for (const a of payload.anlagen.slice(0, 4)) {
      ctx.fillStyle = p.muted;
      ctx.font = `500 22px ${bodyFont}`;
      ctx.fillText(`•  ${a}`, col2, ay);
      ay += 42;
    }
  }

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
