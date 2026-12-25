const MIN_SWEEP_AT = 1_024;

export class FixedWindowRateLimiter {
  private readonly hits = new Map<string, { count: number; resetAt: number }>();
  /** Sweep expired windows when the map reaches this size (amortized O(1)). */
  private sweepAt = MIN_SWEEP_AT;

  constructor(
    private readonly max: number,
    private readonly windowMs: number,
  ) {}

  /** Returns true if the key is allowed; false if limited. */
  allow(key: string, now = Date.now()): boolean {
    if (this.max <= 0) return false;
    const cur = this.hits.get(key);
    if (!cur || now >= cur.resetAt) {
      if (!cur && this.hits.size >= this.sweepAt) this.sweep(now);
      this.hits.set(key, { count: 1, resetAt: now + this.windowMs });
      return true;
    }
    if (cur.count >= this.max) return false;
    cur.count += 1;
    return true;
  }

  reset(): void {
    this.hits.clear();
    this.sweepAt = MIN_SWEEP_AT;
  }

  size(): number {
    return this.hits.size;
  }

  private sweep(now: number): void {
    for (const [k, entry] of this.hits) {
      if (now >= entry.resetAt) this.hits.delete(k);
    }
    // Only active windows remain; they are never dropped (that would reset a
    // client's limit). Grow the threshold so sweeps stay amortized.
    this.sweepAt = Math.max(MIN_SWEEP_AT, this.hits.size * 2);
  }
}
