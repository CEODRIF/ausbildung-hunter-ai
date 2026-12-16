import { getCurrentUserAndProfile } from "@/lib/auth";
import { BewerbungScannerUpload } from "@/components/bewerbung-scanner-upload";
import { PageGuide } from "@/components/page-guide";
import { getLatestSavedManualProfile } from "@/lib/bewerbung-scanner";
import {
  checkFeature,
  effectiveUploadLimitMbForUser,
} from "@/lib/billing/entitlement-service";

export const dynamic = "force-dynamic";
export default async function BewerbungScannerPage() {
  const { user, profile } = await getCurrentUserAndProfile();
  if (!user || !profile) return null;
  const [fileLimitMb, scannerEntitlement, initialProfile] = await Promise.all([
    effectiveUploadLimitMbForUser(user.id),
    checkFeature(user.id, "scanner"),
    getLatestSavedManualProfile(user.id),
  ]);
  return (
    <>
      <BewerbungScannerUpload
        profile={profile}
        fileLimitMb={fileLimitMb}
        scannerEntitlement={scannerEntitlement}
        initialProfile={initialProfile}
      />
      <PageGuide page="scanner" />
    </>
  );
}
