/**
 * AUTO BEWERB — Step 6: deterministic German application e-mail template
 * builder (zero AI tokens).
 *
 * Used automatically whenever the AI provider is temporarily unavailable,
 * rate-limited, or times out — so users can ALWAYS generate a high-quality,
 * company-neutral, tokenized German application e-mail in Step 6 without
 * waiting on or paying for the AI provider.
 *
 * Contract:
 * - Uses ONLY the supported {{tokens}} (`{{greeting}}`, `{{company_name}}`,
 *   `{{position}}`, `{{candidate_name}}`) so the send engine personalizes
 *   every company cleanly at send time.
 * - Grounds motivation strictly in verified profile facts (skills /
 *   experience) when present — never invents qualifications, degrees, or
 *   company facts.
 * - Explicitly references the PDF attachments (Lebenslauf, Anschreiben, plus
 *   any uploaded shared documents).
 */
import type { CandidateProfile } from "@/lib/bewerbung-schema";
import type { ApplicationMode } from "./email-templates";

export interface DeterministicEmailDraftInput {
  profile: CandidateProfile | null;
  sharedAttachmentNames: readonly string[];
  applicationMode?: ApplicationMode;
  applyingFromAbroad?: boolean;
}

export interface DeterministicEmailDraft {
  subject: string;
  body: string;
}

function collectVerifiedSkills(profile: CandidateProfile | null): string[] {
  if (!profile?.skills) return [];
  const raw: string[] = [
    ...(profile.skills.technical ?? []),
    ...(profile.skills.it ?? []),
    ...(profile.skills.software_tools ?? []),
    ...(profile.skills.marketing ?? []),
  ];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const clean = item.trim();
    if (!clean || clean.length > 40) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= 2) break;
  }
  return out;
}

function buildMotivationLine(profile: CandidateProfile | null, isWork: boolean): string {
  const skills = collectVerifiedSkills(profile);
  const hasExp = (profile?.experience ?? []).some((e) => Boolean(e.job_title?.trim()));
  if (hasExp && skills.length > 0) {
    return isWork
      ? `Durch meine bisherigen praktischen Erfahrungen sowie meine Kenntnisse in ${skills.join(" und ")} möchte ich Ihr Team zuverlässig und engagiert unterstützen.`
      : `Durch meine bisherigen praktischen Erfahrungen sowie meine Kenntnisse in ${skills.join(" und ")} bin ich hochmotiviert, mich engagiert in Ihrem Team einzubringen.`;
  }
  if (skills.length > 0) {
    return `Mit meinen Kenntnissen in ${skills.join(" und ")} sowie meiner hohen Lernbereitschaft möchte ich mich engagiert in Ihrem Team einbringen.`;
  }
  if (hasExp) {
    return isWork
      ? "Durch meine bisherigen praktischen Erfahrungen und meine strukturierte, verlässliche Arbeitsweise möchte ich Ihr Team tatkräftig verstärken."
      : "Durch meine bisherigen praktischen Erfahrungen und meine hohe Lernbereitschaft bin ich sehr motiviert, mich engagiert in Ihrem Team einzubringen.";
  }
  return "Ich bin hochmotiviert, meine Stärken engagiert in Ihrem Team einzubringen und mich fachlich sowie persönlich weiterzuentwickeln.";
}

function buildAttachmentsLine(sharedAttachmentNames: readonly string[]): string {
  const extras = sharedAttachmentNames
    .map((n) => n.trim().replace(/\.pdf$/i, ""))
    .filter(Boolean)
    .slice(0, 3);
  if (extras.length > 0) {
    return `Meine vollständigen Bewerbungsunterlagen (Lebenslauf, Anschreiben sowie ${extras.join(", ")}) finden Sie im Anhang.`;
  }
  return "Meine vollständigen Bewerbungsunterlagen (Lebenslauf und mein Anschreiben) finden Sie im Anhang.";
}

export function buildDeterministicEmailDraft(
  input: DeterministicEmailDraftInput,
): DeterministicEmailDraft {
  const isWork =
    input.applicationMode === "arbeit" ||
    (!input.applicationMode && input.profile?.preferences?.target === "arbeit");
  const subject = isWork
    ? "Bewerbung als {{position}} bei {{company_name}} – {{candidate_name}}"
    : "Bewerbung um einen Ausbildungsplatz bei {{company_name}} – {{position}}";

  const opening = isWork
    ? "Ihre Stellenausschreibung als {{position}} bei {{company_name}} hat mein großes Interesse geweckt, weshalb ich mich sehr gerne bei Ihnen bewerbe."
    : "Ihre Ausschreibung für den Ausbildungsplatz als {{position}} bei {{company_name}} hat mein großes Interesse geweckt, weshalb ich mich sehr gerne bei Ihnen bewerbe.";

  const closingInvite = input.applyingFromAbroad
    ? "Auf meinen Umzug nach Deutschland bin ich vollständig vorbereitet. Über die Gelegenheit, mich in einem persönlichen Online- oder Telefongespräch vorzustellen, freue ich mich sehr."
    : "Über die Gelegenheit, mich und meine Motivation in einem persönlichen Gespräch vorzustellen, freue ich mich sehr.";

  const paragraphs = [
    "{{greeting}}",
    opening,
    buildMotivationLine(input.profile, isWork),
    buildAttachmentsLine(input.sharedAttachmentNames),
    closingInvite,
    "Mit freundlichen Grüßen\n{{candidate_name}}",
  ];

  return {
    subject,
    body: paragraphs.join("\n\n"),
  };
}
