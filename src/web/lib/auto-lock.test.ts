// @vitest-environment happy-dom
import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AUTO_LOCK_CHECK_INTERVAL_MS,
  AUTO_LOCK_DEFAULT_MINUTES,
  applyRememberDevice,
  LAST_ACTIVITY_KEY,
  getAutoLockMinutes,
  rememberedKeyMaxAgeMs,
  REMEMBER_DEVICE_MINUTES,
  remembersDevice,
  setAutoLockMinutes,
  useAutoLock,
  useLockShortcut,
} from "./auto-lock.ts";

// happy-dom here ships no localStorage; the app code tolerates that (falls
// back to the default), but these tests need a working store.
const store = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => void store.set(key, String(value)),
  removeItem: (key: string) => void store.delete(key),
  clear: () => store.clear(),
});

beforeEach(() => {
  store.clear();
});

describe("auto-lock preference", () => {
  it("defaults to 8 hours", () => {
    expect(getAutoLockMinutes()).toBe(AUTO_LOCK_DEFAULT_MINUTES);
    expect(AUTO_LOCK_DEFAULT_MINUTES).toBe(8 * 60);
  });

  it("round-trips a chosen value", () => {
    setAutoLockMinutes(30);
    expect(getAutoLockMinutes()).toBe(30);
    setAutoLockMinutes(0);
    expect(getAutoLockMinutes()).toBe(0);
  });

  it("falls back to the default on garbage storage values", () => {
    store.set("klef:auto-lock-minutes", "7");
    expect(getAutoLockMinutes()).toBe(AUTO_LOCK_DEFAULT_MINUTES);
    store.set("klef:auto-lock-minutes", "not-a-number");
    expect(getAutoLockMinutes()).toBe(AUTO_LOCK_DEFAULT_MINUTES);
  });
});

describe("keep unlocked on this device", () => {
  it("is off by default", () => {
    expect(remembersDevice()).toBe(false);
  });

  it("opting in stores the 7-day window, which survives a reload", () => {
    applyRememberDevice(true);
    expect(getAutoLockMinutes()).toBe(REMEMBER_DEVICE_MINUTES);
    expect(remembersDevice()).toBe(true);
  });

  it("sets how long a reopened tab may restore the key", () => {
    expect(rememberedKeyMaxAgeMs()).toBe(8 * 60 * 60_000);
    applyRememberDevice(true);
    expect(rememberedKeyMaxAgeMs()).toBe(7 * 24 * 60 * 60_000);
    setAutoLockMinutes(0);
    expect(rememberedKeyMaxAgeMs()).toBe(Infinity);
  });

  it("counts a day or more, or never, as remembering", () => {
    expect(remembersDevice(60)).toBe(false);
    expect(remembersDevice(8 * 60)).toBe(false);
    expect(remembersDevice(24 * 60)).toBe(true);
    expect(remembersDevice(0)).toBe(true);
  });

  it("keeps a longer choice the user already made", () => {
    setAutoLockMinutes(0);
    applyRememberDevice(true);
    expect(getAutoLockMinutes()).toBe(0);
  });

  it("revoking returns to the default", () => {
    applyRememberDevice(true);
    applyRememberDevice(false);
    expect(getAutoLockMinutes()).toBe(AUTO_LOCK_DEFAULT_MINUTES);
    setAutoLockMinutes(0);
    applyRememberDevice(false);
    expect(getAutoLockMinutes()).toBe(AUTO_LOCK_DEFAULT_MINUTES);
  });

  it("leaves a short custom choice alone when the box stays clear", () => {
    setAutoLockMinutes(30);
    applyRememberDevice(false);
    expect(getAutoLockMinutes()).toBe(30);
  });
});

describe("useAutoLock", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("locks after the configured idle period", () => {
    setAutoLockMinutes(5);
    const lock = vi.fn();
    renderHook(() => useAutoLock(lock));

    vi.advanceTimersByTime(4 * 60_000);
    expect(lock).not.toHaveBeenCalled();

    vi.advanceTimersByTime(60_000 + AUTO_LOCK_CHECK_INTERVAL_MS);
    expect(lock).toHaveBeenCalled();
  });

  it("activity resets the idle deadline", () => {
    setAutoLockMinutes(5);
    const lock = vi.fn();
    renderHook(() => useAutoLock(lock));

    vi.advanceTimersByTime(4 * 60_000);
    window.dispatchEvent(new Event("keydown"));
    vi.advanceTimersByTime(4 * 60_000);
    expect(lock).not.toHaveBeenCalled();

    vi.advanceTimersByTime(60_000 + AUTO_LOCK_CHECK_INTERVAL_MS);
    expect(lock).toHaveBeenCalled();
  });

  it("activity in another tab keeps this one unlocked", () => {
    setAutoLockMinutes(5);
    const lock = vi.fn();
    renderHook(() => useAutoLock(lock));

    // Another tab of the same origin is in use: it stamps the shared clock.
    for (let i = 0; i < 4; i++) {
      vi.advanceTimersByTime(4 * 60_000);
      store.set(LAST_ACTIVITY_KEY, String(Date.now()));
    }
    vi.advanceTimersByTime(AUTO_LOCK_CHECK_INTERVAL_MS);
    expect(lock).not.toHaveBeenCalled();

    // Then every tab goes quiet.
    vi.advanceTimersByTime(5 * 60_000 + AUTO_LOCK_CHECK_INTERVAL_MS);
    expect(lock).toHaveBeenCalled();
  });

  it("shares this tab's activity with the others", () => {
    setAutoLockMinutes(5);
    renderHook(() => useAutoLock(vi.fn()));

    vi.advanceTimersByTime(60_000);
    window.dispatchEvent(new Event("keydown"));
    expect(Number(store.get(LAST_ACTIVITY_KEY))).toBe(Date.now());
  });

  it("still locks when storage is unavailable", () => {
    setAutoLockMinutes(5);
    const lock = vi.fn();
    const getItem = vi.spyOn(localStorage, "getItem");
    renderHook(() => useAutoLock(lock));
    getItem.mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.advanceTimersByTime(5 * 60_000 + AUTO_LOCK_CHECK_INTERVAL_MS);
    expect(lock).toHaveBeenCalled();
    getItem.mockRestore();
  });

  it("never locks when set to Never", () => {
    setAutoLockMinutes(0);
    const lock = vi.fn();
    renderHook(() => useAutoLock(lock));

    vi.advanceTimersByTime(24 * 60 * 60_000);
    expect(lock).not.toHaveBeenCalled();
  });

  it("stops checking after unmount", () => {
    setAutoLockMinutes(5);
    const lock = vi.fn();
    const { unmount } = renderHook(() => useAutoLock(lock));
    unmount();

    vi.advanceTimersByTime(60 * 60_000);
    expect(lock).not.toHaveBeenCalled();
  });
});

describe("useLockShortcut", () => {
  function press(init: KeyboardEventInit) {
    const event = new KeyboardEvent("keydown", { cancelable: true, ...init });
    window.dispatchEvent(event);
    return event;
  }

  it("locks on Cmd/Ctrl+Shift+L and consumes the event", () => {
    const lock = vi.fn();
    renderHook(() => useLockShortcut(lock));

    const meta = press({ key: "l", metaKey: true, shiftKey: true });
    expect(lock).toHaveBeenCalledTimes(1);
    expect(meta.defaultPrevented).toBe(true);

    press({ key: "L", ctrlKey: true, shiftKey: true });
    expect(lock).toHaveBeenCalledTimes(2);
  });

  it("ignores the key without the full chord", () => {
    const lock = vi.fn();
    renderHook(() => useLockShortcut(lock));

    press({ key: "l" });
    press({ key: "l", metaKey: true });
    press({ key: "l", shiftKey: true });
    expect(lock).not.toHaveBeenCalled();
  });

  it("detaches on unmount", () => {
    const lock = vi.fn();
    const { unmount } = renderHook(() => useLockShortcut(lock));
    unmount();

    press({ key: "l", metaKey: true, shiftKey: true });
    expect(lock).not.toHaveBeenCalled();
  });
});
