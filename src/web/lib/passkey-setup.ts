// Passkey-first vault setup: register a passkey through Better Auth and, in
// the same touch where the authenticator allows it, take its PRF output on
// the shared unlock salt (passkey-prf.ts). That secret becomes the key the
// new vault's DEK is wrapped under (crypto.ts setupVaultWithPasskey); it is
// used here and never sent anywhere. Authenticators that only answer PRF at
// sign-in (not at creation) leave it out, and the caller asks once more with
// getPrfSecret. One that has no PRF at all reports `prf.enabled: false`, and
// setup falls back to a passphrase.

import { PasskeyPrfError, prfOutputToBytes, unlockPrfSalt } from "./passkey-prf.ts";
import { isPasskeyCancel } from "./passkey-cancel.ts";
import type { Bytes } from "../../shared/encoding.ts";

export interface AddPasskeyResult {
  data?: { id?: string; credentialID?: string } | null;
  error?: { message?: string; code?: string; status?: number } | null;
  webauthn?: {
    clientExtensionResults?: { prf?: { enabled?: boolean; results?: { first?: unknown } } };
  };
}

/** Better Auth's addPasskey, with the options this module passes it. */
export type AddPasskey = (opts: {
  extensions: { prf: { eval: { first: BufferSource } } };
  returnWebAuthnResponse: true;
}) => Promise<AddPasskeyResult>;

export interface RegisteredUnlockPasskey {
  /** Better Auth's passkey row id. */
  id: string;
  /** The credential id, base64url, as Better Auth stores it. */
  credentialId: string;
  /** The PRF output on the unlock salt, when the authenticator gave it at creation. */
  prfSecret?: Bytes;
}

/** A Better Auth error from adding the passkey (stale session and the like). */
export class PasskeyRegistrationError extends Error {
  readonly code: string | undefined;
  constructor(message: string, code?: string) {
    super(message);
    this.name = "PasskeyRegistrationError";
    this.code = code;
  }
}

/**
 * Whether to offer passkey-first setup at all: WebAuthn must exist, and when
 * the browser can say up front that it has no PRF (getClientCapabilities,
 * newer browsers), believe it. Unknown counts as yes; a passkey that turns out
 * to have no PRF falls back after the fact.
 */
export async function passkeyUnlockSupported(
  pkc: unknown = typeof window === "undefined" ? undefined : window.PublicKeyCredential,
): Promise<boolean> {
  if (typeof pkc !== "function") return false;
  const getCaps = (pkc as { getClientCapabilities?: () => Promise<Record<string, boolean | undefined>> })
    .getClientCapabilities;
  if (typeof getCaps !== "function") return true;
  try {
    const caps = await getCaps.call(pkc);
    return caps["extension:prf"] !== false;
  } catch {
    return true;
  }
}

/**
 * Register a passkey for sign-in and unlock. Throws PasskeyPrfError
 * "cancelled" when the prompt was dismissed, "unsupported" when the new
 * passkey has no PRF (it stays, for sign-in), and PasskeyRegistrationError for
 * anything Better Auth refused.
 */
export async function registerUnlockPasskey(add: AddPasskey): Promise<RegisteredUnlockPasskey> {
  const res = await add({
    extensions: { prf: { eval: { first: unlockPrfSalt() } } },
    returnWebAuthnResponse: true,
  });
  if (res.error) {
    if (isPasskeyCancel(res.error)) throw new PasskeyPrfError("cancelled", "Passkey prompt was cancelled");
    throw new PasskeyRegistrationError(res.error.message ?? "Couldn't create a passkey", res.error.code);
  }
  const id = res.data?.id;
  const credentialId = res.data?.credentialID;
  if (!id || !credentialId) throw new PasskeyRegistrationError("Couldn't create a passkey");

  const prf = res.webauthn?.clientExtensionResults?.prf;
  const prfSecret = prfOutputToBytes(prf?.results?.first) ?? undefined;
  if (!prfSecret && prf?.enabled === false) {
    throw new PasskeyPrfError("unsupported", "This passkey can't unlock a vault (its authenticator has no PRF support)");
  }
  return prfSecret ? { id, credentialId, prfSecret } : { id, credentialId };
}
