"use client";

/**
 * Client i18n provider (zero 4-language JS bundle bloat).
 *
 * Architecture:
 *  - `RootLayout` (Server Component) reads the user's active language cookie
 *    on the server and hands ONLY that single language's dictionary to
 *    `<I18nProvider initialLang={...} initialDict={...} />`.
 *  - This completely removes the 560 KB 4-language dictionary chunk from the
 *    client JS bundle on every page while preserving frame-0 SSR translation
 *    with zero hydration mismatch.
 *  - Switching languages flips `<html lang/dir>`, `document.cookie`, and
 *    `localStorage` synchronously (0 ms) and fetches the single target
 *    language JSON from the edge-cached `/api/i18n/[lang]` endpoint once
 *    (then caches it in memory for instant 0 ms toggles thereafter).
 */
import {
  createContext,
  startTransition,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  DEFAULT_LANGUAGE,
  LANG_COOKIE,
  LANG_STORAGE_KEY,
  SUPPORTED_LANGUAGES,
  dirForLang,
  resolveLang,
  translateWithDict,
  type Dict,
  type Language,
  type TranslateVars,
} from "./meta";
import { setLangAction } from "./actions";
import { dictCache, seedI18nCache } from "./cache";

interface I18nValue {
  lang: Language;
  dir: "ltr" | "rtl";
  dict: Dict | null;
  setLang: (lang: Language) => void;
  t: (path: string, vars?: TranslateVars) => string;
  supportedLanguages: readonly Language[];
}

const I18nContext = createContext<I18nValue | null>(null);

const inflightRequests = new Map<Language, Promise<Dict | null>>();

function fetchLocaleDict(lang: Language): Promise<Dict | null> {
  const cached = dictCache.get(lang);
  if (cached) return Promise.resolve(cached);

  const pending = inflightRequests.get(lang);
  if (pending) return pending;

  if (typeof fetch === "undefined") return Promise.resolve(null);

  const req = fetch(`/api/i18n/${lang}`, {
    method: "GET",
    credentials: "same-origin",
  })
    .then(async (res) => {
      if (!res.ok) return null;
      const data = (await res.json()) as Dict;
      dictCache.set(lang, data);
      return data;
    })
    .catch(() => null)
    .finally(() => {
      inflightRequests.delete(lang);
    });

  inflightRequests.set(lang, req);
  return req;
}

/** Routes whose visible UI is 100% client-translated via useI18n().
 *  On these routes, writing `document.cookie` synchronously keeps SSR in sync
 *  for future navigations WITHOUT forcing Next.js to run a slow full-page
 *  Server Component re-render on every language click. */
const CLIENT_TRANSLATED_EXACT_ROUTES = new Set([
  "/dashboard",
  "/dashboard/templates",
  "/dashboard/cover-letter",
  "/dashboard/deckblatt",
  "/opportunities",
  "/auto-bewerb",
  "/bewerbung-scanner",
  "/bewerbung-automation",
  "/deckblatt",
]);

function isClientTranslatedPath(pathname: string): boolean {
  const clean = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return CLIENT_TRANSLATED_EXACT_ROUTES.has(clean);
}

function applyDocumentAttributes(lang: Language) {
  if (typeof document === "undefined") return;
  const dir = dirForLang(lang);
  document.documentElement.lang = lang;
  document.documentElement.dir = dir;
}

function writeClientLangCookie(lang: Language) {
  if (typeof document === "undefined") return;
  try {
    document.cookie = `${LANG_COOKIE}=${encodeURIComponent(lang)}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
  } catch {
    /* ignore cookie write failures in restricted environments */
  }
}

export function I18nProvider({
  children,
  initialLang = DEFAULT_LANGUAGE,
  initialDict,
}: {
  children: ReactNode;
  initialLang?: Language;
  initialDict?: Dict;
}) {
  if (initialDict && !dictCache.has(initialLang)) {
    dictCache.set(initialLang, initialDict);
  }

  const [lang, setLangState] = useState<Language>(initialLang);
  const [activeDict, setActiveDict] = useState<Dict | null>(
    () => initialDict ?? dictCache.get(initialLang) ?? null,
  );

  // Sync persisted localStorage choice if the server didn't have a cookie yet,
  // and ensure the active dictionary is cached in memory.
  useEffect(() => {
    let resolved: Language = initialLang;
    try {
      let cookieLang: string | null = null;
      const match = document.cookie.match(
        new RegExp("(?:^|; )" + LANG_COOKIE + "=([^;]*)"),
      );
      if (match) cookieLang = decodeURIComponent(match[1]);
      resolved = resolveLang(
        cookieLang ?? window.localStorage.getItem(LANG_STORAGE_KEY) ?? initialLang,
      );
    } catch {
      /* storage unavailable — keep initial */
    }

    applyDocumentAttributes(resolved);
    let cancelled = false;

    if (resolved !== initialLang) {
      writeClientLangCookie(resolved);
      // Intentional post-hydration restore when localStorage differs from cookie.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setLangState(resolved);
    }

    const cached = dictCache.get(resolved);
    if (cached) {
      setActiveDict((prev) => (prev === cached ? prev : cached));
    } else {
      void fetchLocaleDict(resolved).then((loaded) => {
        if (!cancelled && loaded) setActiveDict(loaded);
      });
    }

    return () => {
      cancelled = true;
    };
  }, [initialLang]);

  // Keep the document attributes in sync whenever the language changes.
  useEffect(() => {
    applyDocumentAttributes(lang);
  }, [lang]);

  const setLang = useCallback((next: Language) => {
    // 1. Flip <html lang/dir> and React context synchronously on the exact click (0ms).
    applyDocumentAttributes(next);
    setLangState(next);

    // 2. Apply cached dictionary synchronously if already fetched, else fetch
    //    only that single locale JSON (~28 KB gzipped, edge-cached).
    const cached = dictCache.get(next);
    if (cached) {
      setActiveDict(cached);
    } else {
      void fetchLocaleDict(next).then((loaded) => {
        if (loaded) setActiveDict(loaded);
      });
    }

    try {
      window.localStorage.setItem(LANG_STORAGE_KEY, next);
    } catch {
      /* ignore persistence errors (private mode, etc.) */
    }
    // 3. Write the server-readable cookie synchronously so subsequent page
    //    loads and links immediately use the new language without waiting for
    //    a network round-trip.
    writeClientLangCookie(next);
    // 4. Only trigger the Server Action RSC refresh on pages that still render
    //    server-side copy via getServerT(), wrapped in startTransition so it
    //    never blocks or freezes interactive UI.
    const pathname =
      typeof window !== "undefined" ? window.location.pathname : "";
    if (!isClientTranslatedPath(pathname)) {
      startTransition(() => {
        void setLangAction(next).catch(() => undefined);
      });
    }
  }, []);

  const t = useCallback(
    (path: string, vars?: TranslateVars) => {
      const current = dictCache.get(lang) ?? activeDict;
      const fallback = dictCache.get(DEFAULT_LANGUAGE) ?? null;
      return translateWithDict(current, path, vars, fallback);
    },
    [lang, activeDict],
  );

  const value = useMemo<I18nValue>(
    () => ({
      lang,
      dir: dirForLang(lang),
      dict: dictCache.get(lang) ?? activeDict,
      setLang,
      t,
      supportedLanguages: SUPPORTED_LANGUAGES,
    }),
    [lang, activeDict, setLang, t],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error("useI18n must be used within an <I18nProvider>");
  }
  return ctx;
}

/** Tiny client text helper so Server Component wrappers can render strings
 *  that switch in 0ms without triggering a server re-render. */
export function I18nText({
  path,
  vars,
}: {
  path: string;
  vars?: TranslateVars;
}) {
  const { t } = useI18n();
  return <>{t(path, vars)}</>;
}

export { seedI18nCache };

/** Client-safe lookup using the active cached dictionary (never bundles the
 *  4-language table). */
export function translate(
  lang: Language,
  path: string,
  vars?: TranslateVars,
): string {
  return translateWithDict(
    dictCache.get(lang) ?? null,
    path,
    vars,
    dictCache.get(DEFAULT_LANGUAGE) ?? null,
  );
}

export {
  DEFAULT_LANGUAGE,
  LANGUAGE_META,
  SUPPORTED_LANGUAGES,
  dirForLang,
  interpolate,
  localeForLang,
  lookup,
  resolveLang,
  type Dict,
  type Language,
  type TranslateVars,
} from "./meta";
