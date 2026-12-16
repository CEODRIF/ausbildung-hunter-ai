"use client";

import Link from "next/link";
import {
  ArrowLeft,
  Compass,
  FileText,
  Send,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { useI18n } from "@/lib/i18n";
import type { Language } from "@/lib/i18n/dictionaries";
import { BrandLogo } from "@/components/brand-logo";
import { LanguageSwitcher } from "@/components/language-switcher";
import { ThemeSwitcher } from "@/components/theme-switcher";
import { LEGAL_ORDER, LEGAL_ROUTES, type LegalSlug } from "@/lib/legal";

const LEGAL_KEY: Record<LegalSlug, `legal.${string}`> = {
  privacy: "legal.privacyPolicy",
  terms: "legal.termsOfService",
  cookies: "legal.cookiePolicy",
  "ai-usage": "legal.aiUsage",
  "data-deletion": "legal.dataDeletion",
  contact: "legal.contact",
};

const PANEL_COPY: Record<
  Language,
  {
    badge: string;
    home: string;
    trust: string;
    features: { title: string; desc: string }[];
  }
> = {
  de: {
    badge: "Ausbildung & Karriere in Deutschland",
    home: "Startseite",
    trust: "Verschlüsselt · Privater Arbeitsbereich",
    features: [
      {
        title: "Passende Stellen schneller finden",
        desc: "Durchsuchen Sie Ausbildungsplätze und Jobs gezielt nach Beruf und Region.",
      },
      {
        title: "Lebenslauf & Anschreiben nach Maß",
        desc: "Erstellen Sie professionelle Unterlagen nach deutschem Standard in Minuten.",
      },
      {
        title: "Bewerbungen klar im Blick behalten",
        desc: "Verwalten, prüfen und versenden Sie Ihre Bewerbungen an einem ruhigen Ort.",
      },
    ],
  },
  en: {
    badge: "Apprenticeships & Careers in Germany",
    home: "Home",
    trust: "Encrypted · Private Workspace",
    features: [
      {
        title: "Find matching opportunities faster",
        desc: "Search apprenticeships and jobs across Germany by role and region.",
      },
      {
        title: "Tailored CVs & cover letters",
        desc: "Create polished German-standard application documents in minutes.",
      },
      {
        title: "Keep every application organized",
        desc: "Prepare, review, and send your applications from one calm workspace.",
      },
    ],
  },
  fr: {
    badge: "Alternance & Carrières en Allemagne",
    home: "Accueil",
    trust: "Chiffré · Espace privé",
    features: [
      {
        title: "Trouvez les bonnes offres plus vite",
        desc: "Recherchez des places d'alternance et emplois par métier et région.",
      },
      {
        title: "CV & lettres de motivation sur mesure",
        desc: "Préparez des dossiers conformes aux standards allemands en quelques minutes.",
      },
      {
        title: "Suivez vos candidatures facilement",
        desc: "Organisez, vérifiez et envoyez vos candidatures depuis un espace clair.",
      },
    ],
  },
  ar: {
    badge: "التدريب المهني والعمل في ألمانيا",
    home: "الرئيسية",
    trust: "اتصال مشفّر · مساحة عمل خاصة",
    features: [
      {
        title: "اعثر على الفرص المناسبة بسهولة",
        desc: "ابحث عن عروض الأوسبيلدونغ والوظائف في ألمانيا حسب التخصص والمدينة.",
      },
      {
        title: "سيرة ذاتية ورسالة تحفيزية احترافية",
        desc: "أنشئ ملفات تقديم مخصصة وفق المعايير الألمانية خلال دقائق.",
      },
      {
        title: "تنظيم وإرسال طلباتك من مكان واحد",
        desc: "جهّز وراجع وأرسل طلبات التقديم وتابع حالتها بكل سلاسة.",
      },
    ],
  },
};

const FEATURE_ICONS = [Compass, FileText, Send] as const;

/**
 * Redesigned Auth screen layout:
 *  - Left: rich midnight brand showcase with 3 concrete value highlights
 *  - Right: full-height flex column with top utility bar (Home + Language + Theme),
 *    optional Login/Register segmented tab switcher, elevated auth card, and
 *    clean single-row legal links (no cramped narrow footer or duplicate copyright).
 */
export function AuthShell({
  children,
  title,
  subtitle,
  mode,
}: {
  children: React.ReactNode;
  title: string;
  subtitle: string;
  mode?: "login" | "register";
}) {
  const { t, lang } = useI18n();
  const panel = PANEL_COPY[lang];
  const year = new Date().getFullYear();

  return (
    <main className="grid min-h-screen bg-surface-2/45 lg:grid-cols-[0.95fr_1.05fr]">
      {/* Brand showcase panel (desktop) */}
      <section className="relative hidden overflow-hidden bg-[#070d19] px-10 py-10 text-white lg:flex lg:flex-col lg:justify-between xl:px-16 xl:py-12">
        {/* Ambient architectural glow & subtle dot grid */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -end-28 -top-24 h-[460px] w-[460px] rounded-full bg-accent/20 blur-[110px]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-32 -start-24 h-[380px] w-[380px] rounded-full bg-sky-500/10 blur-[100px]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.07]"
          style={{
            backgroundImage:
              "radial-gradient(circle at 1px 1px, rgba(255,255,255,0.85) 1px, transparent 0)",
            backgroundSize: "26px 26px",
          }}
        />

        {/* Brand header */}
        <div className="relative flex items-center justify-between gap-4">
          <BrandLogo tone="light" size={34} />
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.06] px-3 py-1 text-[11px] font-semibold tracking-wide text-slate-200 backdrop-blur-sm">
            <Sparkles className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
            <span>{panel.badge}</span>
          </span>
        </div>

        {/* Center pitch + value cards */}
        <div className="relative my-auto max-w-lg py-10">
          <h2 className="text-3xl font-extrabold leading-[1.12] tracking-[-0.035em] text-white xl:text-[40px]">
            {t("auth.pitchTitle")}
          </h2>
          <p className="mt-4 max-w-md text-[15px] leading-7 text-slate-300/90">
            {t("auth.pitchBody")}
          </p>

          <div className="mt-8 space-y-3">
            {panel.features.map((item, idx) => {
              const Icon = FEATURE_ICONS[idx];
              return (
                <div
                  key={idx}
                  className="flex items-start gap-3.5 rounded-2xl border border-white/[0.09] bg-white/[0.045] p-4 backdrop-blur-sm transition-colors hover:border-white/15 hover:bg-white/[0.065]"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent/20 text-sky-300 ring-1 ring-accent/30">
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-white">{item.title}</p>
                    <p className="mt-0.5 text-xs leading-5 text-slate-300/80">
                      {item.desc}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Bottom brand footer */}
        <div className="relative flex items-center justify-between gap-4 border-t border-white/10 pt-5 text-xs text-slate-400">
          <span>© {year} AusbildungsWeg</span>
          <span className="inline-flex items-center gap-1.5 text-slate-300/85">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
            <span>{panel.trust}</span>
          </span>
        </div>
      </section>

      {/* Form column */}
      <section className="flex min-h-screen flex-col justify-between px-4 py-5 sm:px-8 sm:py-6">
        {/* Top utility bar */}
        <div className="mx-auto flex w-full max-w-md items-center justify-between gap-2 lg:max-w-[460px]">
          <div className="flex items-center gap-2">
            <div className="lg:hidden">
              <BrandLogo size={30} />
            </div>
            <Link
              href="/"
              className="hidden h-9 items-center gap-1.5 rounded-xl border border-line-strong bg-surface px-3 text-xs font-semibold text-muted transition-colors hover:bg-surface-2 hover:text-ink lg:inline-flex"
            >
              <ArrowLeft
                className="h-3.5 w-3.5 rtl:rotate-180"
                aria-hidden="true"
              />
              <span>{panel.home}</span>
            </Link>
          </div>
          <div className="flex items-center gap-2">
            <LanguageSwitcher />
            <ThemeSwitcher />
          </div>
        </div>

        {/* Centered elevated auth card */}
        <div className="mx-auto my-8 w-full max-w-md lg:max-w-[460px]">
          <div className="rounded-3xl border border-line bg-surface p-6 card-shadow sm:p-8">
            {mode && (
              <div
                role="tablist"
                className="mb-6 grid grid-cols-2 gap-1 rounded-2xl border border-line bg-surface-2/75 p-1"
              >
                <Link
                  href="/login"
                  role="tab"
                  aria-selected={mode === "login"}
                  className={`flex h-9 items-center justify-center rounded-xl text-xs font-bold transition-all sm:text-sm ${
                    mode === "login"
                      ? "bg-surface text-ink shadow-sm ring-1 ring-line"
                      : "text-muted hover:text-ink"
                  }`}
                >
                  {t("auth.form.signIn")}
                </Link>
                <Link
                  href="/register"
                  role="tab"
                  aria-selected={mode === "register"}
                  className={`flex h-9 items-center justify-center rounded-xl text-xs font-bold transition-all sm:text-sm ${
                    mode === "register"
                      ? "bg-surface text-ink shadow-sm ring-1 ring-line"
                      : "text-muted hover:text-ink"
                  }`}
                >
                  {t("auth.form.createAccount")}
                </Link>
              </div>
            )}

            <div className="mb-6">
              <h1 className="text-2xl font-extrabold tracking-[-0.03em] text-ink sm:text-[28px]">
                {title}
              </h1>
              <p className="mt-1.5 text-sm leading-6 text-muted">{subtitle}</p>
            </div>

            {children}
          </div>
        </div>

        {/* Clean compact legal links bar */}
        <footer className="mx-auto w-full max-w-md border-t border-line/70 pt-4 text-center lg:max-w-[460px]">
          <nav aria-label={t("legal.footerSection")}>
            <ul className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-[11px] font-medium text-faint">
              {LEGAL_ORDER.map((slug) => (
                <li key={slug}>
                  <Link
                    href={LEGAL_ROUTES[slug]}
                    className="transition-colors hover:text-accent"
                  >
                    {t(LEGAL_KEY[slug])}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          <p className="mt-2 text-[11px] text-faint/80 lg:hidden">
            © {year} AusbildungsWeg
          </p>
        </footer>
      </section>
    </main>
  );
}
