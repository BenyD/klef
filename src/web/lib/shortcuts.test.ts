// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  SHORTCUT_GROUPS,
  SHORTCUTS,
  isEditable,
  shortcutKeys,
  shortcutText,
  useShortcutsKey,
} from "./shortcuts.ts";
import { renderHook } from "@testing-library/react";

afterEach(() => {
  document.body.innerHTML = "";
});

describe("the shortcut list", () => {
  it("has one row per id, each in a listed group", () => {
    const ids = SHORTCUTS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const s of SHORTCUTS) expect(SHORTCUT_GROUPS).toContain(s.group);
  });

  it("reads keys for the platform", () => {
    expect(shortcutKeys("lock", true)).toEqual(["⌘", "⇧", "L"]);
    expect(shortcutKeys("lock", false)).toEqual(["Ctrl", "Shift", "L"]);
    expect(shortcutKeys("tab-close", true)).toEqual(["⌥", "W"]);
    expect(shortcutText("palette", true)).toBe("⌘K");
    expect(shortcutText("palette", false)).toBe("Ctrl K");
  });
});

describe("?", () => {
  function press(target: EventTarget = document.body) {
    const e = new KeyboardEvent("keydown", { key: "?", bubbles: true, cancelable: true });
    target.dispatchEvent(e);
  }

  it("opens the list from anywhere but a field or an open dialog", () => {
    const open = vi.fn();
    renderHook(() => useShortcutsKey(open));
    press();
    expect(open).toHaveBeenCalledTimes(1);

    const input = document.createElement("input");
    document.body.appendChild(input);
    expect(isEditable(input)).toBe(true);
    press(input);
    expect(open).toHaveBeenCalledTimes(1);

    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    document.body.appendChild(dialog);
    press();
    expect(open).toHaveBeenCalledTimes(1);
  });
});
