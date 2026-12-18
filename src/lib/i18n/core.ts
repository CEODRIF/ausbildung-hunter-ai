/**
 * Pure i18n helpers — server & test entry point.
 *
 * Re-exports all client-safe utilities from `./meta` plus synchronous
 * `translate(lang, path, vars)` backed by the full 4-language `dictionaries`
 * table (used by Server Components and unit tests).
 *
 * Client components should import from `@/lib/i18n` or `@/lib/i18n/meta` so
 * they never pull all 4 languages into the browser JS bundle.
 */
import { dictionaries } from "./dictionaries";
import {
  interpolate,
  lookup,
  type Dict,
  type Language,
  type TranslateVars,
} from "./meta";

export {
  DEFAULT_LANGUAGE,
  LANG_COOKIE,
  LANG_STORAGE_KEY,
  LANGUAGE_META,
  SUPPORTED_LANGUAGES,
  dirForLang,
  interpolate,
  langPreloadScript,
  localeForLang,
  lookup,
  resolveLang,
  translateWithDict,
  type Dict,
  type Language,
  type TranslateVars,
} from "./meta";

/**
 * Translate a dot-path key. Falls back to the German dictionary (the
 * source of truth) when the active language lacks the key, then to the raw
 * key as a last resort — so a missing translation is never a blank string.
 */
export function translate(
  lang: Language,
  path: string,
  vars?: TranslateVars,
): string {
  const dict: Dict = dictionaries[lang];
  const found =
    lookup(dict, path) ??
    (dict !== dictionaries.de ? lookup(dictionaries.de, path) : null);
  return interpolate(found ?? path, vars);
}
