import { DashboardContent } from "@/components/dashboard-content";
import { PageGuide } from "@/components/page-guide";
import { getDashboardFastData } from "@/lib/dashboard";
import { requireActiveUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const current = await requireActiveUser();
  if (!current) return null;
  const data = await getDashboardFastData(current.user.id, current.profile);
  return (
    <>
      <DashboardContent data={data} />
      <PageGuide page="dashboard" />
    </>
  );
}
