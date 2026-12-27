// One touch to sign in and unlock. The sign-in ceremony also asks the passkey
// for its PRF output on the shared unlock salt (passkey-prf.ts). Better Auth
// posts the assertion without the extension results and hands them back to
// us, so the secret never leaves the page. Once signed in, it opens the
// passkey's unlock wrap and stores the DEK the way an unlock does
// (dek-store.ts), so the vault opens without asking again.
//
// Anything short of that (no PRF, a passkey not set up for unlock, a wrap
// still on an old salt, an authenticator that gave a different secret
// without user verification) just leaves the vault locked: the unlock screen
// asks as it always did.

import { unlockWithPrfSecret } from "../../shared/crypto.ts";
import type { VaultStatus } from "../vault-api.ts";
import { prfOutputToBytes, UNLOCK_PRF_SALT_B64, unlockPrfSalt } from "./passkey-prf.ts";

export interface PasskeySignInResult {
  data?: { user?: { id: string } } | null;
  error?: { message?: string; code?: string; status?: number } | null;
  webauthn?: { response: { id: string }; clientExtensionResults?: { prf?: { results?: { first?: unknown } } } };
}

export interface PasskeySignInDeps {
  signIn: (opts: {
    extensions: { prf: { eval: { first: BufferSource } } };
    returnWebAuthnResponse: true;
    autoFill?: boolean;
  }) => Promise<PasskeySignInResult>;
  vault: () => Promise<VaultStatus>;
  saveDek: (userId: string, dek: CryptoKey) => Promise<void>;
}

/** Sign in with a passkey, and unlock the vault with the same touch when it can. */
export async function signInAndUnlock(
  deps: PasskeySignInDeps,
  { autoFill = false }: { autoFill?: boolean } = {},
): Promise<{
  error: PasskeySignInResult["error"] | null;
  unlocked: boolean;
  /** Set when this passkey could unlock but isn't set up to: its credential id. */
  canEnroll?: string;
}> {
  const res = await deps.signIn({
    extensions: { prf: { eval: { first: unlockPrfSalt() } } },
    returnWebAuthnResponse: true,
    autoFill,
  });
  if (res.error) return { error: res.error, unlocked: false };
  const secret = prfOutputToBytes(res.webauthn?.clientExtensionResults?.prf?.results?.first);
  const userId = res.data?.user?.id;
  const credentialId = res.webauthn?.response.id;
  if (!secret || !userId || !credentialId) return { error: null, unlocked: false };
  try {
    const vault = await deps.vault();
    const wrap = vault.passkeyWraps?.find(
      (w) => w.credentialId === credentialId && w.prfSalt === UNLOCK_PRF_SALT_B64,
    );
    if (!wrap) {
      // One on an old salt is set up already, and moves over at its next unlock.
      const enrolled = vault.passkeyWraps?.some((w) => w.credentialId === credentialId);
      return vault.exists && !enrolled
        ? { error: null, unlocked: false, canEnroll: credentialId }
        : { error: null, unlocked: false };
    }
    await deps.saveDek(userId, await unlockWithPrfSecret(secret, wrap.wrappedDek));
    return { error: null, unlocked: true };
  } catch {
    return { error: null, unlocked: false };
  } finally {
    secret.fill(0);
  }
}
