import type { Dict, Language } from "./meta";

/**
 * Shared in-memory cache of loaded single-language dictionaries.
 * Kept in its own side-effect-free module (no `./actions`, no `./dictionaries`)
 * so Vitest setup can pre-seed it without preloading React components or
 * server actions before test-level `vi.mock()` hooks execute.
 */
export const dictCache = new Map<Language, Dict>();

export function seedI18nCache(entries: Partial<Record<Language, Dict>>) {
  for (const [key, value] of Object.entries(entries)) {
    if (value) dictCache.set(key as Language, value);
  }
}
