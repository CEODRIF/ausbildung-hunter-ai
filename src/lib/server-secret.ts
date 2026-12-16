import "server-only";

import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Constant-time, length-independent shared-secret comparison for internal
 * worker and cron endpoints. Fails closed whenever either value is empty.
 *
 * Hashing both inputs with SHA-256 first produces fixed 32-byte digests so
 * `timingSafeEqual` never leaks secret length via early return or Buffer
 * length mismatch.
 */
export function verifyConstantTimeSecret(
  configured: string | undefined,
  supplied: string | null | undefined,
): boolean {
  if (!configured || !supplied) return false;
  const expectedDigest = createHash("sha256").update(configured).digest();
  const suppliedDigest = createHash("sha256").update(supplied).digest();
  return timingSafeEqual(expectedDigest, suppliedDigest);
}
