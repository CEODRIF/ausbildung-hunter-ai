import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { PageGuide } from "@/components/page-guide";
import { getCurrentUserAndProfile } from "@/lib/auth";
import { resolveSubscriptionForRequest } from "@/lib/billing/subscription-cache";

export const dynamic = "force-dynamic";

export default async function SettingsLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const { user, profile } = await getCurrentUserAndProfile();
  if (!user || !profile || profile.account_status !== "active")
    redirect("/login");
  // Automatically activate Free unlimited on first entry (no billing wall).
  await resolveSubscriptionForRequest(user.id);
  return (
    <AppShell profile={profile}>
      {children}
      <PageGuide page="settings" />
    </AppShell>
  );
}
