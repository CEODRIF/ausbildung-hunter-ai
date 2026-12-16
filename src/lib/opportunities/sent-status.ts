import type { Opportunity } from "@/lib/opportunities/types";

/**
 * Serializable matchers identifying opportunities the signed-in user has
 * ALREADY applied to via the Application Center (مركز طلبات التوظيف) with:
 *   1. a generated CV (`doc_type = "cv"`),
 *   2. a generated cover letter (`doc_type = "cover_letter"`), AND
 *   3. a confirmed successful email send (`status = "sent"` with `sent_at`).
 */
export interface SentOpportunityMatchers {
  sourceUrls: string[];
  companyTitleKeys: string[];
  emailTitleKeys: string[];
}

export interface SentOpportunityMatcherSets {
  sourceUrls: ReadonlySet<string>;
  companyTitleKeys: ReadonlySet<string>;
  emailTitleKeys: ReadonlySet<string>;
}

export const EMPTY_SENT_OPPORTUNITY_MATCHERS: SentOpportunityMatchers = {
  sourceUrls: [],
  companyTitleKeys: [],
  emailTitleKeys: [],
};

export interface CompletedSentCompanyInput {
  id: string;
  company: string | null;
  recipient_email: string | null;
  ad_raw: string | null;
  ad_extracted: {
    jobTitle?: string | null;
    company?: string | null;
    applicationEmail?: string | null;
  } | null;
  sent_at: string | null;
}

export interface AutoBewerbDocTypeRow {
  company_id: string;
  doc_type: string;
}

export function normalizeOpportunityUrl(
  url: string | null | undefined,
): string | null {
  const trimmed = (url ?? "").trim();
  if (!trimmed) return null;
  return trimmed.replace(/\/+$/, "").toLowerCase();
}

function normalizePart(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

function buildCompositeKey(
  first: string | null | undefined,
  second: string | null | undefined,
): string | null {
  const a = normalizePart(first);
  const b = normalizePart(second);
  if (!a || !b) return null;
  return `${a}::${b}`;
}

/**
 * Extracts the official offer URL persisted by `buildOpportunityAdText`
 * (`Quelle: https://...`) from `auto_bewerb_companies.ad_raw`.
 */
export function extractSourceUrlFromAdRaw(
  adRaw: string | null | undefined,
): string | null {
  if (!adRaw) return null;
  const match = adRaw.match(/^Quelle:\s*(\S+)/im);
  if (!match?.[1]) return null;
  return normalizeOpportunityUrl(match[1]);
}

/**
 * Builds serializable matchers ONLY for companies that have:
 *   - a non-null `sent_at` (confirmed successful send), AND
 *   - BOTH a `"cv"` AND a `"cover_letter"` document in `auto_bewerb_documents`.
 */
export function buildSentOpportunityMatchers(
  sentCompanies: readonly CompletedSentCompanyInput[],
  documents: readonly AutoBewerbDocTypeRow[],
): SentOpportunityMatchers {
  if (sentCompanies.length === 0 || documents.length === 0) {
    return EMPTY_SENT_OPPORTUNITY_MATCHERS;
  }

  const docTypesByCompany = new Map<string, Set<string>>();
  for (const doc of documents) {
    if (doc.doc_type !== "cv" && doc.doc_type !== "cover_letter") continue;
    let set = docTypesByCompany.get(doc.company_id);
    if (!set) {
      set = new Set<string>();
      docTypesByCompany.set(doc.company_id, set);
    }
    set.add(doc.doc_type);
  }

  const sourceUrls = new Set<string>();
  const companyTitleKeys = new Set<string>();
  const emailTitleKeys = new Set<string>();

  for (const row of sentCompanies) {
    if (!row.sent_at) continue;
    const types = docTypesByCompany.get(row.id);
    if (!types || !types.has("cv") || !types.has("cover_letter")) continue;

    const sourceUrl = extractSourceUrlFromAdRaw(row.ad_raw);
    if (sourceUrl) sourceUrls.add(sourceUrl);

    const jobTitle = row.ad_extracted?.jobTitle ?? null;
    const companyName = row.company || row.ad_extracted?.company || null;
    const companyTitleKey = buildCompositeKey(companyName, jobTitle);
    if (companyTitleKey) companyTitleKeys.add(companyTitleKey);

    const email = row.recipient_email || row.ad_extracted?.applicationEmail || null;
    const emailTitleKey = buildCompositeKey(email, jobTitle);
    if (emailTitleKey) emailTitleKeys.add(emailTitleKey);
  }

  return {
    sourceUrls: [...sourceUrls],
    companyTitleKeys: [...companyTitleKeys],
    emailTitleKeys: [...emailTitleKeys],
  };
}

/**
 * Builds serializable matchers for companies currently ACTIVE (reserved) in
 * the Application Center (`draft` / `ready` / `scheduled` / `sending` / `failed`),
 * so cards keep their "Added ✓" state across page reloads and filter changes.
 */
export function buildActiveCompanyMatchers(
  activeCompanies: readonly Omit<CompletedSentCompanyInput, "sent_at">[],
): SentOpportunityMatchers {
  if (activeCompanies.length === 0) return EMPTY_SENT_OPPORTUNITY_MATCHERS;

  const sourceUrls = new Set<string>();
  const companyTitleKeys = new Set<string>();
  const emailTitleKeys = new Set<string>();

  for (const row of activeCompanies) {
    const sourceUrl = extractSourceUrlFromAdRaw(row.ad_raw);
    if (sourceUrl) sourceUrls.add(sourceUrl);

    const jobTitle = row.ad_extracted?.jobTitle ?? null;
    const companyName = row.company || row.ad_extracted?.company || null;
    const companyTitleKey = buildCompositeKey(companyName, jobTitle);
    if (companyTitleKey) companyTitleKeys.add(companyTitleKey);

    const email = row.recipient_email || row.ad_extracted?.applicationEmail || null;
    const emailTitleKey = buildCompositeKey(email, jobTitle);
    if (emailTitleKey) emailTitleKeys.add(emailTitleKey);
  }

  return {
    sourceUrls: [...sourceUrls],
    companyTitleKeys: [...companyTitleKeys],
    emailTitleKeys: [...emailTitleKeys],
  };
}

export function toSentOpportunityMatcherSets(
  matchers: SentOpportunityMatchers | null | undefined,
): SentOpportunityMatcherSets {
  return {
    sourceUrls: new Set(matchers?.sourceUrls ?? []),
    companyTitleKeys: new Set(matchers?.companyTitleKeys ?? []),
    emailTitleKeys: new Set(matchers?.emailTitleKeys ?? []),
  };
}

export function isOpportunityAlreadySent(
  opportunity: Pick<
    Opportunity,
    "source_url" | "application_url" | "company_name" | "title" | "contact" | "enrichment"
  >,
  sets: SentOpportunityMatcherSets,
): boolean {
  if (
    sets.sourceUrls.size === 0 &&
    sets.companyTitleKeys.size === 0 &&
    sets.emailTitleKeys.size === 0
  ) {
    return false;
  }

  const normalizedSource = normalizeOpportunityUrl(opportunity.source_url);
  if (normalizedSource && sets.sourceUrls.has(normalizedSource)) {
    return true;
  }

  const normalizedAppUrl = normalizeOpportunityUrl(opportunity.application_url);
  if (normalizedAppUrl && sets.sourceUrls.has(normalizedAppUrl)) {
    return true;
  }

  const companyTitleKey = buildCompositeKey(
    opportunity.company_name,
    opportunity.title,
  );
  if (companyTitleKey && sets.companyTitleKeys.has(companyTitleKey)) {
    return true;
  }

  const contactEmail = opportunity.contact?.email ?? null;
  const contactKey = buildCompositeKey(contactEmail, opportunity.title);
  if (contactKey && sets.emailTitleKeys.has(contactKey)) {
    return true;
  }

  const enrichmentEmail = opportunity.enrichment?.email ?? null;
  const enrichmentKey = buildCompositeKey(enrichmentEmail, opportunity.title);
  if (enrichmentKey && sets.emailTitleKeys.has(enrichmentKey)) {
    return true;
  }

  return false;
}
