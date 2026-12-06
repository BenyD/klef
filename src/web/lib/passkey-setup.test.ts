import { describe, expect, it, vi } from "vitest";
import { PasskeyPrfError, UNLOCK_PRF_SALT_B64 } from "./passkey-prf.ts";
import { passkeyUnlockSupported, PasskeyRegistrationError, registerUnlockPasskey } from "./passkey-setup.ts";
import { bytesToBase64 } from "../../shared/encoding.ts";

describe("registerUnlockPasskey", () => {
  it("asks for PRF on the shared unlock salt, and returns the passkey with its secret", async () => {
    const add = vi.fn(async () => ({
      data: { id: "pk-1", credentialID: "cred-1" },
      webauthn: { clientExtensionResults: { prf: { enabled: true, results: { first: new Uint8Array(32).fill(5).buffer } } } },
    }));
    const made = await registerUnlockPasskey(add);
    const opts = (add.mock.calls[0] as unknown as [{ extensions: { prf: { eval: { first: Uint8Array } } }; returnWebAuthnResponse: boolean }])[0];
    expect(bytesToBase64(opts.extensions.prf.eval.first)).toBe(UNLOCK_PRF_SALT_B64);
    expect(opts.returnWebAuthnResponse).toBe(true);
    expect(made).toEqual({ id: "pk-1", credentialId: "cred-1", prfSecret: new Uint8Array(32).fill(5) });
  });

  it("leaves the secret out when the authenticator only gives it at sign-in", async () => {
    const made = await registerUnlockPasskey(async () => ({
      data: { id: "pk-1", credentialID: "cred-1" },
      webauthn: { clientExtensionResults: { prf: { enabled: true } } },
    }));
    expect(made).toEqual({ id: "pk-1", credentialId: "cred-1" });
  });

  it("reports a passkey with no PRF as unsupported", async () => {
    const err = await registerUnlockPasskey(async () => ({
      data: { id: "pk-1", credentialID: "cred-1" },
      webauthn: { clientExtensionResults: { prf: { enabled: false } } },
    })).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PasskeyPrfError);
    expect((err as PasskeyPrfError).code).toBe("unsupported");
  });

  it("maps a dismissed prompt to cancelled, and anything else Better Auth says to a registration error", async () => {
    const cancelled = await registerUnlockPasskey(async () => ({
      error: { code: "ERROR_CEREMONY_ABORTED", message: "aborted" },
    })).catch((e: unknown) => e);
    expect((cancelled as PasskeyPrfError).code).toBe("cancelled");

    const stale = await registerUnlockPasskey(async () => ({
      error: { code: "SESSION_NOT_FRESH", message: "Session is not fresh" },
    })).catch((e: unknown) => e);
    expect(stale).toBeInstanceOf(PasskeyRegistrationError);
    expect((stale as PasskeyRegistrationError).code).toBe("SESSION_NOT_FRESH");
  });
});

describe("passkeyUnlockSupported", () => {
  it("is false with no WebAuthn", async () => {
    expect(await passkeyUnlockSupported(undefined)).toBe(false);
  });

  it("is true when the browser can't say, and believes it when it can", async () => {
    const plain = function PublicKeyCredential() {};
    expect(await passkeyUnlockSupported(plain)).toBe(true);
    const noPrf = Object.assign(function PublicKeyCredential() {}, {
      getClientCapabilities: async () => ({ "extension:prf": false }),
    });
    expect(await passkeyUnlockSupported(noPrf)).toBe(false);
    const prf = Object.assign(function PublicKeyCredential() {}, {
      getClientCapabilities: async () => ({ "extension:prf": true }),
    });
    expect(await passkeyUnlockSupported(prf)).toBe(true);
  });
});
