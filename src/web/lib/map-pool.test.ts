import { describe, expect, it } from "vitest";
import { mapPool } from "./map-pool.ts";

const tick = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("mapPool", () => {
  it("keeps the items' order and never exceeds the limit", async () => {
    let running = 0;
    let most = 0;
    const out = await mapPool([5, 1, 4, 2, 3], 2, async (n) => {
      most = Math.max(most, ++running);
      await tick(n);
      running--;
      return n * 10;
    });
    expect(out).toEqual([50, 10, 40, 20, 30]);
    expect(most).toBe(2);
  });

  it("rejects on the first failure and starts nothing after it", async () => {
    const started: number[] = [];
    await expect(
      mapPool([0, 1, 2, 3, 4, 5], 2, async (n) => {
        started.push(n);
        await tick(1);
        if (n === 0) throw new Error("no");
        await tick(5);
      }),
    ).rejects.toThrow("no");
    await tick(20);
    expect(started).toEqual([0, 1]);
  });

  it("handles an empty list", async () => {
    expect(await mapPool([], 8, async () => 1)).toEqual([]);
  });
});
