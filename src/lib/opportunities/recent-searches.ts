export const RECENT_SEARCHES_MAX = 8;
export const RECENT_SEARCHES_MIN_LEN = 2;
export const RECENT_SEARCHES_MAX_LEN = 120;

const STORAGE_PREFIX = "ausbildungsweg:opp-recent-searches";

export const EMPTY_RECENT_SEARCHES: readonly string[] = [];

const listeners = new Set<() => void>();
const snapshotCache = new Map<
  string,
  { raw: string | null; items: readonly string[] }
>();

function notifyListeners() {
  for (const listener of listeners) listener();
}

export function subscribeRecentSearches(listener: () => void): () => void {
  listeners.add(listener);
  if (typeof window === "undefined") {
    return () => {
      listeners.delete(listener);
    };
  }
  const onStorage = (event: StorageEvent) => {
    if (!event.key || event.key.startsWith(STORAGE_PREFIX)) {
      snapshotCache.clear();
      notifyListeners();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function recentSearchesStorageKey(userId?: string | null): string {
  const clean = userId?.trim();
  return clean ? `${STORAGE_PREFIX}:${clean}` : STORAGE_PREFIX;
}

export function normalizeRecentSearchTerm(raw: string): string {
  return raw.trim().replace(/\s+/g, " ").slice(0, RECENT_SEARCHES_MAX_LEN);
}

export function addRecentSearch(
  existing: readonly string[],
  rawTerm: string,
  opts?: { replacePrefix?: boolean },
): string[] {
  const term = normalizeRecentSearchTerm(rawTerm);
  if (term.length < RECENT_SEARCHES_MIN_LEN) return [...existing];
  const lower = term.toLowerCase();
  const rest = existing.filter((item, index) => {
    const itemLower = item.toLowerCase();
    if (itemLower === lower) return false;
    // When a debounced search refines a query typed seconds ago (e.g. "Mecha"
    // → "Mechatroniker"), replace that half-typed prefix instead of keeping both.
    if (
      opts?.replacePrefix &&
      index === 0 &&
      lower.startsWith(itemLower) &&
      itemLower.length < lower.length
    ) {
      return false;
    }
    return true;
  });
  return [term, ...rest].slice(0, RECENT_SEARCHES_MAX);
}

export function removeRecentSearch(
  existing: readonly string[],
  term: string,
): string[] {
  const lower = term.trim().toLowerCase();
  return existing.filter((item) => item.toLowerCase() !== lower);
}

export function filterRecentSearches(
  items: readonly string[],
  query: string,
): string[] {
  const needle = normalizeRecentSearchTerm(query).toLowerCase();
  if (!needle) return [...items];
  return items.filter((item) => item.toLowerCase().includes(needle));
}

function parseRawRecentSearches(raw: string | null): readonly string[] {
  if (!raw) return EMPTY_RECENT_SEARCHES;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return EMPTY_RECENT_SEARCHES;
    const seen = new Set<string>();
    const out: string[] = [];
    for (const entry of parsed) {
      if (typeof entry !== "string") continue;
      const clean = normalizeRecentSearchTerm(entry);
      if (clean.length < RECENT_SEARCHES_MIN_LEN) continue;
      const lower = clean.toLowerCase();
      if (seen.has(lower)) continue;
      seen.add(lower);
      out.push(clean);
      if (out.length >= RECENT_SEARCHES_MAX) break;
    }
    return out.length === 0 ? EMPTY_RECENT_SEARCHES : out;
  } catch {
    return EMPTY_RECENT_SEARCHES;
  }
}

export function getRecentSearchesSnapshot(
  storageKey: string,
): readonly string[] {
  if (typeof window === "undefined") return EMPTY_RECENT_SEARCHES;
  try {
    const raw = window.localStorage.getItem(storageKey);
    const cached = snapshotCache.get(storageKey);
    if (cached && cached.raw === raw) return cached.items;
    const items = parseRawRecentSearches(raw);
    snapshotCache.set(storageKey, { raw, items });
    return items;
  } catch {
    return EMPTY_RECENT_SEARCHES;
  }
}

export function loadRecentSearches(storageKey: string): string[] {
  return [...getRecentSearchesSnapshot(storageKey)];
}

export function saveRecentSearches(
  storageKey: string,
  items: readonly string[],
): void {
  if (typeof window === "undefined") return;
  try {
    const capped = items.slice(0, RECENT_SEARCHES_MAX);
    if (capped.length === 0) {
      window.localStorage.removeItem(storageKey);
      snapshotCache.set(storageKey, { raw: null, items: EMPTY_RECENT_SEARCHES });
    } else {
      const raw = JSON.stringify(capped);
      window.localStorage.setItem(storageKey, raw);
      snapshotCache.set(storageKey, { raw, items: capped });
    }
    notifyListeners();
  } catch {
    // Ignore storage quota / private-browsing errors.
  }
}
