// A small in-memory "no more than N in a window" counter. In memory on purpose: a restart clearing it
// costs nothing, and it needs no table. Pure (the clock is a parameter), so it can be tested alone.

export interface Limiter {
  /** Records one use of `key`. True when it is allowed, false when `key` is over the limit. */
  allow(key: string, now?: number): boolean;
}

export function slidingLimiter(windowMs: number, max: number): Limiter {
  const hits = new Map<string, number[]>();
  return {
    allow(key, now = Date.now()) {
      // Keep the map from growing forever when many different keys each show up once.
      if (hits.size > 5000) {
        for (const [k, times] of hits) if (times.every((t) => now - t >= windowMs)) hits.delete(k);
      }
      const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
      if (recent.length >= max) {
        hits.set(key, recent);
        return false;
      }
      recent.push(now);
      hits.set(key, recent);
      return true;
    },
  };
}
