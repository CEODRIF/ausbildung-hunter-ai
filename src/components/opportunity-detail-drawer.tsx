"use client";

/**
 * Half-screen offer-detail drawer (opens IN PLACE — no new page, no new tab).
 *
 * The official source (arbeitsagentur.de) sends `x-frame-options: deny`, so
 * its page can never be embedded in an iframe. Instead the drawer renders the
 * SAME source data we already hold (the exact record the detail page shows),
 * which is what "opens easily" means here:
 *
 *   1. opens INSTANTLY — the card row already in memory is rendered at once;
 *   2. then upgrades itself with /api/opportunities/[id] (description,
 *      contact, tasks, requirements, per-user match);
 *   3. the official site is still one EXPLICIT click away ("open official
 *      page" / Apply) — a deliberate new-tab action, never an automatic one.
 *
 * Desktop: the panel covers exactly half the viewport (50vw); on phones a
 * half-width panel is unusable, so it goes full-width there. Esc or a
 * backdrop click closes; body scroll is locked while open and focus moves to
 * the panel on open and back to the trigger on close.
 */
import { LoaderCircle, X } from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { CopyEmailButton } from "@/components/copy-email";
import { SaveOpportunityButton } from "@/components/opportunity-save-button";
import type { Opportunity } from "@/lib/opportunities/types";

type T = (path: string, vars?: Record<string, string | number>) => string;

function formatDay(iso: string | null, locale: string): string | null {
  if (!iso) return null;
  const parsed = new Date(iso);
  return Number.isNaN(parsed.getTime())
    ? null
    : new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(parsed);
}

const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

type DetailsState =
  | { status: "loading" }
  | { status: "ready"; opportunity: Opportunity; matchAvailable: boolean }
  | { status: "error" };

export function OpportunityDetailDrawer({
  initial,
  locale,
  t,
  onClose,
}: {
  /** The card row already in memory — rendered immediately (no blank wait). */
  initial: Opportunity;
  locale: string;
  t: T;
  onClose: () => void;
}) {
  const [details, setDetails] = useState<DetailsState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const closeRef = useRef<HTMLButtonElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);

  // Details upgrade: the card data is already on screen, so a failed or slow
  // fetch only degrades the LOWER sections (with retry), never the opening.
  useEffect(() => {
    // `details` is already "loading" here — initially by useState and on
    // retry by the click handler (no synchronous set-state in this effect).
    const controller = new AbortController();
    fetch(`/api/opportunities/${encodeURIComponent(initial.id)}`, {
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) throw new Error(`status ${res.status}`);
        const body = (await res.json()) as {
          opportunity: Opportunity;
          match_available: boolean;
        };
        setDetails({
          status: "ready",
          opportunity: body.opportunity,
          matchAvailable: body.match_available,
        });
      })
      .catch((error: unknown) => {
        // Aborted = the drawer closed — not an error to show.
        if (error instanceof DOMException && error.name === "AbortError") return;
        setDetails({ status: "error" });
      });
    return () => controller.abort();
  }, [initial.id, attempt]);

  // Focus into the panel on open; restore it to the trigger on close.
  useEffect(() => {
    triggerRef.current = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
      triggerRef.current?.focus?.();
    };
  }, []);

  const onKeyDown = useCallback((event: KeyboardEvent) => {
    if (event.key === "Escape") onClose();
  }, [onClose]);

  const opp = details.status === "ready" ? details.opportunity : initial;
  const applyHref = opp.application_url ?? opp.source_url;
  const applyLabel = opp.application_url
    ? t("account.applyAtCompany")
    : t("account.openInJobbörse");

  // Same source-of-truth as the detail page: source contact block first, then
  // the provenance-checked company enrichment; shape-checked, never guessed.
  const sourceEmail =
    opp.contact?.email && EMAIL_SHAPE.test(opp.contact.email)
      ? opp.contact.email
      : null;
  const companyEmail =
    !sourceEmail &&
    opp.enrichment?.email &&
    EMAIL_SHAPE.test(opp.enrichment.email)
      ? opp.enrichment.email
      : null;
  const email = sourceEmail ?? companyEmail;

  return (
    <div className="fixed inset-0 z-50">
      {/* Backdrop — clicking it closes the drawer (the search stays put). */}
      <button
        type="button"
        aria-label={t("search.drawer.close")}
        onClick={onClose}
        className="absolute inset-0 h-full w-full cursor-default bg-navy/60 backdrop-blur-[2px]"
      />
      {/* Panel: exactly half the screen on sm+, full-width on phones. */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("search.drawer.ariaLabel")}
        onKeyDown={onKeyDown}
        className="absolute inset-y-0 end-0 flex w-full flex-col overflow-hidden bg-surface shadow-[var(--shadow-float)] sm:w-1/2"
      >
        {/* Header */}
        <div
          className="flex items-start gap-3 border-b border-line px-4 py-4 sm:px-5"
          style={{ paddingTop: "max(1rem, env(safe-area-inset-top))" }}
        >
          <div className="min-w-0 flex-1">
            <p className="truncate text-lg font-bold tracking-tight text-ink">
              {opp.title}
            </p>
            <p className="mt-0.5 truncate text-xs text-muted">
              {opp.company_name || t("search.companyNotListed")} ·{" "}
              {opp.location || t("search.locationNotListed")}
            </p>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label={t("search.drawer.close")}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-muted transition-colors hover:bg-surface-2 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
          >
            <X size={18} strokeWidth={2.2} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-lg bg-accent-soft px-2 py-1 text-[10px] font-bold uppercase text-accent">
              {t(
                opp.goal === "ausbildung" ? "dash.goalAusbildung" : "dash.goalArbeit",
              )}
            </span>
            {opp.training_type && (
              <span className="rounded-lg bg-ai-soft px-2 py-1 text-[10px] font-bold uppercase text-ai">
                {opp.training_type.toLowerCase().replaceAll("_", " ")}
              </span>
            )}
            {opp.salary?.label && (
              <span className="rounded-lg bg-success-soft px-2 py-1 text-[10px] font-bold text-success">
                {opp.salary.label}
              </span>
            )}
            {opp.home_office === true && (
              <span className="rounded-lg bg-surface-2 px-2 py-1 text-[10px] font-bold text-muted">
                {t("account.homeOfficePossible")}
              </span>
            )}
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
            <Info label={t("account.source")} value={opp.source_name} />
            <Info
              label={t("account.posted")}
              value={formatDay(opp.posted_at, locale) || t("account.notProvided")}
            />
            <Info
              label={t("account.plannedStart")}
              value={formatDay(opp.valid_from, locale) || t("account.notProvided")}
            />
            <Info
              label={t("account.workingTime")}
              value={opp.employment_type || t("account.notSpecified")}
            />
            <Info
              label={t("account.occupation")}
              value={opp.profession || t("account.notSpecified")}
            />
            <Info
              label={
                opp.goal === "ausbildung"
                  ? t("account.trainingSalary")
                  : t("account.salary")
              }
              value={opp.salary?.label ?? t("account.notSpecified")}
            />
          </div>

          {details.status === "loading" && (
            <p className="mt-6 flex items-center gap-2 text-xs font-semibold text-muted">
              <LoaderCircle size={14} className="animate-spin" aria-hidden="true" />
              {t("search.drawer.loadingDetails")}
            </p>
          )}

          {details.status === "error" && (
            <div className="mt-6 rounded-2xl bg-surface-2 p-4">
              <p className="text-xs font-semibold text-muted">
                {t("search.drawer.loadFailed")}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setDetails({ status: "loading" });
                    setAttempt((n) => n + 1);
                  }}
                  className="rounded-full bg-accent px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-accent-deep"
                >
                  {t("search.drawer.retry")}
                </button>
                <a
                  href={opp.source_url}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-full border border-line-strong px-4 py-2 text-xs font-bold text-ink-soft transition-colors hover:bg-surface-2"
                >
                  {t("search.drawer.openOfficial")}
                </a>
              </div>
            </div>
          )}

          {details.status === "ready" && (
            <>
              {opp.description && (
                <div className="mt-6 whitespace-pre-wrap text-sm leading-7 text-muted">
                  {opp.description}
                </div>
              )}
              {(opp.tasks.length > 0 || opp.requirements.length > 0) && (
                <div className="mt-6 grid gap-6">
                  {opp.tasks.length > 0 && (
                    <section>
                      <h3 className="text-xs font-bold uppercase tracking-[0.08em] text-ink">
                        {t("account.tasks")}
                      </h3>
                      <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-muted">
                        {opp.tasks.map((task) => (
                          <li key={task}>{task}</li>
                        ))}
                      </ul>
                    </section>
                  )}
                  {opp.requirements.length > 0 && (
                    <section>
                      <h3 className="text-xs font-bold uppercase tracking-[0.08em] text-ink">
                        {t("account.requirements")}
                      </h3>
                      <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-muted">
                        {opp.requirements.map((requirement) => (
                          <li key={requirement}>{requirement}</li>
                        ))}
                      </ul>
                    </section>
                  )}
                </div>
              )}
            </>
          )}

          {details.status === "ready" && (
            <div className="mb-2 mt-6 rounded-2xl bg-surface-2 p-4">
              <h3 className="text-xs font-bold uppercase tracking-[0.08em] text-ink">
                {t("account.contact")}
              </h3>
              <div className="mt-3 space-y-2.5">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="text-[10px] font-bold uppercase tracking-[0.08em] text-faint">
                    {t("account.email")}
                  </span>
                  {email ? (
                    <>
                      <span className="break-all text-sm font-semibold text-ink-soft">
                        {email}
                      </span>
                      <CopyEmailButton email={email} />
                      {companyEmail && (
                        <span className="text-xs text-muted">
                          {t("account.emailFromCompany")}
                        </span>
                      )}
                    </>
                  ) : (
                    <span className="text-sm text-muted">
                      {t("account.emailNotAvailable")}
                    </span>
                  )}
                </div>
                {opp.contact?.person && (
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-[10px] font-bold uppercase tracking-[0.08em] text-faint">
                      {t("account.person")}
                    </span>
                    <span className="text-sm font-semibold text-ink-soft">
                      {opp.contact.person}
                    </span>
                  </div>
                )}
                {opp.contact?.phone && (
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-[10px] font-bold uppercase tracking-[0.08em] text-faint">
                      {t("account.phone")}
                    </span>
                    <span className="text-sm font-semibold text-ink-soft">
                      {opp.contact.phone}
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer — the ONLY place the official site is opened, and it is an
            explicit click (never automatic), so "open an offer" itself keeps
            the user on the search page. */}
        <div
          className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-3 sm:px-5"
          style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
        >
          <a
            href={applyHref}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-10 items-center rounded-xl bg-navy px-5 py-2.5 text-sm font-semibold text-white transition-opacity hover:opacity-90"
          >
            {applyLabel} →
          </a>
          <SaveOpportunityButton
            opportunityKey={opp.id}
            initialSaved={false}
          />
          <a
            href={opp.source_url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-10 items-center rounded-xl px-4 py-2.5 text-sm font-semibold text-ink-soft transition-colors hover:bg-surface-2 hover:text-ink"
          >
            {t("search.drawer.openOfficial")}
          </a>
        </div>
      </div>
    </div>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-surface-2 p-3">
      <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-faint">
        {label}
      </p>
      <p className="mt-1 truncate text-xs font-semibold text-ink-soft">{value}</p>
    </div>
  );
}
