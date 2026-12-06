import { Hono } from "hono";
import type { AuthVariables } from "./middleware.ts";
import type { VaultKeyMaterial, WrappedKey } from "../shared/types.ts";
import type { VaultPasskeyWrap } from "../shared/api-types.ts";
import { trackLater } from "./telemetry.ts";
import { lastUnlockMethodRefusal } from "./unlock-methods.ts";

// These routes assume a session is already established and `user` is set — the
// auth gate is applied where they're mounted (see index.ts). The stored
// material is opaque ciphertext, so returning it to the authenticated owner is
// safe: it can't be decrypted without the passphrase, a passkey's PRF secret
// or the recovery key, none of which the server ever sees.
export const vault = new Hono<{ Bindings: Env; Variables: AuthVariables }>();

function isWrappedKey(v: unknown): v is WrappedKey {
  if (typeof v !== "object" || v === null) return false;
  const w = v as Record<string, unknown>;
  return (
    typeof w.v === "number" &&
    w.alg === "AES-GCM" &&
    typeof w.nonce === "string" &&
    typeof w.ciphertext === "string"
  );
}

function isKdfParams(v: unknown): boolean {
  if (typeof v !== "object" || v === null) return false;
  const p = v as Record<string, unknown>;
  return typeof p.id === "string" && typeof p.salt === "string";
}

/** A passphrase-first setup: the passphrase wrap and the recovery wrap. */
interface PassphraseSetup {
  kdfParams: unknown;
  wrappedDek: WrappedKey;
  wrappedDekRecovery: WrappedKey;
}

/**
 * A passkey-first setup: the recovery wrap and one passkey's unlock wrap, no
 * passphrase. The passkey fields are those PUT /passkey takes.
 */
interface PasskeySetup {
  wrappedDekRecovery: WrappedKey;
  passkey: {
    passkeyId: string;
    credentialId: string;
    prfSalt: string;
    wrappedDek: WrappedKey;
  };
}

function isKeyMaterial(v: unknown): v is PassphraseSetup {
  if (typeof v !== "object" || v === null) return false;
  const m = v as Record<string, unknown>;
  return (
    isKdfParams(m.kdfParams) &&
    isWrappedKey(m.wrappedDek) &&
    isWrappedKey(m.wrappedDekRecovery)
  );
}

function isPasskeyWrapBody(v: unknown): v is PasskeySetup["passkey"] {
  if (typeof v !== "object" || v === null) return false;
  const p = v as Record<string, unknown>;
  return (
    typeof p.passkeyId === "string" &&
    typeof p.credentialId === "string" &&
    typeof p.prfSalt === "string" &&
    p.prfSalt !== "" &&
    isWrappedKey(p.wrappedDek)
  );
}

function isPasskeySetup(v: unknown): v is PasskeySetup {
  if (typeof v !== "object" || v === null) return false;
  const m = v as Record<string, unknown>;
  // Exactly one shape: a body that also carries passphrase fields is refused
  // rather than half-read.
  if (m.kdfParams !== undefined || m.wrappedDek !== undefined) return false;
  return isWrappedKey(m.wrappedDekRecovery) && isPasskeyWrapBody(m.passkey);
}

/** Whether the passkey row is the caller's own and carries this credential id. */
async function ownsPasskey(
  db: D1Database,
  userId: string,
  passkeyId: string,
  credentialId: string,
): Promise<boolean> {
  const passkey = await db
    .prepare('SELECT "credentialID" AS credential_id FROM passkey WHERE id = ? AND "userId" = ?')
    .bind(passkeyId, userId)
    .first<{ credential_id: string }>();
  return passkey !== null && passkey.credential_id === credentialId;
}

interface VaultRow {
  kdf_params: string | null;
  wrapped_dek: string | null;
  wrapped_dek_recovery: string;
  recovery_confirmed_at: string | null;
}

interface VaultPasskeyRow {
  passkey_id: string;
  credential_id: string;
  prf_salt: string;
  wrapped_dek: string;
}

// The workspace we auto-create on first setup, so the user lands in a named
// home rather than a blank slate. Derived from their display name (always set:
// Google provides it, and email signups require it), falling back to the email
// local-part. Names are plaintext metadata, so this needs no key material.
// Called a workspace, not a team: it is personal, and teams are their own
// kind of workspace that people create and invite others to.
function defaultWorkspaceName(name: string, email: string): string {
  const first = name.trim().split(/\s+/)[0];
  if (first) return `${first}'s Workspace`;
  const local = email.split("@")[0];
  return local ? `${local}'s Workspace` : "My Workspace";
}

// Does the current user have a vault yet, and if so return its key material.
vault.get("/", async (c) => {
  const row = await c.env.DB.prepare(
    "SELECT kdf_params, wrapped_dek, wrapped_dek_recovery, recovery_confirmed_at FROM vault WHERE user_id = ?",
  )
    .bind(c.get("user").id)
    .first<VaultRow>();

  if (!row) return c.json({ exists: false });

  const passkeyRows = await c.env.DB.prepare(
    "SELECT passkey_id, credential_id, prf_salt, wrapped_dek FROM vault_passkey WHERE user_id = ?",
  )
    .bind(c.get("user").id)
    .all<VaultPasskeyRow>();

  // The passphrase is optional (a passkey-first vault has none until one is
  // added); the two columns are NULL together or set together.
  const hasPassphrase = row.kdf_params !== null && row.wrapped_dek !== null;
  return c.json({
    exists: true,
    hasPassphrase,
    keyMaterial: {
      kdfParams: hasPassphrase ? JSON.parse(row.kdf_params!) : null,
      wrappedDek: hasPassphrase ? JSON.parse(row.wrapped_dek!) : null,
      wrappedDekRecovery: JSON.parse(row.wrapped_dek_recovery),
    } satisfies VaultKeyMaterial,
    recoveryConfirmedAt: row.recovery_confirmed_at,
    passkeyWraps: passkeyRows.results.map(
      (p): VaultPasskeyWrap => ({
        passkeyId: p.passkey_id,
        credentialId: p.credential_id,
        prfSalt: p.prf_salt,
        wrappedDek: JSON.parse(p.wrapped_dek),
      }),
    ),
  });
});

// First-run setup. One vault per user — re-posting is a conflict. Two shapes:
//   passphrase-first: { kdfParams, wrappedDek, wrappedDekRecovery }
//   passkey-first:    { wrappedDekRecovery, passkey: { passkeyId, credentialId, prfSalt, wrappedDek } }
// A passkey-first vault has no passphrase wrap; its day-to-day unlock is the
// passkey's PRF wrap, written in the same batch so the vault never exists
// without a way in. The passkey must already be the caller's own (registered
// through Better Auth a moment before), exactly as PUT /passkey requires.
vault.post("/", async (c) => {
  const body = (await c.req.json().catch(() => null)) as unknown;
  const passphraseFirst = isKeyMaterial(body);
  const passkeyFirst = !passphraseFirst && isPasskeySetup(body);
  if (!passphraseFirst && !passkeyFirst) {
    return c.json({ ok: false, error: "Invalid key material" }, 400);
  }

  const user = c.get("user");
  const exists = await c.env.DB.prepare("SELECT 1 FROM vault WHERE user_id = ?")
    .bind(user.id)
    .first();
  if (exists) return c.json({ ok: false, error: "Vault already exists" }, 409);

  if (passkeyFirst) {
    const { passkeyId, credentialId } = body.passkey;
    if (!(await ownsPasskey(c.env.DB, user.id, passkeyId, credentialId))) {
      return c.json({ ok: false, error: "Unknown passkey" }, 404);
    }
  }

  const now = new Date().toISOString();
  const statements = [
    c.env.DB.prepare(
      `INSERT INTO vault (user_id, kdf_params, wrapped_dek, wrapped_dek_recovery, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).bind(
      user.id,
      passphraseFirst ? JSON.stringify(body.kdfParams) : null,
      passphraseFirst ? JSON.stringify(body.wrappedDek) : null,
      JSON.stringify(body.wrappedDekRecovery),
      now,
      now,
    ),
  ];
  if (passkeyFirst) {
    statements.push(
      c.env.DB.prepare(
        `INSERT INTO vault_passkey (passkey_id, user_id, credential_id, prf_salt, wrapped_dek)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(passkey_id) DO UPDATE SET prf_salt = excluded.prf_salt, wrapped_dek = excluded.wrapped_dek`,
      ).bind(
        body.passkey.passkeyId,
        user.id,
        body.passkey.credentialId,
        body.passkey.prfSalt,
        JSON.stringify(body.passkey.wrappedDek),
      ),
    );
  }

  // Seed a starter workspace so onboarding ends inside a named home. Only when
  // the user has none (defensive: the app can't create one pre-setup anyway).
  const hasWorkspace = await c.env.DB.prepare(
    "SELECT 1 FROM workspaces WHERE user_id = ?",
  )
    .bind(user.id)
    .first();
  if (!hasWorkspace) {
    statements.push(
      c.env.DB.prepare(
        "INSERT INTO workspaces (id, user_id, name) VALUES (?, ?, ?)",
      ).bind(
        crypto.randomUUID(),
        user.id,
        defaultWorkspaceName(user.name, user.email),
      ),
    );
  }

  await c.env.DB.batch(statements);
  trackLater(c, { event: "vault_created" });

  return c.json({ ok: true }, 201);
});

// Passphrase change, or add when the vault has none (a passkey-first vault):
// re-wrap only (new KDF params + new wrapped DEK). The recovery-wrapped DEK
// and passkey wraps are untouched, and no blobs are re-encrypted. There is no
// old wrap for the server to check either way; it can't verify a wrap without
// the key, which is the point. Proving access happens client-side (the DEK has
// to be unwrapped to produce a new wrap), and like every vault mutation this
// is browser-session only (index.ts).
vault.put("/passphrase", async (c) => {
  const body = (await c.req.json().catch(() => null)) as {
    kdfParams?: unknown;
    wrappedDek?: unknown;
  } | null;

  if (!body || !isKdfParams(body.kdfParams) || !isWrappedKey(body.wrappedDek)) {
    return c.json({ ok: false, error: "Invalid payload" }, 400);
  }

  const res = await c.env.DB.prepare(
    "UPDATE vault SET kdf_params = ?, wrapped_dek = ?, updated_at = ? WHERE user_id = ?",
  )
    .bind(
      JSON.stringify(body.kdfParams),
      JSON.stringify(body.wrappedDek),
      new Date().toISOString(),
      c.get("user").id,
    )
    .run();

  if (res.meta.changes === 0) {
    return c.json({ ok: false, error: "No vault to update" }, 404);
  }
  return c.json({ ok: true });
});

// Recovery-key rotation: replace only the recovery-wrapped DEK. The passphrase
// wrapping and all blobs are untouched; the previous recovery key stops
// working immediately. Rotating counts as confirming (the new key is shown
// with copy/download right then).
vault.put("/recovery", async (c) => {
  const body = (await c.req.json().catch(() => null)) as {
    wrappedDekRecovery?: unknown;
  } | null;

  if (!body || !isWrappedKey(body.wrappedDekRecovery)) {
    return c.json({ ok: false, error: "Invalid payload" }, 400);
  }

  const now = new Date().toISOString();
  const res = await c.env.DB.prepare(
    "UPDATE vault SET wrapped_dek_recovery = ?, recovery_confirmed_at = ?, updated_at = ? WHERE user_id = ?",
  )
    .bind(JSON.stringify(body.wrappedDekRecovery), now, now, c.get("user").id)
    .run();

  if (res.meta.changes === 0) {
    return c.json({ ok: false, error: "No vault to update" }, 404);
  }
  return c.json({ ok: true });
});

// Enroll (or refresh) a passkey unlock wrap. The passkey must belong to the
// caller and the supplied credential id must match Better Auth's record, so a
// wrap can never be attached to someone else's credential.
vault.put("/passkey", async (c) => {
  const body = (await c.req.json().catch(() => null)) as {
    passkeyId?: unknown;
    credentialId?: unknown;
    prfSalt?: unknown;
    wrappedDek?: unknown;
  } | null;

  if (
    !body ||
    typeof body.passkeyId !== "string" ||
    typeof body.credentialId !== "string" ||
    typeof body.prfSalt !== "string" ||
    !isWrappedKey(body.wrappedDek)
  ) {
    return c.json({ ok: false, error: "Invalid payload" }, 400);
  }

  const user = c.get("user");

  const hasVault = await c.env.DB.prepare(
    "SELECT 1 FROM vault WHERE user_id = ?",
  )
    .bind(user.id)
    .first();
  if (!hasVault) return c.json({ ok: false, error: "No vault" }, 404);

  if (!(await ownsPasskey(c.env.DB, user.id, body.passkeyId, body.credentialId))) {
    return c.json({ ok: false, error: "Unknown passkey" }, 404);
  }

  await c.env.DB.prepare(
    `INSERT INTO vault_passkey (passkey_id, user_id, credential_id, prf_salt, wrapped_dek)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(passkey_id) DO UPDATE SET prf_salt = excluded.prf_salt, wrapped_dek = excluded.wrapped_dek`,
  )
    .bind(
      body.passkeyId,
      user.id,
      body.credentialId,
      body.prfSalt,
      JSON.stringify(body.wrappedDek),
    )
    .run();

  return c.json({ ok: true });
});

// Remove a passkey's unlock wrap (the passkey itself stays for sign-in).
// Refused when it is the vault's last way to unlock (unlock-methods.ts).
vault.delete("/passkey/:passkeyId", async (c) => {
  const userId = c.get("user").id;
  const passkeyId = c.req.param("passkeyId");
  const refusal = await lastUnlockMethodRefusal(c.env.DB, userId, passkeyId);
  if (refusal) return c.json({ ok: false, error: refusal, code: "last_unlock_method" }, 409);

  const res = await c.env.DB.prepare(
    "DELETE FROM vault_passkey WHERE passkey_id = ? AND user_id = ?",
  )
    .bind(passkeyId, userId)
    .run();

  if (res.meta.changes === 0) {
    return c.json({ ok: false, error: "No unlock wrap for that passkey" }, 404);
  }
  return c.json({ ok: true });
});

// The user confirmed they saved their recovery key (setup checkbox).
vault.post("/recovery-confirmed", async (c) => {
  const res = await c.env.DB.prepare(
    "UPDATE vault SET recovery_confirmed_at = ? WHERE user_id = ?",
  )
    .bind(new Date().toISOString(), c.get("user").id)
    .run();

  if (res.meta.changes === 0) {
    return c.json({ ok: false, error: "No vault to update" }, 404);
  }
  return c.json({ ok: true });
});
