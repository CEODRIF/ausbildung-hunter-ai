import type { Metadata } from "next";
import { getCurrentUserAndProfile } from "@/lib/auth";
import { getLatestSavedManualProfile } from "@/lib/bewerbung-scanner";
import {
  DECKBLATT_FIELDS,
  type DeckblattApplicationMode,
} from "@/lib/deckblatt-studio/fields";
import {
  DeckblattStudioClient,
  type DeckblattInitialProfile,
} from "@/components/deckblatt-studio/deckblatt-studio-client";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Deckblatt Studio",
  description:
    "Create a professional German application cover page (Deckblatt) from 20 curated templates using your profile data — instant PDF & PNG export.",
};

function matchFieldFromProfile(targetRole: string | null | undefined): {
  fieldId: string;
  customProfession: string;
} {
  const clean = (targetRole ?? "").trim();
  if (!clean) {
    return { fieldId: DECKBLATT_FIELDS[0].id, customProfession: "" };
  }
  const needle = clean.toLowerCase();
  const matched = DECKBLATT_FIELDS.find(
    (f) =>
      f.id !== "custom" &&
      (f.germanTitle.toLowerCase().includes(needle) ||
        needle.includes(f.germanTitle.toLowerCase().split(" ")[0]) ||
        f.labels.de.toLowerCase().includes(needle) ||
        f.labels.en.toLowerCase().includes(needle)),
  );
  if (matched) return { fieldId: matched.id, customProfession: "" };
  return { fieldId: "custom", customProfession: clean };
}

/**
 * /dashboard/deckblatt — AI + 20-Template German Deckblatt Studio.
 *
 * Automatically pre-fills the user's verified personal info from their saved
 * /bewerbung-scanner profile (and account profile fallback) so they only pick
 * their field, add their photo, and generate a print-ready A4 Deckblatt.
 */
export default async function DashboardDeckblattPage() {
  const { user, profile } = await getCurrentUserAndProfile();
  if (!user) return null;

  const scannerProfile = await getLatestSavedManualProfile(user.id).catch(
    () => null,
  );

  const candidate = scannerProfile?.candidate;
  const fullName =
    candidate?.full_name?.trim() || profile?.full_name?.trim() || "";
  const email = candidate?.contact?.email?.trim() || user.email || "";
  const phone = candidate?.contact?.phone?.trim() || "";
  const location =
    candidate?.current_location?.trim() ||
    candidate?.location?.trim() ||
    candidate?.country?.trim() ||
    "";
  const nationality = candidate?.nationality?.trim() || "";
  const dateOfBirth = candidate?.date_of_birth?.trim() || "";
  const goal: DeckblattApplicationMode =
    scannerProfile?.goal === "arbeit" || profile?.selected_goal === "arbeit"
      ? "arbeit"
      : "ausbildung";

  const skills = [
    ...(scannerProfile?.skills?.technical ?? []),
    ...(scannerProfile?.skills?.soft ?? []),
    ...(scannerProfile?.skills?.software_tools ?? []),
    ...(scannerProfile?.skills?.it ?? []),
  ]
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 10);

  const inferredTarget =
    scannerProfile?.preferences?.preferred_job_titles?.[0] ||
    scannerProfile?.experience?.[0]?.job_title ||
    "";
  const { fieldId, customProfession } = matchFieldFromProfile(inferredTarget);

  const initialProfile: DeckblattInitialProfile = {
    fullName,
    email,
    phone,
    location,
    nationality,
    dateOfBirth,
    goal,
    skills,
    suggestedFieldId: fieldId,
    customProfession,
    hasScannerProfile: Boolean(scannerProfile),
  };

  return <DeckblattStudioClient initialProfile={initialProfile} />;
}
