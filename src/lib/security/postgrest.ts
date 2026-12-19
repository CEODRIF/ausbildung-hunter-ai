/**
 * PostgREST & SQL LIKE/ILIKE query sanitization helpers.
 *
 * Supabase's query builder parameterizes `.eq()` / `.neq()` / `.in()`,
 * but `.ilike()` passes `%` and `_` as Postgres LIKE wildcards and
 * `.or()` parses PostgREST filter syntax (commas, parentheses, asterisks).
 * Always sanitize user/admin search strings with these helpers before
 * passing them into `.ilike()` or `.or()`.
 */

/** Escape Postgres LIKE/ILIKE wildcard characters (`\`, `%`, `_`). */
export function escapeLikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

/**
 * Sanitize a free-text search term before interpolating into a PostgREST
 * `.or(\`col.ilike.%${term}%\`)` filter expression.
 *
 * Strips PostgREST logic/grouping delimiters and control characters,
 * escapes LIKE wildcards, and bounds length so untrusted input can never
 * break out of the filter expression or trigger wildcard DoS.
 */
export function sanitizePostgrestOrTerm(raw: string, maxLength = 100): string {
  const stripped = raw
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/[,()*"'\\]/g, "")
    .trim()
    .slice(0, maxLength);
  return escapeLikePattern(stripped);
}
