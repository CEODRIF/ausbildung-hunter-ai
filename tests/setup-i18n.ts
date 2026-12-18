import { dictionaries } from "@/lib/i18n/dictionaries";
import { seedI18nCache } from "@/lib/i18n/cache";

// Pre-seed the client i18n cache in Vitest without importing `@/lib/i18n`
// (or its server action), so test-level `vi.mock("@/lib/i18n/actions")` hooks
// continue to intercept cleanly.
seedI18nCache(dictionaries);
