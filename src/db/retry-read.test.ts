// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import { retryRead } from "./retry-read";

const failure = (code: string) => Object.assign(new Error("read failed"), { code });

describe("retryRead", () => {
  it.each(["CONNECTION_CLOSED", "ECONNRESET", "EPIPE"])(
    "rebuilds a disconnected read once (%s)",
    async (code) => {
      const read = vi
        .fn()
        .mockRejectedValueOnce(new Error("Failed query", { cause: failure(code) }))
        .mockResolvedValueOnce("row");
      await expect(retryRead(read)).resolves.toBe("row");
      expect(read).toHaveBeenCalledTimes(2);
    },
  );

  it("surfaces the second failure even when it is another broken socket", async () => {
    const last = failure("EPIPE");
    const read = vi
      .fn()
      .mockRejectedValueOnce(failure("CONNECTION_CLOSED"))
      .mockRejectedValue(last);
    await expect(retryRead(read)).rejects.toBe(last);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it.each([failure("23505"), failure("ETIMEDOUT"), new Error("CONNECTION_CLOSED"), null])(
    "leaves other failures alone (%s)",
    async (error) => {
      const read = vi.fn().mockRejectedValue(error);
      await expect(retryRead(read)).rejects.toBe(error);
      expect(read).toHaveBeenCalledOnce();
    },
  );
});
