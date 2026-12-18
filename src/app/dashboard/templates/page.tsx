import { CvBuilder } from "@/components/cv-builder";
import { getCurrentUserAndProfile } from "@/lib/auth";
import { getLatestSavedManualProfile } from "@/lib/bewerbung-scanner";
import {
  getAutoBewerbProfilePhotoRef,
  resolveAutoBewerbPhotoDataUrl,
} from "@/lib/auto-bewerb/engine";
import { importCandidateProfileToCv, type CvDocument } from "@/lib/templates/cv";

export const dynamic = "force-dynamic";

/**
 * Templates — CV Builder (`/dashboard/templates`).
 *
 * Preloads the user's latest Bewerbung Scanner / Auto-Bewerb candidate profile
 * AND any uploaded Bewerbungsfoto on the server so users who already filled
 * their details in `/bewerbung-scanner` see every section pre-populated
 * immediately without re-typing anything manually.
 */
export default async function TemplatesPage() {
  const { user, profile } = await getCurrentUserAndProfile();
  if (!user) return null;

  const [scannerProfile, photoRef] = await Promise.all([
    getLatestSavedManualProfile(user.id).catch(() => null),
    getAutoBewerbProfilePhotoRef(user.id).catch(() => null),
  ]);

  const initialScannerPhoto = photoRef
    ? await resolveAutoBewerbPhotoDataUrl(user.id, photoRef).catch(() => null)
    : null;

  let initialScannerCv: CvDocument | null = null;
  if (scannerProfile) {
    const mapped = importCandidateProfileToCv(scannerProfile);
    if (!mapped.personal.fullName.trim() && profile?.full_name?.trim()) {
      mapped.personal.fullName = profile.full_name.trim();
    }
    if (!mapped.personal.email.trim() && user.email?.trim()) {
      mapped.personal.email = user.email.trim();
    }
    if (!mapped.personal.phone.trim() && profile?.phone?.trim()) {
      mapped.personal.phone = profile.phone.trim();
    }
    if (!mapped.personal.location.trim()) {
      const fallbackLoc = [profile?.city, profile?.country]
        .map((v) => v?.trim())
        .filter(Boolean)
        .join(", ");
      if (fallbackLoc) mapped.personal.location = fallbackLoc;
    }
    if (initialScannerPhoto) {
      mapped.personal.photo = initialScannerPhoto;
    }
    initialScannerCv = mapped;
  }

  return (
    <CvBuilder
      userId={user.id}
      profileFullName={profile?.full_name ?? ""}
      profileEmail={user.email ?? ""}
      initialScannerCv={initialScannerCv}
      initialScannerPhoto={initialScannerPhoto}
    />
  );
}
