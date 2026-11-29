import "server-only";
import {
  normalizeSearchParams,
  parseCitiesParam,
  searchParamsSchema,
  type OpportunitySearchParams,
} from "./types";

/**
 * Parse + validate the search query params shared by the search route and the
 * e-mail-scan route. One parser, two routes: the scan must walk EXACTLY the
 * search the user sees, so the two can never drift apart.
 *
 * Throws on invalid input — the route turns that into a 400 (nothing is
 * silently ignored, nothing is trusted for authorization).
 */
export function parseSearchRouteParams(
  raw: URLSearchParams,
): OpportunitySearchParams {
  const candidate: Record<string, unknown> = {
    goal: raw.get("goal"),
    // `q` is the shareable URL alias for keyword; the API also accepts
    // `keyword` directly.
    keyword: raw.get("q") ?? raw.get("keyword") ?? "",
    role: raw.get("role") ?? "",
    company: raw.get("company") ?? "",
    location: raw.get("location") ?? "",
    // Work place: comma-separated curated cities (validated + deduped by
    // parseCitiesParam; unknown names dropped, never trusted).
    cities: raw.get("cities") ? parseCitiesParam(raw.get("cities")!) : [],
    beginn: raw.get("beginn") ?? "any",
    freshness: raw.get("freshness") ?? "any",
    sort: raw.get("sort") ?? "relevance",
    employment: raw.get("employment") ?? "any",
    training_type: raw.get("training_type") ?? "any",
    home_office: raw.get("home_office") ?? "any",
    match: raw.get("match") ?? "false",
    // Legacy compatibility: old clients send salary=1/0.
    salary:
      raw.get("salary") === "1"
        ? "documented"
        : raw.get("salary") === "0"
          ? "any"
          : raw.get("salary") ?? "any",
    contact_email: raw.get("email") ?? "any",
  };
  if (raw.get("radius")) candidate.radius = raw.get("radius");
  if (raw.get("distance_max"))
    candidate.distance_max = raw.get("distance_max");
  if (raw.get("page")) candidate.page = raw.get("page");
  if (raw.get("pageSize")) candidate.pageSize = raw.get("pageSize");
  return normalizeSearchParams(searchParamsSchema.parse(candidate));
}
