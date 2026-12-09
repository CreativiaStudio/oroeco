/**
 * Rate limiter applicativo leggero in memoria con pulizia automatica dei bucket scaduti.
 * Mitiga abusi burst su endpoint pubblici e autenticazione.
 */

interface RateBucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, RateBucket>();
const MAX_BUCKETS = 5000;

/** Estrae l'IP client dagli header proxy standard (Vercel / Cloudflare / Nginx). */
export function getClientIp(req: Request): string {
  const realIp = (req.headers.get("x-real-ip") || "").trim();
  const forwarded = (req.headers.get("x-forwarded-for") || "").trim();
  const firstForwarded = forwarded.split(",")[0]?.trim();
  return firstForwarded || realIp || "unknown";
}

function pruneExpiredBuckets(now: number): void {
  if (buckets.size < MAX_BUCKETS) return;
  for (const [key, bucket] of buckets.entries()) {
    if (bucket.resetAt <= now) {
      buckets.delete(key);
    }
  }
  if (buckets.size >= MAX_BUCKETS) {
    buckets.clear();
  }
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: number;
}

/** Verifica e aggiorna il contatore di richieste per `(namespace, identifier)`. */
export function checkRateLimit(
  namespace: string,
  identifier: string,
  options: { limit: number; windowMs: number },
): RateLimitResult {
  const now = Date.now();
  pruneExpiredBuckets(now);

  const key = `${namespace}:${identifier}`;
  const current = buckets.get(key);

  if (!current || current.resetAt <= now) {
    const resetAt = now + options.windowMs;
    buckets.set(key, { count: 1, resetAt });
    return { allowed: true, remaining: Math.max(0, options.limit - 1), resetAt };
  }

  if (current.count >= options.limit) {
    return { allowed: false, remaining: 0, resetAt: current.resetAt };
  }

  current.count += 1;
  return {
    allowed: true,
    remaining: Math.max(0, options.limit - current.count),
    resetAt: current.resetAt,
  };
}
