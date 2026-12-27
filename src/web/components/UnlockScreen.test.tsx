// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { UnlockScreen } from "./UnlockScreen.tsx";
import { setUnlockOffer } from "../lib/unlock-offer.ts";
import { VaultContext, type VaultContextValue } from "../vault-context.ts";
import {
  AUTO_LOCK_DEFAULT_MINUTES,
  getAutoLockMinutes,
  REMEMBER_DEVICE_MINUTES,
  setAutoLockMinutes,
} from "../lib/auto-lock.ts";

// happy-dom here ships no localStorage, where the lock setting lives.
const store = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => void store.set(key, String(value)),
  removeItem: (key: string) => void store.delete(key),
  clear: () => store.clear(),
});

// The shell pulls in the auth client and router; neither matters here.
vi.mock("./AuthShell.tsx", () => ({
  AuthShell: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));

const findPasskey = vi.hoisted(() => vi.fn());
vi.mock("../auth.ts", () => ({ findPasskey }));

function renderUnlock(overrides: Partial<VaultContextValue>) {
  const value = {
    status: "locked",
    dek: null,
    runSetup: vi.fn(),
    finishSetup: vi.fn(),
    unlock: vi.fn(),
    recoverAndReset: vi.fn(),
    changePassphrase: vi.fn(),
    rotateRecovery: vi.fn(),
    lock: vi.fn(),
    retryLoad: vi.fn(),
    recoveryConfirmed: true,
    hasPassphrase: true,
    passkeyWraps: [],
    unlockWithPasskey: vi.fn().mockResolvedValue(undefined),
    enrollPasskey: vi.fn(),
    removePasskeyUnlock: vi.fn(),
    ...overrides,
  } as VaultContextValue;
  render(
    <VaultContext.Provider value={value}>
      <UnlockScreen />
    </VaultContext.Provider>,
  );
  return value;
}

const WRAP = {
  passkeyId: "pk1",
  credentialId: "cred1",
  prfSalt: "salt",
  wrappedDek: { v: 1 as const, alg: "AES-GCM" as const, nonce: "n", ciphertext: "c" },
};

beforeEach(() => {
  cleanup();
  store.clear();
  setUnlockOffer(null);
  findPasskey.mockReset();
});

describe("UnlockScreen passkey auto-prompt", () => {
  it("asks for the passkey on arrival when unlock is enrolled", () => {
    const value = renderUnlock({ passkeyWraps: [WRAP] });
    expect(value.unlockWithPasskey).toHaveBeenCalledOnce();
  });

  it("prompts only once, not on every re-render", async () => {
    const value = renderUnlock({ passkeyWraps: [WRAP] });
    // The busy label flips state, which re-renders; the guard must hold.
    await screen.findByText("Waiting for your passkey...");
    expect(value.unlockWithPasskey).toHaveBeenCalledOnce();
  });

  it("leads with the passkey, the passphrase form below as the fallback", async () => {
    renderUnlock({ passkeyWraps: [WRAP] });
    const passkey = await screen.findByRole("button", { name: /Waiting for your passkey/ });
    const unlock = screen.getByRole("button", { name: "Unlock" });
    expect(passkey.compareDocumentPosition(unlock) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(unlock.className).not.toContain("bg-primary");
    expect(passkey.className).toContain("bg-primary");
  });

  it("stays quiet when no passkey is enrolled for unlock", () => {
    const value = renderUnlock({ passkeyWraps: [] });
    expect(value.unlockWithPasskey).not.toHaveBeenCalled();
    expect(screen.queryByText("Unlock with passkey")).toBeNull();
  });
});

describe("UnlockScreen keep unlocked on this device", () => {
  function submitPassphrase() {
    fireEvent.change(screen.getByLabelText("Vault passphrase"), {
      target: { value: "correct horse" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Unlock" }));
  }

  it("is off unless the user opts in", async () => {
    const value = renderUnlock({ unlock: vi.fn().mockResolvedValue(undefined) });
    const box = screen.getByRole("checkbox", { name: "Trust this device for 7 days" });
    expect(box.getAttribute("aria-checked")).toBe("false");
    submitPassphrase();
    await waitFor(() => expect(value.unlock).toHaveBeenCalledWith("correct horse"));
    expect(getAutoLockMinutes()).toBe(AUTO_LOCK_DEFAULT_MINUTES);
  });

  it("ticking it keeps this device unlocked for 7 days", async () => {
    const value = renderUnlock({ unlock: vi.fn().mockResolvedValue(undefined) });
    fireEvent.click(screen.getByRole("checkbox", { name: "Trust this device for 7 days" }));
    submitPassphrase();
    await waitFor(() => expect(value.unlock).toHaveBeenCalled());
    await waitFor(() => expect(getAutoLockMinutes()).toBe(REMEMBER_DEVICE_MINUTES));
  });

  it("does not change the setting when the unlock fails", async () => {
    renderUnlock({ unlock: vi.fn().mockRejectedValue(new Error("nope")) });
    fireEvent.click(screen.getByRole("checkbox", { name: "Trust this device for 7 days" }));
    submitPassphrase();
    await screen.findByText("That passphrase didn't work.");
    expect(getAutoLockMinutes()).toBe(AUTO_LOCK_DEFAULT_MINUTES);
  });

  it("starts ticked once opted in, and clearing it revokes", async () => {
    setAutoLockMinutes(REMEMBER_DEVICE_MINUTES);
    const value = renderUnlock({ unlock: vi.fn().mockResolvedValue(undefined) });
    const box = screen.getByRole("checkbox", { name: "Trust this device for 7 days" });
    expect(box.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(box);
    submitPassphrase();
    await waitFor(() => expect(value.unlock).toHaveBeenCalled());
    await waitFor(() => expect(getAutoLockMinutes()).toBe(AUTO_LOCK_DEFAULT_MINUTES));
  });
});

// A vault set up with a passkey has no passphrase: the screen leads with the
// passkey and offers the recovery key, never an empty passphrase field.
describe("UnlockScreen with no passphrase", () => {
  it("leads with the passkey and shows no passphrase field", () => {
    const value = renderUnlock({ hasPassphrase: false, passkeyWraps: [WRAP] });
    expect(value.unlockWithPasskey).toHaveBeenCalledOnce();
    expect(screen.queryByLabelText("Vault passphrase")).toBeNull();
    expect(screen.getByText("Use your passkey to decrypt your vault.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Use your recovery key" })).toBeTruthy();
  });

  it("unlocks with the passkey button, after a dismissed auto-prompt", async () => {
    const { PasskeyPrfError } = await import("../lib/passkey-prf.ts");
    const unlockWithPasskey = vi
      .fn()
      .mockRejectedValueOnce(new PasskeyPrfError("cancelled", "cancelled"))
      .mockResolvedValue(undefined);
    renderUnlock({ hasPassphrase: false, passkeyWraps: [WRAP], unlockWithPasskey });
    const button = await screen.findByRole("button", { name: "Unlock with passkey" });
    // A dismissed prompt is not an error.
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(button);
    await waitFor(() => expect(unlockWithPasskey).toHaveBeenCalledTimes(2));
  });

  it("says why a passkey failed", async () => {
    renderUnlock({
      hasPassphrase: false,
      passkeyWraps: [WRAP],
      unlockWithPasskey: vi.fn().mockRejectedValue(new Error("nope")),
    });
    expect((await screen.findByRole("alert")).textContent).toBe("That passkey couldn't unlock your vault.");
  });

  it("recovers with the recovery key by setting a passphrase, and can go back", async () => {
    const recoverAndReset = vi.fn().mockResolvedValue(undefined);
    renderUnlock({ hasPassphrase: false, passkeyWraps: [WRAP], recoverAndReset });
    fireEvent.click(screen.getByRole("button", { name: "Use your recovery key" }));
    fireEvent.change(screen.getByLabelText(/^Recovery key/), { target: { value: "KLEF-AAAAA" } });
    fireEvent.change(screen.getByLabelText(/^New vault passphrase/), { target: { value: "a new passphrase" } });
    fireEvent.change(screen.getByLabelText(/^Confirm passphrase/), { target: { value: "a new passphrase" } });
    fireEvent.click(screen.getByRole("button", { name: "Set passphrase and unlock" }));
    await waitFor(() => expect(recoverAndReset).toHaveBeenCalledWith("KLEF-AAAAA", "a new passphrase"));

    fireEvent.click(screen.getByRole("button", { name: "Unlock with your passkey instead" }));
    // The auto-prompt (mocked to succeed) is still in flight, so the button waits.
    expect(screen.getByRole("button", { name: /Unlock with passkey|Waiting for your passkey/ })).toBeTruthy();
    expect(screen.queryByLabelText(/^Recovery key/)).toBeNull();
  });

  it("keeps the passphrase form under the passkey when the vault has a passphrase", () => {
    renderUnlock({ hasPassphrase: true, passkeyWraps: [WRAP] });
    expect(screen.getByLabelText("Vault passphrase")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Unlock with passkey|Waiting for your passkey/ })).toBeTruthy();
  });
});

// Signed in with a passkey that can't unlock yet: one tick makes it do both.
describe("UnlockScreen passkey offer", () => {
  const offerBox = () => screen.queryByRole("checkbox", { name: "Unlock with my passkey next time" });
  function submit() {
    fireEvent.change(screen.getByLabelText("Vault passphrase"), { target: { value: "correct horse" } });
    fireEvent.click(screen.getByRole("button", { name: "Unlock" }));
  }

  it("shows only for a sign-in passkey that isn't set up to unlock", () => {
    renderUnlock({});
    expect(offerBox()).toBeNull();
    cleanup();
    setUnlockOffer("cred1");
    renderUnlock({ passkeyWraps: [WRAP] });
    expect(offerBox()).toBeNull();
    cleanup();
    renderUnlock({});
    expect(offerBox()?.getAttribute("aria-checked")).toBe("false");
  });

  it("does nothing unless ticked", async () => {
    setUnlockOffer("cred1");
    const value = renderUnlock({ unlock: vi.fn().mockResolvedValue(undefined) });
    submit();
    await waitFor(() => expect(value.unlock).toHaveBeenCalled());
    expect(findPasskey).not.toHaveBeenCalled();
    expect(value.enrollPasskey).not.toHaveBeenCalled();
  });

  it("sets the passkey up after a right passphrase", async () => {
    setUnlockOffer("cred1");
    findPasskey.mockResolvedValue({ id: "pk1", credentialId: "cred1" });
    const value = renderUnlock({ unlock: vi.fn().mockResolvedValue(undefined) });
    fireEvent.click(offerBox()!);
    submit();
    await waitFor(() =>
      expect(value.enrollPasskey).toHaveBeenCalledWith("correct horse", { id: "pk1", credentialId: "cred1" }),
    );
  });

  it("never sets it up after a wrong one", async () => {
    setUnlockOffer("cred1");
    const value = renderUnlock({ unlock: vi.fn().mockRejectedValue(new Error("nope")) });
    fireEvent.click(offerBox()!);
    submit();
    await screen.findByText("That passphrase didn't work.");
    expect(value.enrollPasskey).not.toHaveBeenCalled();
  });
});
