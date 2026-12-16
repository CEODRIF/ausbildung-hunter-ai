"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Cookie,
  FileText,
  Mail,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { LEGAL_ORDER, LEGAL_ROUTES, type LegalSlug } from "@/lib/legal";

const LABEL_KEY: Record<LegalSlug, `legal.${string}`> = {
  privacy: "legal.privacyPolicy",
  terms: "legal.termsOfService",
  cookies: "legal.cookiePolicy",
  "ai-usage": "legal.aiUsage",
  "data-deletion": "legal.dataDeletion",
  contact: "legal.contact",
};

const SLUG_ICON: Record<LegalSlug, typeof ShieldCheck> = {
  privacy: ShieldCheck,
  terms: FileText,
  cookies: Cookie,
  "ai-usage": Sparkles,
  "data-deletion": Trash2,
  contact: Mail,
};

/**
 * Horizontal Trust & Support switcher bar shown beneath the legal header.
 * Allows effortless 1-click navigation between all six public pages on both
 * desktop and mobile (with horizontal scroll and RTL logical styling).
 */
export function LegalNav() {
  const pathname = usePathname();
  const { t } = useI18n();

  return (
    <div className="border-b border-line bg-surface/75 backdrop-blur-sm">
      <div className="mx-auto w-full max-w-6xl px-4 sm:px-6">
        <nav
          aria-label={t("legal.footerSection")}
          className="flex items-center gap-1.5 overflow-x-auto py-2.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {LEGAL_ORDER.map((slug) => {
            const href = LEGAL_ROUTES[slug];
            const active = pathname === href;
            const Icon = SLUG_ICON[slug];
            return (
              <Link
                key={slug}
                href={href}
                aria-current={active ? "page" : undefined}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-all focus:outline-none focus-visible:ring-4 focus-visible:ring-accent/15 sm:text-[13px] ${
                  active
                    ? "bg-accent text-white shadow-sm"
                    : "text-muted hover:bg-surface-2 hover:text-ink"
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{t(LABEL_KEY[slug])}</span>
              </Link>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
