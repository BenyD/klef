import { describe, expect, it } from "vitest";
import type { TeamInfo, WorkspaceNode } from "../../shared/api-types.ts";
import { workspaceDeleteBlock } from "./workspace-delete.ts";

const personal = (id: string): WorkspaceNode => ({ id, name: id, icon: null, createdAt: "", team: null, projects: [] });
const team = (t: Partial<TeamInfo>): WorkspaceNode => ({
  ...personal("Acme"),
  team: { keyGen: 1, role: "owner", members: 1, ...t },
});

describe("workspaceDeleteBlock", () => {
  it("keeps one workspace of your own, shared or not", () => {
    const mine = personal("Mine");
    expect(workspaceDeleteBlock(mine, [mine])).toMatch(/only workspace/);
    expect(workspaceDeleteBlock(mine, [mine, team({ role: "admin" })])).toMatch(/only workspace/);
    expect(workspaceDeleteBlock(mine, [mine, team({})])).toBeNull();
    expect(workspaceDeleteBlock(team({}), [team({})])).toMatch(/only workspace/);
    expect(workspaceDeleteBlock(mine, [mine, personal("Side")])).toBeNull();
  });

  it("lets a shared one go only once its owner is alone in it", () => {
    expect(workspaceDeleteBlock(team({}), [team({}), personal("Mine")])).toBeNull();
    expect(workspaceDeleteBlock(team({ members: 2 }), [])).toBe("Remove the other person first.");
    expect(workspaceDeleteBlock(team({ members: 4 }), [])).toBe("Remove the 3 other people first.");
    expect(workspaceDeleteBlock(team({ role: "admin" }), [])).toBe("Only its owner can delete it.");
  });
});
