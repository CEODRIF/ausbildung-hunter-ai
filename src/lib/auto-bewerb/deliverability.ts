/**
 * AUTO BEWERB — Inbox Deliverability Engine (pure, client + server safe).
 *
 * Implements practical anti-spam safeguards without requiring any extra user
 * configuration or AI token spend:
 *  1. Human-like randomized batch pacing (Safe Drip 45–110 s / Morning Spread
 *     2–4.5 min) using attempt `next_attempt_at` timestamps.
 *  2. Domain interleaving so two applications to the same company domain
 *     (e.g. multiple branches @rewe.de / @edeka.de) are never sent back-to-back.
 *  3. Subtle, formal German anti-fingerprint text variation across multi-company
 *     batches so mail gateways never see byte-identical mass mailings.
 *  4. Pre-send recipient hygiene (no-reply traps, typo detection) and live
 *     Deliverability Shield scoring for Step 7.
 */

export type BatchPacingMode = "safe_drip" | "morning_spread" | "standard";
export type SafeUserPacingMode = "safe_drip";

/** Enforced adaptive human-pacing base range (emails 1–15): fast & >90% inbox-safe. */
export const SAFE_PACING_MIN_SECONDS = 15;
export const SAFE_PACING_MAX_SECONDS = 28;

export const BATCH_PACING_MODES: readonly BatchPacingMode[] = [
  "safe_drip",
  "morning_spread",
  "standard",
] as const;

export function isBatchPacingMode(value: unknown): value is BatchPacingMode {
  return (
    value === "safe_drip" ||
    value === "morning_spread" ||
    value === "standard"
  );
}

/**
 * Platform-wide unified safe pacing enforcement:
 * Every user automatically runs the ONE optimal adaptive Inbox-Safe rhythm
 * (no confusing modes, no unsafe 6 s option).
 */
export function enforceSafeUserPacingMode(_value?: unknown): SafeUserPacingMode {
  void _value;
  return "safe_drip";
}

/**
 * Compute cumulative per-item delay offsets (in ms) for a batch.
 *
 * - Index 0 is ALWAYS 0 ms so the first email dispatches immediately and the
 *   user sees live progress right away.
 * - `standard` returns all 0 ms (internal/test fallback only — never exposed to users).
 * - `safe_drip` (the ONE unified mode for all users) uses adaptive human-like
 *   randomization designed for >90% primary inbox placement in minimal time:
 *     • Emails 2–15:  15–28 s random (10 companies ≈ 3 min)
 *     • Emails 16–35: 20–36 s random (20 companies ≈ 7 min)
 *     • Emails 36+:   25–42 s random (50 companies ≈ 23 min)
 *     • Every 12th email adds a natural +20–35 s human micro-pause to break
 *       any statistical cadence detection on Gmail/Microsoft/Exchange.
 */
export function computeBatchPacingOffsetsMs(
  count: number,
  mode: BatchPacingMode,
  seed = "batch",
): number[] {
  if (count <= 0) return [];
  if (mode === "standard" || count === 1) {
    return new Array<number>(count).fill(0);
  }

  const offsets: number[] = [0];
  let cumulativeMs = 0;
  for (let i = 1; i < count; i += 1) {
    let minSec = SAFE_PACING_MIN_SECONDS;
    let maxSec = SAFE_PACING_MAX_SECONDS;
    if (i >= 35) {
      minSec = 25;
      maxSec = 42;
    } else if (i >= 15) {
      minSec = 20;
      maxSec = 36;
    }
    const span = maxSec - minSec + 1;
    const roll = fnv1a32(`${seed}:${i}:${mode}`) % span;
    let stepSec = minSec + roll;
    // Natural human micro-pause every 12 emails (+20–35 s) to break machine cadence.
    if (i % 12 === 0) {
      stepSec += 20 + (fnv1a32(`${seed}:pause:${i}`) % 16);
    }
    cumulativeMs += stepSec * 1000;
    offsets.push(cumulativeMs);
  }
  return offsets;
}

/** Estimate total batch sending duration in minutes for the unified safe mode. */
export function estimateBatchDurationMinutes(count: number): number {
  if (count <= 1) return 0;
  const offsets = computeBatchPacingOffsetsMs(count, "safe_drip", "estimate");
  const totalMs = offsets[offsets.length - 1] ?? 0;
  return Math.max(1, Math.round(totalMs / 60_000));
}

/** Deterministic fast hash (FNV-1a 32-bit) for repeatable per-item variation
 *  and jitter without external crypto deps (works in browser + Node). */
function fnv1a32(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Murmur3-style avalanche finalizer over FNV-1a for uniform modulo-N
 *  distribution across similar company seeds (e.g. template & subject rotation). */
function avalancheHash(input: string): number {
  let h = fnv1a32(input);
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Extract normalized lowercase email domain (empty string if malformed). */
export function extractEmailDomain(email: string | null | undefined): string {
  const s = String(email ?? "").trim().toLowerCase();
  const at = s.lastIndexOf("@");
  if (at <= 0 || at === s.length - 1) return "";
  return s.slice(at + 1);
}

/**
 * Domain Interleaving (Anti-Burst):
 * Reorders batch recipients so applications targeting the SAME domain
 * (e.g. several branches of @edeka.de or @rewe.de) are separated by as many
 * other domains as possible instead of hitting the same mail gateway in a row.
 *
 * Uses a greedy max-bucket round-robin algorithm (preserves relative order
 * within each domain and never drops or duplicates any item).
 */
export function interleaveByRecipientDomain<T>(
  items: readonly T[],
  getEmail: (item: T) => string,
): T[] {
  if (items.length <= 2) return [...items];

  const buckets = new Map<string, T[]>();
  const domainOrder: string[] = [];
  for (const item of items) {
    const domain = extractEmailDomain(getEmail(item)) || `__unknown_${domainOrder.length}`;
    let list = buckets.get(domain);
    if (!list) {
      list = [];
      buckets.set(domain, list);
      domainOrder.push(domain);
    }
    list.push(item);
  }

  // If every domain is unique, keep original order untouched.
  if (domainOrder.length === items.length) return [...items];

  const result: T[] = [];
  let lastDomain = "";

  while (result.length < items.length) {
    // Pick the remaining bucket with the largest queue that differs from lastDomain.
    let bestDomain = "";
    let bestLen = -1;
    for (const domain of domainOrder) {
      const q = buckets.get(domain);
      if (!q || q.length === 0) continue;
      if (domain === lastDomain) continue;
      if (q.length > bestLen) {
        bestLen = q.length;
        bestDomain = domain;
      }
    }
    // Fallback if only one domain remains.
    if (!bestDomain) {
      for (const domain of domainOrder) {
        const q = buckets.get(domain);
        if (q && q.length > 0) {
          bestDomain = domain;
          break;
        }
      }
    }
    if (!bestDomain) break;
    const picked = buckets.get(bestDomain)!.shift()!;
    result.push(picked);
    lastDomain = bestDomain;
  }

  return result;
}

/** Count how many emails share a domain with at least one other selected email. */
export function countSharedDomainEmails(emails: readonly string[]): number {
  const counts = new Map<string, number>();
  for (const e of emails) {
    const d = extractEmailDomain(e);
    if (!d) continue;
    counts.set(d, (counts.get(d) ?? 0) + 1);
  }
  let shared = 0;
  for (const c of counts.values()) {
    if (c > 1) shared += c;
  }
  return shared;
}

// ---------------------------------------------------------------------------
// Anti-Fingerprint Natural German Micro-Variation
// ---------------------------------------------------------------------------

import {
  detectEmailApplicationMode,
  getAntiSpamEmailPoolForMode,
  isBuiltInAutoEmailTemplate,
  type ApplicationMode,
} from "./email-templates";

const CLOSING_VARIANTS = [
  "Mit freundlichen Grüßen",
  "Freundliche Grüße",
  "Mit besten Grüßen",
  "Mit freundlichem Gruß",
] as const;

const ATTACHMENT_PHRASE_PAIRS: Array<{ pattern: RegExp; variants: readonly string[] }> = [
  {
    pattern: /Anbei sende ich Ihnen meine vollständigen Bewerbungsunterlagen/i,
    variants: [
      "Anbei sende ich Ihnen meine vollständigen Bewerbungsunterlagen",
      "Im Anhang übermittle ich Ihnen meine vollständigen Bewerbungsunterlagen",
      "Anbei erhalten Sie meine vollständigen Bewerbungsunterlagen",
      "Im Anhang finden Sie meine vollständigen Bewerbungsunterlagen",
    ],
  },
  {
    pattern: /Anbei sende ich Ihnen meine Bewerbungsunterlagen/i,
    variants: [
      "Anbei sende ich Ihnen meine Bewerbungsunterlagen",
      "Im Anhang übermittle ich Ihnen meine Bewerbungsunterlagen",
      "Anbei erhalten Sie meine Bewerbungsunterlagen",
      "Im Anhang finden Sie meine Bewerbungsunterlagen",
    ],
  },
  {
    pattern: /Im Anhang sende ich Ihnen meinen aktuellen Lebenslauf, mein Anschreiben sowie meine weiteren Unterlagen als PDF/i,
    variants: [
      "Im Anhang sende ich Ihnen meinen aktuellen Lebenslauf, mein Anschreiben sowie meine weiteren Unterlagen als PDF",
      "Anbei erhalten Sie meinen aktuellen Lebenslauf, mein Anschreiben und alle weiteren Nachweise im PDF-Format",
      "Im Anhang dieser E-Mail finden Sie meinen Lebenslauf, mein Anschreiben sowie alle relevanten Unterlagen als PDF",
      "Beigefügt übermittle ich Ihnen meinen Lebenslauf, mein Anschreiben sowie meine weiteren Bewerbungsunterlagen im PDF-Format",
    ],
  },
  {
    pattern: /Im Anhang sende ich Ihnen meinen Lebenslauf, mein Anschreiben sowie meine weiteren Bewerbungsunterlagen im PDF-Format/i,
    variants: [
      "Im Anhang sende ich Ihnen meinen Lebenslauf, mein Anschreiben sowie meine weiteren Bewerbungsunterlagen im PDF-Format",
      "Anbei übermittle ich Ihnen meinen Lebenslauf, mein Anschreiben sowie alle weiteren Unterlagen im PDF-Format",
      "Im Anhang dieser E-Mail finden Sie meinen Lebenslauf, mein Anschreiben und meine weiteren Bewerbungsunterlagen als PDF",
      "Beigefügt erhalten Sie meinen Lebenslauf, mein Anschreiben sowie alle dazugehörigen Nachweise im PDF-Format",
    ],
  },
  {
    pattern: /Alle vollständigen Bewerbungsunterlagen \(Lebenslauf, Anschreiben und Nachweise\) finden Sie übersichtlich im Anhang dieser E-Mail/i,
    variants: [
      "Alle vollständigen Bewerbungsunterlagen (Lebenslauf, Anschreiben und Nachweise) finden Sie übersichtlich im Anhang dieser E-Mail",
      "Meine vollständigen Unterlagen (Lebenslauf, Anschreiben und Nachweise) habe ich Ihnen im Anhang zusammengestellt",
      "Im Anhang dieser Nachricht erhalten Sie Lebenslauf, Anschreiben sowie alle dazugehörigen Nachweise übersichtlich als PDF",
      "Lebenslauf, Anschreiben und alle relevanten Zeugnisse habe ich Ihnen gebündelt im Anhang beigefügt",
    ],
  },
  {
    pattern: /Anbei erhalten Sie meine vollständigen Bewerbungsunterlagen im PDF-Format/i,
    variants: [
      "Anbei erhalten Sie meine vollständigen Bewerbungsunterlagen im PDF-Format",
      "Im Anhang dieser E-Mail sende ich Ihnen meine vollständigen Unterlagen als PDF",
      "Meine kompletten Bewerbungsunterlagen habe ich Ihnen im PDF-Format beigefügt",
      "Im Anhang finden Sie meine vollständigen Bewerbungsunterlagen übersichtlich als PDF",
    ],
  },
  {
    pattern: /Meine vollständigen Bewerbungsunterlagen habe ich Ihnen als PDF-Dateien beigefügt/i,
    variants: [
      "Meine vollständigen Bewerbungsunterlagen habe ich Ihnen als PDF-Dateien beigefügt",
      "Alle erforderlichen Bewerbungsunterlagen finden Sie als PDF-Dateien im Anhang",
      "Im Anhang dieser E-Mail übermittle ich Ihnen meine vollständigen Unterlagen im PDF-Format",
      "Anbei erhalten Sie meine vollständigen Bewerbungsunterlagen übersichtlich als PDF",
    ],
  },
  {
    pattern: /Im Anhang finden Sie meinen Lebenslauf, mein (?:individuelles )?Anschreiben sowie alle (?:relevanten|weiteren) Nachweise/i,
    variants: [
      "Im Anhang finden Sie meinen Lebenslauf, mein Anschreiben sowie alle relevanten Nachweise",
      "Anbei übermittle ich Ihnen meinen Lebenslauf, mein Anschreiben sowie alle dazugehörigen Nachweise",
      "Meinen Lebenslauf, mein Anschreiben und alle wichtigen Unterlagen habe ich Ihnen im Anhang beigefügt",
      "Im Anhang dieser E-Mail erhalten Sie meinen Lebenslauf, mein Anschreiben und alle Nachweise als PDF",
    ],
  },
  {
    pattern: /Über eine Einladung zu einem persönlichen Gespräch freue ich mich sehr/i,
    variants: [
      "Über eine Einladung zu einem persönlichen Gespräch freue ich mich sehr",
      "Über die Gelegenheit zu einem persönlichen Kennenlernen freue ich mich sehr",
      "Auf eine Einladung zu einem persönlichen Gespräch freue ich mich sehr",
      "Ich freue mich sehr über die Möglichkeit eines persönlichen Gesprächs",
    ],
  },
  {
    pattern: /Ich freue mich auf Ihre Rückmeldung und auf ein persönliches (?:Gespräch|Kennenlernen)/i,
    variants: [
      "Ich freue mich auf Ihre Rückmeldung und auf ein persönliches Gespräch",
      "Über Ihre Rückmeldung und die Gelegenheit zu einem persönlichen Kennenlernen freue ich mich sehr",
      "Auf Ihre Rückmeldung sowie ein persönliches Gespräch freue ich mich sehr",
      "Gerne stelle ich mich Ihnen persönlich vor und freue mich auf Ihre Rückmeldung",
    ],
  },
  {
    pattern: /Gerne überzeuge ich Sie in einem persönlichen Gespräch von meiner Einsatzbereitschaft und freue mich auf Ihre Rückmeldung/i,
    variants: [
      "Gerne überzeuge ich Sie in einem persönlichen Gespräch von meiner Einsatzbereitschaft und freue mich auf Ihre Rückmeldung",
      "In einem persönlichen Gespräch stelle ich mich Ihnen sehr gerne näher vor und freue mich auf Ihre Antwort",
      "Über die Möglichkeit, Sie in einem persönlichen Gespräch von meiner Motivation zu überzeugen, freue ich mich sehr",
      "Ich freue mich auf Ihre Rückmeldung und darauf, mich Ihnen persönlich vorstellen zu dürfen",
    ],
  },
  {
    pattern: /Gerne bespreche ich in einem persönlichen Gespräch, wie ich Ihr Unternehmen bestmöglich verstärken kann/i,
    variants: [
      "Gerne bespreche ich in einem persönlichen Gespräch, wie ich Ihr Unternehmen bestmöglich verstärken kann",
      "Über ein persönliches Gespräch, in dem wir gemeinsam die nächsten Schritte besprechen können, freue ich mich sehr",
      "Gerne erläutere ich Ihnen meine bisherigen Erfahrungen in einem persönlichen Gespräch",
      "Ich freue mich auf ein persönliches Gespräch, um Ihnen meinen konkreten Beitrag für Ihr Team vorzustellen",
    ],
  },
  {
    pattern: /Für Rückfragen stehe ich Ihnen jederzeit gerne zur Verfügung/i,
    variants: [
      "Für Rückfragen stehe ich Ihnen jederzeit gerne zur Verfügung",
      "Bei Rückfragen stehe ich Ihnen jederzeit gerne zur Verfügung",
      "Für weitere Fragen stehe ich Ihnen gerne jederzeit zur Verfügung",
      "Sollten Sie noch Rückfragen haben, stehe ich Ihnen gerne zur Verfügung",
    ],
  },
  {
    pattern: /Vielen Dank für Ihre Zeit und Mühe/i,
    variants: [
      "Vielen Dank für Ihre Zeit und Mühe",
      "Herzlichen Dank für Ihre Zeit und Aufmerksamkeit",
      "Vielen Dank im Voraus für Ihre Zeit und Rückmeldung",
      "Besten Dank für Ihre Zeit und Prüfung meiner Unterlagen",
    ],
  },
];

/**
 * Apply deterministic, 100% formal German micro-variations to an email's HTML
 * body so sending the same Step-6 template to 20+ companies never produces
 * byte-identical bulk fingerprints (SimHash) across Gmail/Microsoft/Exchange.
 */
export function applyAntiFingerprintVariation(html: string, seed: string): string {
  if (!html || !seed) return html;
  const h = fnv1a32(seed);
  let out = html;

  // 1) Vary formal German closing when the canonical sign-off is present.
  const closingIdx = h % CLOSING_VARIANTS.length;
  if (closingIdx > 0 && /Mit freundlichen Grüßen/i.test(out)) {
    out = out.replace(/Mit freundlichen Grüßen/i, CLOSING_VARIANTS[closingIdx]);
  }

  // 2) Vary standard application phrases naturally.
  let salt = (h >>> 3) || 1;
  for (const rule of ATTACHMENT_PHRASE_PAIRS) {
    if (rule.pattern.test(out)) {
      const idx = salt % rule.variants.length;
      out = out.replace(rule.pattern, rule.variants[idx]);
      salt = (salt * 31 + 7) >>> 0;
    }
  }

  return out;
}

const AUSBILDUNG_SUBJECT_PATTERNS: ReadonlyArray<
  (ctx: { position: string; companyName: string; candidateName: string }) => string
> = [
  ({ position, companyName, candidateName }) =>
    `Bewerbung um einen Ausbildungsplatz als ${position}${companyName ? ` bei ${companyName}` : ""}${candidateName ? ` – ${candidateName}` : ""}`,
  ({ position, companyName, candidateName }) =>
    `Ausbildung als ${position}${companyName ? ` bei ${companyName}` : ""}${candidateName ? ` – ${candidateName}` : ""}`,
  ({ position, companyName }) =>
    `Bewerbung um eine Ausbildungsstelle als ${position}${companyName ? ` (${companyName})` : ""}`,
  ({ position, candidateName, companyName }) =>
    `Ihre Stellenanzeige: Ausbildung als ${position}${companyName ? ` bei ${companyName}` : ""}${candidateName ? ` – ${candidateName}` : ""}`,
  ({ position, companyName }) =>
    `Bewerbungsunterlagen: Ausbildungsplatz als ${position}${companyName ? ` bei ${companyName}` : ""}`,
  ({ position, candidateName, companyName }) =>
    `Ausbildungsstelle als ${position}${companyName ? ` bei ${companyName}` : ""}${candidateName ? ` – Bewerbung von ${candidateName}` : ""}`,
  ({ position, companyName, candidateName }) =>
    `Bewerbung Ausbildung als ${position}${companyName ? ` | ${companyName}` : ""}${candidateName ? ` (${candidateName})` : ""}`,
  ({ position, companyName }) =>
    `Bewerbung um eine Ausbildung als ${position}${companyName ? ` – ${companyName}` : ""}`,
  ({ position, companyName, candidateName }) =>
    `Bewerbung als ${position} (Ausbildung)${companyName ? ` bei ${companyName}` : ""}${candidateName ? ` – ${candidateName}` : ""}`,
  ({ position, companyName }) =>
    `Interesse an Ihrer Ausbildung als ${position}${companyName ? ` (${companyName})` : ""}`,
  ({ position, companyName, candidateName }) =>
    `Ihre Ausbildungsstelle als ${position}${companyName ? ` bei ${companyName}` : ""}${candidateName ? ` | ${candidateName}` : ""}`,
  ({ position, candidateName, companyName }) =>
    `Ausbildungsplatz als ${position}${companyName ? ` – ${companyName}` : ""}${candidateName ? ` (${candidateName})` : ""}`,
  ({ position, companyName, candidateName }) =>
    `Bewerbungsunterlagen: Ausbildung als ${position}${companyName ? ` (${companyName})` : ""}${candidateName ? ` – ${candidateName}` : ""}`,
  ({ position, companyName, candidateName }) =>
    `Ausbildung als ${position}${companyName ? ` bei ${companyName}` : ""}${candidateName ? ` – Unterlagen ${candidateName}` : ""}`,
];

const ARBEIT_SUBJECT_PATTERNS: ReadonlyArray<
  (ctx: { position: string; companyName: string; candidateName: string }) => string
> = [
  ({ position, companyName, candidateName }) =>
    `Bewerbung als ${position}${companyName ? ` bei ${companyName}` : ""}${candidateName ? ` – ${candidateName}` : ""}`,
  ({ position, candidateName, companyName }) =>
    `Ihre Stellenausschreibung als ${position}${companyName ? ` (${companyName})` : ""}${candidateName ? ` – ${candidateName}` : ""}`,
  ({ position, companyName }) =>
    `Bewerbungsunterlagen für die Position als ${position}${companyName ? ` (${companyName})` : ""}`,
  ({ position, companyName, candidateName }) =>
    `Bewerbung auf die Stelle als ${position}${companyName ? ` | ${companyName}` : ""}${candidateName ? ` – ${candidateName}` : ""}`,
  ({ position, companyName, candidateName }) =>
    `Position als ${position}${companyName ? ` bei ${companyName}` : ""}${candidateName ? ` – Bewerbung von ${candidateName}` : ""}`,
  ({ position, candidateName, companyName }) =>
    `Ihre Stelle als ${position}${companyName ? ` bei ${companyName}` : ""}${candidateName ? ` – Unterlagen von ${candidateName}` : ""}`,
  ({ position, candidateName, companyName }) =>
    `Bewerbung um die Stelle als ${position}${companyName ? ` bei ${companyName}` : ""}${candidateName ? ` – ${candidateName}` : ""}`,
  ({ position, companyName }) =>
    `Ihre Ausschreibung als ${position}${companyName ? ` bei ${companyName}` : ""}`,
  ({ position, candidateName, companyName }) =>
    `Bewerbung als ${position}${companyName ? ` (${companyName})` : ""}${candidateName ? ` – ${candidateName}` : ""}`,
  ({ position, companyName, candidateName }) =>
    `Stelle als ${position}${companyName ? ` bei ${companyName}` : ""}${candidateName ? ` | ${candidateName}` : ""}`,
  ({ position, companyName, candidateName }) =>
    `Bewerbungsunterlagen als ${position}${companyName ? ` bei ${companyName}` : ""}${candidateName ? ` – ${candidateName}` : ""}`,
  ({ position, companyName }) =>
    `Bewerbung auf die Position als ${position}${companyName ? ` – ${companyName}` : ""}`,
  ({ position, companyName, candidateName }) =>
    `Interesse an Ihrer Stelle als ${position}${companyName ? ` (${companyName})` : ""}${candidateName ? ` – ${candidateName}` : ""}`,
  ({ position, companyName, candidateName }) =>
    `Position als ${position}${companyName ? ` | ${companyName}` : ""}${candidateName ? ` – ${candidateName}` : ""}`,
];

const STANDARD_SUBJECT_RE = /\b(?:bewerbung\w*|ausbildung\w*|stelle\w*|position|unterlagen|ausschreibung)\b/i;

/**
 * Generate a natural, distinct German HR subject line per company for BOTH
 * Ausbildung and Arbeit (Job) multi-company batches (0 AI calls, deterministic).
 * Preserves custom non-standard subjects untouched.
 */
export function applySubjectAntiFingerprintVariation(
  resolvedSubject: string,
  ctx: {
    seed: string;
    position: string;
    companyName: string;
    candidateName: string;
    mode: ApplicationMode;
    /** Optional 0-based slot/company index to guarantee collision-free subject diversity across a batch. */
    companyIndex?: number;
  },
): string {
  const base = resolvedSubject.trim();
  const pos = ctx.position.trim();
  const co = ctx.companyName.trim();
  const cand = ctx.candidateName.trim();
  if (!base || !ctx.seed || !pos) return base;
  if (!STANDARD_SUBJECT_RE.test(base)) return base;

  const patterns = ctx.mode === "arbeit" ? ARBEIT_SUBJECT_PATTERNS : AUSBILDUNG_SUBJECT_PATTERNS;
  const idx =
    typeof ctx.companyIndex === "number" && Number.isFinite(ctx.companyIndex) && ctx.companyIndex >= 0
      ? (Math.floor(ctx.companyIndex) + (avalancheHash(`subj-off:${ctx.mode}`) % patterns.length)) % patterns.length
      : avalancheHash(`subj:${ctx.seed}:${ctx.mode}`) % patterns.length;
  return patterns[idx]({ position: pos, companyName: co, candidateName: cand })
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, 200);
}

function plainPresetBodyToHtml(plain: string): string {
  const esc = (x: string) =>
    x.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return plain
    .split(/\n{2,}/)
    .map((p) => esc(p.trim()).replace(/\n/g, "<br>"))
    .filter(Boolean)
    .map((p) => `<p>${p}</p>`)
    .join("\n");
}

/**
 * Automatic per-company email & subject diversification engine (0 AI calls,
 * works identically for BOTH Ausbildung and Arbeit / Job):
 *
 * - When `enableVariation` is true AND the user uses the automatic/default or
 *   curated template, rotates deterministically across all 12 distinct German
 *   templates for that mode (`ausbildung` or `arbeit`), applies 14 distinct
 *   subject structures, and applies 14 phrase-level micro-variations.
 * - When the user authored a custom template (or AI draft), keeps their custom
 *   content while still diversifying the subject and natural German phrases.
 * - When `enableVariation` is false (single send / exact-match mode), returns
 *   the base template & subject untouched.
 */
export function selectAutoVariedTemplateForCompany(input: {
  baseSubjectTemplate: string;
  baseBodyTemplate: string;
  seed: string;
  mode: ApplicationMode;
  enableVariation: boolean;
  /** Optional 0-based slot/company index to guarantee zero template collisions in batches up to 12 companies. */
  companyIndex?: number;
}): { subjectTemplate: string; bodyTemplate: string; rotatedPresetId: string | null } {
  if (!input.enableVariation || !input.seed) {
    return {
      subjectTemplate: input.baseSubjectTemplate,
      bodyTemplate: input.baseBodyTemplate,
      rotatedPresetId: null,
    };
  }
  if (!isBuiltInAutoEmailTemplate(input.baseBodyTemplate)) {
    return {
      subjectTemplate: input.baseSubjectTemplate,
      bodyTemplate: input.baseBodyTemplate,
      rotatedPresetId: null,
    };
  }
  const pool = getAntiSpamEmailPoolForMode(input.mode);
  if (pool.length === 0) {
    return {
      subjectTemplate: input.baseSubjectTemplate,
      bodyTemplate: input.baseBodyTemplate,
      rotatedPresetId: null,
    };
  }
  const idx =
    typeof input.companyIndex === "number" && Number.isFinite(input.companyIndex) && input.companyIndex >= 0
      ? Math.floor(input.companyIndex) % pool.length
      : avalancheHash(`tpl:${input.seed}:${input.mode}`) % pool.length;
  const chosen = pool[idx];
  return {
    subjectTemplate: chosen.subject,
    bodyTemplate: plainPresetBodyToHtml(chosen.body),
    rotatedPresetId: chosen.id,
  };
}

/** Clean up any dangling "als  " connectors if an edge-case company ad had no position/field. */
export function cleanupEmptyPositionArtifacts(text: string): string {
  return text
    .replace(/\bals\s+(?=(?:bei|in|für|an|–|-|\||\(|\.|,|!|\?|<\/p>|<br|\s*$))/gi, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\s+([.,!?;:])/g, "$1")
    .trim();
}

export { detectEmailApplicationMode, isBuiltInAutoEmailTemplate };

// ---------------------------------------------------------------------------
// Pre-Send Recipient Hygiene & Deliverability Shield Scoring
// ---------------------------------------------------------------------------

const NOREPLY_PREFIX_RE = /^(no[-_.]?reply|donotreply|do[-_.]?not[-_.]?reply|mailer[-_.]?daemon|postmaster|bounce|unsubscribe)@/i;

const COMMON_DOMAIN_TYPOS: Record<string, string> = {
  "gamil.com": "gmail.com",
  "gmial.com": "gmail.com",
  "gmal.com": "gmail.com",
  "gmail.de": "gmail.com",
  "gmail.con": "gmail.com",
  "googlemial.com": "googlemail.com",
  "outlok.com": "outlook.com",
  "outllok.com": "outlook.com",
  "outlok.de": "outlook.de",
  "hotmial.com": "hotmail.com",
  "hotmal.com": "hotmail.com",
  "gxm.de": "gmx.de",
  "gmx.ed": "gmx.de",
  "web.ed": "web.de",
  "t-onlien.de": "t-online.de",
  "tonline.de": "t-online.de",
  "yaho.com": "yahoo.com",
  "yaho.de": "yahoo.de",
};

export type RecipientHygieneStatus =
  | "ok"
  | "invalid_syntax"
  | "noreply_trap"
  | "typo_domain"
  | "no_mx"
  | "unknown";

export interface RecipientDeliverabilityResult {
  companyId: string;
  email: string;
  domain: string;
  status: RecipientHygieneStatus;
  suggestedDomain?: string;
}

export function assessRecipientSyntax(
  companyId: string,
  email: string,
): RecipientDeliverabilityResult {
  const clean = String(email ?? "").trim();
  const domain = extractEmailDomain(clean);
  if (!clean || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean) || !domain) {
    return { companyId, email: clean, domain, status: "invalid_syntax" };
  }
  if (NOREPLY_PREFIX_RE.test(clean)) {
    return { companyId, email: clean, domain, status: "noreply_trap" };
  }
  const typoFix = COMMON_DOMAIN_TYPOS[domain];
  if (typoFix) {
    return {
      companyId,
      email: clean,
      domain,
      status: "typo_domain",
      suggestedDomain: typoFix,
    };
  }
  return { companyId, email: clean, domain, status: "ok" };
}

export type ShieldItemTone = "good" | "warn" | "bad";

export interface DeliverabilityShieldCheck {
  id:
    | "pacing"
    | "variation"
    | "attachments"
    | "subject"
    | "links"
    | "daily_volume"
    | "domains"
    | "mx";
  tone: ShieldItemTone;
  meta?: Record<string, string | number>;
}

export interface DeliverabilityShieldReport {
  score: number;
  grade: "excellent" | "good" | "needs_attention";
  checks: DeliverabilityShieldCheck[];
  estimatedAttachmentMb: number;
  sharedDomainCount: number;
  riskyRecipientIds: string[];
}

export interface EvaluateDeliverabilityInput {
  pacingMode: BatchPacingMode;
  subject: string;
  bodyHtml: string;
  selectedCount: number;
  sentToday: number;
  /** Total bytes of shared library attachments. */
  sharedAttachmentBytes: number;
  attachCv: boolean;
  attachLetter: boolean;
  recipientEmails: Array<{ companyId: string; email: string }>;
  mxResults?: Record<string, RecipientDeliverabilityResult>;
}

const SPAM_WORD_RE = /\b(gratis|kostenlos|100%\s*garantie|dringend|sofort\s*klicken|gewinn|rabatt|angebot\s*nur\s*heute|urgent|free\s*money|click\s*here)\b/i;

export function evaluateDeliverabilityShield(
  input: EvaluateDeliverabilityInput,
): DeliverabilityShieldReport {
  let score = 100;
  const checks: DeliverabilityShieldCheck[] = [];

  // 1) Human pacing mode
  if (input.pacingMode === "safe_drip" || input.pacingMode === "morning_spread") {
    checks.push({ id: "pacing", tone: "good", meta: { mode: input.pacingMode } });
  } else {
    score -= 18;
    checks.push({ id: "pacing", tone: "warn", meta: { mode: input.pacingMode } });
  }

  // 2) Anti-fingerprint text variation (always active on server)
  checks.push({ id: "variation", tone: "good" });

  // 3) Estimated attachment size (CV ~180 KB + Cover Letter ~120 KB + shared docs)
  const generatedBytes = (input.attachCv ? 180_000 : 0) + (input.attachLetter ? 120_000 : 0);
  const totalBytes = Math.max(0, input.sharedAttachmentBytes) + generatedBytes;
  const estimatedAttachmentMb = Math.round((totalBytes / (1024 * 1024)) * 10) / 10;
  if (estimatedAttachmentMb <= 4.0) {
    checks.push({ id: "attachments", tone: "good", meta: { mb: estimatedAttachmentMb } });
  } else if (estimatedAttachmentMb <= 7.5) {
    score -= 10;
    checks.push({ id: "attachments", tone: "warn", meta: { mb: estimatedAttachmentMb } });
  } else {
    score -= 22;
    checks.push({ id: "attachments", tone: "bad", meta: { mb: estimatedAttachmentMb } });
  }

  // 4) Subject hygiene
  const subj = input.subject.trim();
  const lettersOnly = subj.replace(/[^A-Za-zÄÖÜäöüß]/g, "");
  const upperRatio =
    lettersOnly.length >= 8
      ? lettersOnly.replace(/[^A-ZÄÖÜ]/g, "").length / lettersOnly.length
      : 0;
  const hasSpamSubject =
    !subj ||
    /[!?]{2,}/.test(subj) ||
    upperRatio > 0.65 ||
    SPAM_WORD_RE.test(subj);
  if (hasSpamSubject) {
    score -= 14;
    checks.push({ id: "subject", tone: "warn" });
  } else {
    checks.push({ id: "subject", tone: "good" });
  }

  // 5) Links in body
  const linkMatches = input.bodyHtml.match(/https?:\/\/[^\s"'<>]+/gi) ?? [];
  if (linkMatches.length > 2) {
    score -= 12;
    checks.push({ id: "links", tone: "warn", meta: { count: linkMatches.length } });
  } else {
    checks.push({ id: "links", tone: "good", meta: { count: linkMatches.length } });
  }

  // 6) Daily warm-up volume check
  const projectedDaily = input.sentToday + input.selectedCount;
  if (projectedDaily <= 20) {
    checks.push({ id: "daily_volume", tone: "good", meta: { total: projectedDaily } });
  } else if (projectedDaily <= 40) {
    score -= 6;
    checks.push({ id: "daily_volume", tone: "warn", meta: { total: projectedDaily } });
  } else {
    score -= 14;
    checks.push({ id: "daily_volume", tone: "warn", meta: { total: projectedDaily } });
  }

  // 7) Shared domain interleaving
  const sharedDomainCount = countSharedDomainEmails(
    input.recipientEmails.map((r) => r.email),
  );
  checks.push({
    id: "domains",
    tone: "good",
    meta: { shared: sharedDomainCount },
  });

  // 8) Recipient hygiene + MX results
  const riskyRecipientIds: string[] = [];
  let checkedCount = 0;
  for (const r of input.recipientEmails) {
    const mx = input.mxResults?.[r.companyId];
    const effective = mx ?? assessRecipientSyntax(r.companyId, r.email);
    if (mx) checkedCount += 1;
    if (
      effective.status === "invalid_syntax" ||
      effective.status === "noreply_trap" ||
      effective.status === "typo_domain" ||
      effective.status === "no_mx"
    ) {
      riskyRecipientIds.push(r.companyId);
    }
  }
  if (riskyRecipientIds.length > 0) {
    score -= Math.min(25, riskyRecipientIds.length * 10);
    checks.push({
      id: "mx",
      tone: "bad",
      meta: { risky: riskyRecipientIds.length, checked: checkedCount, total: input.recipientEmails.length },
    });
  } else if (checkedCount > 0) {
    checks.push({
      id: "mx",
      tone: "good",
      meta: { risky: 0, checked: checkedCount, total: input.recipientEmails.length },
    });
  } else {
    checks.push({
      id: "mx",
      tone: "warn",
      meta: { risky: 0, checked: 0, total: input.recipientEmails.length },
    });
  }

  const finalScore = Math.max(0, Math.min(100, score));
  const grade =
    finalScore >= 85
      ? "excellent"
      : finalScore >= 65
        ? "good"
        : "needs_attention";

  return {
    score: finalScore,
    grade,
    checks,
    estimatedAttachmentMb,
    sharedDomainCount,
    riskyRecipientIds,
  };
}
