import type { MetadataRoute } from "next";

const PRIVATE_PATHS = [
  "/api/",
  "/admin/",
  "/auth/",
  "/auto-bewerb/",
  "/bewerbung-automation/",
  "/bewerbung-scanner/",
  "/dashboard/",
  "/deckblatt/",
  "/onboarding/",
  "/opportunities/",
  "/settings/",
];

const AI_SCRAPER_AGENTS = [
  "GPTBot",
  "ChatGPT-User",
  "OAI-SearchBot",
  "ClaudeBot",
  "Claude-Web",
  "anthropic-ai",
  "CCBot",
  "Google-Extended",
  "Bytespider",
  "PerplexityBot",
  "Amazonbot",
  "meta-externalagent",
];

/**
 * Crawler & AI-scraper policy:
 *  - Public landing/legal pages remain indexable by standard search engines.
 *  - Private authenticated routes and all `/api/` endpoints are disallowed.
 *  - Known AI training / reverse-engineering scrapers are explicitly blocked.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: PRIVATE_PATHS,
      },
      ...AI_SCRAPER_AGENTS.map((userAgent) => ({
        userAgent,
        disallow: "/",
      })),
    ],
  };
}
