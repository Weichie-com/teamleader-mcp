/**
 * Fixed-window counter of failed bearer authentications. Only failures are
 * counted, so a client with a working token is never slowed down; a key that
 * reaches the limit is refused with 429 until its window ends, before any
 * token lookup happens.
 */
export class FailureLimiter {
  private readonly windows = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly max: number,
    private readonly windowMs: number,
    private readonly maxKeys = 50_000
  ) {}

  /** Seconds until the key may try again, or 0 when it is not blocked. */
  retryAfter(key: string, now = Date.now()): number {
    const entry = this.windows.get(key);
    if (!entry || entry.resetAt <= now) return 0;
    return entry.count >= this.max ? Math.ceil((entry.resetAt - now) / 1000) : 0;
  }

  recordFailure(key: string, now = Date.now()): void {
    const entry = this.windows.get(key);
    if (entry && entry.resetAt > now) {
      entry.count++;
      return;
    }
    if (this.windows.size >= this.maxKeys) this.prune(now);
    this.windows.set(key, { count: 1, resetAt: now + this.windowMs });
  }

  prune(now = Date.now()): void {
    for (const [key, entry] of this.windows) {
      if (entry.resetAt <= now) this.windows.delete(key);
    }
    // Still full after dropping expired windows: forget the oldest keys
    // rather than grow without bound under a spray of random IPs.
    for (const key of this.windows.keys()) {
      if (this.windows.size < this.maxKeys) break;
      this.windows.delete(key);
    }
  }
}

/**
 * The limiter keys for one request: the client IP, and the last 4 characters
 * of the presented token (the same hint the dashboard shows for a PAT), so
 * one token hammered from many IPs is throttled too.
 */
export function authFailureKeys(ip: string | undefined, rawToken: string): string[] {
  const keys = [`ip:${ip ?? 'unknown'}`];
  if (rawToken.length >= 4) keys.push(`hint:${rawToken.slice(-4)}`);
  return keys;
}
