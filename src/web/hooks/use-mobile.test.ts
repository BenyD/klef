// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useIsMobile } from "./use-mobile.ts";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("follows the media query when innerWidth disagrees, as on a phone turned to portrait", () => {
  let change = () => {};
  const mql = {
    matches: false,
    addEventListener: (_: string, fn: () => void) => (change = fn),
    removeEventListener: () => {},
  };
  vi.stubGlobal("matchMedia", () => mql);
  vi.stubGlobal("innerWidth", 896);

  const { result } = renderHook(() => useIsMobile());
  expect(result.current).toBe(false);

  mql.matches = true;
  act(() => change());
  expect(result.current).toBe(true);
});
