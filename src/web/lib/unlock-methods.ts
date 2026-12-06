// The last-unlock-method rule, as the UI sees it: a vault keeps a day-to-day
// way to unlock, a passphrase or at least one passkey enrolled for unlock.
// The recovery key is the backup and doesn't count. The server enforces the
// same rule (src/api/unlock-methods.ts); this lets the UI say so before asking.

import type { VaultPasskeyWrap } from "../../shared/api-types.ts";

export const LAST_UNLOCK_METHOD_MESSAGE =
  "This passkey is the only way to unlock your vault. Add another passkey or a passphrase first.";

/** Whether taking this passkey's unlock wrap away would leave the vault with no way to unlock. */
export function isLastUnlockPasskey(p: {
  passkeyId: string;
  passkeyWraps: VaultPasskeyWrap[];
  hasPassphrase: boolean;
}): boolean {
  if (p.hasPassphrase) return false;
  const unlocks = p.passkeyWraps.some((w) => w.passkeyId === p.passkeyId);
  return unlocks && p.passkeyWraps.every((w) => w.passkeyId === p.passkeyId);
}

/**
 * Whether a vault has a passphrase wrap. GET /api/vault says so in
 * `hasPassphrase`; a server from before passkey-first setup leaves it out,
 * and then every vault had one.
 */
export function vaultHasPassphrase(status: { hasPassphrase?: boolean }): boolean {
  return status.hasPassphrase ?? true;
}
