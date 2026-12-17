import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { AUTO_BEWERB_RESERVED_STATUSES } from "@/lib/auto-bewerb/schema";
import {
  EMPTY_SENT_OPPORTUNITY_MATCHERS,
  buildActiveCompanyMatchers,
  buildSentOpportunityMatchers,
  type AutoBewerbDocTypeRow,
  type CompletedSentCompanyInput,
  type SentOpportunityMatchers,
} from "@/lib/opportunities/sent-status";

export interface OpportunityUserContext {
  sentOpportunities: SentOpportunityMatchers;
  activeCenterOpportunities: SentOpportunityMatchers;
  /** Number of currently reserved (active) companies in /auto-bewerb (0..100), or null if unavailable. */
  activeCenterCount: number | null;
  savedOpportunityKeys: string[];
}

/**
 * Loads the signed-in user's completed Application Center submissions
 * (`status = "sent"` with `sent_at`, AND both `"cv"` and `"cover_letter"`
 * documents generated) in one parallel server round-trip.
 *
 * Strictly fail-safe: any DB or schema error degrades silently to empty
 * matchers so `/opportunities` never breaks or slows down.
 */
export async function getCompletedSentOpportunityMatchers(
  userId: string,
): Promise<SentOpportunityMatchers> {
  try {
    const admin = createAdminClient();
    const [companiesResult, documentsResult] = await Promise.all([
      admin
        .from("auto_bewerb_companies")
        .select("id, company, recipient_email, ad_raw, ad_extracted, sent_at")
        .eq("user_id", userId)
        .eq("status", "sent")
        .not("sent_at", "is", null),
      admin
        .from("auto_bewerb_documents")
        .select("company_id, doc_type")
        .eq("user_id", userId)
        .in("doc_type", ["cv", "cover_letter"]),
    ]);

    if (companiesResult.error || documentsResult.error) {
      return EMPTY_SENT_OPPORTUNITY_MATCHERS;
    }

    const sentCompanies = (companiesResult.data ??
      []) as CompletedSentCompanyInput[];
    const documents = (documentsResult.data ?? []) as AutoBewerbDocTypeRow[];

    return buildSentOpportunityMatchers(sentCompanies, documents);
  } catch {
    return EMPTY_SENT_OPPORTUNITY_MATCHERS;
  }
}

/**
 * Loads all lightweight per-user opportunity states in ONE parallel server
 * round-trip for `/opportunities`:
 *   1. Completed sent offers (CV + cover letter + sent) → red banner,
 *   2. Active/reserved Application Center companies → persistent "Added ✓" state + live count,
 *   3. Saved opportunity keys → accurate initial bookmark state on every card.
 *
 * Strictly fail-safe per query: any error degrades gracefully to empty data.
 */
export async function getOpportunityUserContext(
  userId: string,
): Promise<OpportunityUserContext> {
  try {
    const admin = createAdminClient();
    const [sentOpportunities, activeResult, savedResult] = await Promise.all([
      getCompletedSentOpportunityMatchers(userId),
      admin
        .from("auto_bewerb_companies")
        .select("id, company, recipient_email, ad_raw, ad_extracted")
        .eq("user_id", userId)
        .in("status", [...AUTO_BEWERB_RESERVED_STATUSES]),
      admin
        .from("saved_opportunities")
        .select("opportunity_key")
        .eq("user_id", userId),
    ]);

    const activeRows = activeResult.error
      ? null
      : ((activeResult.data ?? []) as Omit<
          CompletedSentCompanyInput,
          "sent_at"
        >[]);

    const activeCenterOpportunities = activeRows
      ? buildActiveCompanyMatchers(activeRows)
      : EMPTY_SENT_OPPORTUNITY_MATCHERS;

    const activeCenterCount = activeRows ? activeRows.length : null;

    const savedOpportunityKeys =
      savedResult.error || !Array.isArray(savedResult.data)
        ? []
        : (savedResult.data as Array<{ opportunity_key?: unknown }>)
            .map((r) =>
              typeof r.opportunity_key === "string" ? r.opportunity_key : null,
            )
            .filter((k): k is string => Boolean(k));

    return {
      sentOpportunities,
      activeCenterOpportunities,
      activeCenterCount,
      savedOpportunityKeys,
    };
  } catch {
    return {
      sentOpportunities: EMPTY_SENT_OPPORTUNITY_MATCHERS,
      activeCenterOpportunities: EMPTY_SENT_OPPORTUNITY_MATCHERS,
      activeCenterCount: null,
      savedOpportunityKeys: [],
    };
  }
}
