import { Hono } from "hono";
import type { AuthVariables } from "./middleware.ts";
import type { VaultKeyMaterial, WrappedKey } from "../shared/types.ts";
import type { VaultPasskeyWrap } from "../shared/api-types.ts";
import { trackLater } from "./telemetry.ts";

// These routes assume a session is already established and `user` is set — the
// auth gate is applied where they're mounted (see index.ts). The stored
// material is opaque ciphertext, so returning it to the authenticated owner is
// safe: it can't be decrypted without the passphrase or recovery key, neither
// of which the server ever sees.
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

function isKeyMaterial(v: unknown): v is VaultKeyMaterial {
  if (typeof v !== "object" || v === null) return false;
  const m = v as Record<string, unknown>;
  return (
    isKdfParams(m.kdfParams) &&
    isWrappedKey(m.wrappedDek) &&
    isWrappedKey(m.wrappedDekRecovery)
  );
}

interface VaultRow {
  kdf_params: string;
  wrapped_dek: string;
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

  return c.json({
    exists: true,
    keyMaterial: {
      kdfParams: JSON.parse(row.kdf_params),
      wrappedDek: JSON.parse(row.wrapped_dek),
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

// First-run setup. One vault per user — re-posting is a conflict.
vault.post("/", async (c) => {
  const body = (await c.req.json().catch(() => null)) as unknown;
  if (!isKeyMaterial(body)) {
    return c.json({ ok: false, error: "Invalid key material" }, 400);
  }

  const user = c.get("user");
  const exists = await c.env.DB.prepare("SELECT 1 FROM vault WHERE user_id = ?")
    .bind(user.id)
    .first();
  if (exists) return c.json({ ok: false, error: "Vault already exists" }, 409);

  const now = new Date().toISOString();
  const statements = [
    c.env.DB.prepare(
      `INSERT INTO vault (user_id, kdf_params, wrapped_dek, wrapped_dek_recovery, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).bind(
      user.id,
      JSON.stringify(body.kdfParams),
      JSON.stringify(body.wrappedDek),
      JSON.stringify(body.wrappedDekRecovery),
      now,
      now,
    ),
  ];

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

// Passphrase change: re-wrap only (new KDF params + new wrapped DEK). The
// recovery-wrapped DEK is untouched, and no blobs are re-encrypted.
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

  const passkey = await c.env.DB.prepare(
    'SELECT "credentialID" AS credential_id FROM passkey WHERE id = ? AND "userId" = ?',
  )
    .bind(body.passkeyId, user.id)
    .first<{ credential_id: string }>();
  if (!passkey || passkey.credential_id !== body.credentialId) {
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
vault.delete("/passkey/:passkeyId", async (c) => {
  const res = await c.env.DB.prepare(
    "DELETE FROM vault_passkey WHERE passkey_id = ? AND user_id = ?",
  )
    .bind(c.req.param("passkeyId"), c.get("user").id)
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
