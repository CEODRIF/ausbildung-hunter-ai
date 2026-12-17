import type { MatchDimension, MatchResult } from "@/lib/opportunities/matching";
import type { TranslateVars } from "@/lib/i18n/core";

type T = (path: string, vars?: TranslateVars) => string;

interface MatchTierStyle {
  key: "strong" | "good" | "fair" | "low";
  badge: string;
  bar: string;
  scoreText: string;
  panelBorder: string;
}

export function resolveMatchTier(score: number): MatchTierStyle {
  if (score >= 80) {
    return {
      key: "strong",
      badge: "border-success/30 bg-success-soft text-success",
      bar: "bg-success",
      scoreText: "text-success",
      panelBorder: "border-success/20 bg-success-soft/20",
    };
  }
  if (score >= 65) {
    return {
      key: "good",
      badge: "border-accent/30 bg-accent-soft text-accent",
      bar: "bg-accent",
      scoreText: "text-accent",
      panelBorder: "border-accent/20 bg-surface-2/80",
    };
  }
  if (score >= 45) {
    return {
      key: "fair",
      badge: "border-warning/30 bg-warning-soft text-warning",
      bar: "bg-warning",
      scoreText: "text-warning",
      panelBorder: "border-warning/25 bg-warning-soft/15",
    };
  }
  return {
    key: "low",
    badge: "border-danger/25 bg-danger/10 text-danger",
    bar: "bg-danger",
    scoreText: "text-danger",
    panelBorder: "border-danger/20 bg-danger/5",
  };
}

const DIM_PRIORITY: Record<MatchDimension["status"], number> = {
  match: 0,
  partial: 1,
  mismatch: 2,
  unknown: 3,
  not_applicable: 4,
};

function pickEvaluatedDimensions(
  dimensions: MatchDimension[],
  maxCount: number,
): MatchDimension[] {
  return dimensions
    .filter(
      (d) =>
        d.status === "match" ||
        d.status === "partial" ||
        d.status === "mismatch",
    )
    .sort((a, b) => DIM_PRIORITY[a.status] - DIM_PRIORITY[b.status])
    .slice(0, maxCount);
}

function dimensionChipTone(status: MatchDimension["status"]): {
  glyph: string;
  classes: string;
} {
  if (status === "match") {
    return {
      glyph: "✓",
      classes: "border-success/25 bg-success-soft/80 text-success",
    };
  }
  if (status === "partial") {
    return {
      glyph: "~",
      classes: "border-warning/25 bg-warning-soft/80 text-warning",
    };
  }
  return {
    glyph: "×",
    classes: "border-danger/25 bg-danger/10 text-danger",
  };
}

/**
 * Shared visual Match summary panel used on both `/opportunities` (`variant="full"`)
 * and `/dashboard` (`variant="compact"`). Renders:
 *  - Color-coded score tier badge + percentage + horizontal match bar
 *  - Localized dimension breakdown chips (Goal, Role, Education, Skills, Languages, Location…)
 *  - Concise evidence highlights (or missing profile guidance when `incomplete`).
 */
export function MatchSummaryPanel({
  match,
  t,
  variant = "full",
}: {
  match: MatchResult;
  t: T;
  variant?: "full" | "compact";
}) {
  if (match.status === "unavailable") return null;

  if (match.status === "incomplete" || match.score === null) {
    return (
      <div
        className={`rounded-2xl border border-warning/25 bg-warning-soft/20 ${
          variant === "compact" ? "mt-2 px-3 py-2" : "mt-3 p-3.5"
        }`}
      >
        <p className="text-xs font-bold text-warning">
          {t("search.matchIncomplete")}
        </p>
        {match.missing_information.length > 0 && (
          <ul className="mt-1 space-y-0.5 text-[11px] leading-4 text-muted">
            {match.missing_information
              .slice(0, variant === "compact" ? 1 : 2)
              .map((line, index) => (
                <li key={index} className="truncate">
                  △ {line}
                </li>
              ))}
          </ul>
        )}
      </div>
    );
  }

  const tier = resolveMatchTier(match.score);
  const evaluated = pickEvaluatedDimensions(
    match.dimensions,
    variant === "compact" ? 4 : 6,
  );

  if (variant === "compact") {
    return (
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${tier.badge}`}
        >
          <span className="num">{match.score}%</span>
          <span className="opacity-70">·</span>
          <span>{t(`dash.matchUi.${tier.key}`)}</span>
        </span>
        {match.ai_assisted && (
          <span className="inline-flex items-center gap-1 rounded-full border border-ai/25 bg-ai-soft px-2 py-0.5 text-[10px] font-bold text-ai">
            ✦ {t("dash.matchUi.aiBadge")}
          </span>
        )}
        <span
          className="hidden h-1.5 w-14 overflow-hidden rounded-full bg-surface-2 sm:inline-block"
          aria-hidden="true"
        >
          <span
            className={`block h-full rounded-full ${tier.bar}`}
            style={{ width: `${match.score}%` }}
          />
        </span>
        {evaluated.map((dim) => {
          const chip = dimensionChipTone(dim.status);
          return (
            <span
              key={dim.id}
              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${chip.classes}`}
            >
              <span aria-hidden="true">{chip.glyph}</span>
              <span>{t(`dash.matchUi.dims.${dim.id}`)}</span>
            </span>
          );
        })}
      </div>
    );
  }

  return (
    <div className={`mt-3 rounded-2xl border p-3.5 ${tier.panelBorder}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-extrabold ${tier.badge}`}
          >
            <span className="num">{t("search.match", { score: match.score })}</span>
          </span>
          <span className={`text-xs font-bold ${tier.scoreText}`}>
            {t(`dash.matchUi.${tier.key}`)}
          </span>
          {match.ai_assisted && (
            <span className="inline-flex items-center gap-1 rounded-full border border-ai/25 bg-ai-soft px-2 py-0.5 text-[10px] font-bold text-ai">
              ✦ {t("dash.matchUi.aiBadge")}
            </span>
          )}
        </div>
        <div
          className="h-2 w-24 overflow-hidden rounded-full bg-surface sm:w-28"
          aria-hidden="true"
        >
          <div
            className={`h-full rounded-full transition-[width] duration-300 ${tier.bar}`}
            style={{ width: `${match.score}%` }}
          />
        </div>
      </div>

      {evaluated.length > 0 && (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {evaluated.map((dim) => {
            const chip = dimensionChipTone(dim.status);
            return (
              <span
                key={dim.id}
                title={dim.evidence[0] ?? undefined}
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${chip.classes}`}
              >
                <span aria-hidden="true">{chip.glyph}</span>
                <span>{t(`dash.matchUi.dims.${dim.id}`)}</span>
              </span>
            );
          })}
        </div>
      )}

      {match.reasons.length > 0 && (
        <ul className="mt-2 space-y-0.5 text-xs text-muted">
          {match.reasons.slice(0, 2).map((line, index) => (
            <li key={index} className="truncate">
              ✓ {line}
            </li>
          ))}
        </ul>
      )}

      {match.gaps && match.gaps.length > 0 && (
        <ul className="mt-1.5 space-y-0.5 text-xs text-warning">
          {match.gaps.slice(0, 2).map((gap, index) => (
            <li key={index} className="truncate">
              △ {gap}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
