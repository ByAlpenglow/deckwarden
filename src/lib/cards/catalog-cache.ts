/**
 * Small in-process cache for public reference rows shared across different
 * pages. Only use database game IDs or five-bit color masks as keys. Never
 * cache deck listings, viewer data or arbitrary card URLs here. A cold
 * worker just reads Postgres. There is no background refresh or timer.
 */
export function cacheCatalogRows<T>(load: (key: number) => Promise<T>) {
  const entries = new Map<number, { expires: number; value: Promise<T> }>();
  return (key: number): Promise<T> => {
    const now = Date.now();
    const entry = entries.get(key);
    if (entry && entry.expires > now) return entry.value;

    const value = load(key).catch((error: unknown) => {
      if (entries.get(key)?.value === value) entries.delete(key);
      throw error;
    });
    entries.set(key, { expires: now + 10 * 60_000, value });
    return value;
  };
}
