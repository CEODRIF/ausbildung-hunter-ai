import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import {
  EMPTY_SENT_OPPORTUNITY_MATCHERS,
  buildSentOpportunityMatchers,
  type AutoBewerbDocTypeRow,
  type CompletedSentCompanyInput,
  type SentOpportunityMatchers,
} from "@/lib/opportunities/sent-status";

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
