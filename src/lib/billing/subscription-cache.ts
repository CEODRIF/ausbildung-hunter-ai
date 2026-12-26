import "server-only";

import { cache } from "react";
import {
  resolveSubscription,
  type ResolvedSubscription,
} from "./entitlement-service";
import { isPlanId } from "./plans";
import { activateTrial } from "./trial";

/**
 * Per-request memoized wrapper around `resolveSubscription(userId)`.
 *
 * Also handles automatic one-time Free unlimited (`trial`) activation for
 * brand-new accounts (or legacy `free` rows) that have never activated yet,
 * so users land straight into the workspace with their free limits active and
 * never see a plan-selection wall. Admin-granted/paid plans are untouched
 * (both by the row guard here and by the Postgres `activate_trial` RPC).
 */
export const resolveSubscriptionForRequest = cache(
  async (userId: string): Promise<ResolvedSubscription> => {
    const sub = await resolveSubscription(userId);
    if (
      !sub.lookupFailed &&
      !sub.trialUsed &&
      (sub.row === null || !isPlanId(sub.row.plan) || sub.row.plan === "free")
    ) {
      const outcome = await activateTrial(userId);
      if (outcome.ok && outcome.status === "activated") {
        return resolveSubscription(userId);
      }
    }
    return sub;
  },
);
