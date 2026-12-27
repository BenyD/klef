import { afterEach, beforeEach, expect, it, vi } from "vitest";

const calls: string[] = [];
const signOut = vi.fn(async () => void calls.push("signOut"));
vi.mock("../auth.ts", () => ({ signOut: () => signOut() }));
vi.mock("../dek-store.ts", () => ({ clearDek: async () => void calls.push("clearDek") }));

beforeEach(() => {
  calls.length = 0;
  vi.resetModules();
  vi.stubGlobal("window", { location: { assign: (to: string) => calls.push(`load ${to}`) } });
});
afterEach(() => vi.unstubAllGlobals());

it("drops the key, ends the session, then loads the landing page", async () => {
  const { isSigningOut, signOutToHome } = await import("./sign-out.ts");
  expect(isSigningOut()).toBe(false);
  const done = signOutToHome();
  expect(isSigningOut()).toBe(true);
  await done;
  expect(calls).toEqual(["clearDek", "signOut", "load /"]);
  // Still leaving: the page is on screen until the load lands.
  expect(isSigningOut()).toBe(true);
});

it("stays on the page when signing out fails", async () => {
  const { isSigningOut, signOutToHome } = await import("./sign-out.ts");
  signOut.mockRejectedValueOnce(new Error("offline"));
  await expect(signOutToHome()).rejects.toThrow("offline");
  expect(calls).toEqual(["clearDek"]);
  expect(isSigningOut()).toBe(false);
});
