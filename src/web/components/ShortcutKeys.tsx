import { cn } from "../lib/utils.ts";
import { shortcutKeys, type ShortcutId } from "../lib/shortcuts.ts";
import { Kbd, KbdGroup } from "./ui/kbd.tsx";

/**
 * A shortcut's keycaps, read from lib/shortcuts.ts and matching the
 * platform. Hidden on phones: no keyboard, no shortcut hints.
 */
export function ShortcutKeys({
  id,
  className,
}: {
  id: ShortcutId;
  className?: string;
}) {
  return (
    <KbdGroup className={cn("max-sm:hidden", className)}>
      {shortcutKeys(id).map((key) => (
        <Kbd key={key}>{key}</Kbd>
      ))}
    </KbdGroup>
  );
}
