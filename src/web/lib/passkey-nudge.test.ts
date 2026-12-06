import { describe, expect, it } from "vitest";
import { showPasskeyNudge } from "./passkey-nudge.ts";

describe("showPasskeyNudge", () => {
  it("suggests a passkey only when none unlocks and the browser can make one", () => {
    expect(showPasskeyNudge({ recoveryConfirmed: true, unlockPasskeys: 0, supported: true })).toBe(true);
    expect(showPasskeyNudge({ recoveryConfirmed: true, unlockPasskeys: 1, supported: true })).toBe(false);
    expect(showPasskeyNudge({ recoveryConfirmed: true, unlockPasskeys: 0, supported: false })).toBe(false);
  });

  it("waits until the recovery key is saved", () => {
    expect(showPasskeyNudge({ recoveryConfirmed: false, unlockPasskeys: 0, supported: true })).toBe(false);
  });

  it("reads support from the browser when not told", () => {
    // Node has no WebAuthn.
    expect(showPasskeyNudge({ recoveryConfirmed: true, unlockPasskeys: 0 })).toBe(false);
  });
});
