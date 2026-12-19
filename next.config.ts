import type { NextConfig } from "next";
import { buildSecurityHeaders } from "./src/lib/security-headers";

/**
 * Phase 12/13 — security headers (rate-limit era baseline) plus a full
 * Content Security Policy, assembled by the tested pure builder in
 * src/lib/security-headers.ts.
 *
 * Deployment implication: the CSP bakes in the Supabase origin from
 * NEXT_PUBLIC_SUPABASE_URL at build time. If the Supabase project URL
 * changes, rebuild (documented in README → Phase 13).
 */
const securityHeaders = buildSecurityHeaders(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
);

const nextConfig: NextConfig = {
  // Anti-fingerprinting & anti-reverse-engineering hardening:
  // - Hide Next.js framework signature (`X-Powered-By`).
  // - Never emit client browser source maps in production bundles.
  poweredByHeader: false,
  productionBrowserSourceMaps: false,
  // Container deployment (Azure Container Apps / any OCI runner): emit the
  // self-contained `.next/standalone` server. The Dockerfile copies it plus
  // `.next/static` and `public/` only — no dev tooling, no tests, no
  // node_modules beyond what the server actually traces (incl. the PDF
  // stack below, which is traced into standalone/node_modules).
  output: "standalone",
  // PDF stack (pdf-parse v2 → pdf.js 5 + @napi-rs/canvas) must load from
  // node_modules at runtime, NOT be inlined by the bundler: the parser's
  // worker bootstraps the canvas-backed DOMMatrix/ImageData/Path2D globals
  // pdf.js needs in Node. Inlined, that bootstrap is lost and pdf.js falls
  // back to a path referencing the bare browser global →
  // `DOMMatrix is not defined` (see src/lib/pdf-extract.ts).
  serverExternalPackages: ["pdf-parse", "pdfjs-dist", "@napi-rs/canvas"],
  images: {
    formats: ["image/avif", "image/webp"],
    minimumCacheTTL: 2592000,
  },
  async headers() {
    const staticAssetHeader = [
      {
        key: "Cache-Control",
        value: "public, max-age=86400, stale-while-revalidate=604800",
      },
    ];
    const heavyMediaHeader = [
      {
        key: "Cache-Control",
        value: "public, max-age=604800, stale-while-revalidate=2592000",
      },
    ];
    const fontAssetHeader = [
      {
        key: "Cache-Control",
        value: "public, max-age=2592000, stale-while-revalidate=86400",
      },
    ];
    return [
      { source: "/:path*", headers: securityHeaders },
      { source: "/branding/:path*", headers: staticAssetHeader },
      { source: "/avatars/:path*", headers: staticAssetHeader },
      { source: "/images/:path*", headers: heavyMediaHeader },
      { source: "/models/:path*", headers: heavyMediaHeader },
      { source: "/sky/:path*", headers: heavyMediaHeader },
      { source: "/pdfjs/:path*", headers: fontAssetHeader },
      {
        source: "/api/:path*",
        headers: [
          { key: "x-robots-tag", value: "noindex, nofollow, noarchive" },
        ],
      },
    ];
  },
};

export default nextConfig;
