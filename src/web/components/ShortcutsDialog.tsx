import {
  SHORTCUT_GROUPS,
  SHORTCUTS,
  keyLabel,
  type Shortcut,
} from "../lib/shortcuts.ts";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog.tsx";
import { Kbd, KbdGroup } from "./ui/kbd.tsx";

/** Every shortcut in the app, from the one list in lib/shortcuts.ts. */
export function ShortcutsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription>
            Press <Kbd>?</Kbd> anywhere outside a text field to open this.
          </DialogDescription>
        </DialogHeader>
        <div className="-mx-1 flex max-h-[65vh] flex-col gap-4 overflow-y-auto px-1">
          {SHORTCUT_GROUPS.map((group) => (
            <section key={group} className="flex flex-col gap-1">
              <h3 className="text-muted-foreground text-xs font-medium">
                {group}
              </h3>
              <ul className="divide-y rounded-lg border">
                {SHORTCUTS.filter((s) => s.group === group).map(
                  (s: Shortcut) => (
                    <li
                      key={s.id}
                      className="flex h-9 items-center justify-between gap-4 px-3 text-sm"
                    >
                      <span className="min-w-0 truncate">{s.label}</span>
                      <span className="text-muted-foreground flex shrink-0 items-center gap-1.5 text-xs">
                        {[s.keys, ...(s.alternatives ?? [])].map((chord, i) => (
                          <span key={i} className="flex items-center gap-1.5">
                            {i > 0 && "or"}
                            <KbdGroup>
                              {chord.map((k) => (
                                <Kbd key={k}>{keyLabel(k)}</Kbd>
                              ))}
                            </KbdGroup>
                          </span>
                        ))}
                      </span>
                    </li>
                  ),
                )}
              </ul>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
