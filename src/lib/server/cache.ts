/**
 * Tiny in-memory TTL cache with LRU-ish eviction. Lives per serverless
 * instance; combined with CDN Cache-Control headers on API responses.
 */
export class MemoryCache<V> {
  private map = new Map<string, { value: V; expires: number; stored: number }>();
  constructor(private maxEntries = 500) {}

  get(key: string): V | undefined {
    const e = this.map.get(key);
    if (!e) return undefined;
    if (Date.now() > e.expires) {
      this.map.delete(key);
      return undefined;
    }
    // refresh recency
    this.map.delete(key);
    this.map.set(key, e);
    return e.value;
  }

  /** Returns value with the time it was stored (ms epoch). */
  getEntry(key: string): { value: V; stored: number } | undefined {
    const v = this.get(key);
    if (v === undefined) return undefined;
    const e = this.map.get(key)!;
    return { value: v, stored: e.stored };
  }

  set(key: string, value: V, ttlSeconds: number) {
    if (ttlSeconds <= 0) return;
    if (this.map.size >= this.maxEntries) {
      const oldest = this.map.keys().next().value;
      if (oldest !== undefined) this.map.delete(oldest);
    }
    this.map.set(key, { value, expires: Date.now() + ttlSeconds * 1000, stored: Date.now() });
  }

  delete(key: string) {
    this.map.delete(key);
  }
}
