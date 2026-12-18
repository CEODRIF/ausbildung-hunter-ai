import "server-only";

import { resolve4, resolveMx } from "node:dns/promises";
import {
  assessRecipientSyntax,
  type RecipientDeliverabilityResult,
} from "./deliverability";

/**
 * Server-side Pre-Send DNS MX verification for Step 7 recipients.
 *
 * - Deduplicates lookups by domain and caches results for 10 minutes (bounded
 *   to 500 domains so memory never grows unbounded).
 * - Enforces a strict per-domain 2.5 s timeout and fails OPEN ("unknown") on
 *   transient DNS errors/timeouts so a temporary resolver hiccup never blocks
 *   a valid company application.
 * - Flags definite NXDOMAIN / ENODATA (no MX and no A record) as `no_mx` to
 *   prevent hard bounces that damage the user's Gmail/Outlook sender reputation.
 */

type DomainMxVerdict = "ok" | "no_mx" | "unknown";

const MX_CACHE_TTL_MS = 10 * 60_000;
const MX_CACHE_MAX = 500;
const DNS_TIMEOUT_MS = 2500;
const CONCURRENCY = 8;

const domainCache = new Map<string, { verdict: DomainMxVerdict; expiresAt: number }>();

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("DNS_TIMEOUT")), ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

function isDefinitiveMissingDomainError(err: unknown): boolean {
  const code = (err as { code?: string } | null)?.code;
  return code === "ENOTFOUND" || code === "ENODATA" || code === "ESERVFAIL_NONE";
}

async function checkSingleDomainMx(domain: string): Promise<DomainMxVerdict> {
  const now = Date.now();
  const cached = domainCache.get(domain);
  if (cached && cached.expiresAt > now) return cached.verdict;

  let verdict: DomainMxVerdict = "unknown";
  try {
    const records = await withTimeout(resolveMx(domain), DNS_TIMEOUT_MS);
    if (Array.isArray(records) && records.some((r) => r.exchange && r.exchange.trim() !== ".")) {
      verdict = "ok";
    } else {
      // RFC 5321 Section 5.1: fall back to A record if MX list is empty (excluding null MX ".").
      const hasNullMx = Array.isArray(records) && records.some((r) => r.exchange === ".");
      if (hasNullMx) {
        verdict = "no_mx";
      } else {
        try {
          const ipv4 = await withTimeout(resolve4(domain), DNS_TIMEOUT_MS);
          verdict = Array.isArray(ipv4) && ipv4.length > 0 ? "ok" : "no_mx";
        } catch (aErr) {
          verdict = isDefinitiveMissingDomainError(aErr) ? "no_mx" : "unknown";
        }
      }
    }
  } catch (mxErr) {
    if (isDefinitiveMissingDomainError(mxErr)) {
      // Domain has no MX record — check A record fallback before flagging no_mx.
      try {
        const ipv4 = await withTimeout(resolve4(domain), DNS_TIMEOUT_MS);
        verdict = Array.isArray(ipv4) && ipv4.length > 0 ? "ok" : "no_mx";
      } catch (aErr) {
        verdict = isDefinitiveMissingDomainError(aErr) ? "no_mx" : "unknown";
      }
    } else {
      verdict = "unknown";
    }
  }

  if (domainCache.size >= MX_CACHE_MAX) {
    const firstKey = domainCache.keys().next().value;
    if (firstKey) domainCache.delete(firstKey);
  }
  domainCache.set(domain, { verdict, expiresAt: now + MX_CACHE_TTL_MS });
  return verdict;
}

export async function verifyRecipientsDeliverability(
  recipients: ReadonlyArray<{ companyId: string; email: string }>,
): Promise<RecipientDeliverabilityResult[]> {
  const initial = recipients.map((r) => assessRecipientSyntax(r.companyId, r.email));
  const domainsToCheck = Array.from(
    new Set(
      initial
        .filter((r) => r.status === "ok" && r.domain)
        .map((r) => r.domain),
    ),
  );

  const verdicts = new Map<string, DomainMxVerdict>();
  let cursor = 0;
  const workerCount = Math.min(CONCURRENCY, domainsToCheck.length);
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      for (;;) {
        const idx = cursor++;
        if (idx >= domainsToCheck.length) break;
        const domain = domainsToCheck[idx];
        verdicts.set(domain, await checkSingleDomainMx(domain));
      }
    }),
  );

  return initial.map((r) => {
    if (r.status !== "ok") return r;
    const v = verdicts.get(r.domain) ?? "unknown";
    if (v === "no_mx") return { ...r, status: "no_mx" };
    if (v === "unknown") return { ...r, status: "unknown" };
    return r;
  });
}
