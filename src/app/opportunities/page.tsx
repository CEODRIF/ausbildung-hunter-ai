import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUserAndProfile } from "@/lib/auth";
import { OpportunitySearch } from "@/components/opportunity-search";
import { PageGuide } from "@/components/page-guide";
import { sanitizeSearchUrlState } from "@/lib/opportunities/types";
import { getServerT } from "@/lib/i18n/server";
import { checkFeature } from "@/lib/billing/entitlement-service";
import { getOpportunityUserContext } from "@/lib/opportunities/sent-status-server";
import { RETURN_TO_MAX_LENGTH } from "@/lib/return-to";

export const dynamic = "force-dynamic";
export default async function OpportunitiesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const raw = await searchParams;
  const { user, profile } = await getCurrentUserAndProfile();
  // Offers are viewed behind a sign-in: the landing hero only shows a
  // COUNT, and entering the offers themselves requires an account. Instead of
  // the previous blank page (return null) an anonymous visitor is sent to the
  // sign-in form and comes straight BACK to this exact search — the query
  // string is carried as returnTo and re-validated server-side by the login
  // action (allowlist prefix /opportunities), so it can never become an open
  // redirect. Oversized queries simply drop the returnTo rather than break.
  if (!user || !profile) {
    const entries = Object.entries(raw)
      .filter(([, value]) => value !== undefined)
      .map(
        ([key, value]) =>
          `${key}=${Array.isArray(value) ? (value[0] ?? "") : value}`,
      )
      .join("&");
    const returnTo = entries
      ? `/opportunities?${entries}`
      : "/opportunities";
    redirect(
      returnTo.length <= RETURN_TO_MAX_LENGTH
        ? `/login?returnTo=${encodeURIComponent(returnTo)}`
        : "/login",
    );
  }
  // Independent server reads run together (one round trip, not two).
  const [t, searchEntitlement, userContext] = await Promise.all([
    getServerT(),
    // Canonical search entitlement for the shared quota indicator (P0 quota
    // audit): server-derived; a failed read surfaces as the indicator's
    // honest unknown state.
    checkFeature(user.id, "opportunity_search"),
    // Completed sent offers (CV + cover letter + sent), active center offers,
    // and saved opportunity keys — all in one fail-safe parallel read.
    getOpportunityUserContext(user.id),
  ]);
  const {
    sentOpportunities,
    activeCenterOpportunities,
    activeCenterCount,
    savedOpportunityKeys,
  } = userContext;
  const entries = Object.entries(raw)
    .filter(([, value]) => value !== undefined)
    .map(
      ([key, value]) =>
        `${key}=${Array.isArray(value) ? (value[0] ?? "") : value}`,
    )
    .join("&");
  // Only validated, whitelisted filter values reach the client; anything else
  // is dropped server-side.
  const initialUrlState = sanitizeSearchUrlState(entries);
  // "Back to jobs" hand-off: the offer the reader was just reading (the
  // detail page puts its own route-param id here). Shape-validated only — the
  // list scroll target, nothing more.
  const rawReturnTo = raw.return_to;
  const returnToId =
    typeof rawReturnTo === "string" &&
    rawReturnTo.length >= 3 &&
    rawReturnTo.length <= 200 &&
    !rawReturnTo.includes(" ")
      ? rawReturnTo
      : null;
  const defaultGoal = profile.selected_goal ?? "arbeit";
  return (
    <div className="bg-background px-4 py-6 sm:px-6 lg:px-10">
      <div className="mx-auto max-w-6xl">
        <div className="flex items-center justify-between gap-3">
          <p className="hidden text-sm font-semibold text-muted sm:block">
            {t("pages.opportunities.subtitle")}
          </p>
          <div className="flex items-center gap-4">
            <Link
              href="/opportunities/saved"
              className="text-sm font-semibold text-accent transition-colors hover:text-accent-deep"
            >
              {t("pages.opportunitiesSaved.title")}
            </Link>
          </div>
        </div>
        <div className="mt-6">
          <OpportunitySearch
            defaultGoal={defaultGoal}
            initialUrlState={initialUrlState}
            searchEntitlement={searchEntitlement}
            returnToId={returnToId}
            userId={user.id}
            sentOpportunities={sentOpportunities}
            activeCenterOpportunities={activeCenterOpportunities}
            initialActiveCenterCount={activeCenterCount}
            initialSavedKeys={savedOpportunityKeys}
          />
        </div>
      </div>
      <PageGuide page="opportunities" />
    </div>
  );
}
