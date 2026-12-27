// The order workspaces are listed in, everywhere they are: the switcher, the
// command palette, the move dialog. The first is also the one /app opens
// when none was used on this device yet (last-workspace.ts).
// Chosen in Settings, Workspace, and kept per device like the other
// preferences; without a choice they stay in the server's order (oldest
// first), and so do workspaces made since, after the ones placed.

import { useSyncExternalStore } from "react";

const KEY = "klef:workspace-order";
const CHANGE_EVENT = "klef:workspace-order-changed";

// The raw string is the snapshot: useSyncExternalStore needs a stable value.
function read(): string {
  try {
    return localStorage.getItem(KEY) ?? "";
  } catch {
    return "";
  }
}

function parse(raw: string): string[] {
  try {
    const ids: unknown = JSON.parse(raw || "[]");
    return Array.isArray(ids) ? ids.filter((id) => typeof id === "string") : [];
  } catch {
    return [];
  }
}

export function setWorkspaceOrder(ids: string[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(ids));
  } catch {
    // Without storage the order can't be kept; the list stays as it was.
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGE_EVENT, onChange);
  // "storage" fires for changes made in other tabs.
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/** The saved order, as the raw string to hand to orderWorkspaces. */
export function useWorkspaceOrder(): string {
  return useSyncExternalStore(subscribe, read);
}

/** Workspaces in the saved order; ones it doesn't name keep theirs, at the end. */
export function orderWorkspaces<T extends { id: string }>(workspaces: readonly T[], raw: string): T[] {
  const rank = new Map(parse(raw).map((id, i) => [id, i]));
  const at = (w: T) => rank.get(w.id) ?? rank.size;
  return [...workspaces].sort((a, b) => at(a) - at(b));
}

/** The ids with one moved up (-1) or down (1); unchanged at either end. */
export function moveId(ids: readonly string[], id: string, by: -1 | 1): string[] {
  const from = ids.indexOf(id);
  const to = from + by;
  const next = [...ids];
  if (from < 0 || to < 0 || to >= ids.length) return next;
  [next[from], next[to]] = [next[to]!, next[from]!];
  return next;
}
