import { ArrowDown, ArrowUp } from "lucide-react";
import type { WorkspaceNode } from "../../../shared/api-types.ts";
import { moveId, setWorkspaceOrder } from "../../lib/workspace-order.ts";
import { SettingRow, SettingsSection } from "../settings-layout.tsx";
import { IconButton } from "../ui/icon-button.tsx";
import { WorkspaceIcon } from "../WorkspaceIcon.tsx";

/** The order workspaces are listed in, on this device. */
export function WorkspaceOrderSection({ workspaces }: { workspaces: WorkspaceNode[] }) {
  // One workspace has no order.
  if (workspaces.length < 2) return null;
  const ids = workspaces.map((w) => w.id);

  function move(id: string, by: -1 | 1, button: HTMLElement) {
    setWorkspaceOrder(moveId(ids, id, by));
    // Moving the row can drop focus; keep it on the button for the next press.
    requestAnimationFrame(() => button.focus());
  }

  return (
    <SettingsSection title="Order" description="The first one opens by default. Saved on this device only.">
      {workspaces.map((w, i) => (
        <SettingRow
          key={w.id}
          leading={<WorkspaceIcon workspace={w} />}
          label={w.name}
          control={
            <>
              <IconButton
                type="button"
                label={`Move ${w.name} up`}
                className="text-muted-foreground aria-disabled:cursor-default aria-disabled:opacity-50"
                disabled={i === 0}
                focusableWhenDisabled
                onClick={(e) => move(w.id, -1, e.currentTarget)}
              >
                <ArrowUp />
              </IconButton>
              <IconButton
                type="button"
                label={`Move ${w.name} down`}
                className="text-muted-foreground aria-disabled:cursor-default aria-disabled:opacity-50"
                disabled={i === workspaces.length - 1}
                focusableWhenDisabled
                onClick={(e) => move(w.id, 1, e.currentTarget)}
              >
                <ArrowDown />
              </IconButton>
            </>
          }
        />
      ))}
    </SettingsSection>
  );
}
