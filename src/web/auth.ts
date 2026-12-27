import { createAuthClient } from "better-auth/react";
import { passkeyClient } from "@better-auth/passkey/client";
import { saveDek } from "./dek-store.ts";
import { signInAndUnlock, type PasskeySignInResult } from "./lib/passkey-sign-in.ts";
import { setUnlockOffer } from "./lib/unlock-offer.ts";
import { fetchVault } from "./vault-api.ts";

// Same-origin: the SPA and the Worker API share a host, so baseURL defaults
// correctly.
export const authClient = createAuthClient({
  plugins: [passkeyClient()],
});

export const { signIn, signOut, useSession } = authClient;

export function signInWithGoogle(callbackURL = "/app") {
  return signIn.social({ provider: "google", callbackURL });
}

export function signInWithGitHub(callbackURL = "/app") {
  return signIn.social({ provider: "github", callbackURL });
}

/** Sign in with a passkey, unlocking the vault in the same touch when it can (lib/passkey-sign-in.ts). */
export async function signInWithPasskey(opts: { autoFill?: boolean } = {}) {
  const res = await signInAndUnlock({
    // Cast: simplewebauthn's extension types lag WebAuthn L3's `prf`.
    signIn: (opts) =>
      signIn.passkey(opts as Parameters<typeof signIn.passkey>[0]) as Promise<PasskeySignInResult>,
    vault: fetchVault,
    saveDek,
  }, opts);
  if (!res.error) setUnlockOffer(res.canEnroll ?? null);
  return res;
}

/** The signed-in user's passkey with this credential id, as enrollPasskey takes it. */
export async function findPasskey(
  credentialId: string,
): Promise<{ id: string; credentialId: string } | null> {
  const res = await authClient.passkey.listUserPasskeys();
  const found = res.data?.find((p) => p.credentialID === credentialId);
  return found ? { id: found.id, credentialId } : null;
}

/**
 * Whether this browser can offer passkeys from a field's autofill (WebAuthn
 * conditional mediation). Password managers like 1Password also answer this
 * request when you pick a passkey in their own window.
 */
export async function passkeyAutofillAvailable(): Promise<boolean> {
  try {
    return (await window.PublicKeyCredential?.isConditionalMediationAvailable?.()) === true;
  } catch {
    return false;
  }
}
