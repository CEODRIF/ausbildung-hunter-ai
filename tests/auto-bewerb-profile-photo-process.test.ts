/**
 * AUTO BEWERB — real raster processing tests for profile-photo-process.ts.
 *
 * Regression guard: @napi-rs/canvas takes JPEG quality on a 0–100 integer
 * scale, NOT a 0..1 float. Passing 0.85 previously collapsed every resized
 * JPEG/PNG/WebP upload to quality 1/100 (~7 KB blurry artifact mush).
 */
import { createCanvas } from "@napi-rs/canvas";
import { describe, expect, it } from "vitest";
import {
  PROFILE_PHOTO_JPEG_QUALITY,
  PROFILE_PHOTO_MAX_EDGE_PX,
  readImageDimensions,
} from "@/lib/auto-bewerb/profile-photo";
import { processProfilePhoto } from "@/lib/auto-bewerb/profile-photo-process";

/** Render a detailed non-trivial synthetic portrait-like raster so JPEG
 *  compression ratios reflect real photographic detail. */
function makeDetailedCanvas(width: number, height: number) {
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, "#1d3557");
  grad.addColorStop(0.5, "#e9c46a");
  grad.addColorStop(1, "#2a9d8f");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Add fine high-frequency detail (edges, circles, checkerboard strokes)
  // that quality=1 destroys and quality=88 preserves cleanly.
  for (let y = 0; y < height; y += 12) {
    for (let x = 0; x < width; x += 12) {
      ctx.fillStyle = `rgb(${(x * 7 + y) % 255}, ${(y * 5 + x) % 255}, ${((x ^ y) * 3) % 255})`;
      ctx.fillRect(x, y, 6, 6);
    }
  }
  return canvas;
}

describe("processProfilePhoto — 720p HD resize & true 0–100 JPEG quality", () => {
  it("uses 720px max edge and an integer 0–100 JPEG quality (never a 0..1 float)", () => {
    expect(PROFILE_PHOTO_MAX_EDGE_PX).toBe(720);
    expect(Number.isInteger(PROFILE_PHOTO_JPEG_QUALITY)).toBe(true);
    expect(PROFILE_PHOTO_JPEG_QUALITY).toBeGreaterThanOrEqual(80);
    expect(PROFILE_PHOTO_JPEG_QUALITY).toBeLessThanOrEqual(95);
  });

  it("scales a high-res portrait JPEG to max edge 720px with crisp quality (far above quality=1)", async () => {
    const srcCanvas = makeDetailedCanvas(1440, 1920);
    const input = Buffer.from(srcCanvas.toBuffer("image/jpeg", 92));

    const processed = await processProfilePhoto(input, "jpeg");
    expect(processed).not.toBeNull();
    expect(processed!.optimized).toBe(true);
    expect(processed!.ext).toBe("jpg");
    expect(processed!.mime).toBe("image/jpeg");
    expect(processed!.width).toBe(540);
    expect(processed!.height).toBe(720);
    expect(readImageDimensions(processed!.buffer, "jpeg")).toEqual({ width: 540, height: 720 });

    // Compare against the broken quality=1 (what 0.85 used to produce) at the same dimensions.
    const lowQualityRef = makeDetailedCanvas(540, 720).toBuffer("image/jpeg", 1);
    expect(processed!.buffer.length).toBeGreaterThan(lowQualityRef.length * 3);
  });

  it("re-encodes WebP to crisp JPEG capped at 720px", async () => {
    const srcCanvas = makeDetailedCanvas(1080, 1440);
    const input = Buffer.from(srcCanvas.toBuffer("image/webp", 90));

    const processed = await processProfilePhoto(input, "webp");
    expect(processed).not.toBeNull();
    expect(processed!.optimized).toBe(true);
    expect(processed!.ext).toBe("jpg");
    expect(processed!.mime).toBe("image/jpeg");
    expect(processed!.width).toBe(540);
    expect(processed!.height).toBe(720);

    const lowQualityRef = makeDetailedCanvas(540, 720).toBuffer("image/jpeg", 1);
    expect(processed!.buffer.length).toBeGreaterThan(lowQualityRef.length * 3);
  });

  it("keeps an already-<=720px JPEG byte-identical without re-compression loss", async () => {
    const srcCanvas = makeDetailedCanvas(540, 720);
    const input = Buffer.from(srcCanvas.toBuffer("image/jpeg", 90));

    const processed = await processProfilePhoto(input, "jpeg");
    expect(processed).not.toBeNull();
    expect(processed!.optimized).toBe(false);
    expect(processed!.width).toBe(540);
    expect(processed!.height).toBe(720);
    expect(processed!.buffer.equals(input)).toBe(true);
  });
});
