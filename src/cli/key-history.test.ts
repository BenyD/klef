import { describe, expect, it } from "vitest";
import { changedAfter, keyChangeTimes } from "./key-history.ts";

const v = (createdAt: string, text: string) => ({ createdAt, text });

describe("when each key last changed in the vault", () => {
  const history = [
    v("2026-11-30T10:00:00Z", "A=3\nB=1\nC=1\n"),
    v("2026-11-29T10:00:00Z", "A=2\nB=1\nC=1\n"),
    v("2026-11-28T10:00:00Z", "A=1\nB=1\n"),
  ];

  it("is the oldest version in the newest run with its current value", () => {
    const { changedAt, open } = keyChangeTimes(history, ["A", "C"], false);
    expect(changedAt.get("A")).toBe("2026-11-30T10:00:00Z");
    expect(changedAt.get("C")).toBe("2026-11-29T10:00:00Z");
    expect(open).toEqual([]);
  });

  it("is unknown while older versions could move it back, and the oldest date once there are none", () => {
    expect(keyChangeTimes(history, ["B"], false)).toEqual({ changedAt: new Map([["B", null]]), open: ["B"] });
    expect(keyChangeTimes(history, ["B"], true).changedAt.get("B")).toBe("2026-11-28T10:00:00Z");
  });

  it("is null for a key the newest version doesn't have, or with no history", () => {
    expect(keyChangeTimes(history, ["GONE"], true).changedAt.get("GONE")).toBeNull();
    expect(keyChangeTimes([], ["A"], true).changedAt.get("A")).toBeNull();
  });

  it("counts a key set back to an old value as changed", () => {
    const back = [v("2026-11-30T00:00:00Z", "A=1\n"), v("2026-11-29T00:00:00Z", "A=2\n"), v("2026-11-28T00:00:00Z", "A=1\n")];
    expect(keyChangeTimes(back, ["A"], true).changedAt.get("A")).toBe("2026-11-30T00:00:00Z");
  });
});

describe("a platform's copy older than the vault's", () => {
  it("is one set more than a minute before the vault changed", () => {
    const vault = "2026-11-30T10:00:00Z";
    expect(changedAfter(vault, Date.parse("2026-11-29T10:00:00Z"))).toBe(true);
    expect(changedAfter(vault, Date.parse("2026-11-30T09:59:30Z"))).toBe(false);
    expect(changedAfter(vault, Date.parse("2026-11-30T11:00:00Z"))).toBe(false);
    expect(changedAfter(null, 0)).toBe(false);
    expect(changedAfter(vault, null)).toBe(false);
  });
});
