import type { Language } from "@/lib/i18n/core";

/** Official AusbildungsWeg WhatsApp sales & activation number. */
export const BILLING_WHATSAPP_NUMBER_DISPLAY = "+212 701-217861";
export const BILLING_WHATSAPP_NUMBER_E164 = "212701217861";

export interface BillingWhatsAppOptions {
  lang: Language;
  planTitle?: string;
  priceLabel?: string;
  userEmail?: string | null;
}

/**
 * Builds a pre-filled `https://wa.me/212701217861?text=...` URL so a user can
 * order or activate a subscription in one tap, automatically carrying the
 * chosen plan, price, and account email in their active language.
 */
export function buildBillingWhatsAppUrl({
  lang,
  planTitle,
  priceLabel,
  userEmail,
}: BillingWhatsAppOptions): string {
  const email = userEmail?.trim();
  const planPart =
    planTitle && priceLabel
      ? `${planTitle} (${priceLabel})`
      : planTitle ?? "";

  let message: string;
  switch (lang) {
    case "ar":
      message = planPart
        ? `مرحباً فريق AusbildungsWeg، أريد الاشتراك وتفعيل باقة ${planPart}.${email ? ` بريد حسابي: ${email}` : ""}`
        : `مرحباً فريق AusbildungsWeg، أريد الاستفسار عن الباقات وتفعيل اشتراكي.${email ? ` بريد حسابي: ${email}` : ""}`;
      break;
    case "de":
      message = planPart
        ? `Hallo AusbildungsWeg-Team, ich möchte das Paket ${planPart} kaufen und aktivieren.${email ? ` Meine Konto-E-Mail: ${email}` : ""}`
        : `Hallo AusbildungsWeg-Team, ich möchte ein Paket kaufen und mein Konto aktivieren.${email ? ` Meine Konto-E-Mail: ${email}` : ""}`;
      break;
    case "fr":
      message = planPart
        ? `Bonjour l'équipe AusbildungsWeg, je souhaite acheter et activer le forfait ${planPart}.${email ? ` E-mail de mon compte : ${email}` : ""}`
        : `Bonjour l'équipe AusbildungsWeg, je souhaite souscrire à un forfait et activer mon compte.${email ? ` E-mail de mon compte : ${email}` : ""}`;
      break;
    default:
      message = planPart
        ? `Hello AusbildungsWeg team, I would like to purchase and activate the ${planPart} plan.${email ? ` My account email: ${email}` : ""}`
        : `Hello AusbildungsWeg team, I would like to subscribe and activate a plan on my account.${email ? ` My account email: ${email}` : ""}`;
      break;
  }

  return `https://wa.me/${BILLING_WHATSAPP_NUMBER_E164}?text=${encodeURIComponent(message)}`;
}
