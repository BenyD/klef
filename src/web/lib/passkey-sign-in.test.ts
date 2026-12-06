// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { createAuthClient } from "better-auth/react";
import { passkeyClient } from "@better-auth/passkey/client";
import { decryptBlob, encryptBlob, enrollPasskeyWrap, setupVault } from "../../shared/crypto.ts";
import { bytesToBase64, bytesToBase64Url } from "../../shared/encoding.ts";
import { signInAndUnlock, type PasskeySignInResult } from "./passkey-sign-in.ts";
import { UNLOCK_PRF_SALT_B64 } from "./passkey-prf.ts";

// One touch to sign in and unlock: real crypto, a faked sign-in.

async function vaultWithPasskey(prfSalt = UNLOCK_PRF_SALT_B64) {
  const { keyMaterial, dek } = await setupVault("pw");
  const secret = crypto.getRandomValues(new Uint8Array(32));
  const wrappedDek = await enrollPasskeyWrap("pw", keyMaterial.kdfParams, keyMaterial.wrappedDek, secret);
  const blob = await encryptBlob(dek, "SECRET=1");
  const vault = {
    exists: true,
    keyMaterial,
    recoveryConfirmedAt: null,
    passkeyWraps: [{ passkeyId: "pk-1", credentialId: "cred-1", prfSalt, wrappedDek }],
  };
  return { vault, secret, blob };
}

function signedIn(secret: Uint8Array | null, credentialId = "cred-1"): PasskeySignInResult {
  return {
    data: { user: { id: "user-1" } },
    error: null,
    webauthn: {
      response: { id: credentialId },
      clientExtensionResults: secret ? { prf: { results: { first: secret.slice().buffer } } } : {},
    },
  };
}

describe("signInAndUnlock", () => {
  it("asks for the shared salt, and stores a DEK that opens the vault", async () => {
    const { vault, secret, blob } = await vaultWithPasskey();
    const signIn = vi.fn(async () => signedIn(secret));
    const saved: CryptoKey[] = [];
    const res = await signInAndUnlock({
      signIn,
      vault: async () => vault,
      saveDek: async (userId, dek) => {
        expect(userId).toBe("user-1");
        saved.push(dek);
      },
    });
    expect(res).toEqual({ error: null, unlocked: true });
    const first = (signIn.mock.calls[0] as unknown as [{ extensions: { prf: { eval: { first: Uint8Array } } } }])[0]
      .extensions.prf.eval.first;
    expect(bytesToBase64(first)).toBe(UNLOCK_PRF_SALT_B64);
    expect(await decryptBlob(saved[0]!, blob)).toBe("SECRET=1");
  });

  it("signs in and leaves the vault locked when it can't unlock", async () => {
    const { vault, secret } = await vaultWithPasskey();
    const old = await vaultWithPasskey(bytesToBase64(crypto.getRandomValues(new Uint8Array(32))));
    const cases: Array<[PasskeySignInResult, typeof vault]> = [
      [signedIn(null), vault], // no PRF
      [signedIn(secret, "cred-other"), vault], // a passkey not set up for unlock
      [signedIn(old.secret), old.vault], // a wrap still on its own salt
      [signedIn(crypto.getRandomValues(new Uint8Array(32))), vault], // a different secret
    ];
    for (const [result, v] of cases) {
      const saveDek = vi.fn(async () => {});
      const res = await signInAndUnlock({ signIn: async () => result, vault: async () => v, saveDek });
      expect(res).toEqual({ error: null, unlocked: false });
      expect(saveDek).not.toHaveBeenCalled();
    }
  });

  it("passes a failed sign-in through, without looking at the vault", async () => {
    const vault = vi.fn();
    const res = await signInAndUnlock({
      signIn: async () => ({ error: { message: "nope" } }),
      vault,
      saveDek: async () => {},
    });
    expect(res).toEqual({ error: { message: "nope" }, unlocked: false });
    expect(vault).not.toHaveBeenCalled();
  });
});

// The whole point rests on Better Auth keeping the PRF output out of what it
// posts. Run its real client against a faked authenticator and server, and
// look at every byte that goes over the wire.
describe("the passkey secret never leaves the page", () => {
  it("is absent from every request the sign-in makes", async () => {
    const secret = crypto.getRandomValues(new Uint8Array(32));
    const bodies: string[] = [];
    const fetchImpl = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      bodies.push(url, typeof init?.body === "string" ? init.body : "");
      const json = url.includes("generate-authenticate-options")
        ? { challenge: bytesToBase64Url(crypto.getRandomValues(new Uint8Array(32))), rpId: "localhost", allowCredentials: [] }
        : { session: { id: "s" }, user: { id: "user-1" } };
      return new Response(JSON.stringify(json), { headers: { "content-type": "application/json" } });
    };
    const client = createAuthClient({
      baseURL: "http://localhost",
      plugins: [passkeyClient()],
      fetchOptions: { customFetchImpl: fetchImpl },
    });

    const rawId = crypto.getRandomValues(new Uint8Array(16));
    const buf = (n: number) => crypto.getRandomValues(new Uint8Array(n)).buffer;
    vi.stubGlobal("PublicKeyCredential", class {});
    Object.defineProperty(navigator, "credentials", {
      configurable: true,
      value: {
        get: async () => ({
          id: bytesToBase64Url(rawId),
          rawId: rawId.buffer,
          type: "public-key",
          authenticatorAttachment: "platform",
          response: { clientDataJSON: buf(64), authenticatorData: buf(37), signature: buf(64), userHandle: null },
          getClientExtensionResults: () => ({ prf: { results: { first: secret.slice().buffer } } }),
        }),
      },
    });

    const res = (await client.signIn.passkey({
      extensions: { prf: { eval: { first: new Uint8Array(32) } } },
      returnWebAuthnResponse: true,
    } as Parameters<typeof client.signIn.passkey>[0])) as PasskeySignInResult;

    // We got the secret back...
    const first = res.webauthn?.clientExtensionResults?.prf?.results?.first as ArrayBuffer;
    expect(new Uint8Array(first)).toEqual(secret);
    // ...and no request carried it, in any encoding.
    const sent = bodies.join("\n");
    expect(sent).toContain("verify-authentication");
    for (const form of [bytesToBase64(secret), bytesToBase64Url(secret), Array.from(secret).join(",")]) {
      expect(sent).not.toContain(form);
    }
    expect(sent).not.toContain("clientExtensionResults");
    vi.unstubAllGlobals();
  });
});
