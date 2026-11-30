import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { TrialExpiredNotice } from "@/components/plan-state-notice";
import { getCurrentUserAndProfile } from "@/lib/auth";
import { getPlanGate } from "@/lib/billing/plan-gate";

export const dynamic = "force-dynamic";

/**
 * AI Assistant layout — mounts the SAME AppShell as every other page.
 *
 * It used to render bare children, so /ai had no workspace navigation (the
 * chat's own conversation list filled the whole left column and the sidebar
 * the rest of the app shows was simply absent). The guide aside, the page is
 * now structurally like its siblings: global nav on the start edge, page
 * title / plan label / account controls in the top bar, chat inside the
 * content area.
 *
 * Auth/gate checks mirror the dashboard so a user can never reach the chat in
 * a state the shell cannot render (unconfirmed e-mail, suspended, missing
 * profile, mandatory plan selection).
 */
export default async function AILayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const { user, profile } = await getCurrentUserAndProfile();
  if (!user) redirect("/login");
  if (!user.email_confirmed_at) redirect("/verify");
  if (profile?.account_status === "suspended")
    redirect("/login?error=suspended");
  if (!profile || profile.account_status === "pending") redirect("/verify");
  if (!profile.selected_goal) redirect("/onboarding");
  // Mandatory plan selection (server-authoritative, no client state): this
  // area hosts metered AI tools, so it follows the same gate as the other
  // authenticated tool areas. The settings area (plan selection itself,
  // sign-out, support) is never gated → no loop.
  const gate = await getPlanGate(user.id);
  if (gate.selectionRequired) redirect("/settings/billing");
  return (
    <AppShell
      profile={profile}
      currentPlanLabel={gate.currentPlanLabel}
      topNotice={gate.trialExpired ? <TrialExpiredNotice /> : undefined}
    >
      {children}
    </AppShell>
  );
}
