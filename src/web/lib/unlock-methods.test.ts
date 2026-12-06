import { describe, expect, it } from "vitest";
import { isLastUnlockPasskey, vaultHasPassphrase } from "./unlock-methods.ts";

const wrap = (passkeyId: string) => ({
  passkeyId,
  credentialId: `cred-${passkeyId}`,
  prfSalt: "salt",
  wrappedDek: { v: 1 as const, alg: "AES-GCM" as const, nonce: "n", ciphertext: "c" },
});

describe("isLastUnlockPasskey", () => {
  it("is the only unlock passkey of a vault with no passphrase", () => {
    expect(isLastUnlockPasskey({ passkeyId: "a", passkeyWraps: [wrap("a")], hasPassphrase: false })).toBe(true);
  });

  it("is not when another passkey unlocks", () => {
    expect(isLastUnlockPasskey({ passkeyId: "a", passkeyWraps: [wrap("a"), wrap("b")], hasPassphrase: false })).toBe(false);
  });

  it("is not when there is a passphrase", () => {
    expect(isLastUnlockPasskey({ passkeyId: "a", passkeyWraps: [wrap("a")], hasPassphrase: true })).toBe(false);
  });

  it("is not for a sign-in-only passkey", () => {
    expect(isLastUnlockPasskey({ passkeyId: "b", passkeyWraps: [wrap("a")], hasPassphrase: false })).toBe(false);
  });
});

describe("vaultHasPassphrase", () => {
  it("reads the server's answer, and assumes yes from a server that predates it", () => {
    expect(vaultHasPassphrase({ hasPassphrase: false })).toBe(false);
    expect(vaultHasPassphrase({ hasPassphrase: true })).toBe(true);
    expect(vaultHasPassphrase({})).toBe(true);
  });
});
