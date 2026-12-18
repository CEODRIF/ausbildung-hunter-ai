import type { Metadata, Viewport } from "next";
import { Rubik } from "next/font/google";
import "./globals.css";
import { I18nProvider } from "@/lib/i18n";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { dirForLang, langPreloadScript } from "@/lib/i18n/meta";
import { getRequestLang } from "@/lib/i18n/server";
import { themePreloadScript } from "@/lib/theme";

/** Single self-hosted family for every supported language: Rubik covers
 *  Latin (DE/EN/FR) and Arabic with one coherent geometric identity —
 *  downloaded and served locally at build time (no runtime network). */
const rubik = Rubik({
  subsets: ["latin", "latin-ext", "arabic"],
  weight: "variable",
  variable: "--font-ui",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "AusbildungsWeg",
    template: "%s | AusbildungsWeg",
  },
  description:
    "AusbildungsWeg is an AI-powered platform for discovering Ausbildung opportunities, researching companies and preparing applications in Germany.",
  icons: {
    icon: [
      {
        url: "/branding/favicon-light.png",
        type: "image/png",
        media: "(prefers-color-scheme: light)",
      },
      {
        url: "/branding/favicon-dark.png",
        type: "image/png",
        media: "(prefers-color-scheme: dark)",
      },
    ],
    shortcut: ["/favicon.ico"],
    apple: [{ url: "/apple-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

/** iOS Safari: `viewport-fit=cover` extends the layout into the safe areas
 *  so `env(safe-area-inset-*)` (used by the chat composer's padding) is
 *  non-zero on notched devices. width/initialScale keep the baseline at
 *  1:1 — the precondition that prevents Safari's focus auto-zoom. */
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  // Server-resolve the active UI language once and pass ONLY that single
  // dictionary to the client provider — keeping the other 3 languages out of
  // the browser JS bundle (~75% smaller i18n payload on every page).
  const initialLang = await getRequestLang();
  const initialDict = dictionaries[initialLang];

  return (
    <html
      lang={initialLang}
      dir={dirForLang(initialLang)}
      className={rubik.variable}
    >
      <head>
        {/* Apply the persisted theme (or OS preference) and language/RTL
            direction BEFORE first paint — prevents flash of wrong theme
            and an LTR frame when Arabic is selected. */}
        <script dangerouslySetInnerHTML={{ __html: themePreloadScript }} />
        <script dangerouslySetInnerHTML={{ __html: langPreloadScript() }} />
      </head>
      <body>
        <I18nProvider initialLang={initialLang} initialDict={initialDict}>
          {children}
        </I18nProvider>
      </body>
    </html>
  );
}
