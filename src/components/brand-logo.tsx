import Link from "next/link";

/**
 * Centralized brand logo — the SINGLE source of the AusbildungsWeg identity.
 *
 * The supplied brand artwork lives in `public/branding/`:
 *   - `logo-light-emblem.png` + `logo-light-wordmark.png`
 *   - `logo-dark-emblem.png` + `logo-dark-wordmark.png`
 *     Transparent theme-specific crops from the supplied logo artwork.
 *   - `icon-512.png` — compact square symbol (favicon/PWA fallback)
 *
 * The wordmark is official artwork cropped from the delivered logo — it is
 * NEVER re-typed as HTML text or re-drawn. Every surface that uses
 * `<BrandLogo />` (landing header/footer, legal, auth, app sidebar, AI
 * assistant, mobile nav) picks up the identity from this one component.
 *
 * The supplied artwork is selected by color scheme. Its background has been
 * removed into true transparency; neither mark nor wordmark is placed inside a
 * white/dark chip. The central component keeps every brand placement consistent.
 */
export const BRAND_LOGO_LIGHT_URL = "/branding/logo-light.png";
export const BRAND_LOGO_DARK_URL = "/branding/logo-dark.png";
export const BRAND_LOGO_LIGHT_EMBLEM_URL = "/branding/logo-light-emblem.png";
export const BRAND_LOGO_DARK_EMBLEM_URL = "/branding/logo-dark-emblem.png";
export const BRAND_LOGO_LIGHT_WORDMARK_URL = "/branding/logo-light-wordmark.png";
export const BRAND_LOGO_DARK_WORDMARK_URL = "/branding/logo-dark-wordmark.png";
// Backward-compatible public names retained for existing imports.
export const BRAND_LOGO_URL = BRAND_LOGO_LIGHT_EMBLEM_URL;
export const BRAND_LOGO_WORDMARK_URL = BRAND_LOGO_LIGHT_WORDMARK_URL;
export const BRAND_LOGO_MARK_URL = "/branding/icon-512.png";
export const BRAND_FAVICON_LIGHT_URL = "/branding/favicon-light.png";
export const BRAND_FAVICON_DARK_URL = "/branding/favicon-dark.png";

/* Transparent crops taken from the supplied theme-specific logos. The full
 * lockup remains horizontal at header scale with the exact new aspect ratios. */
const EMBLEM_RATIO = 632 / 556;
const WORDMARK_RATIO = 1180 / 168;
const WORDMARK_SCALE = 0.52;

const LOGO_CLASS = "block shrink-0 object-contain";

export interface BrandLogoProps {
  /** "full" = emblem + official wordmark, "mark" = compact square symbol. */
  variant?: "full" | "mark";
  /** Emblem height in px (default 36). */
  size?: number;
  className?: string;
  /** Optional link target (defaults to the landing page). */
  href?: string;
  /** Accessible label. */
  label?: string;
  /** "auto" follows the root .dark class; "light" forces light-on-dark artwork for permanently dark panels. */
  tone?: "auto" | "light";
  /** Optional classes for the lockup wrapper. */
  wordmarkClassName?: string;
}

function Emblem({ size, tone = "auto" }: { size: number; tone?: "auto" | "light" }) {
  const width = Math.round(size * EMBLEM_RATIO);
  if (tone === "light") {
    return (
      <span className="relative block shrink-0" style={{ width, height: size }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- light-on-dark logo asset for dark surfaces */}
        <img src={BRAND_LOGO_DARK_EMBLEM_URL} alt="" width={width} height={size} className={`absolute inset-0 h-full w-full ${LOGO_CLASS}`} />
      </span>
    );
  }
  return (
    <span className="relative block shrink-0" style={{ width, height: size }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- theme-specific transparent logo asset */}
      <img src={BRAND_LOGO_LIGHT_EMBLEM_URL} alt="" width={width} height={size} className={`absolute inset-0 h-full w-full ${LOGO_CLASS} dark:hidden`} />
      {/* eslint-disable-next-line @next/next/no-img-element -- theme-specific transparent logo asset */}
      <img src={BRAND_LOGO_DARK_EMBLEM_URL} alt="" width={width} height={size} className={`absolute inset-0 hidden h-full w-full ${LOGO_CLASS} dark:block`} />
    </span>
  );
}

function Wordmark({
  height,
  tone = "auto",
  wordmarkClassName = "",
}: {
  height: number;
  tone?: "auto" | "light";
  wordmarkClassName?: string;
}) {
  const width = Math.round(height * WORDMARK_RATIO);
  if (tone === "light") {
    return (
      <span className={`relative block min-w-0 ${wordmarkClassName}`} style={{ width, height }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- light-on-dark wordmark asset for dark surfaces */}
        <img src={BRAND_LOGO_DARK_WORDMARK_URL} alt="AusbildungsWeg" width={width} height={height} className={`absolute inset-0 h-full w-full ${LOGO_CLASS}`} />
      </span>
    );
  }
  return (
    <span className={`relative block min-w-0 ${wordmarkClassName}`} style={{ width, height }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- theme-specific transparent logo asset */}
      <img src={BRAND_LOGO_LIGHT_WORDMARK_URL} alt="AusbildungsWeg" width={width} height={height} className={`absolute inset-0 h-full w-full ${LOGO_CLASS} dark:hidden`} />
      {/* eslint-disable-next-line @next/next/no-img-element -- theme-specific transparent logo asset */}
      <img src={BRAND_LOGO_DARK_WORDMARK_URL} alt="" width={width} height={height} className={`absolute inset-0 hidden h-full w-full ${LOGO_CLASS} dark:block`} />
    </span>
  );
}

export function BrandLogo({
  variant = "full",
  size = 36,
  className = "",
  href = "/",
  label = "AusbildungsWeg",
  tone = "auto",
  wordmarkClassName = "",
}: BrandLogoProps) {
  const wordmarkHeight = Math.max(12, Math.round(size * WORDMARK_SCALE));
  const content =
    variant === "mark" ? (
      <Emblem size={size} tone={tone} />
    ) : (
      <span className="flex min-w-0 items-center gap-2.5">
        <Emblem size={size} tone={tone} />
        <Wordmark height={wordmarkHeight} tone={tone} wordmarkClassName={wordmarkClassName} />
      </span>
    );

  if (href) {
    return (
      <Link
        href={href}
        aria-label={label}
        className={`inline-flex items-center ${className}`}
      >
        {content}
      </Link>
    );
  }
  return (
    <span className={`inline-flex items-center ${className}`}>{content}</span>
  );
}
