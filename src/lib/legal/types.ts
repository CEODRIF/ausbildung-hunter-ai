import type { Language } from "@/lib/i18n";

/**
 * Legal content model.
 *
 * All legal pages ship as concise, static, fully-localized content
 * (de/en/fr/ar) in src/lib/legal/*. Copy focuses solely on clear,
 * user-relevant information without exposing internal implementation details.
 */

/** A string in all four supported languages. */
export type T = Record<Language, string>;

/** One section of a legal document. */
export interface LegalSection {
  /** Anchor id (used by the table of contents). */
  id: string;
  /** Section heading (h2). */
  title: T;
  /** Paragraphs (optional), rendered before the list. */
  p?: T[];
  /** Bullet list items (optional). */
  li?: T[];
  /** Paragraphs rendered after the list (optional). */
  pAfter?: T[];
  /** Optional call-to-action link rendered at the end of the section. */
  to?: string;
  toLabel?: T;
}

/** A full legal document (one page). */
export interface LegalDoc {
  slug: LegalSlug;
  /** Short category eyebrow badge shown above the title. */
  eyebrow?: T;
  /** Page title (h1) + document intro paragraph. */
  title: T;
  intro: T;
  /** Up to 3 concise key-takeaway pills shown in the page hero. */
  highlights?: T[];
  sections: LegalSection[];
  /** Real contact email rendered on the Contact page. */
  contactEmail?: string;
}

export type LegalSlug =
  | "privacy"
  | "terms"
  | "cookies"
  | "ai-usage"
  | "data-deletion"
  | "contact";

/** Legacy export kept for backwards compatibility. */
export const PLACEHOLDERS = {
  LEGAL_ENTITY: "[LEGAL ENTITY NAME]",
  BUSINESS_ADDRESS: "[BUSINESS ADDRESS]",
} as const;
