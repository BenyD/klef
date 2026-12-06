// @vitest-environment happy-dom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { VaultContext, type VaultContextValue } from "../vault-context.ts";
import { PasskeyPrfError } from "../lib/passkey-prf.ts";
import { Onboarding } from "./Onboarding.tsx";

// The WebAuthn side: registration through Better Auth and the PRF capability
// probe. Only these are faked; Onboarding decides what to do with them.
const passkeys = vi.hoisted(() => ({
  supported: true,
  register: null as null | ((...args: unknown[]) => Promise<unknown>),
}));
vi.mock("../lib/passkey-setup.ts", async (importOriginal) => {
  const real = await importOriginal<typeof import("../lib/passkey-setup.ts")>();
  return {
    ...real,
    passkeyUnlockSupported: async () => passkeys.supported,
    registerUnlockPasskey: (...args: unknown[]) => passkeys.register!(...args),
  };
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  passkeys.supported = true;
  passkeys.register = null;
});

// happy-dom has no ResizeObserver; the step viewport measures its content.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

function setup() {
  const vault = {
    runSetup: vi.fn(async () => "KLEF-RECOVERY-KEY"),
    runPasskeySetup: vi.fn(async (..._args: unknown[]) => "KLEF-PASSKEY-RECOVERY"),
    finishSetup: vi.fn(),
  };
  render(
    <MemoryRouter>
      <VaultContext.Provider value={vault as unknown as VaultContextValue}>
        <Onboarding email="me@example.com" />
      </VaultContext.Provider>
    </MemoryRouter>,
  );
  return vault;
}

const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label, { exact: false }), { target: { value } });

describe("Onboarding", () => {
  it("opens on the passphrase form where there are no passkeys, with who is signed in", () => {
    setup();
    expect(screen.getByLabelText("Passphrase", { exact: false })).toBeTruthy();
    expect(screen.getByText("A browser with passkey support can unlock with one touch instead.")).toBeTruthy();
    expect(screen.getByText("1 of 2")).toBeTruthy();
    expect(screen.getByText("me@example.com")).toBeTruthy();
  });

  it("confirms a matching passphrase as it is typed", () => {
    setup();
    type("Passphrase", "Correct-Horse-42");
    type("Type it again", "Correct-Horse-4");
    expect(screen.queryByText("Passphrases match")).toBeNull();
    type("Type it again", "Correct-Horse-42");
    expect(screen.getByText("Passphrases match")).toBeTruthy();
  });

  it("creates the vault, then gates entry on saving the recovery key", async () => {
    const vault = setup();
    type("Passphrase", "Correct-Horse-42");
    type("Type it again", "Correct-Horse-42");
    fireEvent.click(screen.getByRole("button", { name: /Continue/ }));

    await waitFor(() => expect(screen.getByText("2 of 2")).toBeTruthy());
    expect(vault.runSetup).toHaveBeenCalledWith("Correct-Horse-42");

    const enter = screen.getByRole("button", { name: /Enter Klef/ });
    expect(enter.hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByText("I've saved my recovery key"));
    expect(enter.hasAttribute("disabled")).toBe(false);
    fireEvent.click(enter);
    expect(vault.finishSetup).toHaveBeenCalled();
  });

  it("does not create the vault when the passphrases differ", () => {
    const vault = setup();
    type("Passphrase", "Correct-Horse-42");
    type("Type it again", "something-else");
    fireEvent.click(screen.getByRole("button", { name: /Continue/ }));
    expect(vault.runSetup).not.toHaveBeenCalled();
    expect(screen.getByText("Passphrases don't match")).toBeTruthy();
  });
});

describe("Onboarding, passkey first", () => {
  // happy-dom has no WebAuthn; these tests give it one.
  const withWebAuthn = () => vi.stubGlobal("PublicKeyCredential", function PublicKeyCredential() {});

  it("opens on the passkey step, then shows the recovery key for a passkey", async () => {
    withWebAuthn();
    const secret = new Uint8Array(32).fill(7);
    passkeys.register = vi.fn(async () => ({ id: "pk-1", credentialId: "cred-1", prfSecret: secret }));
    const vault = setup();

    expect(screen.getByText("Create a passkey to unlock your vault")).toBeTruthy();
    expect(screen.queryByLabelText("Passphrase", { exact: false })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Create passkey/ }));

    await waitFor(() => expect(screen.getByText("2 of 2")).toBeTruthy());
    expect(vault.runPasskeySetup).toHaveBeenCalledWith({ id: "pk-1", credentialId: "cred-1" }, secret);
    expect(vault.runSetup).not.toHaveBeenCalled();
    expect(screen.getByText(/only way back in if you lose your passkey/)).toBeTruthy();
    // The secret is zeroed once setup has used it.
    expect(secret.every((b) => b === 0)).toBe(true);

    const enter = screen.getByRole("button", { name: /Enter Klef/ });
    expect(enter.hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByText("I've saved my recovery key"));
    fireEvent.click(enter);
    expect(vault.finishSetup).toHaveBeenCalled();
  });

  it("falls back to a passphrase, saying why, when the passkey has no PRF", async () => {
    withWebAuthn();
    passkeys.register = vi.fn(async () => {
      throw new PasskeyPrfError("unsupported", "no PRF");
    });
    const vault = setup();
    fireEvent.click(screen.getByRole("button", { name: /Create passkey/ }));
    await waitFor(() => expect(screen.getByLabelText("Passphrase", { exact: false })).toBeTruthy());
    expect(screen.getByText("A browser with passkey support can unlock with one touch instead.")).toBeTruthy();
    expect(vault.runPasskeySetup).not.toHaveBeenCalled();
  });

  it("falls back the same way when the passkey gives no secret on the second ask", async () => {
    withWebAuthn();
    passkeys.register = vi.fn(async () => ({ id: "pk-1", credentialId: "cred-1" }));
    const vault = setup();
    vault.runPasskeySetup.mockRejectedValueOnce(new PasskeyPrfError("no-secret", "no PRF"));
    fireEvent.click(screen.getByRole("button", { name: /Create passkey/ }));
    await waitFor(() => expect(screen.getByLabelText("Passphrase", { exact: false })).toBeTruthy());
    expect(vault.runPasskeySetup).toHaveBeenCalledWith({ id: "pk-1", credentialId: "cred-1" }, undefined);
  });

  it("skips the passkey step when the browser says it has no PRF", async () => {
    withWebAuthn();
    passkeys.supported = false;
    setup();
    await waitFor(() => expect(screen.getByLabelText("Passphrase", { exact: false })).toBeTruthy());
    expect(screen.getByText("A browser with passkey support can unlock with one touch instead.")).toBeTruthy();
  });

  it("stays put on a cancelled prompt, and offers a passphrase as a quiet link", async () => {
    withWebAuthn();
    passkeys.register = vi.fn(async () => {
      throw new PasskeyPrfError("cancelled", "cancelled");
    });
    const vault = setup();
    fireEvent.click(screen.getByRole("button", { name: /Create passkey/ }));
    await waitFor(() => expect(passkeys.register).toHaveBeenCalled());
    expect(screen.getByText("Create a passkey to unlock your vault")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Use a passphrase instead" }));
    expect(screen.getByLabelText("Passphrase", { exact: false })).toBeTruthy();
    // Chosen, not forced: no note, and the way back.
    expect(screen.queryByText("A browser with passkey support can unlock with one touch instead.")).toBeNull();
    expect(screen.getByRole("button", { name: "Use a passkey instead" })).toBeTruthy();
    type("Passphrase", "Correct-Horse-42");
    type("Type it again", "Correct-Horse-42");
    fireEvent.click(screen.getByRole("button", { name: /Continue/ }));
    await waitFor(() => expect(vault.runSetup).toHaveBeenCalledWith("Correct-Horse-42"));
    expect(screen.getByText(/only way back in if you forget your passphrase/)).toBeTruthy();
  });

  it("does not register a second passkey when setup is retried", async () => {
    withWebAuthn();
    passkeys.register = vi.fn(async () => ({ id: "pk-1", credentialId: "cred-1" }));
    const vault = setup();
    vault.runPasskeySetup.mockRejectedValueOnce(new Error("Request failed (500)"));
    fireEvent.click(screen.getByRole("button", { name: /Create passkey/ }));
    expect((await screen.findByRole("alert")).textContent).toBe("Request failed (500)");

    fireEvent.click(screen.getByRole("button", { name: /Create passkey/ }));
    await waitFor(() => expect(screen.getByText("2 of 2")).toBeTruthy());
    expect(passkeys.register).toHaveBeenCalledTimes(1);
    expect(vault.runPasskeySetup).toHaveBeenLastCalledWith({ id: "pk-1", credentialId: "cred-1" }, undefined);
  });
});
