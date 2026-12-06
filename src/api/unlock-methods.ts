// The last-unlock-method rule: a vault must always keep a day-to-day way to
// unlock, a passphrase or at least one passkey enrolled for unlock. The
// recovery key is the backup, not a method, so it never counts. Every path
// that can take a passkey's unlock wrap away (turning passkey unlock off, or
// deleting the passkey itself through Better Auth) asks here first.

/** Shown to the user when a removal is refused. */
export const LAST_UNLOCK_METHOD_MESSAGE =
  "This passkey is the only way to unlock your vault. Add another passkey or a passphrase first.";

/**
 * Why taking away this passkey's unlock wrap must be refused, or null when it
 * may go. Refused only when the vault has no passphrase and this passkey's
 * wrap is the vault's only one. A passkey with no wrap (sign-in only) is
 * never refused: removing it changes nothing about unlocking.
 */
export async function lastUnlockMethodRefusal(
  db: D1Database,
  userId: string,
  passkeyId: string,
): Promise<string | null> {
  const row = await db
    .prepare(
      `SELECT
         v.wrapped_dek IS NOT NULL AS has_passphrase,
         EXISTS (SELECT 1 FROM vault_passkey WHERE passkey_id = ?2 AND user_id = ?1) AS is_unlock_passkey,
         (SELECT COUNT(*) FROM vault_passkey WHERE user_id = ?1 AND passkey_id != ?2) AS other_passkeys
       FROM vault v WHERE v.user_id = ?1`,
    )
    .bind(userId, passkeyId)
    .first<{ has_passphrase: number; is_unlock_passkey: number; other_passkeys: number }>();

  // No vault: nothing to lock out of.
  if (!row) return null;
  if (row.has_passphrase || !row.is_unlock_passkey || row.other_passkeys > 0) return null;
  return LAST_UNLOCK_METHOD_MESSAGE;
}
