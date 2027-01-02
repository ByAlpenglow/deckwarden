// @vitest-environment node
import { drizzle } from "drizzle-orm/postgres-js";
import { expect, it, vi } from "vitest";

import * as schema from "@/db/schema";

// Run the real query builder. The last parameter is its LIMIT.
const limits: unknown[] = [];
const db = drizzle(
  {
    options: { parsers: {}, serializers: {} },
    unsafe(_sql: string, params: unknown[]) {
      limits.push(params.at(-1));
      return {
        values: async () =>
          Array.from({ length: Number(params.at(-1)) }, (_, i) => [
            String(i),
            "Card",
            "instant",
            1,
            0,
            "1.00",
            i + 1,
          ]),
      };
    },
  } as never,
  { schema },
);

vi.mock("@/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/db")>()),
  getDb: () => db,
}));

const { loadStaples, STAPLES_LIMIT } = await import("./queries");

it("shares one ranking per color identity but omits only the current commander", async () => {
  const first = await loadStaples({ id: "0", ciMask: 1 });
  const second = await loadStaples({ id: "1", ciMask: 1 });
  expect(limits).toEqual([STAPLES_LIMIT + 1]);
  expect(first).toHaveLength(STAPLES_LIMIT);
  expect(first[0].id).toBe("1");
  expect(first.at(-1)?.id).toBe(String(STAPLES_LIMIT));
  expect(second[0].id).toBe("0");
  expect(second.map((row) => row.id)).not.toContain("1");
  const other = await loadStaples({ id: "absent", ciMask: 0 });
  expect(other).toHaveLength(STAPLES_LIMIT);
  expect(limits).toHaveLength(2);
});
