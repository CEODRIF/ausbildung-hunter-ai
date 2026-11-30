"use client";

/**
 * Landing hero search — a WORKING, live search field.
 *
 * The previous markup was a plain GET form whose input text was painted with
 * the dark-theme ink token (`text-ink`, near-white #f4f7f5) INSIDE the white
 * search card: typed characters and the caret were white-on-white, so the bar
 * looked dead ("لا يكتب — يبقى أبيض"). The field therefore paints itself with
 * fixed light-on-dark-agnostic colors (`[color-scheme:light]`, dark text) so it
 * is readable in both themes, and its id comes from `useId` so the document can
 * never carry two `hero-keyword` elements (the old page had a hidden duplicate).
 *
 * While typing (debounced, ≥ 2 characters) it asks the public
 * `/api/search-count` endpoint for ONE number — the count of matching offers.
 * Only the count is shown; the offers themselves are never listed here. Going
 * further requires a sign-in:
 *
 *   - signed-out visitor → `/login?returnTo=/opportunities?q=…` (the login
 *     action re-validates returnTo server-side before redirecting);
 *   - signed-in visitor → straight to `/opportunities?q=…`.
 *
 * The form keeps its real `action="/opportunities" method="get"` so the call to
 * action still works with JS disabled (and anonymous visitors hit the same
 * server-side login gate on /opportunities).
 */
import { ArrowRight, Lock, Search } from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { useI18n } from "@/lib/i18n";
import { localeForLang } from "@/lib/i18n/core";

const MIN_QUERY_LENGTH = 2;
const DEBOUNCE_MS = 300;

type CountState =
  | { status: "idle" }
  | { status: "searching" }
  | { status: "count"; count: number; query: string }
  | { status: "empty"; query: string };

export function HeroSearch({ signedIn }: { signedIn: boolean }) {
  const { t, lang } = useI18n();
  const inputId = useId();
  const [query, setQuery] = useState("");
  const [state, setState] = useState<CountState>({ status: "idle" });
  const [open, setOpen] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const trimmed = query.trim();

  // Unmount hygiene: no orphan debounce timer or in-flight count request.
  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      abortRef.current?.abort();
    },
    [],
  );

  const loadCount = useCallback(async (q: string) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setState({ status: "searching" });
    try {
      const res = await fetch(`/api/search-count?q=${encodeURIComponent(q)}`, {
        signal: controller.signal,
      });
      if (!res.ok) return; // degraded source → simply no panel
      const data = (await res.json()) as { count?: number };
      if (controller.signal.aborted) return;
      const count = typeof data.count === "number" ? data.count : 0;
      setState(
        count > 0
          ? { status: "count", count, query: q }
          : { status: "empty", query: q },
      );
    } catch {
      // Aborted or network failure — the next keystroke starts over.
    }
  }, []);

  const onChange = (value: string) => {
    setQuery(value);
    const q = value.trim();
    if (timerRef.current) clearTimeout(timerRef.current);
    if (q.length < MIN_QUERY_LENGTH) {
      abortRef.current?.abort();
      setState({ status: "idle" });
      setOpen(false);
      return;
    }
    setOpen(true);
    timerRef.current = setTimeout(() => void loadCount(q), DEBOUNCE_MS);
  };

  /** The gated step: offers live behind a sign-in. */
  const go = () => {
    const q = trimmed;
    if (!q) return;
    const target = `/opportunities?q=${encodeURIComponent(q)}`;
    window.location.href = signedIn
      ? target
      : `/login?returnTo=${encodeURIComponent(target)}`;
  };

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    // JS on: the gated navigation replaces the plain GET submit.
    event.preventDefault();
    go();
  };

  const showPanel =
    open &&
    (state.status === "searching" ||
      state.status === "count" ||
      state.status === "empty");

  const panel = (() => {
    if (state.status === "searching") {
      return <p className="text-xs font-semibold text-muted">{t("v2.hero.searching")}</p>;
    }
    if (state.status === "empty") {
      return (
        <p className="text-sm font-bold text-ink">
          {t("v2.hero.noResults", { query: state.query })}
        </p>
      );
    }
    if (state.status === "count") {
      const formatted = new Intl.NumberFormat(localeForLang(lang)).format(
        state.count,
      );
      return (
        <>
          <p className="text-sm font-bold text-ink">
            {t("v2.hero.resultsCount", { count: formatted, query: state.query })}
          </p>
          <p className="mt-1 inline-flex items-center gap-1.5 text-xs font-semibold text-muted">
            {signedIn ? (
              t("v2.hero.countHintGo")
            ) : (
              <>
                <Lock size={12} strokeWidth={2.5} aria-hidden="true" />
                {t("v2.hero.countHintLogin")}
              </>
            )}
          </p>
        </>
      );
    }
    return null;
  })();

  return (
    <div className="hero-search-wrap relative w-full max-w-2xl">
      {/* Real GET form: the call to action still works with JS disabled. */}
      <form
        action="/opportunities"
        method="get"
        onSubmit={onSubmit}
        className="hero-search flex w-full items-center gap-2 rounded-full bg-white/95 p-2 shadow-[0_22px_48px_-20px_rgba(11,31,51,0.6)] ring-1 ring-white/40 backdrop-blur-md transition-shadow focus-within:shadow-[0_26px_56px_-18px_rgba(11,31,51,0.65)]"
      >
        <label htmlFor={inputId} className="sr-only">
          {t("v2.hero.searchPlaceholder")}
        </label>
        <Search
          size={19}
          strokeWidth={2}
          aria-hidden="true"
          className="ms-3 shrink-0 text-slate-400"
        />
        <input
          id={inputId}
          name="q"
          type="search"
          autoComplete="off"
          value={query}
          onChange={(event) => onChange(event.target.value)}
          onFocus={() => setOpen(true)}
          onBlur={() => {
            // Give a panel click time to fire before the panel closes.
            window.setTimeout(() => setOpen(false), 120);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") setOpen(false);
          }}
          placeholder={t("v2.hero.searchPlaceholder")}
          aria-describedby={showPanel ? `${inputId}-count` : undefined}
          className="min-w-0 flex-1 bg-transparent px-2 py-2.5 text-sm text-slate-900 caret-slate-900 outline-none [color-scheme:light] placeholder:text-slate-400 sm:text-base"
        />
        <button
          type="submit"
          className="btn-neon inline-flex shrink-0 items-center gap-2 rounded-full px-4 py-3 text-sm font-bold text-white sm:px-6"
        >
          <span className="hidden sm:inline">{t("v2.hero.searchCta")}</span>
          <ArrowRight size={17} strokeWidth={2.2} className="rtl:rotate-180" />
        </button>
      </form>

      {showPanel && (
        <div
          id={`${inputId}-count`}
          role="status"
          className="absolute inset-x-3 top-full z-20 mt-2 rounded-2xl border border-line-strong bg-surface px-4 py-3 text-start shadow-[var(--shadow-float)] sm:inset-x-6"
        >
          {state.status === "count" && !signedIn ? (
            <button
              type="button"
              onClick={go}
              className="-m-1 w-full rounded-xl p-1 text-start transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
            >
              {panel}
            </button>
          ) : (
            panel
          )}
        </div>
      )}
    </div>
  );
}
