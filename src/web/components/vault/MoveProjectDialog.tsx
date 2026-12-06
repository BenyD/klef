import type { ProjectNode, WorkspaceNode } from "../../../shared/api-types.ts";
import { isAdmin } from "../../../shared/team-roles.ts";
import { WorkspaceIcon } from "../WorkspaceIcon.tsx";
import { Button } from "../ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog.tsx";

// Picking a destination moves the project immediately (its files ride along).
// A short list of workspaces, so buttons beat a Select here.
export function MoveProjectDialog({
  project,
  workspaces,
  currentWorkspaceId,
  onClose,
  onMove,
}: {
  project: ProjectNode | null;
  workspaces: WorkspaceNode[];
  currentWorkspaceId: string | null;
  onClose: () => void;
  onMove: (project: ProjectNode, workspaceId: string) => void;
}) {
  // Into a team only where you are an admin; and every personal workspace
  // listed is your own (the tree shows nobody else's).
  const targets = workspaces.filter((w) => w.id !== currentWorkspaceId && (!w.team || isAdmin(w.team.role)));
  return (
    <Dialog open={project !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Move "{project?.name}"</DialogTitle>
        </DialogHeader>
        <p className="text-muted-foreground -mt-1 text-sm">
          Its files move too. Choose a workspace.
        </p>
        <div className="flex flex-col gap-1">
          {targets.map((w) => (
            <button
              key={w.id}
              type="button"
              onClick={() => project && onMove(project, w.id)}
              className="hover:bg-muted focus-ring flex items-center gap-2 rounded-lg px-2 py-2 text-left text-sm transition-interactive"
            >
              <WorkspaceIcon workspace={w} />
              <span className="truncate font-medium">{w.name}</span>
              {w.team && <span className="text-muted-foreground ml-auto text-xs">Team</span>}
            </button>
          ))}
        </div>
        {targets.some((w) => w.team) || workspaces.find((w) => w.id === currentWorkspaceId)?.team ? (
          <p className="text-muted-foreground text-xs text-pretty">
            Moving into or out of a team encrypts every version again, in this browser, for where it goes. Team members
            get its environments as their access says.
          </p>
        ) : null}
        {/* Picking a workspace moves it, so there is no primary: just a
            way out that isn't the corner X. */}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
