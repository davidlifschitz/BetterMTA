const DEFAULT_MAX_ENTRIES = 5_000;

/**
 * TTL cache with bounded size. Route keys carry a minute bucket, so expired
 * entries are rarely read again and would otherwise never be evicted. On each
 * set, expired entries are dropped from the oldest end of the map (insertion
 * order == expiry order for a uniform TTL), and the oldest entry is evicted if
 * the store is still at `maxEntries`.
 */
export class MemoryCache<T> {
  private readonly store = new Map<string, { expiresAt: number; value: T }>();

  constructor(
    private readonly defaultTtlMs: number,
    private readonly maxEntries = DEFAULT_MAX_ENTRIES,
  ) {}

  get(key: string): T | undefined {
    const hit = this.store.get(key);
    if (!hit) return undefined;
    if (Date.now() > hit.expiresAt) {
      this.store.delete(key);
      return undefined;
    }
    return hit.value;
  }

  set(key: string, value: T, ttlMs = this.defaultTtlMs): void {
    const now = Date.now();
    this.store.delete(key);
    for (const [k, entry] of this.store) {
      if (now <= entry.expiresAt && this.store.size < this.maxEntries) break;
      this.store.delete(k);
    }
    this.store.set(key, { value, expiresAt: now + ttlMs });
  }

  clear(): void {
    this.store.clear();
  }

  size(): number {
    return this.store.size;
  }
}
