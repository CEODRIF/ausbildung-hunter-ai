import "server-only";

import { cache } from "react";
import {
  resolveSubscription,
  type ResolvedSubscription,
} from "./entitlement-service";

/**
 * Per-request memoized wrapper around `resolveSubscription(userId)`.
 *
 * Kept in its own thin module (rather than modifying the mock surface of
 * `entitlement-service.ts`) so existing tests that stub `resolveSubscription`
 * remain 100% compatible while `DashboardLayout` (`getPlanGate`) and
 * `DashboardPage` (`getDashboardFastData`) share a single DB lookup per HTTP
 * request instead of querying `subscriptions` + `billing_plans` 2–3 times.
 */
export const resolveSubscriptionForRequest = cache(
  (userId: string): Promise<ResolvedSubscription> =>
    resolveSubscription(userId),
);
