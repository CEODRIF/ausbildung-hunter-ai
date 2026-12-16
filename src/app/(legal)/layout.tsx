import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { LanguageSwitcher } from "@/components/language-switcher";
import { LegalFooter } from "@/components/legal-footer";
import { LegalNav } from "@/components/legal-nav";
import { ThemeSwitcher } from "@/components/theme-switcher";
import { getServerT } from "@/lib/i18n/server";

/**
 * Layout for the six public legal & support pages (/privacy, /terms,
 * /cookies, /ai-usage, /data-deletion, /contact).
 *
 * Public (no auth required), responsive, RTL-native, with language/theme
 * controls and a unified Trust & Support navigation strip.
 */
export default async function LegalLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const t = await getServerT();

  return (
    <div className="flex min-h-screen flex-col bg-surface-2/45">
      <header className="sticky top-0 z-40 border-b border-line bg-surface/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <BrandLogo size={30} />
          <div className="flex items-center gap-2">
            <LanguageSwitcher />
            <ThemeSwitcher />
            <Link
              href="/dashboard"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-line-strong bg-surface px-3 text-xs font-semibold text-ink transition-colors hover:border-accent/40 hover:bg-accent-soft/50 hover:text-accent focus:outline-none focus-visible:ring-4 focus-visible:ring-accent/15 sm:px-3.5 sm:text-sm"
            >
              <span>{t("legal.backToApp")}</span>
              <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </header>

      <LegalNav />

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 sm:py-10 lg:py-12">
        {children}
      </main>

      <LegalFooter variant="full" />
    </div>
  );
}
