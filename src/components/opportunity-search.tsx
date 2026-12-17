"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import { Clock, Pin, Search, X } from "lucide-react";
import { SaveOpportunityButton } from "@/components/opportunity-save-button";
import { OpportunityDetailDrawer } from "@/components/opportunity-detail-drawer";
import { Icon, type IconName } from "@/components/icon";
import { EmptyState } from "@/components/empty-state";
import { Skeleton } from "@/components/ui/feedback";
import {
  EMAIL_SCAN_LIMIT,
  SEARCH_SOURCE_LIMIT,
  WORKPLACE_CITIES,
  parseSearchUrlState,
  serializeSearchState,
  type EmailScanResponse,
  type Opportunity,
  type OpportunitySearchResponse,
  type SearchFilterCounts,
  type SearchUrlState,
  type SourceStatus,
} from "@/lib/opportunities/types";
import {
  EMPTY_RECENT_SEARCHES,
  addRecentSearch,
  filterRecentSearches,
  getRecentSearchesSnapshot,
  recentSearchesStorageKey,
  removeRecentSearch,
  saveRecentSearches,
  subscribeRecentSearches,
} from "@/lib/opportunities/recent-searches";
import {
  isOpportunityAlreadySent,
  toSentOpportunityMatcherSets,
  type SentOpportunityMatchers,
} from "@/lib/opportunities/sent-status";
import { useI18n } from "@/lib/i18n";
import { localeForLang } from "@/lib/i18n/core";
import {
  QuotaIndicator,
  makeQuotaLabels,
  quotaDataFromEntitlement,
} from "@/components/quota-indicator";
import type { FeatureEntitlement } from "@/lib/billing/entitlement-service";
import {
  addOpportunitiesToApplicationCenterBatchAction,
  addOpportunityToApplicationCenterAction,
  updateCompanyAction,
} from "@/app/auto-bewerb/actions";
import {
  AUTO_BEWERB_COMPANY_LIMIT,
  mergeAutoAnalysis,
  type AdAnalysis,
  type AdExtract,
} from "@/lib/auto-bewerb/schema";
import { MatchSummaryPanel } from "@/components/match-badge";

/** The offer is applicable BY E-MAIL: the source-documented contact block or
 *  the provenance-checked enrichment carries a structurally valid address.
 *  Client-side mirror of the server's hasRealContactEmail (the provider
 *  module is server-only) — it only decides BUTTON VISIBILITY; the server
 *  re-checks on every add (the backstop). */
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
function cardHasApplicationEmail(opportunity: Opportunity): boolean {
  const contactEmail = opportunity.contact?.email;
  const enrichmentEmail = opportunity.enrichment?.email;
  return (
    (contactEmail !== null && contactEmail !== undefined && EMAIL_SHAPE.test(contactEmail)) ||
    (enrichmentEmail !== null && enrichmentEmail !== undefined && EMAIL_SHAPE.test(enrichmentEmail))
  );
}

interface OpportunitySearchProps {
  defaultGoal: "ausbildung" | "arbeit";
  /** Validated, whitelisted query state from the URL (may be empty). */
  initialUrlState: string;
  /**
   * Canonical `opportunity_search` entitlement (server-derived; a failed
   * read arrives as `lookup_error` → the indicator's honest unknown
   * state). P0 quota audit: this surface previously showed no quota state
   * at all.
   */
  searchEntitlement?: FeatureEntitlement | null;
  /**
   * "Back to jobs" hand-off: the offer the reader was just reading on the
   * details page. When the restored page's results arrive, its card is
   * scrolled into view (and briefly highlighted) — back means back to THEIR
   * PLACE, not to the top of the list. A missing offer degrades silently to
   * the plain restored page.
   */
  returnToId?: string | null;
  /** Optional signed-in user id to scope recent search history in localStorage. */
  userId?: string | null;
  /** Completed Application Center submissions (CV + cover letter + sent)
   *  used to render a red already-sent banner above matching opportunity cards. */
  sentOpportunities?: SentOpportunityMatchers | null;
  /** Currently active/reserved Application Center companies so cards keep
   *  their "Added ✓" state across refreshes and filter changes. */
  activeCenterOpportunities?: SentOpportunityMatchers | null;
  /** Server-derived count of active/reserved companies in /auto-bewerb (0..100)
   *  for the live floating remaining-slots glass pill. */
  initialActiveCenterCount?: number | null;
  /** Initial saved opportunity keys so SaveOpportunityButton reflects real
   *  saved state immediately on load. */
  initialSavedKeys?: readonly string[] | null;
}

const PAGE_SIZE = 20;

const SORT_OPTIONS: Array<{ value: SearchUrlState["sort"]; key: string }> = [
  { value: "relevance", key: "search.sort.relevance" },
  { value: "newest", key: "search.sort.newest" },
  { value: "oldest", key: "search.sort.oldest" },
  { value: "salary", key: "search.sort.salary" },
  { value: "distance", key: "search.sort.distance" },
  { value: "match", key: "search.sort.match" },
];

/** "Published since" buckets (cumulative; REAL counts when the server
 *  scanned a window — upstream mode has no counts, never fake numbers). */
const FRESHNESS_OPTIONS = [
  { value: "today", key: "search.freshness.today", countKey: "today" as const },
  { value: "yesterday", key: "search.freshness.yesterday", countKey: "yesterday" as const },
  { value: "1w", key: "search.freshness.week", countKey: "week" as const },
  { value: "2w", key: "search.freshness.twoWeeks", countKey: "twoWeeks" as const },
  { value: "4w", key: "search.freshness.fourWeeks", countKey: "fourWeeks" as const },
] as const;

function formatDay(iso: string | null, locale: string): string | null {
  if (!iso) return null;
  const parsed = new Date(iso);
  return Number.isNaN(parsed.getTime())
    ? null
    : parsed.toLocaleDateString(locale, {
        day: "2-digit",
        month: "short",
        year: "numeric",
      });
}

/** "YYYY-MM" → localized short month (e.g. "Nov. 2026"). Noon UTC avoids
 *  off-by-one-day at zone boundaries. */
function formatMonth(ym: string, locale: string): string {
  const parsed = new Date(`${ym}-01T12:00:00Z`);
  return Number.isNaN(parsed.getTime())
    ? ym
    : parsed.toLocaleDateString(locale, {
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      });
}

function FilterGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <p className="text-[10px] font-bold tracking-[0.12em] text-faint uppercase">{title}</p>
      <div className="mt-2 space-y-0.5">{children}</div>
    </div>
  );
}

/** Two-letter mark for a company, used as the card avatar. Deterministic and
 *  decorative only — the company name is always rendered next to it. */
function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/** Compact tab badge ("60.6k") for large totals; exact below 10,000.
 *  Locale-aware decimal formatting. */
function compactCount(n: number, locale: string): string {
  if (n < 10000) return n.toLocaleString(locale);
  const value = Math.round((n / 1000) * 10) / 10;
  return `${value.toLocaleString(locale, { maximumFractionDigits: 1 })}k`;
}

function RadioRow({
  name,
  checked,
  onSelect,
  label,
  count,
  locale,
}: {
  name: string;
  checked: boolean;
  onSelect: () => void;
  label: string;
  count: number | null;
  locale: string;
}) {
  return (
    <label className="flex min-h-9 cursor-pointer items-center gap-2.5 rounded-xl px-2 py-2 text-sm text-ink-soft transition-colors hover:bg-surface-2">
      <input
        type="radio"
        name={name}
        checked={checked}
        onChange={() => onSelect()}
        className="h-4 w-4 accent-accent"
      />
      <span className="min-w-0 flex-1">{label}</span>
      {count !== null && (
        <span className="num shrink-0 text-xs font-semibold text-faint">
          {count.toLocaleString(locale)}
        </span>
      )}
    </label>
  );
}

export function OpportunitySearch({
  defaultGoal,
  initialUrlState,
  searchEntitlement,
  returnToId,
  userId,
  sentOpportunities,
  activeCenterOpportunities,
  initialActiveCenterCount,
  initialSavedKeys,
}: OpportunitySearchProps) {
  const router = useRouter();
  const pathname = usePathname();
  const { t, lang } = useI18n();
  const locale = localeForLang(lang);
  const sentMatcherSets = useMemo(
    () => toSentOpportunityMatcherSets(sentOpportunities),
    [sentOpportunities],
  );
  const activeCenterSets = useMemo(
    () => toSentOpportunityMatcherSets(activeCenterOpportunities),
    [activeCenterOpportunities],
  );
  const hasAnySentHistory =
    sentMatcherSets.sourceUrls.size > 0 ||
    sentMatcherSets.companyTitleKeys.size > 0 ||
    sentMatcherSets.emailTitleKeys.size > 0;
  const [state, setState] = useState<SearchUrlState>(() =>
    parseSearchUrlState(initialUrlState, defaultGoal),
  );
  const storageKey = recentSearchesStorageKey(userId);
  const recentSearches = useSyncExternalStore(
    subscribeRecentSearches,
    () => getRecentSearchesSnapshot(storageKey),
    () => EMPTY_RECENT_SEARCHES,
  );
  const [recentOpen, setRecentOpen] = useState(false);
  const [typingFilter, setTypingFilter] = useState(false);
  const [activeRecentIndex, setActiveRecentIndex] = useState(-1);
  const recentBoxRef = useRef<HTMLDivElement>(null);
  const keywordInputRef = useRef<HTMLInputElement>(null);
  const lastAutoSavedAtRef = useRef<number>(0);

  useEffect(() => {
    if (!recentOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (
        recentBoxRef.current &&
        !recentBoxRef.current.contains(event.target as Node)
      ) {
        setRecentOpen(false);
        setActiveRecentIndex(-1);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [recentOpen]);

  const recordRecent = useCallback(
    (term: string, opts?: { auto?: boolean }) => {
      const now = Date.now();
      const replacePrefix =
        Boolean(opts?.auto) && now - lastAutoSavedAtRef.current < 10_000;
      lastAutoSavedAtRef.current = now;
      const prev = getRecentSearchesSnapshot(storageKey);
      const next = addRecentSearch(prev, term, { replacePrefix });
      if (next.length === prev.length && next.every((v, i) => v === prev[i])) {
        return;
      }
      saveRecentSearches(storageKey, next);
    },
    [storageKey],
  );

  const deleteRecent = useCallback(
    (term: string) => {
      const prev = getRecentSearchesSnapshot(storageKey);
      const next = removeRecentSearch(prev, term);
      saveRecentSearches(storageKey, next);
      setActiveRecentIndex(-1);
    },
    [storageKey],
  );

  const clearAllRecent = useCallback(() => {
    saveRecentSearches(storageKey, []);
    setRecentOpen(false);
    setActiveRecentIndex(-1);
  }, [storageKey]);
  const [results, setResults] = useState<Opportunity[] | null>(null);
  const [total, setTotal] = useState<number | null>(null);
  const [scanTruncated, setScanTruncated] = useState(false);
  const [mode, setMode] = useState<"upstream" | "scan" | null>(null);
  const [matchAvailable, setMatchAvailable] = useState(false);
  const [filterCounts, setFilterCounts] = useState<SearchFilterCounts | null>(
    null,
  );
  /** Bounded e-mail scan meta (the "Add to application only" view): how many
   *  results were checked and the underlying search total — the honest bound
   *  behind the count. Null outside the e-mail-only view. */
  const [scanMeta, setScanMeta] = useState<{
    scanned: number;
    total: number;
    exhausted: boolean;
    nextOffset: number | null;
  } | null>(null);
  const [scanningMore, setScanningMore] = useState(false);
  const [hideSent, setHideSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Non-blocking source-status notice (degraded window) or retryable
   *  failure context (source_status from a structured 502). */
  const [sourceStatus, setSourceStatus] = useState<SourceStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [showMobileFilters, setShowMobileFilters] = useState(false);
  /** Saved-state mirror per card (hydrated from server initialSavedKeys and
   *  fed by SaveOpportunityButton's onSavedChange). */
  const [savedIds, setSavedIds] = useState<ReadonlySet<string>>(
    () => new Set(initialSavedKeys ?? []),
  );
  const markSaved = useCallback(
    (opportunityId: string) => (saved: boolean) => {
      setSavedIds((prev) => {
        const next = new Set(prev);
        if (saved) next.add(opportunityId);
        else next.delete(opportunityId);
        return next;
      });
    },
    [],
  );
  // "Add to application center" (e-mail offers only): serialized single-add
  // queue prevents concurrent slot_conflict races when clicking rapidly, while
  // keeping per-card spinner feedback immediate and non-blocking.
  const [addingIds, setAddingIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const addingIdsRef = useRef<Set<string>>(new Set());
  const singleAddChainRef = useRef<Promise<unknown>>(Promise.resolve());
  const bgAiQueueRef = useRef<
    Array<{
      companyId: string;
      adRaw: string;
      sourceExtract: AdExtract | null;
    }>
  >([]);
  const bgAiRunningRef = useRef(false);
  const [addError, setAddError] = useState<{ id: string; code: string } | null>(
    null,
  );
  const [bulkProgress, setBulkProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const [bulkSummary, setBulkSummary] = useState<{
    added: number;
    duplicates: number;
    failed: number;
    reachedLimit: boolean;
  } | null>(null);
  // Live Application Center capacity counter (0..100) for the floating top
  // glassmorphic indicator shown whenever the user adds companies.
  const [centerCount, setCenterCount] = useState<number>(() =>
    typeof initialActiveCenterCount === "number" && initialActiveCenterCount >= 0
      ? Math.min(AUTO_BEWERB_COMPANY_LIMIT, initialActiveCenterCount)
      : 0,
  );
  const [capacityPillOpen, setCapacityPillOpen] = useState(false);

  const enqueueBgAnalysis = useCallback(
    (item: {
      companyId: string;
      adRaw: string;
      sourceExtract: AdExtract | null;
    }) => {
      // Bound pending background AI calls so brisk manual clicking never floods
      // /api/auto-bewerb/analyze-ad or saturates browser sockets.
      if (bgAiQueueRef.current.length >= 3) return;
      bgAiQueueRef.current.push(item);
      if (bgAiRunningRef.current) return;
      bgAiRunningRef.current = true;
      void (async () => {
        try {
          while (bgAiQueueRef.current.length > 0) {
            const next = bgAiQueueRef.current.shift();
            if (!next) break;
            try {
              const res = await fetch("/api/auto-bewerb/analyze-ad", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  adText: next.adRaw,
                  companyId: next.companyId,
                }),
              });
              const data = (await res.json().catch(() => ({}))) as {
                extract?: AdExtract;
                analysis?: AdAnalysis;
              };
              if (!res.ok || !data.extract || !data.analysis) continue;
              await updateCompanyAction(next.companyId, {
                extract: mergeAutoAnalysis(next.sourceExtract, data.extract),
                analysis: data.analysis,
              });
            } catch {
              /* silent — source-documented fields are already saved */
            }
          }
        } finally {
          bgAiRunningRef.current = false;
        }
      })();
    },
    [],
  );

  // Successfully transferred offers: their button flips to the inline success
  // state (no navigation — the user keeps reading exactly where they were).
  const [addedIds, setAddedIds] = useState<ReadonlySet<string>>(() => new Set());
  const addToCenter = useCallback(
    async (
      opportunityId: string,
    ): Promise<"ok" | "workflow_full" | "error"> => {
      if (addingIdsRef.current.has(opportunityId)) return "ok";
      addingIdsRef.current.add(opportunityId);
      setAddingIds(new Set(addingIdsRef.current));
      setCapacityPillOpen(true);
      setAddError((prev) => (prev?.id === opportunityId ? null : prev));

      const execute = async (): Promise<"ok" | "workflow_full" | "error"> => {
        try {
          const result =
            await addOpportunityToApplicationCenterAction(opportunityId);
          if (result.ok) {
            // Everything was transferred — stay on the page and say so inline.
            setAddedIds((prev) => {
              const next = new Set(prev);
              next.add(opportunityId);
              return next;
            });
            setCenterCount((prev) =>
              Math.min(AUTO_BEWERB_COMPANY_LIMIT, prev + 1),
            );
            // Single manual adds complete the offer's AI analysis via a bounded
            // serial background queue (never flooding concurrent requests).
            const row = result.value;
            if (row && row.ad_raw?.trim()) {
              enqueueBgAnalysis({
                companyId: row.id,
                adRaw: row.ad_raw,
                sourceExtract: row.ad_extracted,
              });
            }
            return "ok";
          } else {
            if (result.code === "company_duplicate") {
              setAddedIds((prev) => {
                const next = new Set(prev);
                next.add(opportunityId);
                return next;
              });
              return "ok";
            }
            if (result.code === "workflow_full") {
              setCenterCount(AUTO_BEWERB_COMPANY_LIMIT);
            }
            setAddError({ id: opportunityId, code: result.code });
            return result.code === "workflow_full" ? "workflow_full" : "error";
          }
        } catch {
          setAddError({ id: opportunityId, code: "add_failed" });
          return "error";
        } finally {
          addingIdsRef.current.delete(opportunityId);
          setAddingIds(new Set(addingIdsRef.current));
        }
      };

      const chained = singleAddChainRef.current.then(execute, execute);
      singleAddChainRef.current = chained.then(
        () => undefined,
        () => undefined,
      );
      return chained;
    },
    [enqueueBgAnalysis],
  );

  const addAllToCenter = useCallback(
    async (ids: readonly string[]) => {
      if (bulkProgress || ids.length === 0) return;
      setCapacityPillOpen(true);
      setBulkSummary(null);
      setAddError(null);
      setBulkProgress({ done: 0, total: ids.length });

      // Chunk by 25: a standard 20-card page transfers in ONE single server
      // action round-trip with zero slot conflicts and zero background AI flood,
      // while larger email-scan lists stream smooth progress updates.
      const CHUNK_SIZE = 25;
      let done = 0;
      let totalAdded = 0;
      let totalDuplicates = 0;
      let totalFailed = 0;
      let reachedLimit = false;
      let firstError: { id: string; code: string } | null = null;

      try {
        for (let offset = 0; offset < ids.length; offset += CHUNK_SIZE) {
          const chunk = ids.slice(offset, offset + CHUNK_SIZE);
          for (const id of chunk) addingIdsRef.current.add(id);
          setAddingIds(new Set(addingIdsRef.current));

          try {
            const res = await addOpportunitiesToApplicationCenterBatchAction(chunk);
            if (res.ok) {
              const batch = res.value;
              setCenterCount(batch.reservedCount);
              totalAdded += batch.addedCount;
              totalDuplicates += batch.duplicateCount;
              totalFailed += batch.failedCount;
              if (batch.reachedLimit) reachedLimit = true;

              const succeededIds: string[] = [];
              for (const item of batch.items) {
                if (item.status === "added" || item.status === "duplicate") {
                  succeededIds.push(item.opportunityId);
                } else if (!firstError && item.code) {
                  firstError = { id: item.opportunityId, code: item.code };
                }
              }
              if (succeededIds.length > 0) {
                setAddedIds((prev) => {
                  const next = new Set(prev);
                  for (const id of succeededIds) next.add(id);
                  return next;
                });
              }
              done += chunk.length;
              setBulkProgress({ done, total: ids.length });
              if (batch.reachedLimit) break;
            } else {
              totalFailed += chunk.length;
              if (!firstError) {
                firstError = { id: chunk[0], code: res.code };
              }
              if (res.code === "workflow_full") {
                reachedLimit = true;
                setCenterCount(AUTO_BEWERB_COMPANY_LIMIT);
              }
              done += chunk.length;
              setBulkProgress({ done, total: ids.length });
              if (res.code === "workflow_full" || res.code === "rate_limited") {
                break;
              }
            }
          } catch {
            totalFailed += chunk.length;
            if (!firstError) {
              firstError = { id: chunk[0], code: "add_failed" };
            }
            done += chunk.length;
            setBulkProgress({ done, total: ids.length });
          } finally {
            for (const id of chunk) addingIdsRef.current.delete(id);
            setAddingIds(new Set(addingIdsRef.current));
          }
        }

        if (firstError) setAddError(firstError);
        setBulkSummary({
          added: totalAdded,
          duplicates: totalDuplicates,
          failed: totalFailed,
          reachedLimit,
        });
      } finally {
        setBulkProgress(null);
      }
    },
    [bulkProgress],
  );
  // View Details double-click guard: the id currently opening (any row
  // stays disabled while one is).
  const [openingId, setOpeningId] = useState<string | null>(null);
  const openingIdRef = useRef<string | null>(null);
  // The row currently shown in the half-screen drawer (null = closed).
  const [drawerOpportunity, setDrawerOpportunity] = useState<Opportunity | null>(null);
  const startedRef = useRef(false);
  // Latest state mirror so handlers can compute the next state without side
  // effects inside a setState updater. commitSearch/scheduleSearch update it
  // synchronously (event handlers), and the effect re-syncs after every
  // committed render.
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);
  const searchSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  // Short-lived in-memory client response cache (3 min, bypassed in unit tests)
  // so flipping pages, switching recent searches, or re-applying filters is 0ms.
  const clientCacheRef = useRef<
    Map<
      string,
      {
        expiresAt: number;
        emailScan: boolean;
        data: OpportunitySearchResponse | EmailScanResponse;
      }
    >
  >(new Map());

  // "Back to jobs" restores the reader's PLACE, not just their query: once
  // the restored page's cards render, scroll the offer they were reading into
  // view and mark it briefly. One-shot per mount — a later search (new
  // results) never re-scrolls; an offer that is not on this page degrades
  // silently to the plain restored page.
  const [returnHighlightId, setReturnHighlightId] = useState<string | null>(
    null,
  );
  const returnRestoredRef = useRef(false);
  useEffect(() => {
    if (!returnToId || returnRestoredRef.current || results === null) return;
    returnRestoredRef.current = true;
    // The cards commit in the same render as `results`; scroll on the next
    // frame so layout has settled.
    const frame = requestAnimationFrame(() => {
      const el = document.querySelector(
        `[data-opportunity-id="${CSS.escape(returnToId)}"]`,
      );
      if (!el) return;
      el.scrollIntoView({ block: "center" });
      setReturnHighlightId(returnToId);
    });
    return () => cancelAnimationFrame(frame);
  }, [results, returnToId]);
  useEffect(() => {
    if (!returnHighlightId) return;
    const timer = setTimeout(() => setReturnHighlightId(null), 2400);
    return () => clearTimeout(timer);
  }, [returnHighlightId]);
  // Release the opening guard once the route actually changed (deferred —
  // covers an aborted transition where this list stays mounted).
  useEffect(() => {
    const timer = setTimeout(() => {
      openingIdRef.current = null;
      setOpeningId(null);
    }, 0);
    return () => clearTimeout(timer);
  }, [pathname]);

  const applySearchPayload = useCallback(
    (
      next: SearchUrlState,
      emailScan: boolean,
      data:
        | (OpportunitySearchResponse & {
            error?: string;
            source_status?: SourceStatus;
          })
        | (EmailScanResponse & {
            error?: string;
            source_status?: SourceStatus;
          }),
    ) => {
      const settledKeyword = next.keyword.trim();
      if (
        settledKeyword.length >= 2 &&
        stateRef.current.keyword.trim() === settledKeyword
      ) {
        recordRecent(settledKeyword, { auto: true });
      }
      if (emailScan) {
        const scan = data as EmailScanResponse & {
          error?: string;
          source_status?: SourceStatus;
        };
        const computedNextOffset =
          typeof scan.next_offset === "number"
            ? scan.next_offset
            : !scan.exhausted && scan.scanned < Math.min(scan.total, SEARCH_SOURCE_LIMIT)
              ? scan.scanned
              : null;
        setResults(scan.results);
        setTotal(scan.results.length);
        setScanTruncated(false);
        setMode("scan");
        setMatchAvailable(scan.match_available);
        setFilterCounts(null);
        setScanningMore(false);
        setScanMeta({
          scanned: scan.scanned,
          total: scan.total,
          exhausted: scan.exhausted,
          nextOffset: computedNextOffset,
        });
        return;
      }
      const page = data as OpportunitySearchResponse & {
        error?: string;
        source_status?: SourceStatus;
      };
      setScanMeta(null);
      setResults(page.results);
      setTotal(page.total);
      setScanTruncated(page.scan_truncated);
      setMode(page.mode);
      setMatchAvailable(page.match_available);
      setFilterCounts(page.filter_counts ?? null);
      // Stale-page self-heal: the server may serve a reachable page different
      // from the one requested (out-of-range scan page, or an upstream page
      // beyond the source total). Sync state to the page the rows ACTUALLY
      // belong to — silently, without triggering a new search.
      if (typeof page.page === "number" && page.page !== next.page) {
        const synced = { ...next, page: page.page };
        stateRef.current = synced;
        setState(synced);
        const syncedQs = serializeSearchState(synced);
        router.replace(
          syncedQs ? `/opportunities?${syncedQs}` : "/opportunities",
        );
      }
      // Non-blocking notice only when a source actually degraded.
      const failed = page.sources?.find((s) => s.status !== "ok");
      if (failed) setSourceStatus(failed);
    },
    [router, recordRecent],
  );

  const search = useCallback(async (next: SearchUrlState) => {
    // Every search supersedes the previous one: abort the in-flight request
    // and ignore stale responses — an out-of-order answer from an older
    // query must never overwrite the newest results.
    const seq = ++searchSeqRef.current;
    abortRef.current?.abort();

    const emailScan = next.contact_email === "available";
    const query = new URLSearchParams({
      goal: next.goal,
      ...(emailScan
        ? {}
        : { page: String(next.page), pageSize: String(PAGE_SIZE) }),
      match: next.match ? "1" : "0",
    });
    if (next.keyword) query.set("q", next.keyword);
    if (next.role) query.set("role", next.role);
    if (next.company) query.set("company", next.company);
    if (next.cities.length > 0) query.set("cities", next.cities.join(","));
    if (next.location && next.cities.length === 0)
      query.set("location", next.location);
    if (next.radius !== null) query.set("radius", String(next.radius));
    if (next.beginn !== "any") query.set("beginn", next.beginn);
    if (next.freshness !== "any") query.set("freshness", next.freshness);
    if (next.sort !== "relevance") query.set("sort", next.sort);
    if (next.employment !== "any") query.set("employment", next.employment);
    if (next.training_type !== "any")
      query.set("training_type", next.training_type);
    if (next.home_office !== "any") query.set("home_office", next.home_office);
    if (next.salary !== "any") query.set("salary", next.salary);
    if (!emailScan && next.contact_email !== "any")
      query.set("email", next.contact_email);
    if (next.distance_max !== null)
      query.set("distance_max", String(next.distance_max));

    const requestUrl = `${emailScan ? "/api/opportunities/email-scan" : "/api/opportunities/search"}?${query.toString()}`;
    const allowClientCache =
      typeof process === "undefined" || process.env.NODE_ENV !== "test";
    const sessionCacheKey = `aw:opp-cache:v1:${userId ?? "anon"}:${requestUrl}`;
    if (allowClientCache) {
      let cached = clientCacheRef.current.get(requestUrl);
      if (!cached && typeof window !== "undefined") {
        try {
          const raw = window.sessionStorage.getItem(sessionCacheKey);
          if (raw) {
            const parsed = JSON.parse(raw) as {
              expiresAt?: number;
              emailScan?: boolean;
              data?: OpportunitySearchResponse | EmailScanResponse;
            };
            if (
              typeof parsed.expiresAt === "number" &&
              parsed.expiresAt > Date.now() &&
              parsed.data
            ) {
              cached = {
                expiresAt: parsed.expiresAt,
                emailScan: Boolean(parsed.emailScan),
                data: parsed.data,
              };
              clientCacheRef.current.set(requestUrl, cached);
            } else {
              window.sessionStorage.removeItem(sessionCacheKey);
            }
          }
        } catch {
          // Ignore storage quota or private-mode errors.
        }
      }
      if (cached && cached.expiresAt > Date.now()) {
        setLoading(false);
        setError(null);
        setSourceStatus(null);
        applySearchPayload(next, cached.emailScan, cached.data);
        return;
      }
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setError(null);
    setSourceStatus(null);
    try {
      const response = await fetch(requestUrl, { signal: controller.signal });
      const data = (await response.json().catch(() => null)) as
        | (OpportunitySearchResponse & {
            error?: string;
            source_status?: SourceStatus;
          })
        | (EmailScanResponse & { error?: string; source_status?: SourceStatus })
        | null;
      if (seq !== searchSeqRef.current) return; // superseded
      if (!response.ok) {
        const sourceStatus = data?.source_status ?? null;
        if (sourceStatus) {
          setSourceStatus(sourceStatus);
          setError(t("search.sourceUnavailable"));
          return;
        }
        throw new Error(data?.error || t("search.error"));
      }
      if (!data) throw new Error(t("search.error"));
      if (allowClientCache) {
        const entry = {
          expiresAt: Date.now() + 5 * 60 * 1000,
          emailScan,
          data,
        };
        if (clientCacheRef.current.size >= 60) {
          const oldest = clientCacheRef.current.keys().next().value;
          if (oldest !== undefined) clientCacheRef.current.delete(oldest);
        }
        clientCacheRef.current.set(requestUrl, entry);
        if (typeof window !== "undefined") {
          try {
            window.sessionStorage.setItem(sessionCacheKey, JSON.stringify(entry));
          } catch {
            // Quota full — memory cache still covers this session.
          }
        }
      }
      applySearchPayload(next, emailScan, data);
    } catch (searchError) {
      if (controller.signal.aborted || seq !== searchSeqRef.current) return;
      setResults(null);
      setTotal(null);
      setScanTruncated(false);
      setSourceStatus(null);
      setFilterCounts(null);
      setScanMeta(null);
      setError(
        searchError instanceof Error
          ? searchError.message
          : t("search.error"),
      );
    } finally {
      if (seq === searchSeqRef.current) setLoading(false);
    }
  }, [t, applySearchPayload, userId]);

  const syncUrl = (next: SearchUrlState) => {
    const qs = serializeSearchState(next);
    const targetUrl = qs ? `/opportunities?${qs}` : "/opportunities";
    // Update the address bar in-place without triggering a redundant Next.js
    // Server Component re-render (which previously re-ran page.tsx auth +
    // billing + Supabase queries on every single filter/page click).
    if (typeof window !== "undefined" && window.history?.replaceState) {
      window.history.replaceState(window.history.state, "", targetUrl);
      return;
    }
    router.replace(targetUrl, { scroll: false });
  };

  /** Filters / explicit submit / pagination: search immediately. */
  const commitSearch = useCallback(
    (mutate: (current: SearchUrlState) => SearchUrlState, resetPage = true) => {
      const next = mutate(stateRef.current);
      const final = resetPage ? { ...next, page: 1 } : next;
      stateRef.current = final;
      setState(final);
      syncUrl(final);
      void search(final);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [router, search],
  );

  /** Text inputs: instant local draft update ONLY — never fires a network
   *  search until the user explicitly presses Search or Enter. Resets page
   *  to 1 so the upcoming submission never runs on a stale page number. */
  const updateDraft = useCallback(
    (mutate: (current: SearchUrlState) => SearchUrlState) => {
      const final = { ...mutate(stateRef.current), page: 1 };
      stateRef.current = final;
      setState(final);
    },
    [],
  );

  // Restore results for a shared/returned URL on first mount.
  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    void search(stateRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Cancel in-flight request on unmount.
  useEffect(
    () => () => {
      abortRef.current?.abort();
    },
    [],
  );

  const isAusbildung = state.goal === "ausbildung";
  const legacyLocation =
    state.location.trim().length > 0 && state.cities.length === 0;
  // Sidebar filter state only — the search terms (keyword/role/company, top
  // form) and the sort order (results toolbar) are NOT filters: "Clear
  // filters" must never wipe what the user typed or the order they chose.
  const activeFilterCount =
    (state.cities.length > 0 ? 1 : 0) +
    (state.freshness !== "any" ? 1 : 0) +
    (state.beginn !== "any" ? 1 : 0) +
    (state.salary !== "any" ? 1 : 0) +
    (state.contact_email !== "any" ? 1 : 0) +
    (state.employment !== "any" ? 1 : 0) +
    (state.training_type !== "any" ? 1 : 0) +
    (state.home_office !== "any" ? 1 : 0) +
    (legacyLocation ? 1 : 0);

  const clearFilters = () =>
    commitSearch((current) => ({
      ...current,
      // Keyword / role / company / sort / goal / match are preserved.
      location: "",
      cities: [],
      radius: null,
      distance_max: null,
      beginn: "any",
      freshness: "any",
      employment: "any",
      training_type: "any",
      home_office: "any",
      salary: "any",
      contact_email: "any",
    }));

  // --- "Add to application only" (e-mail scan) ----------------------------
  // The source's search listing carries NO contact data, so this cannot be a
  // search filter: `emailOnly` makes the data request hit the bounded
  // e-mail SCAN (see search() → /api/opportunities/email-scan), which walks
  // the first result pages of THIS exact search and returns only the offers
  // whose details document a real application e-mail — exactly the offers
  // that carry the "Add to application" button. The note under the toggle
  // states the honest bound; `visibleResults` keeps the exact button
  // condition as a client-side safety net (never render a card without the
  // button while this view is on).
  const emailOnly = state.contact_email === "available";
  const scanMoreEmailOffers = useCallback(async () => {
    if (!emailOnly || scanningMore || loading) return;
    const nextOffset = scanMeta?.nextOffset ?? null;
    if (nextOffset === null || nextOffset <= 0) return;
    const current = stateRef.current;
    const seq = searchSeqRef.current;
    setScanningMore(true);
    setError(null);
    try {
      const query = new URLSearchParams({
        goal: current.goal,
        match: current.match ? "1" : "0",
        offset: String(nextOffset),
      });
      if (current.keyword) query.set("q", current.keyword);
      if (current.role) query.set("role", current.role);
      if (current.company) query.set("company", current.company);
      if (current.cities.length > 0) query.set("cities", current.cities.join(","));
      if (current.location && current.cities.length === 0)
        query.set("location", current.location);
      if (current.radius !== null) query.set("radius", String(current.radius));
      if (current.beginn !== "any") query.set("beginn", current.beginn);
      if (current.freshness !== "any") query.set("freshness", current.freshness);
      if (current.sort !== "relevance") query.set("sort", current.sort);
      if (current.employment !== "any") query.set("employment", current.employment);
      if (current.training_type !== "any")
        query.set("training_type", current.training_type);
      if (current.home_office !== "any")
        query.set("home_office", current.home_office);
      if (current.salary !== "any") query.set("salary", current.salary);
      if (current.distance_max !== null)
        query.set("distance_max", String(current.distance_max));

      const response = await fetch(
        `/api/opportunities/email-scan?${query.toString()}`,
      );
      const data = (await response.json().catch(() => null)) as
        | (EmailScanResponse & { error?: string; source_status?: SourceStatus })
        | null;
      if (seq !== searchSeqRef.current) return;
      if (!response.ok || !data) {
        if (data?.source_status) {
          setSourceStatus(data.source_status);
          setError(t("search.sourceUnavailable"));
          return;
        }
        throw new Error(data?.error || t("search.error"));
      }
      setResults((prev) => {
        const base = prev ?? [];
        const existing = new Set(base.map((o) => o.id));
        const merged = [...base];
        for (const item of data.results) {
          if (!existing.has(item.id)) {
            existing.add(item.id);
            merged.push(item);
          }
        }
        setTotal(merged.length);
        return merged;
      });
      setScanMeta((prev) => {
        const scannedSoFar = (prev?.scanned ?? nextOffset) + data.scanned;
        const computedNext =
          typeof data.next_offset === "number"
            ? data.next_offset
            : !data.exhausted &&
                scannedSoFar < Math.min(data.total, SEARCH_SOURCE_LIMIT)
              ? scannedSoFar
              : null;
        return {
          scanned: scannedSoFar,
          total: data.total,
          exhausted: data.exhausted || computedNext === null,
          nextOffset: computedNext,
        };
      });
    } catch (err) {
      if (seq !== searchSeqRef.current) return;
      setError(err instanceof Error ? err.message : t("search.error"));
    } finally {
      setScanningMore(false);
    }
  }, [emailOnly, loading, scanMeta, scanningMore, t]);

  const baseVisibleResults = useMemo(() => {
    if (results === null) return null;
    return emailOnly ? results.filter(cardHasApplicationEmail) : results;
  }, [emailOnly, results]);

  const applicableCount =
    results !== null ? results.filter(cardHasApplicationEmail).length : null;

  const sentVisibleCount = useMemo(() => {
    if (!baseVisibleResults || !hasAnySentHistory) return 0;
    let count = 0;
    for (const opp of baseVisibleResults) {
      if (isOpportunityAlreadySent(opp, sentMatcherSets)) count += 1;
    }
    return count;
  }, [baseVisibleResults, hasAnySentHistory, sentMatcherSets]);

  const visibleResults = useMemo(() => {
    if (baseVisibleResults === null) return null;
    if (!hideSent || !hasAnySentHistory) return baseVisibleResults;
    return baseVisibleResults.filter(
      (opp) => !isOpportunityAlreadySent(opp, sentMatcherSets),
    );
  }, [baseVisibleResults, hasAnySentHistory, hideSent, sentMatcherSets]);

  const addableOfferIds = useMemo(() => {
    if (!visibleResults) return [];
    const ids: string[] = [];
    for (const opp of visibleResults) {
      if (!cardHasApplicationEmail(opp)) continue;
      if (addedIds.has(opp.id)) continue;
      if (isOpportunityAlreadySent(opp, activeCenterSets)) continue;
      if (isOpportunityAlreadySent(opp, sentMatcherSets)) continue;
      ids.push(opp.id);
    }
    return ids;
  }, [activeCenterSets, addedIds, sentMatcherSets, visibleResults]);

  // --- View Details: half-screen drawer, no page navigation ---------------
  // Opening an offer must NOT leave the search page (no new tab, no route
  // change): the drawer renders the card row INSTANTLY from memory and then
  // upgrades itself with the details API. `openingId` doubles as the drawer
  // state (which row is open) and keeps the double-click guard.
  const openDetails = useCallback(
    (opportunityId: string, opportunity: Opportunity) => {
      if (openingIdRef.current) return; // a row is already open
      openingIdRef.current = opportunityId;
      setOpeningId(opportunityId);
      setDrawerOpportunity(opportunity);
    },
    [],
  );
  const closeDetails = useCallback(() => {
    openingIdRef.current = null;
    setOpeningId(null);
    setDrawerOpportunity(null);
  }, []);

  const maxReachable =
    mode === "scan" ? (total ?? 0) : Math.min(total ?? 0, SEARCH_SOURCE_LIMIT);
  const hasPrev = state.page > 1;
  const hasNext = state.page * PAGE_SIZE < maxReachable;

  const visibleRecent = typingFilter
    ? filterRecentSearches(recentSearches, state.keyword)
    : recentSearches;
  const showRecentDropdown = recentOpen && visibleRecent.length > 0;

  const selectRecentSearch = (term: string) => {
    recordRecent(term);
    setRecentOpen(false);
    setTypingFilter(false);
    setActiveRecentIndex(-1);
    commitSearch((current) => ({ ...current, keyword: term }));
  };

  const remainingSlots = Math.max(0, AUTO_BEWERB_COMPANY_LIMIT - centerCount);
  const isAddingAny = addingIds.size > 0 || bulkProgress !== null;
  const showFloatingCapacityPill = isAddingAny || capacityPillOpen;
  const capacityRatio = Math.min(
    100,
    Math.round((centerCount / AUTO_BEWERB_COMPANY_LIMIT) * 100),
  );
  const capacityTone =
    remainingSlots === 0
      ? "full"
      : remainingSlots <= 10
        ? "low"
        : "normal";

  return (
    <div className="space-y-5">
      {/* Floating liquid-glass ("watery") top capacity pill — appears whenever
          the user is adding companies to the Application Center and reports
          live remaining slots before hitting the 100-company limit. */}
      {showFloatingCapacityPill && (
        <div
          role="status"
          aria-live="polite"
          data-testid="center-capacity-floating-pill"
          className="pointer-events-none fixed inset-x-0 top-[4.75rem] z-30 flex justify-center px-3 sm:top-[5.25rem]"
        >
          <div
            className={`pointer-events-auto relative flex max-w-full items-center gap-2 overflow-hidden rounded-full border px-3.5 py-2 backdrop-blur-xl transition-all duration-300 sm:gap-3 sm:px-4 ${
              capacityTone === "full"
                ? "border-rose-300/80 bg-rose-50/80 text-rose-900 shadow-[0_10px_30px_-8px_rgba(244,63,94,0.38),inset_0_1px_0_rgba(255,255,255,0.75)] dark:border-rose-400/35 dark:bg-rose-950/75 dark:text-rose-100"
                : capacityTone === "low"
                  ? "border-amber-300/80 bg-amber-50/80 text-amber-950 shadow-[0_10px_30px_-8px_rgba(245,158,11,0.35),inset_0_1px_0_rgba(255,255,255,0.75)] dark:border-amber-400/35 dark:bg-amber-950/75 dark:text-amber-100"
                  : "border-sky-300/75 bg-sky-50/75 text-sky-950 shadow-[0_10px_32px_-8px_rgba(14,165,233,0.38),inset_0_1px_0_rgba(255,255,255,0.85)] dark:border-sky-400/30 dark:bg-slate-900/70 dark:text-sky-50"
            }`}
          >
            {/* Subtle glossy top sheen for liquid-glass depth */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-3 top-0 h-1/2 rounded-full bg-gradient-to-b from-white/55 to-transparent dark:from-white/10"
            />
            <Link
              href="/auto-bewerb"
              className="relative flex min-w-0 items-center gap-2 sm:gap-2.5"
            >
              <span
                aria-hidden="true"
                className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                  isAddingAny ? "animate-ping" : ""
                } ${
                  capacityTone === "full"
                    ? "bg-rose-500"
                    : capacityTone === "low"
                      ? "bg-amber-500"
                      : "bg-sky-500"
                }`}
              />
              <span className="truncate text-xs font-extrabold tracking-tight sm:text-sm">
                {remainingSlots === 0
                  ? t("search.centerCapacityFull", {
                      limit: AUTO_BEWERB_COMPANY_LIMIT.toLocaleString(locale),
                    })
                  : t("search.centerCapacityRemaining", {
                      remaining: remainingSlots.toLocaleString(locale),
                      limit: AUTO_BEWERB_COMPANY_LIMIT.toLocaleString(locale),
                    })}
              </span>
              <span
                className={`num shrink-0 rounded-full px-2 py-0.5 text-[11px] font-extrabold ${
                  capacityTone === "full"
                    ? "bg-rose-500/15 text-rose-700 dark:bg-rose-400/20 dark:text-rose-200"
                    : capacityTone === "low"
                      ? "bg-amber-500/15 text-amber-800 dark:bg-amber-400/20 dark:text-amber-200"
                      : "bg-sky-500/15 text-sky-800 dark:bg-sky-400/20 dark:text-sky-200"
                }`}
              >
                {centerCount.toLocaleString(locale)}/
                {AUTO_BEWERB_COMPANY_LIMIT.toLocaleString(locale)}
              </span>
              <span className="hidden shrink-0 items-center gap-1 rounded-full bg-white/70 px-2.5 py-0.5 text-[11px] font-bold text-sky-700 shadow-xs transition-colors hover:bg-white dark:bg-white/10 dark:text-sky-200 sm:inline-flex">
                {t("search.centerCapacityOpen")}
                <Icon name="arrowRight" size={11} className="rtl:-scale-x-100" />
              </span>
            </Link>
            {!isAddingAny && (
              <button
                type="button"
                onClick={() => setCapacityPillOpen(false)}
                aria-label={t("common.close")}
                className="relative flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-current/60 transition-colors hover:bg-black/5 hover:text-current dark:hover:bg-white/10"
              >
                <X size={13} />
              </button>
            )}
            {/* Translucent liquid progress hairline along bottom edge */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] bg-black/5 dark:bg-white/10"
            >
              <span
                className={`block h-full transition-all duration-500 ${
                  capacityTone === "full"
                    ? "bg-gradient-to-r from-rose-500 to-rose-400"
                    : capacityTone === "low"
                      ? "bg-gradient-to-r from-amber-500 to-orange-400"
                      : "bg-gradient-to-r from-sky-500 via-cyan-400 to-teal-400"
                }`}
                style={{ width: `${capacityRatio}%` }}
              />
            </span>
          </div>
        </div>
      )}
      {/* ------------------------------------------------ search hero ---- */}
      {/* Dark premium hero (Bewerby reference): title + one big white search
          bar with the green circular submit + refinement fields. */}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const chosen =
            showRecentDropdown &&
            activeRecentIndex >= 0 &&
            activeRecentIndex < visibleRecent.length
              ? visibleRecent[activeRecentIndex]
              : null;
          if (chosen) {
            selectRecentSearch(chosen);
            return;
          }
          if (stateRef.current.keyword.trim().length >= 2) {
            recordRecent(stateRef.current.keyword);
          }
          setRecentOpen(false);
          setTypingFilter(false);
          setActiveRecentIndex(-1);
          commitSearch((current) => current);
        }}
        className="relative rounded-3xl bg-navy p-5 shadow-[var(--shadow-float)] sm:p-8"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-hidden rounded-3xl"
        >
          <div className="absolute -end-20 -top-28 h-72 w-72 rounded-full bg-accent/25 blur-3xl" />
          <div className="absolute -bottom-32 -start-16 h-64 w-64 rounded-full bg-white/5 blur-3xl" />
        </div>
        <div className="relative">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              role="group"
              aria-label={t("pages.opportunities.title")}
              className="inline-flex rounded-full bg-white/10 p-1"
            >
              {(["ausbildung", "arbeit"] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => commitSearch((current) => ({ ...current, goal: value }))}
                  aria-pressed={state.goal === value}
                  className={
                    state.goal === value
                      // Fixed-dark hero card: the selected pill is white in BOTH
                      // themes, so its label must be a fixed dark color — never
                      // `text-ink` (near-white in dark theme = invisible).
                      ? "rounded-full bg-white px-4 py-2 text-xs font-bold text-slate-900 shadow-sm"
                      : "rounded-full px-4 py-2 text-xs font-semibold text-white/60 transition-colors hover:text-white"
                  }
                >
                  {t(value === "ausbildung" ? "dash.goalAusbildung" : "dash.goalArbeit")}
                </button>
              ))}
            </div>
            <Link
              href="/opportunities/saved"
              className="inline-flex items-center gap-1.5 text-xs font-bold text-white/70 transition-colors hover:text-white"
            >
              <Icon name="bookmark" size={14} />
              {t("pages.opportunitiesSaved.title")}
            </Link>
          </div>

          <h1 className="display-title mt-4 text-2xl text-white sm:mt-6 sm:text-4xl">
            {t("opp.hero.title")}
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-white/60">
            {t("opp.hero.subtitle")}
          </p>

          {/* Primary query row: one big white bar + the blue circular CTA +
              white recent-searches dropdown anchored right underneath. */}
          <div ref={recentBoxRef} className="relative">
            <div className="mt-6 flex items-center gap-1.5 rounded-full bg-white p-1.5 shadow-lg">
              <Search
                size={18}
                strokeWidth={2}
                aria-hidden="true"
                className="pointer-events-none ms-3 shrink-0 text-slate-400"
              />
              {/* The card is white in BOTH themes, so the field paints itself
                  with fixed light-scheme colors — `text-ink` here was the
                  white-on-white bug (invisible typed text in dark theme). */}
              <input
                className="h-11 min-w-0 flex-1 bg-transparent text-sm text-slate-900 caret-slate-900 outline-none placeholder:text-slate-400 [color-scheme:light]"
                ref={keywordInputRef}
                role="combobox"
                aria-expanded={showRecentDropdown}
                aria-controls="opportunities-recent-searches"
                aria-autocomplete="list"
                autoComplete="off"
                placeholder={t("search.ph.keyword")}
                value={state.keyword}
                maxLength={120}
                onFocus={() => {
                  setTypingFilter(false);
                  setRecentOpen(true);
                  setActiveRecentIndex(-1);
                }}
                onClick={() => {
                  setRecentOpen(true);
                }}
                onChange={(event) => {
                  const val = event.target.value;
                  setTypingFilter(val.trim().length > 0);
                  setRecentOpen(true);
                  setActiveRecentIndex(-1);
                  updateDraft((current) => ({ ...current, keyword: val }));
                }}
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    setRecentOpen(false);
                    setActiveRecentIndex(-1);
                    return;
                  }
                  if (!showRecentDropdown) return;
                  if (event.key === "ArrowDown") {
                    event.preventDefault();
                    setActiveRecentIndex((idx) =>
                      idx + 1 >= visibleRecent.length ? 0 : idx + 1,
                    );
                  } else if (event.key === "ArrowUp") {
                    event.preventDefault();
                    setActiveRecentIndex((idx) =>
                      idx <= 0 ? visibleRecent.length - 1 : idx - 1,
                    );
                  }
                }}
                aria-label={t("search.ph.keyword")}
              />
              {state.keyword.length > 0 && (
                <button
                  type="button"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    setTypingFilter(false);
                    setRecentOpen(true);
                    setActiveRecentIndex(-1);
                    commitSearch((current) => ({ ...current, keyword: "" }));
                    keywordInputRef.current?.focus();
                  }}
                  aria-label={t("search.clearInput")}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
                >
                  <X size={15} />
                </button>
              )}
              <button
                type="submit"
                disabled={loading}
                aria-label={loading ? t("search.searching") : t("search.search")}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent text-white transition-colors hover:bg-accent-deep disabled:cursor-wait disabled:opacity-60"
              >
                <Icon name="arrowRight" size={18} className="rtl:-scale-x-100" />
              </button>
            </div>

            {showRecentDropdown && (
              <div
                id="opportunities-recent-searches"
                role="listbox"
                aria-label={t("search.recentSearches")}
                className="absolute inset-x-0 top-full z-30 mt-2 overflow-hidden rounded-2xl border border-slate-200/90 bg-white text-slate-900 shadow-[0_18px_45px_-12px_rgba(15,23,42,0.28)] [color-scheme:light]"
              >
                <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2">
                  <span className="text-[11px] font-bold tracking-wide text-slate-400">
                    {t("search.recentSearches")}
                  </span>
                  <button
                    type="button"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={clearAllRecent}
                    className="text-xs font-semibold text-slate-500 transition-colors hover:text-danger"
                  >
                    {t("search.clearRecent")}
                  </button>
                </div>
                <ul className="max-h-64 divide-y divide-slate-100 overflow-y-auto py-1">
                  {visibleRecent.map((term, index) => {
                    const highlighted = index === activeRecentIndex;
                    return (
                      <li
                        key={term}
                        className={`flex items-center gap-2 px-3 py-1 transition-colors ${
                          highlighted ? "bg-slate-100" : "hover:bg-slate-50"
                        }`}
                      >
                        <button
                          type="button"
                          role="option"
                          aria-selected={highlighted}
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => selectRecentSearch(term)}
                          className="flex min-w-0 flex-1 items-center gap-2.5 py-2 text-start text-sm font-medium text-slate-800"
                        >
                          <Clock
                            size={15}
                            aria-hidden="true"
                            className="shrink-0 text-slate-400"
                          />
                          <span className="min-w-0 flex-1 truncate">{term}</span>
                        </button>
                        <button
                          type="button"
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => deleteRecent(term)}
                          aria-label={t("search.removeRecent")}
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-slate-200/70 hover:text-slate-700"
                        >
                          <X size={14} />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </div>

          {/* Refinement fields: stacked on phones, side by side from sm. */}
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            <input
              className="h-11 w-full rounded-2xl border border-white/15 bg-white/10 px-4 text-sm text-white outline-none transition-colors placeholder:text-white/40 focus:border-accent"
              placeholder={t("search.ph.role")}
              value={state.role}
              maxLength={120}
              onChange={(event) =>
                updateDraft((current) => ({ ...current, role: event.target.value }))
              }
              aria-label={t("search.ph.role")}
            />
            <input
              className="h-11 w-full rounded-2xl border border-white/15 bg-white/10 px-4 text-sm text-white outline-none transition-colors placeholder:text-white/40 focus:border-accent"
              placeholder={t("search.ph.company")}
              value={state.company}
              maxLength={160}
              onChange={(event) =>
                updateDraft((current) => ({ ...current, company: event.target.value }))
              }
              aria-label={t("search.ph.company")}
            />
          </div>
        </div>
      </form>

      <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[300px_minmax(0,1fr)] lg:items-start lg:gap-6">
        {/* Mobile filter toggle — one wide pill, like the reference. */}
        <div className="lg:hidden">
          <button
            type="button"
            onClick={() => setShowMobileFilters((value) => !value)}
            aria-expanded={showMobileFilters}
            className="flex min-h-12 w-full items-center justify-between gap-2 rounded-2xl border border-line bg-surface px-4 py-3 text-sm font-bold text-ink shadow-[var(--shadow-card)]"
          >
            <span className="flex items-center gap-2">
              {t("opp.filterToggle")}
              {activeFilterCount > 0 && (
                <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1.5 text-[10px] font-bold text-white">
                  {activeFilterCount}
                </span>
              )}
            </span>
            <Icon
              name="chevron"
              size={16}
              className={`text-faint transition-transform ${showMobileFilters ? "rotate-180" : ""}`}
            />
          </button>
        </div>

        {/* Filter panel */}
        <aside
          className={`${
            showMobileFilters ? "block" : "hidden"
          } rounded-3xl border border-line bg-surface shadow-[var(--shadow-card)] lg:sticky lg:top-20 lg:block`}
        >
          {/* "Add to application" view filter — ABOVE every other filter, as
              requested: shows only the offers that carry the
              "Add to application" button (a documented application email on
              the offer). It drives the same state as the All/Email tab and
              the contact-email radio below, so all three stay in sync. */}
          <div className="border-b border-line px-4 py-3">
            <button
              type="button"
              aria-pressed={emailOnly}
              onClick={() =>
                commitSearch((current) => ({
                  ...current,
                  contact_email: emailOnly ? "any" : "available",
                }))
              }
              className={`flex min-h-11 w-full items-center justify-between gap-2 rounded-2xl border px-3.5 text-sm font-bold transition-colors ${
                emailOnly
                  ? "border-accent bg-accent text-white"
                  : "border-line bg-surface-2 text-ink hover:border-accent/40"
              }`}
            >
              <span className="flex items-center gap-2">
                <Icon name="mail" size={15} />
                {t("search.applicableOnly")}
              </span>
              {applicableCount !== null && (emailOnly || applicableCount > 0) && (
                <span
                  className={`flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[10px] font-bold ${
                    emailOnly ? "bg-white/25 text-white" : "bg-surface text-faint"
                  }`}
                >
                  {applicableCount.toLocaleString(locale)}
                </span>
              )}
            </button>
            {/* The count is the REAL number of e-mail offers found in the
                bounded scan — and the reason it is bounded (e-mails exist
                only in offer details) is stated, never faked. */}
            {emailOnly && results !== null && (
              <div className="mt-2 space-y-1 px-1">
                <p className="text-[11px] leading-4 text-muted">
                  {t("search.applicableOnlyNote", {
                    visible: (visibleResults?.length ?? 0).toLocaleString(locale),
                    scanned: (scanMeta?.scanned ?? EMAIL_SCAN_LIMIT).toLocaleString(locale),
                  })}
                </p>
                <p className="text-[11px] leading-4 text-faint">
                  {t("search.applicableOnlyWhy", {
                    scanned: (scanMeta?.scanned ?? EMAIL_SCAN_LIMIT).toLocaleString(locale),
                    total: (scanMeta?.total ?? 0).toLocaleString(locale),
                  })}
                </p>
              </div>
            )}
          </div>
          <div className="flex items-center justify-between border-b border-line px-5 py-4">
            <span className="text-sm font-bold text-ink">{t("search.filters")}</span>
            <div className="flex items-center gap-3">
              {activeFilterCount > 0 && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="text-xs font-bold text-accent transition-colors hover:text-accent-deep"
                >
                  {t("search.clear")}
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowMobileFilters(false)}
                aria-label={t("common.close")}
                className="text-faint lg:hidden"
              >
                <Icon name="x" size={16} />
              </button>
            </div>
          </div>
          <div className="space-y-6 p-5">
            {/* Work place */}
            <FilterGroup title={t("search.workplace")}>
              <label className="flex cursor-pointer items-center gap-2 rounded-lg bg-surface-2 px-2 py-2 text-sm font-semibold text-ink-soft">
                <input
                  type="checkbox"
                  checked={state.cities.length === 0 && !legacyLocation}
                  onChange={() =>
                    // "Show all" = no location restriction: clears the city
                    // selection AND any legacy free-text location/radius from
                    // old shareable URLs — never the other filters, and
                    // distance_max too (it is only valid together with a
                    // location, so it cannot outlive the location it bounds).
                    commitSearch((current) => ({
                      ...current,
                      cities: [],
                      location: "",
                      radius: null,
                      distance_max: null,
                    }))
                  }
                  className="h-4 w-4 accent-accent"
                />
                {t("search.showAll")}
              </label>
              <div className="mt-1 max-h-56 space-y-0.5 overflow-y-auto pr-1">
                {WORKPLACE_CITIES.map((city) => {
                  const checked = state.cities.includes(city);
                  return (
                    <label
                      key={city}
                      className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-ink-soft transition hover:bg-surface-2"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          commitSearch((current) => ({
                            ...current,
                            cities: checked
                              ? current.cities.filter((c) => c !== city)
                              : [...current.cities, city],
                          }))
                        }
                        className="h-4 w-4 accent-accent"
                      />
                      <span className="min-w-0 flex-1 truncate">{city}</span>
                    </label>
                  );
                })}
              </div>
            </FilterGroup>

            {/* Published since */}
            <FilterGroup title={t("search.publishedSince")}>
              <div className="space-y-0.5">
                <RadioRow
                  name="freshness"
                  checked={state.freshness === "any"}
                  onSelect={() =>
                    commitSearch((current) => ({
                      ...current,
                      freshness: "any",
                    }))
                  }
                  label={t("search.showAll")}
                  count={filterCounts?.freshness.any ?? null}
                  locale={locale}
                />
                {FRESHNESS_OPTIONS.map((option) => (
                  <RadioRow
                    key={option.value}
                    name="freshness"
                    checked={state.freshness === option.value}
                    onSelect={() =>
                      commitSearch((current) => ({
                        ...current,
                        freshness: option.value,
                      }))
                    }
                    label={t(option.key)}
                    count={filterCounts?.freshness[option.countKey] ?? null}
                    locale={locale}
                  />
                ))}
              </div>
            </FilterGroup>

            {/* Beginn */}
            <FilterGroup title={t("search.beginn")}>
              <div className="space-y-0.5">
                <RadioRow
                  name="beginn"
                  checked={state.beginn === "any"}
                  onSelect={() =>
                    commitSearch((current) => ({ ...current, beginn: "any" }))
                  }
                  label={t("search.showAll")}
                  count={filterCounts?.beginn.any ?? null}
                  locale={locale}
                />
                <RadioRow
                  name="beginn"
                  checked={state.beginn === "now"}
                  onSelect={() =>
                    commitSearch((current) => ({ ...current, beginn: "now" }))
                  }
                  label={t("search.fromNowOn")}
                  count={filterCounts?.beginn.from_now ?? null}
                  locale={locale}
                />
                {(filterCounts?.beginn.months ?? []).map((entry) => (
                  <RadioRow
                    key={entry.month}
                    name="beginn"
                    checked={state.beginn === entry.month}
                    onSelect={() =>
                      commitSearch((current) => ({
                        ...current,
                        beginn: entry.month,
                      }))
                    }
                    label={formatMonth(entry.month, locale)}
                    count={entry.count}
                    locale={locale}
                  />
                ))}
              </div>
            </FilterGroup>

            {/* Salary */}
            <FilterGroup
              title={
                isAusbildung ? t("search.trainingSalary") : t("search.salaryLabel")
              }
            >
              <div className="space-y-0.5">
                <RadioRow
                  name="salary"
                  checked={state.salary === "any"}
                  onSelect={() =>
                    commitSearch((current) => ({ ...current, salary: "any" }))
                  }
                  label={t("search.showAll")}
                  count={null}
                  locale={locale}
                />
                <RadioRow
                  name="salary"
                  checked={state.salary === "documented"}
                  onSelect={() =>
                    commitSearch((current) => ({
                      ...current,
                      salary: "documented",
                    }))
                  }
                  label={t("search.salary.documented")}
                  count={null}
                  locale={locale}
                />
                <RadioRow
                  name="salary"
                  checked={state.salary === "missing"}
                  onSelect={() =>
                    commitSearch((current) => ({ ...current, salary: "missing" }))
                  }
                  label={t("search.salary.missing")}
                  count={null}
                  locale={locale}
                />
              </div>
            </FilterGroup>

            {/* Contact email */}
            <FilterGroup title={t("search.contactEmail")}>
              <div className="space-y-0.5">
                <RadioRow
                  name="contactEmail"
                  checked={state.contact_email === "any"}
                  onSelect={() =>
                    commitSearch((current) => ({
                      ...current,
                      contact_email: "any",
                    }))
                  }
                  label={t("search.showAll")}
                  count={null}
                  locale={locale}
                />
                <RadioRow
                  name="contactEmail"
                  checked={state.contact_email === "available"}
                  onSelect={() =>
                    commitSearch((current) => ({
                      ...current,
                      contact_email: "available",
                    }))
                  }
                  label={t("search.emailAvailable")}
                  count={null}
                  locale={locale}
                />
              </div>
            </FilterGroup>

            {/* Employment / training type */}
            <FilterGroup title={t("search.employment.any")}>
              <select
                className="w-full rounded-2xl border border-line bg-surface px-3 py-2.5 text-sm text-ink shadow-sm outline-none focus:border-accent focus:ring-4 focus:ring-accent/10"
                value={state.employment}
                onChange={(event) =>
                  commitSearch((current) => ({
                    ...current,
                    employment: event.target.value as SearchUrlState["employment"],
                  }))
                }
                aria-label={t("search.employment.any")}
              >
                <option value="any">{t("search.employment.any")}</option>
                <option value="full_time">{t("search.employment.fullTime")}</option>
                <option value="part_time">{t("search.employment.partTime")}</option>
              </select>
              {isAusbildung && (
                <select
                  className="mt-3 w-full rounded-xl border border-line bg-surface px-3 py-2.5 text-sm text-ink outline-none focus:border-accent"
                  value={state.training_type}
                  onChange={(event) =>
                    commitSearch((current) => ({
                      ...current,
                      training_type: event.target
                        .value as SearchUrlState["training_type"],
                    }))
                  }
                  aria-label={t("search.trainingType.any")}
                >
                  <option value="any">{t("search.trainingType.any")}</option>
                  <option value="AUSBILDUNG">{t("search.trainingType.vocational")}</option>
                  <option value="DUALES_STUDIUM">{t("search.trainingType.dualStudy")}</option>
                </select>
              )}
            </FilterGroup>

            {/* Legacy location from an old shareable URL (not editable) */}
            {legacyLocation && (
              <div className="flex items-center justify-between gap-2 rounded-xl bg-surface-2 px-3 py-2 text-xs font-medium text-muted">
                <span className="min-w-0 truncate">
                  {t("search.locationChip", {
                    value:
                      state.radius !== null
                        ? `${state.location} (${state.radius} km)`
                        : state.location,
                  })}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    commitSearch((current) => ({
                      ...current,
                      location: "",
                      radius: null,
                      distance_max: null,
                    }))
                  }
                  className="shrink-0 font-bold text-accent hover:text-accent-deep"
                  aria-label={t("search.clear")}
                >
                  ✕
                </button>
              </div>
            )}
          </div>
        </aside>

        {/* Results column */}
        <div className="min-w-0">
          {/* Source notice — only when the official source actually degraded */}
          {sourceStatus && sourceStatus.status === "degraded" && !error && (
            <div className="mb-4 rounded-2xl bg-warning-soft px-4 py-3 text-sm font-medium text-warning">
              {t("search.sourcePartial")}
            </div>
          )}

          {error && (
            <div className="mb-4 rounded-2xl bg-danger-soft px-4 py-3 text-sm font-medium text-danger">
              <p>{error}</p>
              {(sourceStatus?.retryable || emailOnly) && (
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void search(stateRef.current)}
                  className="mt-2 rounded-xl border border-danger/30 bg-surface px-3 py-1.5 text-xs font-bold text-danger transition hover:bg-danger/10 disabled:opacity-60"
                >
                  {t("search.retry")}
                </button>
              )}
            </div>
          )}

          {/* E-mail scan in flight: one request walks the first result pages
              and opens each offer's details — say what is happening instead
              of a silent ~10 s skeleton. */}
          {loading && emailOnly && (
            <div
              role="status"
              className="flex items-center gap-2 rounded-2xl border border-accent/30 bg-accent-soft px-4 py-3 text-xs font-bold text-accent"
            >
              <Icon name="mail" size={14} />
              {t("search.applicableOnlyScanning", {
                count: EMAIL_SCAN_LIMIT.toLocaleString(locale),
              })}
            </div>
          )}

          {/* ------------------------------------ result summary -------- */}
          {results !== null && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <p className="flex items-baseline gap-2">
                  {total !== null && (
                    <span className="num text-3xl font-extrabold tracking-tight text-ink">
                      {total.toLocaleString(locale)}
                    </span>
                  )}
                  <span className="text-sm font-semibold text-muted">
                    {mode === "scan" && scanTruncated
                      ? t("search.resultsScanWindow", {
                          count: (total ?? 0).toLocaleString(locale),
                        })
                      : t("opp.resultsWord")}
                  </span>
                </p>

                <div className="flex flex-wrap items-center gap-2">
                  {searchEntitlement ? (
                    <QuotaIndicator
                      data={quotaDataFromEntitlement(searchEntitlement)}
                      unit={t("quota.unitSearches")}
                      resetLabel={t("quota.resetsDaily")}
                      labels={makeQuotaLabels(t)}
                      upgradeHint={t("quota.upgrade")}
                    />
                  ) : null}
                  {mode === "scan" && scanTruncated && (
                    <span className="rounded-full bg-warning-soft px-3 py-1.5 text-[11px] font-semibold text-warning">
                      {t("search.scanTruncated")}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Application type. Only options the backend genuinely
                    supports are offered: "All" and "Email" (the existing
                    contact_email filter). There is no server-side "form"
                    filter, so no third tab is invented. */}
                <div
                  role="group"
                  aria-label={t("opp.typeLabel")}
                  className="inline-flex items-center gap-1 rounded-full border border-line bg-surface p-1"
                >
                  {(
                    [
                      { value: "any", label: t("opp.all"), icon: "grid" as IconName },
                      { value: "available", label: t("opp.email"), icon: "mail" as IconName },
                    ] as const
                  ).map((tab) => {
                    const active =
                      tab.value === "any"
                        ? state.contact_email === "any"
                        : state.contact_email === "available";
                    return (
                      <button
                        key={tab.value}
                        type="button"
                        aria-pressed={active}
                        onClick={() =>
                          commitSearch((current) => ({
                            ...current,
                            contact_email: tab.value,
                          }))
                        }
                        className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold transition-colors ${
                          active
                            ? "bg-navy text-white"
                            : "text-muted hover:text-ink"
                        }`}
                      >
                        <Icon name={tab.icon} size={13} />
                        {tab.label}
                        {tab.value === "any" && total !== null && (
                          <span
                            className={`num rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                              active
                                ? "bg-white/20 text-white"
                                : "bg-surface-2 text-faint"
                            }`}
                          >
                            {compactCount(total, locale)}
                          </span>
                        )}
                        {tab.value === "available" &&
                          applicableCount !== null &&
                          (emailOnly || applicableCount > 0) && (
                            <span
                              className={`num rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                                active
                                  ? "bg-white/20 text-white"
                                  : "bg-surface-2 text-faint"
                              }`}
                            >
                              {applicableCount.toLocaleString(locale)}
                            </span>
                          )}
                      </button>
                    );
                  })}
                </div>

                {state.match && !matchAvailable && (
                  <Link
                    href="/bewerbung-scanner"
                    className="rounded-full bg-warning-soft px-3 py-1.5 text-[11px] font-bold text-warning"
                  >
                    {t("search.matchUnavailable")}
                  </Link>
                )}

                <select
                  className="h-9 rounded-full border border-line bg-surface px-3 text-xs font-bold text-ink outline-none transition-colors focus:border-accent"
                  value={state.sort}
                  onChange={(event) =>
                    commitSearch((current) => ({
                      ...current,
                      sort: event.target.value as SearchUrlState["sort"],
                    }))
                  }
                  aria-label={t("search.sort.relevance")}
                >
                  {SORT_OPTIONS.map((option) => (
                    <option
                      key={option.value}
                      value={option.value}
                      disabled={
                        (option.value === "match" && !state.match) ||
                        (option.value === "distance" && !state.location)
                      }
                    >
                      {t(option.key)}
                    </option>
                  ))}
                </select>

                <label className="flex h-9 cursor-pointer items-center gap-2 rounded-full border border-line bg-surface px-3 text-xs font-semibold text-muted">
                  <input
                    type="checkbox"
                    checked={state.match}
                    onChange={(event) =>
                      commitSearch((current) => ({
                        ...current,
                        match: event.target.checked,
                        sort:
                          event.target.checked || current.sort !== "match"
                            ? current.sort
                            : "relevance",
                      }))
                    }
                    className="h-3.5 w-3.5 accent-accent"
                  />
                  {t("search.matchToggle")}
                </label>

                {hasAnySentHistory && (sentVisibleCount > 0 || hideSent) && (
                  <label className="flex h-9 cursor-pointer items-center gap-2 rounded-full border border-danger/30 bg-danger/5 px-3 text-xs font-semibold text-danger">
                    <input
                      type="checkbox"
                      checked={hideSent}
                      onChange={(event) => setHideSent(event.target.checked)}
                      className="h-3.5 w-3.5 accent-danger"
                    />
                    <span>{t("search.hideSentToggle")}</span>
                    {sentVisibleCount > 0 && (
                      <span className="num rounded-full bg-danger/15 px-1.5 py-0.5 text-[10px] font-bold text-danger">
                        {sentVisibleCount}
                      </span>
                    )}
                  </label>
                )}

                {(addableOfferIds.length >= 2 || bulkProgress !== null) && (
                  <button
                    type="button"
                    disabled={bulkProgress !== null || loading}
                    onClick={() => void addAllToCenter(addableOfferIds)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full bg-accent px-3.5 text-xs font-bold text-white shadow-sm transition-colors hover:bg-accent-deep disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <Icon name="send" size={13} />
                    <span>
                      {bulkProgress
                        ? t("search.addingAllToCenter", {
                            done: bulkProgress.done,
                            total: bulkProgress.total,
                          })
                        : t("search.addAllToCenter", {
                            count: addableOfferIds.length,
                          })}
                    </span>
                  </button>
                )}
              </div>

              {bulkSummary && (
                <div
                  role="status"
                  data-testid="bulk-add-summary"
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-4 py-2.5 text-xs font-semibold ${
                    bulkSummary.reachedLimit || bulkSummary.failed > 0
                      ? "border-amber-300/60 bg-warning-soft text-warning"
                      : "border-accent/30 bg-accent-soft text-accent"
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <Icon name="check" size={14} />
                    <span>
                      {t("search.bulkAddSummary", {
                        added: bulkSummary.added.toLocaleString(locale),
                      })}
                    </span>
                    {bulkSummary.duplicates > 0 && (
                      <span>
                        ·{" "}
                        {t("search.bulkAddDuplicates", {
                          count: bulkSummary.duplicates.toLocaleString(locale),
                        })}
                      </span>
                    )}
                    {bulkSummary.failed > 0 && (
                      <span>
                        ·{" "}
                        {t("search.bulkAddFailed", {
                          count: bulkSummary.failed.toLocaleString(locale),
                        })}
                      </span>
                    )}
                    {bulkSummary.reachedLimit && (
                      <span className="font-bold">
                        · {t("search.bulkAddLimitReached")}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <Link
                      href="/auto-bewerb"
                      className="inline-flex items-center gap-1 rounded-full bg-surface px-2.5 py-1 text-[11px] font-bold text-ink shadow-xs transition-colors hover:text-accent"
                    >
                      {t("search.centerCapacityOpen")}
                      <Icon name="arrowRight" size={11} className="rtl:-scale-x-100" />
                    </Link>
                    <button
                      type="button"
                      onClick={() => setBulkSummary(null)}
                      aria-label={t("common.close")}
                      className="flex h-6 w-6 items-center justify-center rounded-full opacity-70 transition-opacity hover:opacity-100"
                    >
                      <X size={13} />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Results */}
          <div
            className={`mt-4 min-w-0 space-y-4 transition-opacity ${
              loading && results !== null && results.length > 0
                ? "pointer-events-none opacity-50"
                : ""
            }`}
          >
            {loading && (results === null || results.length === 0) && (
              <div
                className="space-y-3"
                role="status"
                aria-label={t("search.loading")}
              >
                {[0, 1, 2].map((index) => (
                  <div
                    key={index}
                    className="surface-elevated rounded-3xl p-5"
                  >
                    <div className="flex gap-2">
                      <Skeleton className="h-5 w-16 rounded-full" />
                      <Skeleton className="h-5 w-24 rounded-full" />
                    </div>
                    <Skeleton className="mt-4 h-6 w-2/3" />
                    <Skeleton className="mt-2 h-4 w-1/2" />
                    <Skeleton className="mt-4 h-9 w-36 rounded-2xl" />
                  </div>
                ))}
              </div>
            )}
            {!loading && results !== null && results.length === 0 && !emailOnly && (
              <EmptyState icon="search" title={t("search.none")} />
            )}
            {/* The e-mail scan found no applicable offer within its bound —
                say so honestly instead of a blank list or "no results". */}
            {!loading &&
              results !== null &&
              results.length === 0 &&
              emailOnly && (
                <EmptyState
                  icon="mail"
                  title={t("search.applicableOnlyEmpty", {
                    scanned: (scanMeta?.scanned ?? EMAIL_SCAN_LIMIT).toLocaleString(locale),
                  })}
                />
              )}
            {/* Safety net: the scan only returns e-mail offers, but if a card
                ever lacked one (enrichment failure), it is still hidden. */}
            {!loading &&
              results !== null &&
              results.length > 0 &&
              (visibleResults?.length ?? 0) === 0 &&
              emailOnly && (
                <EmptyState
                  icon="mail"
                  title={t("search.applicableOnlyEmpty", {
                    scanned: (scanMeta?.scanned ?? EMAIL_SCAN_LIMIT).toLocaleString(locale),
                  })}
                />
              )}
            {!(loading && emailOnly) &&
              visibleResults?.map((opportunity) => {
              const company = opportunity.company_name || t("search.companyNotListed");
              const isSaved = savedIds.has(opportunity.id);
              const alreadySent = isOpportunityAlreadySent(
                opportunity,
                sentMatcherSets,
              );
              const isInCenter =
                addedIds.has(opportunity.id) ||
                isOpportunityAlreadySent(opportunity, activeCenterSets);
              const isAddingThis = addingIds.has(opportunity.id);
              const meta = [
                formatDay(opportunity.posted_at, locale)
                  ? t("search.posted", { date: formatDay(opportunity.posted_at, locale) ?? "" })
                  : null,
                formatDay(opportunity.valid_from, locale)
                  ? t("search.start", { date: formatDay(opportunity.valid_from, locale) ?? "" })
                  : null,
              ]
                .filter(Boolean)
                .join(" · ");

              return (
              <article
                key={opportunity.id}
                data-opportunity-id={opportunity.id}
                data-already-sent={alreadySent ? "true" : undefined}
                tabIndex={0}
                onClick={(event) => {
                  const target = event.target as HTMLElement | null;
                  if (target?.closest("a, button, input, select, textarea, label")) {
                    return;
                  }
                  if (
                    typeof window !== "undefined" &&
                    window.getSelection()?.toString().trim()
                  ) {
                    return;
                  }
                  openDetails(opportunity.id, opportunity);
                }}
                onKeyDown={(event) => {
                  if (event.target !== event.currentTarget) return;
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    openDetails(opportunity.id, opportunity);
                  }
                }}
                className={`group relative min-w-0 w-full rounded-3xl cursor-pointer border bg-surface p-4 shadow-[var(--shadow-card)] outline-none transition-[transform,box-shadow,border-color] duration-200 hover:-translate-y-0.5 hover:border-accent/40 hover:shadow-[var(--shadow-float)] focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/40 [content-visibility:auto] [contain-intrinsic-size:auto_210px] sm:p-5 ${
                  returnHighlightId === opportunity.id || openingId === opportunity.id
                    ? "border-accent ring-2 ring-accent/40"
                    : alreadySent
                      ? "border-danger/40"
                      : "border-line"
                }`}
              >
                  {/* Bookmark floats in the corner so the company row and the
                      German job title get the full card width. */}
                  <div
                    className="absolute end-3 top-3 z-10"
                    onClick={(event) => event.stopPropagation()}
                  >
                    <SaveOpportunityButton
                      opportunityKey={opportunity.id}
                      initialSaved={isSaved}
                      compact
                      onSavedChange={markSaved(opportunity.id)}
                    />
                  </div>
                  {alreadySent && (
                    <div className="mb-3 pe-12">
                      <p
                        role="status"
                        className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-danger/30 bg-danger/10 px-3 py-1 text-xs font-bold leading-snug text-danger"
                      >
                        <Icon name="check" size={13} className="shrink-0" />
                        <span>{t("search.alreadySentBefore")}</span>
                      </p>
                    </div>
                  )}
                  {/* Avatar: company initials — turns into the saved-state
                      brand gradient with a bookmark icon (reference look). */}
                  <div className="flex min-w-0 items-center gap-3.5 pe-12">
                    <span
                      aria-hidden="true"
                      className={`flex h-13 w-13 shrink-0 items-center justify-center rounded-2xl transition-colors duration-300 ${
                        isSaved ? "text-white" : "bg-accent-soft text-accent"
                      }`}
                      style={isSaved ? { backgroundImage: "var(--gradient-neon)" } : undefined}
                    >
                      {isSaved ? (
                        <Icon name="bookmark" size={20} />
                      ) : (
                        <span className="text-sm font-extrabold">{initials(company)}</span>
                      )}
                    </span>
                    <p className="min-w-0 truncate text-sm font-bold text-ink">{company}</p>
                  </div>
                  <h2 className="mt-2.5 break-words text-[15px] font-semibold leading-6 text-ink transition-colors group-hover:text-accent sm:text-base">
                    {opportunity.title}
                  </h2>

                  <div className="mt-3 flex flex-wrap items-center gap-1.5">
                    {/* Application-type indicators first (reference: "Online
                        form" chip) — derived from real per-opportunity data. */}
                    {opportunity.application_url && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-accent">
                        <Icon name="file" size={11} />
                        {t("opp.typeOnline")}
                      </span>
                    )}
                    {opportunity.contact?.email && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-line-strong bg-surface px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-muted">
                        <Icon name="mail" size={11} />
                        {t("opp.typeEmail")}
                      </span>
                    )}
                    {opportunity.profession && (
                      <span className="rounded-full border border-line-strong bg-surface px-2.5 py-1 text-[10px] font-bold text-muted">
                        {opportunity.profession}
                      </span>
                    )}
                    {opportunity.salary?.label && (
                      <span className="rounded-full bg-success-soft px-2.5 py-1 text-[10px] font-bold text-success">
                        {opportunity.salary.label}
                      </span>
                    )}
                    {opportunity.employment_type && (
                      <span className="rounded-full bg-surface-2 px-2.5 py-1 text-[10px] font-bold text-muted">
                        {opportunity.employment_type}
                      </span>
                    )}
                    {opportunity.home_office === true && (
                      <span className="rounded-full bg-surface-2 px-2.5 py-1 text-[10px] font-bold text-muted">
                        {t("search.homeOfficeBadge")}
                      </span>
                    )}
                    {opportunity.career_change_friendly === true && (
                      <span className="rounded-full bg-success-soft px-2.5 py-1 text-[10px] font-bold text-success">
                        {t("search.careerChanger")}
                      </span>
                    )}
                    {opportunity.training_type &&
                      !(
                        opportunity.goal === "ausbildung" &&
                        opportunity.training_type === "AUSBILDUNG"
                      ) && (
                        <span className="rounded-full bg-ai-soft px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-ai">
                          {opportunity.training_type.toLowerCase().replaceAll("_", " ")}
                        </span>
                      )}
                  </div>

                  <div className="mt-4 flex flex-col items-stretch gap-3 border-t border-line pt-3 sm:flex-row sm:items-end sm:justify-between">
                    <div className="min-w-0 sm:flex-1">
                      <p className="flex items-center gap-1.5 text-xs font-semibold text-ink-soft">
                        <Pin size={13} strokeWidth={2} aria-hidden="true" className="shrink-0 text-faint" />
                        <span className="truncate">
                          {opportunity.location || t("search.locationNotListed")}
                        </span>
                        {opportunity.distance_km !== null && (
                          <span className="shrink-0 text-faint">· {opportunity.distance_km} km</span>
                        )}
                      </p>
                      {meta && <p className="mt-1 truncate text-[11px] text-faint">{meta}</p>}
                    </div>

                    <div
                      className="grid w-full min-w-0 grid-cols-2 gap-1.5 sm:flex sm:w-auto sm:shrink-0 sm:flex-wrap sm:items-center"
                      onClick={(event) => event.stopPropagation()}
                    >
                      {/* "Add to application center" — ONLY on offers the
                          source documents an application e-mail for (the
                          server re-checks on every add; the e-mail gate is
                          the feature's contract). */}
                      {cardHasApplicationEmail(opportunity) &&
                        (isInCenter ? (
                          // Transferred (or already active in center): flips to
                          // the inline success state and links to the center.
                          <Link
                            href="/auto-bewerb"
                            className="col-span-2 inline-flex min-h-10 w-full items-center justify-center gap-1 rounded-xl bg-accent-soft px-3 py-2 text-[11px] font-bold text-accent transition-colors hover:bg-accent/20 sm:col-span-1 sm:min-h-9 sm:w-auto sm:rounded-full sm:px-3.5 sm:text-xs"
                          >
                            <Icon name="check" size={12} />
                            {t("search.addedToCenter")}
                          </Link>
                        ) : (
                          <button
                            type="button"
                            disabled={isAddingThis}
                            aria-busy={isAddingThis}
                            onClick={(event) => {
                              event.stopPropagation();
                              void addToCenter(opportunity.id);
                            }}
                            className="col-span-2 inline-flex min-h-10 w-full items-center justify-center gap-1 rounded-xl bg-accent px-3 py-2 text-[11px] font-bold text-white transition-colors hover:bg-accent-deep disabled:cursor-not-allowed disabled:opacity-60 sm:col-span-1 sm:min-h-9 sm:w-auto sm:rounded-full sm:px-3.5 sm:text-xs"
                          >
                            <Icon name="send" size={12} />
                            {isAddingThis
                              ? t("search.addingToCenter")
                              : t("search.addToCenter")}
                          </button>
                        ))}
                      <a
                        href={opportunity.application_url ?? opportunity.source_url}
                        target="_blank"
                        rel="noreferrer"
                        onClick={(event) => event.stopPropagation()}
                        className="col-span-2 inline-flex min-h-10 w-full items-center justify-center gap-1 rounded-xl px-3 py-2 text-[11px] font-bold text-ink-soft transition-colors hover:bg-surface-2 hover:text-ink sm:col-span-1 sm:min-h-9 sm:w-auto sm:rounded-full sm:px-3 sm:text-xs"
                      >
                        {t("search.apply")}
                        <Icon name="arrowRight" size={12} className="rtl:-scale-x-100" />
                      </a>
                    </div>
                  </div>

                  {addError?.id === opportunity.id && (
                    <p role="alert" className="mt-2 text-xs font-semibold text-danger">
                      {t(`search.addToCenterErrors.${addError.code}`)}
                    </p>
                  )}
                  {addedIds.has(opportunity.id) && (
                    <p className="mt-2 text-xs font-semibold text-accent">
                      {t("search.addedToCenterNote")}
                    </p>
                  )}

                  {opportunity.match && (
                    <MatchSummaryPanel
                      match={opportunity.match}
                      t={t}
                      variant="full"
                    />
                  )}
                </article>
              );
            })}
          </div>

          {/* Email-only mode: allow scanning the next 200-offer batch when more results exist */}
          {emailOnly &&
            !loading &&
            scanMeta &&
            !scanMeta.exhausted &&
            scanMeta.nextOffset !== null &&
            scanMeta.nextOffset < Math.min(scanMeta.total, SEARCH_SOURCE_LIMIT) && (
              <div className="mt-6 flex justify-center">
                <button
                  type="button"
                  disabled={scanningMore}
                  onClick={() => void scanMoreEmailOffers()}
                  className="inline-flex h-11 items-center gap-2 rounded-full border border-accent/40 bg-accent-soft px-5 text-sm font-bold text-accent transition-colors hover:bg-accent hover:text-white disabled:cursor-wait disabled:opacity-60"
                >
                  <Icon name="mail" size={15} />
                  <span>
                    {scanningMore
                      ? t("search.scanningMoreEmailOffers")
                      : t("search.scanMoreEmailOffers", {
                          count: Math.min(
                            EMAIL_SCAN_LIMIT,
                            Math.min(scanMeta.total, SEARCH_SOURCE_LIMIT) -
                              scanMeta.nextOffset,
                          ).toLocaleString(locale),
                        })}
                  </span>
                </button>
              </div>
            )}

          {/* Pagination (hidden in email-only scan mode, which returns all collected offers at once) */}
          {!emailOnly && results !== null && results.length > 0 && (
            <div className="mt-6 flex items-center justify-center gap-2">
              <button
                type="button"
                disabled={!hasPrev || loading}
                onClick={() =>
                  commitSearch((current) => ({ ...current, page: current.page - 1 }), false)
                }
                aria-label={t("search.previous")}
                className="inline-flex h-11 items-center gap-1.5 rounded-full border border-line bg-surface px-4 text-sm font-bold text-ink transition-colors hover:border-accent/40 hover:text-accent disabled:opacity-40"
              >
                <Icon name="chevronLeft" size={15} className="rtl:hidden" />
                <Icon name="chevronRight" size={15} className="hidden rtl:block" />
                <span className="hidden sm:inline">{t("search.previous")}</span>
              </button>
              <span className="num rounded-full bg-surface-2 px-4 py-2.5 text-xs font-bold text-muted">
                {t("search.page", {
                  page: state.page,
                  total: Math.max(1, Math.ceil(maxReachable / PAGE_SIZE)),
                })}
              </span>
              <button
                type="button"
                disabled={!hasNext || loading}
                onClick={() =>
                  commitSearch((current) => ({ ...current, page: current.page + 1 }), false)
                }
                aria-label={t("search.next")}
                className="inline-flex h-11 items-center gap-1.5 rounded-full border border-line bg-surface px-4 text-sm font-bold text-ink transition-colors hover:border-accent/40 hover:text-accent disabled:opacity-40"
              >
                <span className="hidden sm:inline">{t("search.next")}</span>
                <Icon name="chevronRight" size={15} className="rtl:hidden" />
                <Icon name="chevronLeft" size={15} className="hidden rtl:block" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Half-screen detail drawer — opens IN PLACE over the search results
          (no new page, no new tab); the official site is reached only by the
          explicit "open official page" / Apply action inside it. */}
      {drawerOpportunity && (
        <OpportunityDetailDrawer
          initial={drawerOpportunity}
          locale={locale}
          t={t}
          onClose={closeDetails}
        />
      )}
    </div>
  );
}
