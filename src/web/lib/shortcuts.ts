// Every keyboard shortcut in the app, in one list: the shortcuts dialog (`?`)
// renders it, and keycaps elsewhere (palette rows, tooltips) read their keys
// from it, so what is shown can't drift from what is listed. The handlers
// themselves live next to what they drive; a new one adds its row here.

import { useEffect } from "react";
import { isMacPlatform } from "./auto-lock.ts";

/** A key in a chord. `mod` is Cmd on a Mac and Ctrl elsewhere. */
export type ShortcutKey = "mod" | "shift" | "alt" | (string & {});

export type ShortcutGroup = "General" | "Files" | "Overview" | "Search";

export interface Shortcut {
  id: string;
  label: string;
  group: ShortcutGroup;
  /** One chord; alternatives are separate entries in `alternatives`. */
  keys: readonly ShortcutKey[];
  /** Other chords that do the same thing (j/k beside the arrows). */
  alternatives?: readonly (readonly ShortcutKey[])[];
}

export const SHORTCUTS = [
  { id: "palette", label: "Search and commands", group: "General", keys: ["mod", "K"] },
  { id: "shortcuts", label: "Keyboard shortcuts", group: "General", keys: ["?"] },
  { id: "sidebar", label: "Toggle the sidebar", group: "General", keys: ["mod", "B"] },
  { id: "lock", label: "Lock the vault", group: "General", keys: ["mod", "shift", "L"] },
  { id: "save", label: "Save a version", group: "Files", keys: ["mod", "S"] },
  { id: "tab-jump", label: "Go to tab 1 to 9 (9 is the last)", group: "Files", keys: ["alt", "1-9"] },
  { id: "tab-prev", label: "Previous tab", group: "Files", keys: ["alt", "["] },
  { id: "tab-next", label: "Next tab", group: "Files", keys: ["alt", "]"] },
  { id: "tab-close", label: "Close the tab", group: "Files", keys: ["alt", "W"] },
  { id: "filter", label: "Filter the overview", group: "Overview", keys: ["/"] },
  {
    id: "rows",
    label: "Move through rows",
    group: "Overview",
    keys: ["↑", "↓"],
    alternatives: [["J", "K"]],
  },
  { id: "fold", label: "Fold or unfold a group", group: "Overview", keys: ["←", "→"] },
  { id: "key-mode", label: "Search key names only (type it first)", group: "Search", keys: ["#"] },
  { id: "copy-key", label: "Copy the selected key's name", group: "Search", keys: ["mod", "C"] },
] as const satisfies readonly Shortcut[];

export type ShortcutId = (typeof SHORTCUTS)[number]["id"];

export const SHORTCUT_GROUPS: readonly ShortcutGroup[] = [
  "General",
  "Files",
  "Overview",
  "Search",
];

export function getShortcut(id: ShortcutId): Shortcut {
  return SHORTCUTS.find((s) => s.id === id)!;
}

/** A key as its keycap reads on this platform. */
export function keyLabel(key: ShortcutKey, mac = isMacPlatform()): string {
  switch (key) {
    case "mod":
      return mac ? "⌘" : "Ctrl";
    case "shift":
      return mac ? "⇧" : "Shift";
    case "alt":
      return mac ? "⌥" : "Alt";
    default:
      return key;
  }
}

/** The keycaps of a shortcut's main chord, for this platform. */
export function shortcutKeys(id: ShortcutId, mac = isMacPlatform()): string[] {
  return getShortcut(id).keys.map((k) => keyLabel(k, mac));
}

/** A chord as one string, "⌘K" on a Mac and "Ctrl K" elsewhere. */
export function shortcutText(id: ShortcutId, mac = isMacPlatform()): string {
  return shortcutKeys(id, mac).join(mac ? "" : " ");
}

/** Typing into a field: single-key shortcuts must not fire. */
export function isEditable(el: EventTarget | null): boolean {
  return (
    el instanceof HTMLElement &&
    (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))
  );
}

/**
 * `?` opens the shortcuts list, unless focus is in a field or a dialog is
 * already up (there it is just a character, or the dialog's own business).
 */
export function useShortcutsKey(open: () => void): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "?" || e.metaKey || e.ctrlKey || e.altKey) return;
      if (isEditable(e.target)) return;
      if (document.querySelector("[role=dialog], [role=alertdialog]")) return;
      e.preventDefault();
      open();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);
}
