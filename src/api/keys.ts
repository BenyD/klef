import { Hono } from "hono";
import type { AuthVariables } from "./middleware.ts";
import { isUserKeyRecord, verifyUserPublicKey } from "../shared/user-key.ts";
import type { WrappedKey } from "../shared/types.ts";
import { isWrappedKey } from "../shared/api-types.ts";
import type { UserKeyResponse } from "../shared/api-types.ts";

// The caller's own sharing keypair (src/shared/user-key.ts). The private half
// is sealed under their DEK, which the server never sees, so handing it back
// to its owner is safe. Auth is applied where this is mounted (index.ts).
export const keys = new Hono<{ Bindings: Env; Variables: AuthVariables }>();

interface UserKeyRow {
  public_jwk: string;
  fingerprint: string;
  private_wrapped: string;
  pins: string | null;
  created_at: string;
}

keys.get("/me", async (c) => {
  const row = await c.env.DB.prepare(
    "SELECT public_jwk, fingerprint, private_wrapped, pins, created_at FROM user_keys WHERE user_id = ?",
  )
    .bind(c.get("user").id)
    .first<UserKeyRow>();
  if (!row) return c.json({ key: null } satisfies UserKeyResponse);
  return c.json({
    key: {
      publicJwk: JSON.parse(row.public_jwk),
      fingerprint: row.fingerprint,
      privateWrapped: JSON.parse(row.private_wrapped),
      pins: row.pins ? (JSON.parse(row.pins) as WrappedKey) : null,
      createdAt: row.created_at,
    },
  } satisfies UserKeyResponse);
});

// Create the keypair. Create-only: replacing a key would orphan every wrap
// made to it, so that is a deliberate, session-only operation for later. A
// token may create one, so a CLI-only user can be invited.
keys.put("/me", async (c) => {
  const body = (await c.req.json().catch(() => null)) as unknown;
  if (!isUserKeyRecord(body)) return c.json({ ok: false, error: "Invalid key" }, 400);
  if (!(await verifyUserPublicKey(body))) {
    return c.json({ ok: false, error: "Fingerprint does not match the key" }, 400);
  }

  const res = await c.env.DB.prepare(
    `INSERT INTO user_keys (user_id, public_jwk, fingerprint, private_wrapped, created_at)
     VALUES (?, ?, ?, ?, ?) ON CONFLICT(user_id) DO NOTHING`,
  )
    .bind(
      c.get("user").id,
      JSON.stringify({ kty: body.publicJwk.kty, crv: body.publicJwk.crv, x: body.publicJwk.x, y: body.publicJwk.y }),
      body.fingerprint,
      JSON.stringify(body.privateWrapped),
      new Date().toISOString(),
    )
    .run()
    .catch((err: unknown) => {
      // The fingerprint is unique across accounts; a collision means the same
      // key was submitted for two users, which is never legitimate.
      if (String(err).includes("UNIQUE")) return null;
      throw err;
    });
  if (!res) return c.json({ ok: false, error: "Invalid key" }, 400);
  if (res.meta.changes === 0) return c.json({ ok: false, error: "You already have a key" }, 409);
  // Kept past the account, so wraps it makes stay openable (0022_public_keys.sql).
  await c.env.DB.prepare(
    "INSERT INTO public_keys (fingerprint, user_id, public_jwk, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(fingerprint) DO NOTHING",
  )
    .bind(body.fingerprint, c.get("user").id, JSON.stringify({ kty: body.publicJwk.kty, crv: body.publicJwk.crv, x: body.publicJwk.x, y: body.publicJwk.y }), new Date().toISOString())
    .run();
  return c.json({ ok: true }, 201);
});

// Replace the encrypted fingerprint pins. Session-only (index.ts).
keys.put("/me/pins", async (c) => {
  const body = (await c.req.json().catch(() => null)) as { pins?: unknown } | null;
  if (!body || !isWrappedKey(body.pins)) return c.json({ ok: false, error: "Invalid pins" }, 400);
  const res = await c.env.DB.prepare("UPDATE user_keys SET pins = ? WHERE user_id = ?")
    .bind(JSON.stringify(body.pins), c.get("user").id)
    .run();
  if (res.meta.changes === 0) return c.json({ ok: false, error: "No key" }, 404);
  return c.json({ ok: true });
});
