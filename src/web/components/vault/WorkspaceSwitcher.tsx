import { useEffect } from "react";
import { Check, ChevronsUpDown, Plus, Settings, Users } from "lucide-react";
import type { WorkspaceNode } from "../../../shared/api-types.ts";
import { preloadIcon } from "../../lib/icon-cache.ts";
import { WorkspaceIcon } from "../WorkspaceIcon.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu.tsx";

// The workspace's own mark: its uploaded icon, or its initial on a solid
// tile, so the switcher reads as "this workspace" rather than a generic cube.
function WorkspaceTile({ workspace }: { workspace: WorkspaceNode | null }) {
  if (workspace?.icon) {
    // No frame: uploaded logos usually bring their own shape, and a border
    // around one reads as a box inside a box.
    return <WorkspaceIcon workspace={workspace} className="size-7 rounded-md" />;
  }
  return (
    <span
      className="bg-foreground text-background flex size-7 shrink-0 items-center justify-center rounded-md text-sm font-semibold"
      aria-hidden="true"
    >
      {(workspace?.name.trim().charAt(0) || "W").toUpperCase()}
    </span>
  );
}

// Top of the sidebar: which workspace you are in, and the way to every other
// one. Workspace settings live here too, next to the thing they configure.
export function WorkspaceSwitcher({
  workspaces,
  workspace,
  onPick,
  onNew,
  onNewTeam,
  onMembers,
  onOpenSettings,
}: {
  workspaces: WorkspaceNode[];
  workspace: WorkspaceNode | null;
  onPick: (id: string) => void;
  onNew: () => void;
  /** Absent where teams are off (a self-hosted server). */
  onNewTeam?: () => void;
  /** Present when the current workspace is a team. */
  onMembers?: () => void;
  onOpenSettings: () => void;
}) {
  // The menu mounts its rows only when it opens; load every workspace's
  // icon now, while the sidebar sits idle, so they are decoded and ready
  // (lib/icon-cache.ts) instead of popping in after the menu appears.
  const iconKey = workspaces.map((w) => w.icon ?? "").join("\n");
  useEffect(() => {
    for (const src of iconKey.split("\n")) void preloadIcon(src);
  }, [iconKey]);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button
            type="button"
            className="hover:bg-sidebar-hover aria-expanded:bg-sidebar-accent focus-ring flex h-11 w-full min-w-0 items-center gap-2.5 rounded-lg px-1.5 text-left transition-interactive"
          />
        }
      >
        <WorkspaceTile workspace={workspace} />
        <span className="flex min-w-0 flex-col leading-tight">
          <span className="truncate text-sm font-semibold">
            {workspace?.name ?? "Workspace"}
          </span>
          <span className="text-muted-foreground truncate text-xs tabular-nums">
            {workspace
              ? `${workspace.team && workspace.team.members > 1 ? `${workspace.team.members} people, ` : ""}${workspace.projects.length} ${workspace.projects.length === 1 ? "project" : "projects"}`
              : "Loading..."}
          </span>
        </span>
        <ChevronsUpDown className="text-muted-foreground ml-auto size-3.5 shrink-0" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-(--anchor-width) sm:min-w-60">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Workspaces</DropdownMenuLabel>
          {workspaces.map((w) => (
            <DropdownMenuItem key={w.id} onClick={() => onPick(w.id)}>
              <WorkspaceIcon workspace={w} />
              <span className="truncate">{w.name}</span>
              {w.id === workspace?.id && <Check className="ml-auto size-4" />}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={onNew}>
          <Plus />
          New workspace
        </DropdownMenuItem>
        {onNewTeam && (
          <DropdownMenuItem onClick={onNewTeam}>
            <Users />
            New team
          </DropdownMenuItem>
        )}
        {onMembers && (
          <DropdownMenuItem onClick={onMembers}>
            <Users />
            Members
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onClick={onOpenSettings}>
          <Settings />
          Workspace settings
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
