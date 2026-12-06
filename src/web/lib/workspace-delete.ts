import type { WorkspaceNode } from "../../shared/api-types.ts";

/**
 * Why a workspace can't be deleted, or null when it can. Mirrors the server
 * (DELETE /workspaces/:id): an account keeps one personal workspace, and a
 * team goes only once its owner is alone in it.
 */
export function workspaceDeleteBlock(
  workspace: WorkspaceNode,
  workspaces: WorkspaceNode[],
): string | null {
  const team = workspace.team;
  if (team) {
    if (team.role !== "owner") return "Only the team's owner can delete it.";
    const others = team.members - 1;
    if (others > 0) {
      return `Remove the ${others === 1 ? "other person" : `${others} other people`} first.`;
    }
    return null;
  }
  const personal = workspaces.filter((w) => !w.team).length;
  return personal > 1
    ? null
    : "You can't delete your only workspace. Create another first.";
}
