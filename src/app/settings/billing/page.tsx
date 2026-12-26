import { redirect } from "next/navigation";
import { getCurrentUserAndProfile } from "@/lib/auth";
import { resolveSubscriptionForRequest } from "@/lib/billing/subscription-cache";

export const dynamic = "force-dynamic";

/**
 * `/settings/billing` is hidden from regular users: new accounts receive the
 * Free unlimited tier automatically on entry and plan upgrades are managed
 * privately by the platform owner in `/admin/users`. Any direct visit simply
 * lands back on `/dashboard`.
 */
export default async function BillingSettingsPage() {
  const { user, profile } = await getCurrentUserAndProfile();
  if (!user || !profile || profile.account_status !== "active") {
    redirect("/login");
  }
  await resolveSubscriptionForRequest(user.id);
  redirect("/dashboard");
}
