import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  iconStatus,
  preloadIcon,
  rememberIcon,
  resetIconCache,
} from "./icon-cache.ts";

// A stand-in Image that loads any src containing "ok" and fails the rest,
// counting how many times each src is requested.
const requests: string[] = [];
class FakeImage {
  decoding = "";
  referrerPolicy = "";
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  decode() {
    return Promise.resolve();
  }
  set src(value: string) {
    requests.push(value);
    queueMicrotask(() => (value.includes("ok") ? this.onload?.() : this.onerror?.()));
  }
}

beforeEach(() => {
  vi.stubGlobal("Image", FakeImage);
});
afterEach(() => {
  vi.unstubAllGlobals();
  resetIconCache();
  requests.length = 0;
});

describe("icon cache", () => {
  it("loads each icon once and remembers the outcome", async () => {
    const [a, b] = await Promise.all([
      preloadIcon("https://ok.dev/icon.png"),
      preloadIcon("https://ok.dev/icon.png"),
    ]);
    expect(a).toBe("loaded");
    expect(b).toBe("loaded");
    await preloadIcon("https://ok.dev/icon.png");
    expect(requests).toEqual(["https://ok.dev/icon.png"]);
    expect(iconStatus("https://ok.dev/icon.png")).toBe("loaded");
  });

  it("remembers a broken icon, so the fallback shows without a retry", async () => {
    expect(await preloadIcon("https://gone.dev/favicon.ico")).toBe("broken");
    expect(iconStatus("https://gone.dev/favicon.ico")).toBe("broken");
    await preloadIcon("https://gone.dev/favicon.ico");
    expect(requests).toHaveLength(1);
  });

  it("takes what an <img> found and ignores empty sources", async () => {
    rememberIcon("data:image/png;base64,AA", "loaded");
    expect(await preloadIcon("data:image/png;base64,AA")).toBe("loaded");
    expect(await preloadIcon(null)).toBeNull();
    expect(await preloadIcon("")).toBeNull();
    expect(requests).toEqual([]);
  });
});
