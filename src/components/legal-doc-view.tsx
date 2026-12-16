import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Cookie,
  FileText,
  Mail,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import type { Language, LegalDoc, LegalSlug } from "@/lib/legal";

const SLUG_ICON: Record<LegalSlug, typeof ShieldCheck> = {
  privacy: ShieldCheck,
  terms: FileText,
  cookies: Cookie,
  "ai-usage": Sparkles,
  "data-deletion": Trash2,
  contact: Mail,
};

const QUICK_HELP_COPY: Record<
  Language,
  { title: string; body: string; cta: string }
> = {
  de: {
    title: "Noch Fragen?",
    body: "Unser Team hilft Ihnen direkt per E-Mail weiter.",
    cta: "Kontakt aufnehmen",
  },
  en: {
    title: "Still have questions?",
    body: "Our team is happy to help directly by email.",
    cta: "Contact support",
  },
  fr: {
    title: "D'autres questions ?",
    body: "Notre équipe vous répond directement par e-mail.",
    cta: "Nous contacter",
  },
  ar: {
    title: "هل لديك استفسار آخر؟",
    body: "فريقنا جاهز لمساعدتك مباشرة عبر البريد الإلكتروني.",
    cta: "تواصل معنا",
  },
};

/**
 * Server-rendered Trust Center document view:
 *  - Modern hero header with icon badge, eyebrow, h1, intro, and key highlight pills
 *  - Sticky numbered table of contents (desktop) + collapsible <details> (mobile)
 *  - Clean card-based sections with logical RTL properties and clear CTA buttons
 */
export function LegalDocView({
  doc,
  lang,
  tocLabel,
  tocAriaLabel,
  emailLabel,
}: {
  doc: LegalDoc;
  lang: Language;
  tocLabel: string;
  tocAriaLabel: string;
  emailLabel: string;
}) {
  const HeroIcon = SLUG_ICON[doc.slug];
  const quickHelp = QUICK_HELP_COPY[lang];

  return (
    <div className="space-y-8">
      {/* Hero Banner Card */}
      <section className="relative overflow-hidden rounded-3xl border border-line bg-surface p-6 card-shadow sm:p-8 lg:p-10">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -end-20 -top-20 h-60 w-60 rounded-full bg-accent/10 blur-3xl"
        />
        <div className="relative">
          <div className="flex flex-wrap items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-accent-soft text-accent ring-1 ring-accent/20">
              <HeroIcon className="h-5 w-5" aria-hidden="true" />
            </span>
            {doc.eyebrow && (
              <span className="inline-flex items-center rounded-full border border-accent/20 bg-accent-soft/70 px-3 py-1 text-xs font-bold tracking-wide text-accent">
                {doc.eyebrow[lang]}
              </span>
            )}
          </div>

          <h1 className="mt-5 text-2xl font-extrabold tracking-[-0.03em] text-ink sm:text-4xl">
            {doc.title[lang]}
          </h1>
          <p className="mt-3 max-w-3xl text-[15px] leading-7 text-muted sm:text-base">
            {doc.intro[lang]}
          </p>

          {doc.highlights && doc.highlights.length > 0 && (
            <div className="mt-6 flex flex-wrap gap-2">
              {doc.highlights.map((item, idx) => (
                <span
                  key={idx}
                  className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface-2/80 px-3 py-1.5 text-xs font-semibold text-ink-soft"
                >
                  <CheckCircle2
                    className="h-3.5 w-3.5 shrink-0 text-accent"
                    aria-hidden="true"
                  />
                  <span>{item[lang]}</span>
                </span>
              ))}
            </div>
          )}

          {doc.contactEmail && (
            <div className="mt-6 inline-flex flex-wrap items-center gap-3 rounded-2xl border border-accent/25 bg-accent-soft/50 px-4 py-3">
              <span className="text-xs font-bold uppercase tracking-wider text-accent">
                {emailLabel}
              </span>
              <a
                href={`mailto:${doc.contactEmail}`}
                className="break-all text-sm font-bold text-ink underline-offset-4 hover:text-accent hover:underline sm:text-base"
              >
                {doc.contactEmail}
              </a>
            </div>
          )}
        </div>
      </section>

      {/* Body Grid */}
      <div className="grid gap-6 lg:grid-cols-[248px_minmax(0,1fr)] lg:gap-8">
        {/* Desktop Sticky Table of Contents */}
        <aside className="hidden lg:block">
          <div className="sticky top-24 space-y-4">
            <nav
              aria-label={tocAriaLabel}
              className="rounded-2xl border border-line bg-surface p-4 card-shadow"
            >
              <p className="mb-3 px-2 text-[11px] font-bold uppercase tracking-wider text-faint">
                {tocLabel}
              </p>
              <ul className="space-y-1">
                {doc.sections.map((section, idx) => (
                  <li key={section.id}>
                    <a
                      href={`#${section.id}`}
                      className="group flex items-start gap-2.5 rounded-xl px-2.5 py-2 text-[13px] leading-5 text-muted transition-colors hover:bg-surface-2 hover:text-ink focus:outline-none focus-visible:ring-4 focus-visible:ring-accent/15"
                    >
                      <span className="mt-0.5 text-[11px] font-bold tabular-nums text-faint group-hover:text-accent">
                        {String(idx + 1).padStart(2, "0")}
                      </span>
                      <span className="font-medium">{section.title[lang]}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </nav>

            {doc.slug !== "contact" && (
              <div className="rounded-2xl border border-line bg-surface p-4 card-shadow">
                <div className="flex items-center gap-2 text-ink">
                  <Mail className="h-4 w-4 text-accent" aria-hidden="true" />
                  <p className="text-sm font-bold">{quickHelp.title}</p>
                </div>
                <p className="mt-1.5 text-xs leading-5 text-muted">
                  {quickHelp.body}
                </p>
                <Link
                  href="/contact"
                  className="mt-3 inline-flex items-center gap-1.5 text-xs font-bold text-accent hover:underline"
                >
                  <span>{quickHelp.cta}</span>
                  <ArrowRight className="h-3.5 w-3.5 rtl:rotate-180" aria-hidden="true" />
                </Link>
              </div>
            )}
          </div>
        </aside>

        {/* Sections Column */}
        <article className="min-w-0 space-y-5">
          {/* Mobile Collapsible TOC */}
          <details className="group rounded-2xl border border-line bg-surface card-shadow lg:hidden">
            <summary className="flex cursor-pointer select-none list-none items-center justify-between px-5 py-3.5 text-sm font-bold text-ink [&::-webkit-details-marker]:hidden">
              <span>{tocLabel}</span>
              <ChevronDown
                className="h-4 w-4 text-muted transition-transform group-open:rotate-180"
                aria-hidden="true"
              />
            </summary>
            <ul className="space-y-1 border-t border-line p-3">
              {doc.sections.map((section, idx) => (
                <li key={section.id}>
                  <a
                    href={`#${section.id}`}
                    className="flex items-start gap-2.5 rounded-xl px-2.5 py-2 text-[13px] leading-5 text-muted hover:bg-surface-2 hover:text-ink"
                  >
                    <span className="mt-0.5 text-[11px] font-bold tabular-nums text-faint">
                      {String(idx + 1).padStart(2, "0")}
                    </span>
                    <span className="font-medium">{section.title[lang]}</span>
                  </a>
                </li>
              ))}
            </ul>
          </details>

          {doc.sections.map((section, idx) => (
            <section
              key={section.id}
              id={section.id}
              className="scroll-mt-24 rounded-2xl border border-line bg-surface p-5 card-shadow sm:p-7"
            >
              <div className="flex items-center gap-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-xs font-bold tabular-nums text-accent">
                  {String(idx + 1).padStart(2, "0")}
                </span>
                <h2 className="text-lg font-bold tracking-[-0.02em] text-ink sm:text-xl">
                  {section.title[lang]}
                </h2>
              </div>

              {section.p?.map((paragraph, i) => (
                <p
                  key={i}
                  className="mt-3.5 text-[15px] leading-7 text-ink-soft"
                >
                  {paragraph[lang]}
                </p>
              ))}

              {section.li && (
                <ul className="mt-4 space-y-2.5">
                  {section.li.map((bullet, i) => (
                    <li
                      key={i}
                      className="flex items-start gap-3 rounded-xl bg-surface-2/55 px-3.5 py-2.5 text-[14.5px] leading-6 text-ink-soft sm:text-[15px] sm:leading-7"
                    >
                      <span
                        aria-hidden="true"
                        className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent"
                      />
                      <span>{bullet[lang]}</span>
                    </li>
                  ))}
                </ul>
              )}

              {section.pAfter?.map((paragraph, i) => (
                <p
                  key={`after-${i}`}
                  className="mt-3.5 text-[15px] leading-7 text-ink-soft"
                >
                  {paragraph[lang]}
                </p>
              ))}

              {section.to && section.toLabel && (
                <div className="mt-5">
                  <Link
                    href={section.to}
                    className="inline-flex items-center gap-2 rounded-xl border border-accent/25 bg-accent-soft/60 px-4 py-2 text-sm font-semibold text-accent transition-colors hover:bg-accent hover:text-white focus:outline-none focus-visible:ring-4 focus-visible:ring-accent/15"
                  >
                    <span>{section.toLabel[lang]}</span>
                    <ArrowRight
                      className="h-4 w-4 rtl:rotate-180"
                      aria-hidden="true"
                    />
                  </Link>
                </div>
              )}
            </section>
          ))}
        </article>
      </div>
    </div>
  );
}
