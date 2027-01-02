import { afterEach, describe, expect, it, vi } from "vitest";

import { cacheCatalogRows } from "./catalog-cache";

describe("public catalog lookups", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("coalesces concurrent requests, separates keys and expires without polling", async () => {
    vi.useFakeTimers();
    const load = vi.fn(async (key: number) => [key]);
    const rows = cacheCatalogRows(load);
    expect(await Promise.all([rows(0), rows(0), rows(1)])).toEqual([[0], [0], [1]]);
    await rows(0);
    vi.advanceTimersByTime(600_000);
    expect(load).toHaveBeenCalledTimes(2);
    await rows(0);
    expect(load).toHaveBeenCalledTimes(3);
  });

  it("never caches a rejection", async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error("closed")).mockResolvedValue([2]);
    const rows = cacheCatalogRows(load);
    await expect(rows(2)).rejects.toThrow("closed");
    await expect(rows(2)).resolves.toEqual([2]);
  });
});
