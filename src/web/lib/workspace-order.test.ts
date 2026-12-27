import { describe, expect, it } from "vitest";
import { moveId, orderWorkspaces } from "./workspace-order.ts";

const ws = ["a", "b", "c"].map((id) => ({ id }));
const ids = (raw: string) => orderWorkspaces(ws, raw).map((w) => w.id);

describe("orderWorkspaces", () => {
  it("keeps the given order without a saved one, or with a broken one", () => {
    for (const raw of ["", "{", "null", "{}", "[1]"]) expect(ids(raw)).toEqual(["a", "b", "c"]);
  });
  it("follows the saved order, ignoring ids that are gone", () => {
    expect(ids('["c","gone","a","b"]')).toEqual(["c", "a", "b"]);
  });
  it("puts workspaces made since at the end", () => {
    expect(ids('["c"]')).toEqual(["c", "a", "b"]);
  });
});

describe("moveId", () => {
  it("moves one place, and stops at the ends", () => {
    expect(moveId(["a", "b", "c"], "c", -1)).toEqual(["a", "c", "b"]);
    expect(moveId(["a", "b", "c"], "a", 1)).toEqual(["b", "a", "c"]);
    expect(moveId(["a", "b", "c"], "a", -1)).toEqual(["a", "b", "c"]);
    expect(moveId(["a", "b", "c"], "c", 1)).toEqual(["a", "b", "c"]);
  });
});
