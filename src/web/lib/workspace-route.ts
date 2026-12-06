// Workspace addresses (klef.sh/<slug>). The server keeps a person's own names
// apart, but a team's name is chosen by its admins, so two workspaces this
// person sees can still share a slug. Those two go by their ids instead, and
// an id always opens its workspace.

import type { WorkspaceNode } from "../../shared/api-types.ts";
import { workspaceSlug } from "../../shared/slug.ts";

/** The URL path for a workspace among the ones this person can see. */
export function workspacePath(
  workspace: WorkspaceNode,
  workspaces: readonly WorkspaceNode[],
): string {
  const slug = workspaceSlug(workspace.name, workspace.id);
  const shared = workspaces.some(
    (w) => w.id !== workspace.id && workspaceSlug(w.name, w.id) === slug,
  );
  return `/${shared ? workspace.id : slug}`;
}

/** The workspace a URL segment names: by id first, then by slug. */
export function findWorkspace(
  workspaces: readonly WorkspaceNode[],
  segment: string | undefined,
): WorkspaceNode | undefined {
  if (!segment) return undefined;
  return (
    workspaces.find((w) => w.id === segment) ??
    workspaces.find((w) => workspaceSlug(w.name, w.id) === segment)
  );
}
