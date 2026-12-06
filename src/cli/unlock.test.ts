import { describe, expect, it } from "vitest";
import { setupVault, setupVaultWithPasskey, encryptBlob, decryptBlob } from "../shared/crypto.ts";
import { NoPassphraseError, requirePassphraseWrap, unlockVault, WrongPassphraseError } from "./unlock.ts";

// Exercises the real crypto core in Node, which is the assumption the entire
// CLI rests on: the same src/shared/crypto.ts the browser runs, unwrapping the
// same key material the server stores, with the server not involved.
const PASSPHRASE = "correct horse battery staple";
const answering = (value: string) => () => Promise.resolve(value);

describe("unlockVault", () => {
  it("unwraps the DEK and decrypts a blob byte-for-byte", async () => {
    const vault = await setupVault(PASSPHRASE);
    const text = "# Heading\nDATABASE_URL=postgres://localhost/app\nEMPTY=\n";
    const blob = await encryptBlob(vault.dek, text);

    const dek = await unlockVault(vault.keyMaterial, answering(PASSPHRASE));
    expect(await decryptBlob(dek, blob)).toBe(text);
  });

  it("survives the JSON round-trip the wire imposes", async () => {
    const vault = await setupVault(PASSPHRASE);
    const text = "A=1\n";
    const blob = JSON.parse(JSON.stringify(await encryptBlob(vault.dek, text)));
    const material = JSON.parse(JSON.stringify(vault.keyMaterial));

    const dek = await unlockVault(material, answering(PASSPHRASE));
    expect(await decryptBlob(dek, blob)).toBe(text);
  });

  it("rejects the wrong passphrase without leaking why", async () => {
    const vault = await setupVault(PASSPHRASE);
    await expect(unlockVault(vault.keyMaterial, answering("wrong"))).rejects.toThrow(
      WrongPassphraseError,
    );
  });

  it("treats an empty passphrase as wrong rather than deriving from it", async () => {
    const vault = await setupVault(PASSPHRASE);
    await expect(unlockVault(vault.keyMaterial, answering(""))).rejects.toThrow(
      WrongPassphraseError,
    );
  });

  it("returns a non-extractable key, so the bytes can never be printed", async () => {
    const vault = await setupVault(PASSPHRASE);
    const dek = await unlockVault(vault.keyMaterial, answering(PASSPHRASE));

    expect(dek.extractable).toBe(false);
    await expect(crypto.subtle.exportKey("raw", dek)).rejects.toThrow();
  });
});

// A vault set up with a passkey has no passphrase wrap. Typing a passphrase
// can't open it, so the CLI says how to get in instead of prompting.
describe("a vault with no passphrase", () => {
  async function passkeyOnly() {
    const { wrappedDekRecovery } = await setupVaultWithPasskey(crypto.getRandomValues(new Uint8Array(32)));
    // As GET /api/vault returns it.
    return { kdfParams: null, wrappedDek: null, wrappedDekRecovery };
  }

  it("never prompts, and points at a browser-approved login", async () => {
    let asked = false;
    const prompt = () => {
      asked = true;
      return Promise.resolve("anything");
    };
    const err = await unlockVault(await passkeyOnly(), prompt).catch((e: unknown) => e);
    expect(asked).toBe(false);
    expect(err).toBeInstanceOf(NoPassphraseError);
    expect(err).toMatchObject({ code: "locked" });
    const message = `${(err as NoPassphraseError).message} ${(err as NoPassphraseError).hint}`;
    expect(message).toContain("klef login");
    expect(message).toContain("Settings > Security");
    expect((err as NoPassphraseError).next.map((n) => n.command).join(" ")).toContain("login");
  });

  it("requirePassphraseWrap returns the wrap when there is one", async () => {
    const vault = await setupVault(PASSPHRASE);
    expect(requirePassphraseWrap(vault.keyMaterial)).toEqual({
      kdfParams: vault.keyMaterial.kdfParams,
      wrappedDek: vault.keyMaterial.wrappedDek,
    });
    expect(() => requirePassphraseWrap({ ...vault.keyMaterial, kdfParams: null, wrappedDek: null })).toThrow(
      NoPassphraseError,
    );
  });
});
