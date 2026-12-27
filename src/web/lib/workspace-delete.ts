import type { WorkspaceNode } from "../../shared/api-types.ts";

/**
 * Why a workspace can't be deleted, or null when it can. Mirrors the server
 * (DELETE /workspaces/:id): only its owner deletes it, once alone in it, and
 * everyone keeps at least one workspace of their own.
 */
export function workspaceDeleteBlock(
  workspace: WorkspaceNode,
  workspaces: WorkspaceNode[],
): string | null {
  const team = workspace.team;
  if (team && team.role !== "owner") return "Only its owner can delete it.";
  const others = (team?.members ?? 1) - 1;
  if (others > 0) {
    return `Remove the ${others === 1 ? "other person" : `${others} other people`} first.`;
  }
  const own = workspaces.filter((w) => !w.team || w.team.role === "owner").length;
  return own > 1 ? null : "You can't delete your only workspace. Create another first.";
}
