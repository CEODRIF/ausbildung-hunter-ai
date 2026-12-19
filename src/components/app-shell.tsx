"use client";

/**
 * Global authenticated shell — Premium 2026 layout:
 *
 *  - Desktop (lg+): fixed full-height SIDEBAR on the logical start edge
 *    (brand, ALL navigation sections, language/theme switchers) + a slim
 *    sticky utility bar in the content area (page title, sidebar collapse
 *    toggle, notifications, profile). The content column offsets with a
 *    matching logical margin, so Arabic mirrors the whole layout.
 *  - Mobile / tablet (<lg): compact floating bottom navigation (Dashboard,
 *    Discover, Applications, AI, More) + the full off-canvas drawer for
 *    everything + the floating glass top bar with brand and switchers.
 *
 *  One navigation model (NAV_SECTIONS + NavSectionList) is shared by the
 *  sidebar and the drawer — no duplicated item lists. All colors come from
 *  the design tokens; layout uses logical properties (start/end, ps/pe,
 *  ms/me) so Arabic (dir=rtl) mirrors automatically.
 */
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BarChart3,
  Bell,
  Bookmark,
  BookOpen,
  Briefcase,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Clock,
  CornerUpLeft,
  type LucideIcon,
  Download,
  ExternalLink,
  FileText,
  Folder,
  Globe,
  Home,
  IdCard,
  Image as ImageIcon,
  LayoutGrid,
  Lock,
  LogOut,
  Mail,
  Menu,
  Monitor,
  Moon,
  MoreHorizontal,
  MessageCircle,
  Music2,
  Paperclip,
  PanelLeftClose,
  PanelLeftOpen,
  PenLine,
  Pin,
  Plus,
  RotateCw,
  ScanLine,
  Search,
  Send,
  Settings,
  Share2,
  Shield,
  Sparkles,
  Square,
  Sun,
  Target,
  Trash2,
  Upload,
  User,
  Users,
  Wand2,
  X,
} from "lucide-react";
import type { Profile } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { Icon, type IconName } from "@/components/icon";
import { BrandLogo } from "@/components/brand-logo";
import { GradientMesh } from "@/components/ui/surfaces";
import { subscribeModalOpen } from "@/components/ui";
import { LegalFooter } from "@/components/legal-footer";
import { LanguageSwitcher } from "@/components/language-switcher";
import { ThemeSwitcher } from "@/components/theme-switcher";
import { ProfileMenu } from "@/components/profile-menu";

export { Icon } from "@/components/icon"; // compat re-export

// ---------------------------------------------------------------------------
// Navigation model (sections + items; i18n label keys, canonical icons)
// ---------------------------------------------------------------------------

interface NavItem {
  labelKey: string;
  href: string;
  icon: IconName;
  soon?: boolean;
}

interface NavSection {
  titleKey: string;
  items: NavItem[];
}

const NAV_SECTIONS: NavSection[] = [
  {
    titleKey: "nav.workspace",
    items: [
      { labelKey: "nav.dashboard", href: "/dashboard", icon: "grid" },
      { labelKey: "nav.opportunities", href: "/opportunities", icon: "target" },
      {
        labelKey: "nav.bewerbungScanner",
        href: "/bewerbung-scanner",
        icon: "scan",
      },
      { labelKey: "nav.autoBewerb", href: "/auto-bewerb", icon: "send" },
      {
        labelKey: "nav.savedOpportunities",
        href: "/opportunities/saved",
        icon: "bookmark",
      },
    ],
  },
  {
    titleKey: "nav.tools",
    items: [
      { labelKey: "nav.emailAssistant", href: "/settings/email", icon: "mail" },
      { labelKey: "nav.templates", href: "/dashboard/templates", icon: "file" },
      { labelKey: "nav.coverLetter", href: "/dashboard/cover-letter", icon: "send" },
      { labelKey: "nav.deckblattStudio", href: "/dashboard/deckblatt", icon: "spark" },
    ],
  },
  {
    titleKey: "nav.account",
    items: [
      { labelKey: "nav.profile", href: "/settings/profile", icon: "user" },
      // HIDDEN FROM NAVIGATION (product decision, 2026-11): the Settings
      // entry (/settings/usage) is no longer listed; the page itself remains
      // reachable by direct URL, as do the other /settings/* routes.
      { labelKey: "nav.billing", href: "/settings/billing", icon: "idCard" },
      { labelKey: "nav.mcpConnect", href: "/settings/mcp", icon: "globe" },
    ],
  },
];

/** Canonical icon set for the shell (lucide, 1.8 stroke to match Icon). */
const LUCIDE: Record<IconName, LucideIcon> = {
  grid: LayoutGrid,
  search: Search,
  bookmark: Bookmark,
  file: FileText,
  folder: Folder,
  settings: Settings,
  help: CircleHelp,
  menu: Menu,
  more: MoreHorizontal,
  bell: Bell,
  mail: Mail,
  spark: Sparkles,
  user: User,
  users: Users,
  scan: ScanLine,
  edit: PenLine,
  send: Send,
  activity: Activity,
  target: Target,
  briefcase: Briefcase,
  plus: Plus,
  paperclip: Paperclip,
  arrowUp: ArrowUp,
  stop: Square,
  x: X,
  image: ImageIcon,
  alert: AlertTriangle,
  arrowLeft: ArrowLeft,
  arrowRight: ArrowRight,
  arrow: ArrowRight,
  chevron: ChevronDown,
  chevronLeft: ChevronLeft,
  chevronRight: ChevronRight,
  check: Check,
  sun: Sun,
  moon: Moon,
  monitor: Monitor,
  globe: Globe,
  external: ExternalLink,
  trash: Trash2,
  download: Download,
  upload: Upload,
  lock: Lock,
  clock: Clock,
  refresh: RotateCw,
  logout: LogOut,
  chart: BarChart3,
  book: BookOpen,
   home: Home,
   idCard: IdCard,
    reply: CornerUpLeft,
    shield: Shield,
    pin: Pin,
    wand: Wand2,
  // Brand marks: the shell never renders these — the profile social tiles
  // use the filled official glyphs from the Icon component. These are
  // stroke-set placeholders that keep the Record exhaustive.
  whatsapp: MessageCircle,
  instagram: Share2,
  tiktok: Music2,
};

/** Mobile floating bottom bar: the 4 most-used destinations + More. */
const MOBILE_NAV: NavItem[] = [
  { labelKey: "nav.dashboard", href: "/dashboard", icon: "grid" },
  { labelKey: "nav.opportunities", href: "/opportunities", icon: "target" },
  { labelKey: "nav.autoBewerb", href: "/auto-bewerb", icon: "send" },
  { labelKey: "nav.savedOpportunities", href: "/opportunities/saved", icon: "bookmark" },
];

// ---------------------------------------------------------------------------
// Route → header title/subtitle (i18n keys)
// ---------------------------------------------------------------------------

interface PageHeading {
  titleKey: string;
  subtitleKey: string;
}

const PAGE_HEADINGS: Array<{ match: (pathname: string) => boolean; heading: PageHeading }> = [
  {
    match: (p) => p === "/dashboard/templates",
    heading: { titleKey: "pages.templates.title", subtitleKey: "pages.templates.subtitle" },
  },
  {
    match: (p) => p === "/dashboard/cover-letter",
    heading: { titleKey: "pages.coverLetter.title", subtitleKey: "pages.coverLetter.subtitle" },
  },
  {
    match: (p) => p === "/dashboard/deckblatt",
    heading: {
      titleKey: "pages.deckblattStudio.title",
      subtitleKey: "pages.deckblattStudio.subtitle",
    },
  },
  {
    match: (p) => p === "/dashboard" || p.startsWith("/dashboard/"),
    heading: { titleKey: "pages.dashboard.title", subtitleKey: "pages.dashboard.subtitle" },
  },
  {
    match: (p) => p === "/opportunities/saved" || p.startsWith("/opportunities/saved/"),
    heading: { titleKey: "pages.opportunitiesSaved.title", subtitleKey: "pages.opportunitiesSaved.subtitle" },
  },
  {
    match: (p) => p.startsWith("/opportunities/"),
    heading: { titleKey: "pages.opportunityDetail.title", subtitleKey: "pages.opportunityDetail.subtitle" },
  },
  {
    match: (p) => p === "/opportunities",
    heading: { titleKey: "pages.opportunities.title", subtitleKey: "pages.opportunities.subtitle" },
  },
  {
    match: (p) => p === "/bewerbung-scanner" || p.startsWith("/bewerbung-scanner/"),
    heading: { titleKey: "pages.scanner.title", subtitleKey: "pages.scanner.subtitle" },
  },
  {
    match: (p) => p === "/auto-bewerb" || p.startsWith("/auto-bewerb/"),
    heading: { titleKey: "pages.autoBewerb.title", subtitleKey: "pages.autoBewerb.subtitle" },
  },
  {
    match: (p) => p === "/settings/email" || p.startsWith("/settings/email/"),
    heading: { titleKey: "pages.settingsEmail.title", subtitleKey: "pages.settingsEmail.subtitle" },
  },
  {
    match: (p) => p === "/settings/profile" || p.startsWith("/settings/profile/"),
    heading: { titleKey: "pages.settingsProfile.title", subtitleKey: "pages.settingsProfile.subtitle" },
  },
  {
    match: (p) => p === "/settings/usage" || p.startsWith("/settings/usage/"),
    heading: { titleKey: "pages.settingsUsage.title", subtitleKey: "pages.settingsUsage.subtitle" },
  },
  {
    match: (p) => p === "/settings/data" || p.startsWith("/settings/data/"),
    heading: { titleKey: "pages.settingsData.title", subtitleKey: "pages.settingsData.subtitle" },
  },
  {
    match: (p) => p === "/settings/billing" || p.startsWith("/settings/billing/"),
    heading: { titleKey: "pages.settingsBilling.title", subtitleKey: "pages.settingsBilling.subtitle" },
  },
  {
    match: (p) => p === "/settings/mcp" || p.startsWith("/settings/mcp/"),
    heading: { titleKey: "pages.settingsMcp.title", subtitleKey: "pages.settingsMcp.subtitle" },
  },
  {
    match: (p) => p === "/settings" || p.startsWith("/settings/"),
    heading: { titleKey: "pages.settings.title", subtitleKey: "pages.settings.subtitle" },
  },
];

function isActive(pathname: string, href: string): boolean {
  if (href === "/dashboard") return pathname === href || pathname.startsWith(`${href}/`);
  return pathname === href || pathname.startsWith(`${href}/`);
}

// ---------------------------------------------------------------------------
// Secondary navigation list (drawer + "More" menu)
// ---------------------------------------------------------------------------

const NAV_COLLAPSED_KEY = "aha:navCollapsed";

/** Module-level dedupe set so hover/touch prefetch runs once per route per session. */
const prefetchedRoutes = new Set<string>();

/**
 * Shared section list — rendered by BOTH the mobile drawer and the desktop
 * sidebar (one navigation model, two surfaces). `collapsed` switches to the
 * icon-only rail (labels become tooltips) for the narrow desktop sidebar.
 */
function NavSectionList({
  sections,
  pathname,
  pendingHref,
  onNavigate,
  onStartNavigate,
  onWarmRoute,
  collapsed = false,
}: {
  sections: NavSection[];
  pathname: string;
  pendingHref: string | null;
  onNavigate: () => void;
  onStartNavigate: (href: string) => void;
  onWarmRoute: (href: string) => void;
  collapsed?: boolean;
}) {
  const { t } = useI18n();
  return (
    <div
      className={`flex-1 space-y-6 overflow-y-auto ${collapsed ? "px-2" : "px-3"} py-4`}
    >
      {sections.map((section, index) => (
        <div key={section.titleKey}>
          {index > 0 && (
            <div className={`mb-4 border-t border-line ${collapsed ? "mx-2" : "ms-1.5 me-4"}`} />
          )}
          {!collapsed && (
            <p className="mb-2 px-3 text-[10px] font-bold tracking-[0.16em] text-faint uppercase">
              {t(section.titleKey)}
            </p>
          )}
          <nav aria-label={t(section.titleKey)} className="space-y-0.5">
            {section.items.map((item) => {
              const label = t(item.labelKey);
              const active = !item.soon && isActive(pathname, item.href);
              const isPending = !item.soon && pendingHref === item.href;
              const highlighted = pendingHref ? isPending : active;
              const IconCmp = LUCIDE[item.icon];
              if (item.soon) {
                return (
                  <div
                    key={item.labelKey}
                    aria-disabled="true"
                    title={collapsed ? label : undefined}
                    className={`flex items-center gap-3 rounded-xl py-2.5 text-sm font-semibold text-faint ${
                      collapsed ? "justify-center px-0" : "px-3"
                    }`}
                  >
                    <IconCmp size={18} strokeWidth={1.8} className="shrink-0" />
                    {!collapsed && <span className="flex-1">{label}</span>}
                    {!collapsed && (
                      <span className="text-[9px] font-bold tracking-[0.08em] uppercase">
                        {t("nav.soon")}
                      </span>
                    )}
                  </div>
                );
              }
              return (
                <Link
                  key={item.labelKey}
                  href={item.href}
                  onMouseEnter={() => onWarmRoute(item.href)}
                  onFocus={() => onWarmRoute(item.href)}
                  onTouchStart={() => onWarmRoute(item.href)}
                  onClick={(e) => {
                    onNavigate();
                    if (
                      !e.defaultPrevented &&
                      e.button === 0 &&
                      !e.metaKey &&
                      !e.ctrlKey &&
                      !e.shiftKey &&
                      !e.altKey
                    ) {
                      onStartNavigate(item.href);
                    }
                  }}
                  aria-current={active ? "page" : undefined}
                  title={collapsed ? label : undefined}
                  className={`flex items-center gap-3 rounded-xl py-2.5 text-sm font-semibold transition-colors ${
                    collapsed ? "justify-center px-0" : "px-3"
                  } ${
                    highlighted
                      ? "bg-accent-soft text-accent"
                      : "text-muted hover:bg-surface-2 hover:text-ink"
                  }`}
                >
                  <IconCmp size={18} strokeWidth={1.8} className="shrink-0" />
                  {!collapsed && <span className="truncate flex-1">{label}</span>}
                  {!collapsed && isPending && (
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-accent"
                    />
                  )}
                </Link>
              );
            })}
          </nav>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Shell
// ---------------------------------------------------------------------------

export function AppShell({
  children,
  profile,
  topNotice,
  currentPlanLabel,
}: {
  children: React.ReactNode;
  profile?: Profile | null;
  currentPlanLabel?: string | null;
  /** Optional server-rendered notice rendered between the header and the
   *  main content (e.g. the trial-expired banner). Supplied by the
   *  authenticated layouts from SERVER data — never client state. */
  topNotice?: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { t } = useI18n();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  // While ANY <Modal> is open, the fixed glass bottom nav below is hidden
  // (display:none) and restored automatically when the last modal closes —
  // the modal portals to document.body (root-level stacking, z-50 > z-30)
  // and the nav must never overlap it or its pinned footer (see the modal-
  // open registry in @/components/ui).
  const [modalOpen, setModalOpen] = useState(false);
  useEffect(() => subscribeModalOpen(setModalOpen), []);
  // The Admin entry exists in the NAV DATA only for the platform admin — the
  // flag is the SERVER-computed profile field (stable session user id), never
  // CSS hiding, never a client claim. Ordinary users never receive the
  // section at all. The /admin routes stay gated by the billing-admin gate
  // (diagnoseAdminAccess) regardless.
  const sections = useMemo<NavSection[]>(() => {
    if (profile?.isPlatformAdmin === true) {
      return [
        ...NAV_SECTIONS,
        {
          titleKey: "nav.admin",
          items: [{ labelKey: "nav.admin", href: "/admin/users", icon: "shield" }],
        },
      ];
    }
    return NAV_SECTIONS;
  }, [profile]);
  const closeMobile = useCallback(() => setMobileOpen(false), []);

  const warmRoute = useCallback(
    (href: string) => {
      if (!href || href === pathname || prefetchedRoutes.has(href)) return;
      prefetchedRoutes.add(href);
      try {
        router.prefetch(href);
      } catch {
        /* ignore */
      }
    },
    [pathname, router],
  );

  const startNavigate = useCallback(
    (href: string) => {
      if (!href || isActive(pathname, href)) return;
      setPendingHref(href);
    },
    [pathname],
  );

  // Top-nav compact mode: icon-only links (labels hidden, tooltips on).
  // Persisted like the old sidebar state; server render starts expanded so
  // server + first client render agree.
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => {
    try {
      // Intentional post-hydration restore of the persisted nav state
      // (localStorage); the server render uses the expanded layout on purpose.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setCollapsed(window.localStorage.getItem(NAV_COLLAPSED_KEY) === "collapsed");
    } catch {
      /* ignore */
    }
  }, []);

  const toggleCollapsed = () => {
    setCollapsed((value) => {
      const next = !value;
      try {
        window.localStorage.setItem(NAV_COLLAPSED_KEY, next ? "collapsed" : "expanded");
      } catch {
        /* ignore */
      }
      return next;
    });
  };

  // Close the mobile drawer and clear optimistic nav bar on route change.
  useEffect(() => {
    // Intentional: reset transient UI state on navigation (route-driven).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMobileOpen(false);
    setPendingHref(null);
  }, [pathname]);

  // Safety auto-clear if a navigation was aborted or redirected back to the same path.
  useEffect(() => {
    if (!pendingHref) return;
    const timer = window.setTimeout(() => setPendingHref(null), 6000);
    return () => window.clearTimeout(timer);
  }, [pendingHref]);

  // Prevent background page scroll while the mobile drawer is open on iOS/Android.
  useEffect(() => {
    if (!mobileOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [mobileOpen]);

  const heading = PAGE_HEADINGS.find((entry) => entry.match(pathname))?.heading;

  return (
    <div className="app-shell-root min-h-screen bg-background">
      {/* Instant top navigation progress bar (0ms click feedback) */}
      {pendingHref && (
        <div
          role="progressbar"
          aria-busy="true"
          aria-label="Loading page"
          className="pointer-events-none fixed inset-x-0 top-0 z-50 h-[2.5px] overflow-hidden bg-accent/15"
        >
          <div className="h-full w-2/3 animate-pulse rounded-full bg-gradient-to-r from-accent via-sky-400 to-accent shadow-[0_0_10px_var(--color-accent)]" />
        </div>
      )}
      <GradientMesh />
      {/* ------------------------------------------------ desktop sidebar -- */}
      {/* lg+ only: fixed full-height rail on the logical start edge (left
          in LTR, right in RTL — `start-0` mirrors automatically). The
          content column offsets with a matching logical margin below.
          Same NavSectionList + switchers as the mobile drawer — one nav
          model, no duplicate items. z-30: above page content and the
          sticky header (z-20), below the mobile drawer (z-40) and modals
          (z-50). Hidden from print by the cv/cl-builder-active rules. */}
      <aside
        aria-label={t("nav.workspace")}
        className={`fixed inset-y-0 start-0 z-30 hidden flex-col border-e border-line bg-surface/85 backdrop-blur-xl transition-[width] duration-200 lg:flex ${
          collapsed ? "w-[84px]" : "w-[272px]"
        }`}
      >
        <div
          className={`flex h-16 shrink-0 items-center border-b border-line ${
            collapsed ? "justify-center px-2" : "gap-2 px-4"
          }`}
        >
          <BrandLogo
            variant={collapsed ? "mark" : "full"}
            size={30}
            href="/dashboard"
            wordmarkClassName="truncate"
          />
        </div>
        <NavSectionList
          sections={sections}
          pathname={pathname}
          pendingHref={pendingHref}
          onNavigate={() => {}}
          onStartNavigate={startNavigate}
          onWarmRoute={warmRoute}
          collapsed={collapsed}
        />
        {/* Same functional switchers as the drawer footer; dropUp because
            they sit at the bottom of a full-height rail. */}
        <div className="shrink-0 border-t border-line p-3">
          <div className={`flex items-center gap-1 ${collapsed ? "flex-col" : ""}`}>
            <span className={collapsed ? "flex" : "flex-1"}>
              <LanguageSwitcher dropUp compact={collapsed} />
            </span>
            <span>
              <ThemeSwitcher dropUp />
            </span>
          </div>
        </div>
      </aside>

      {/* Logical margin-inline-start mirrors for RTL automatically. */}
      <div
        className={`relative z-10 flex min-h-screen flex-col transition-[margin] duration-200 ${
          collapsed ? "lg:ms-[84px]" : "lg:ms-[272px]"
        }`}
      >
        {/* ------------------------------------------------ top bar -------- */}
        {/* One white pill: brand (phones) or page title (desktop) on the
            start edge, account controls on the end edge. */}
        <header
          className="sticky top-0 z-20 px-3 pt-3 sm:px-6 sm:pt-4"
          style={{ paddingTop: "max(0.75rem, env(safe-area-inset-top))" }}
        >
          <div className="mx-auto flex h-14 w-full max-w-7xl items-center justify-between gap-2 rounded-full border border-line bg-surface/95 ps-2.5 pe-2 shadow-[var(--shadow-card)] backdrop-blur-md">
            <div className="flex min-w-0 items-center gap-3">
              <span className="lg:hidden">
                <BrandLogo size={30} href="/dashboard" />
              </span>
              {heading && (
                <div className="hidden min-w-0 lg:block">
                  <h1 className="max-w-64 truncate text-sm font-bold text-ink">
                    {t(heading.titleKey)}
                  </h1>
                  <p className="max-w-64 truncate text-[11px] text-muted">
                    {t(heading.subtitleKey)}
                  </p>
                </div>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={toggleCollapsed}
                aria-label={collapsed ? t("nav.expand") : t("nav.collapse")}
                className="hidden h-9 w-9 items-center justify-center rounded-full text-muted transition-colors hover:bg-surface-2 hover:text-ink lg:flex"
              >
                {collapsed ? (
                  <PanelLeftOpen size={18} strokeWidth={1.8} />
                ) : (
                  <PanelLeftClose size={18} strokeWidth={1.8} />
                )}
              </button>
              <span className="hidden lg:block">
                <LanguageSwitcher compact />
              </span>
              <span className="hidden lg:block">
                <ThemeSwitcher />
              </span>
              {profile ? (
                <ProfileMenu
                  profile={profile}
                  currentPlanLabel={currentPlanLabel ?? null}
                />
              ) : (
                <span className="px-2 text-xs text-faint">
                  {t("account.accountFallback")}
                </span>
              )}
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                aria-label={t("nav.expand")}
                className="flex h-10 w-10 items-center justify-center rounded-full border border-line text-ink transition-colors hover:bg-surface-2 lg:hidden"
              >
                <Menu size={19} strokeWidth={1.9} />
              </button>
            </div>
          </div>
        </header>

        {/* ------------------------------------------------ notice --------- */}
        {/* Server-supplied, above the main content: the trial-expired banner
            lives here so it is prominent on every authenticated page while
            it applies, without touching the page's own layout. */}
        {topNotice}

        {/* ------------------------------------------------ content -------- */}
        {/* pb-28 keeps page content clear of the fixed bottom nav on phones;
            the footer wrapper below keeps its own padding because it sits
            after the main element and would otherwise be covered by the nav. */}
        <main className="flex-1 pb-28 lg:pb-0">
          {children}
        </main>
        <div className="pb-24 lg:pb-0">
          <LegalFooter variant="bar" />
        </div>
      </div>

      {/* ------------------------------------------------ mobile drawer ---- */}
      {mobileOpen && (
        <button
          className="fixed inset-0 z-30 bg-navy/45 lg:hidden dark:bg-black/60"
          aria-label={t("common.close")}
          onClick={closeMobile}
        />
      )}
      {/* Off-canvas drawer — mobile only. `hidden max-lg:flex` keeps it out
          of the desktop flow entirely (no content leak), while on phones it
          slides from the logical start edge (left LTR, right RTL). The fixed
          290px width + opaque bg-surface + z-40 keeps it inside the viewport
          above the scrim and the bottom nav. */}
      <aside
        className={`fixed inset-y-0 start-0 z-40 hidden max-lg:flex w-[290px] max-w-[calc(100vw-1.5rem)] flex-col border-e border-line bg-surface transition-transform duration-200 rounded-e-3xl ${
          mobileOpen
            ? "max-lg:translate-x-0"
            : "ltr:max-lg:-translate-x-full rtl:max-lg:translate-x-full"
        } max-lg:shadow-2xl`}
      >
        <div
          className="flex items-center justify-between px-4 py-4"
          style={{ paddingTop: "max(1rem, env(safe-area-inset-top))" }}
        >
          <BrandLogo variant="full" size={30} />
          <button
            className="flex h-10 w-10 items-center justify-center rounded-xl text-faint hover:bg-surface-2 hover:text-ink lg:hidden"
            onClick={closeMobile}
            aria-label={t("common.close")}
          >
            <Icon name="x" />
          </button>
        </div>
        <NavSectionList
          sections={sections}
          pathname={pathname}
          pendingHref={pendingHref}
          onNavigate={closeMobile}
          onStartNavigate={startNavigate}
          onWarmRoute={warmRoute}
        />
        {/* Language + theme at the bottom of a FULL-HEIGHT drawer: the
            menus must open UPWARD (dropUp), otherwise they render below
            the viewport bottom and the tap looks dead on iPhone. */}
        <div
          className="shrink-0 border-t border-line p-3"
          style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
        >
          <div className="flex items-center gap-1">
            <span className="flex-1">
              <LanguageSwitcher dropUp />
            </span>
            <span>
              <ThemeSwitcher dropUp />
            </span>
          </div>
        </div>
      </aside>

      {/* ------------------------------------------------ bottom nav -------
          Hidden (display:none) while ANY modal is open — the modal is
          portaled to document.body and this nav must not overlap it (the
          old z-30/z-50 paint order across the content wrapper's stacking
          context is exactly what covered the confirm footer on Android).
          Restored on close via the modal-open registry (ui.tsx). */}
      <nav
        aria-label={t("nav.workspace")}
        className={`glass fixed inset-x-3 bottom-3 z-30 ${modalOpen ? "hidden" : "flex"} items-center justify-around rounded-3xl px-2 py-2 lg:hidden`}
        style={{ paddingBottom: "max(0.5rem, env(safe-area-inset-bottom))" }}
      >
        {MOBILE_NAV.map((item) => {
          const label = t(item.labelKey);
          const isCurrent = isActive(pathname, item.href);
          const isPending = pendingHref === item.href;
          const highlighted = pendingHref ? isPending : isCurrent;
          const IconCmp = LUCIDE[item.icon];
          return (
            <Link
              key={item.href}
              href={item.href}
              onTouchStart={() => warmRoute(item.href)}
              onClick={() => startNavigate(item.href)}
              aria-current={isCurrent ? "page" : undefined}
              className={`flex min-h-[48px] min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-2xl px-1 py-1.5 transition-colors ${
                highlighted ? "bg-accent-soft text-accent" : "text-muted"
              }`}
            >
              <IconCmp size={20} strokeWidth={highlighted ? 2.1 : 1.8} />
              <span className="max-w-full truncate text-[10px] font-semibold">
                {label}
              </span>
            </Link>
          );
        })}
        <button
          type="button"
          onClick={() => setMobileOpen(true)}
          className="flex min-h-[48px] min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-2xl px-1 py-1.5 text-muted transition-colors"
        >
          <MoreHorizontal size={20} strokeWidth={1.8} />
          <span className="max-w-full truncate text-[10px] font-semibold">{t("premium.nav.more")}</span>
        </button>
      </nav>
    </div>
  );
}
