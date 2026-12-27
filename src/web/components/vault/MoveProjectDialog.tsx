import { useEffect, useState } from "react";
import { Radio } from "@base-ui/react/radio";
import { RadioGroup } from "@base-ui/react/radio-group";
import type { ProjectNode, WorkspaceNode } from "../../../shared/api-types.ts";
import { isAdmin } from "../../../shared/team-roles.ts";
import { WorkspaceIcon } from "../WorkspaceIcon.tsx";
import { Button } from "../ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog.tsx";

// Pick a destination, then confirm: a move can encrypt a whole history again
// and change who can read it, too much for one click on a row.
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
  const [picked, setPicked] = useState<string | null>(null);
  useEffect(() => setPicked(null), [project]);
  // A lone destination needs no picking.
  const target = targets.find((w) => w.id === picked) ?? (targets.length === 1 ? targets[0]! : null);
  const fromTeam = Boolean(workspaces.find((w) => w.id === currentWorkspaceId)?.team);

  return (
    <Dialog open={project !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Move {project?.name}</DialogTitle>
          {/* The CLI finds a project by the names in .klef.json. Editing the
              name beats `klef link`, which drops a hand-written files list. */}
          <DialogDescription>
            Its files and their history move with it. Repos linked to it need the new workspace name in{" "}
            <code className="font-mono">.klef.json</code>.
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (project && target) onMove(project, target.id);
          }}
        >
          <RadioGroup
            aria-label="Move to"
            value={target?.id ?? null}
            onValueChange={(id) => setPicked(id as string)}
            className="max-h-64 divide-y overflow-y-auto rounded-lg border"
          >
            {targets.map((w) => (
              <label
                key={w.id}
                className="hover:bg-muted has-data-checked:bg-muted flex cursor-pointer items-center gap-2.5 px-3 py-2.5 text-sm transition-interactive"
              >
                <WorkspaceIcon workspace={w} />
                <span className="min-w-0 truncate font-medium">{w.name}</span>
                {w.team && <span className="text-muted-foreground text-xs">Team</span>}
                <Radio.Root
                  value={w.id}
                  className="border-input data-checked:border-primary data-checked:bg-primary focus-ring ml-auto flex size-4 shrink-0 items-center justify-center rounded-full border"
                >
                  <Radio.Indicator className="bg-primary-foreground size-1.5 rounded-full" />
                </Radio.Root>
              </label>
            ))}
          </RadioGroup>
          {/* Only what the picked destination changes. */}
          {target && (target.team || fromTeam) && (
            <p className="text-muted-foreground text-xs text-pretty">
              Every version is encrypted again in this browser, so keep this tab open until it's done.
              {target.team && ` People in ${target.name} can open what their access covers.`}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!target}>
              Move project
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
