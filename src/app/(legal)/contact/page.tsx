import { getRequestLang } from "@/lib/i18n/server";
import { ContactHub } from "@/components/contact-hub";
import { CONTACT_EMAIL, LEGAL_DOCS } from "@/lib/legal";

export async function generateMetadata() {
  const lang = await getRequestLang();
  const doc = LEGAL_DOCS.contact;
  return { title: doc.title[lang], description: doc.intro[lang] };
}

export default async function ContactPage() {
  const lang = await getRequestLang();
  return (
    <ContactHub
      doc={LEGAL_DOCS.contact}
      lang={lang}
      email={CONTACT_EMAIL}
    />
  );
}
