import { describe, expect, it } from "vitest";
import type { WorkspaceNode } from "../../shared/api-types.ts";
import { findWorkspace, workspacePath } from "./workspace-route.ts";

const ws = (id: string, name: string): WorkspaceNode => ({ id, name, icon: null, createdAt: "", team: null, projects: [] });

describe("workspace URLs", () => {
  const mine = ws("w1", "Acme");
  const theirs = ws("w2", "ACME!");
  const side = ws("w3", "Side");

  it("use the name's slug when it is the only one", () => {
    expect(workspacePath(side, [mine, side])).toBe("/side");
    expect(findWorkspace([mine, side], "side")).toBe(side);
  });

  it("use the id when two workspaces share a slug, so both stay reachable", () => {
    const all = [mine, theirs, side];
    expect(workspacePath(mine, all)).toBe("/w1");
    expect(workspacePath(theirs, all)).toBe("/w2");
    expect(findWorkspace(all, "w1")).toBe(mine);
    expect(findWorkspace(all, "w2")).toBe(theirs);
    expect(workspacePath(side, all)).toBe("/side");
  });

  it("still open a shared slug, on the first workspace with it", () => {
    expect(findWorkspace([mine, theirs], "acme")).toBe(mine);
  });

  it("fall back to the id for a name with nothing sluggable", () => {
    const odd = ws("w4", "!!!");
    expect(workspacePath(odd, [odd])).toBe("/w4");
    expect(findWorkspace([odd], "w4")).toBe(odd);
  });

  it("find nothing for an unknown address", () => {
    expect(findWorkspace([mine], "nope")).toBeUndefined();
    expect(findWorkspace([mine], undefined)).toBeUndefined();
  });
});
