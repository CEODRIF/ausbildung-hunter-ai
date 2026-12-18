/**
 * Lightweight, client-safe i18n metadata & pure helpers (< 2 KB).
 *
 * CRITICAL BUNDLE INVARIANT:
 * This module MUST NEVER import `dictionaries` at runtime (type-only import
 * of `Dict` is erased at compile time). Every client component imports
 * `LANGUAGE_META`, `localeForLang`, `dirForLang`, `resolveLang`, and `Language`
 * from here so the 670 KB 4-language dictionary stays 100% server-only and is
 * never shipped in the client JavaScript bundle.
 */
import type { Dict } from "./dictionaries";

export type { Dict };

export type Language = "de" | "en" | "fr" | "ar";
export type TranslateVars = Record<string, string | number>;

export const SUPPORTED_LANGUAGES: readonly Language[] = [
  "de",
  "en",
  "fr",
  "ar",
];
export const DEFAULT_LANGUAGE: Language = "de";

/** Native-language display name for the picker (language-agnostic). */
export const LANGUAGE_META: Record<
  Language,
  { code: string; native: string; dir: "ltr" | "rtl" }
> = {
  de: { code: "de", native: "Deutsch", dir: "ltr" },
  en: { code: "en", native: "English", dir: "ltr" },
  fr: { code: "fr", native: "Français", dir: "ltr" },
  ar: { code: "ar", native: "العربية", dir: "rtl" },
};

/** localStorage key for the persisted UI language (client mirror). */
export const LANG_STORAGE_KEY = "aha:lang";

/** Cookie holding the persisted UI language (server-readable source of
 *  truth, so server components render the chosen language). */
export const LANG_COOKIE = "aha_lang";

/** Cache-busting version appended to `/api/i18n/[lang]?v=...` so deploys that
 *  add new translation keys never serve stale 24-hour browser-cached JSON. */
export const I18N_DICT_VERSION = "2026-12-18-v2";

/**
 * Inline script that sets <html lang> and <html dir> before paint so Arabic
 * renders RTL on the very first frame. Reads the cookie first (authoritative),
 * localStorage as fallback. Mirrors the supported set in `dictionaries.ts`.
 */
export function langPreloadScript(): string {
  return `
(function(){
  function getCookie(name){
    try {
      var m = document.cookie.match(new RegExp("(?:^|; )"+name+"=([^;]*)"));
      return m ? decodeURIComponent(m[1]) : null;
    } catch (e) { return null; }
  }
  var lang = null;
  try {
    lang = getCookie("${LANG_COOKIE}") || window.localStorage.getItem("${LANG_STORAGE_KEY}");
  } catch (e) {}
  if (["de","en","fr","ar"].indexOf(lang) === -1) lang = "de";
  var dirs = { de: "ltr", en: "ltr", fr: "ltr", ar: "rtl" };
  document.documentElement.setAttribute("lang", lang);
  document.documentElement.setAttribute("dir", dirs[lang] || "ltr");
})();
`;
}

/** Coerce any stored/raw value into a supported language (else default). */
export function resolveLang(raw: string | null | undefined): Language {
  if (raw && (SUPPORTED_LANGUAGES as readonly string[]).includes(raw)) {
    return raw as Language;
  }
  return DEFAULT_LANGUAGE;
}

/** Text direction for a language (Arabic is the only RTL one). */
export function dirForLang(lang: Language): "ltr" | "rtl" {
  return LANGUAGE_META[lang].dir;
}

const LOCALES: Record<Language, string> = {
  de: "de-DE",
  en: "en-US",
  fr: "fr-FR",
  ar: "ar",
};

/** BCP-47 locale for date/number formatting in the active language. */
export function localeForLang(lang: Language): string {
  return LOCALES[lang];
}

/** Replace `{token}` placeholders; unknown tokens are left untouched. */
export function interpolate(template: string, vars?: TranslateVars): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (whole, key: string) =>
    key in vars ? String(vars[key]) : whole,
  );
}

/** Dot-path lookup into a dictionary; returns the leaf string or null. */
export function lookup(dict: Dict, path: string): string | null {
  let node: unknown = dict;
  for (const segment of path.split(".")) {
    if (typeof node !== "object" || node === null || !(segment in node)) {
      return null;
    }
    node = (node as Record<string, unknown>)[segment];
  }
  return typeof node === "string" ? node : null;
}

/**
 * Translates a dot-path key against a loaded single-language dictionary
 * (with optional fallback dictionary), returning the raw key only if missing.
 */
export function translateWithDict(
  dict: Dict | null | undefined,
  path: string,
  vars?: TranslateVars,
  fallbackDict?: Dict | null,
): string {
  const found =
    (dict ? lookup(dict, path) : null) ??
    (fallbackDict && fallbackDict !== dict ? lookup(fallbackDict, path) : null);
  return interpolate(found ?? path, vars);
}
