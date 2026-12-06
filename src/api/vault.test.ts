import { SELF, applyD1Migrations, env } from "cloudflare:test";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { vault } from "./vault.ts";
import type { AuthVariables } from "./middleware.ts";

// Mount the vault routes behind a stub session so we can exercise CRUD against
// the real local D1 without completing an OAuth flow. The production auth gate
// is verified separately (the real app must 401).
function appForUser(userId: string) {
  const app = new Hono<{ Bindings: Env; Variables: AuthVariables }>();
  app.use("*", async (c, next) => {
    c.set("user", { id: userId, email: `${userId}@test.dev`, name: "Test" });
    c.set("sessionId", "stub");
    await next();
  });
  app.route("/", vault);
  return app;
}

async function seedUser(id: string) {
  const now = new Date().toISOString();
  await env.DB.prepare(
    "INSERT OR IGNORE INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?)",
  )
    .bind(id, "Test", `${id}@test.dev`, 0, now, now)
    .run();
}

const MATERIAL = {
  kdfParams: {
    id: "argon2id",
    memoryKiB: 19456,
    iterations: 2,
    parallelism: 1,
    hashLengthBytes: 32,
    salt: "c2FsdHNhbHQ=",
  },
  wrappedDek: { v: 1, alg: "AES-GCM", nonce: "bm9uY2Vub25j", ciphertext: "Y2lwaGVydGV4dA==" },
  wrappedDekRecovery: { v: 1, alg: "AES-GCM", nonce: "cmVjbm9uY2Vy", ciphertext: "cmVjY2lwaGVy" },
};

const json = (body: unknown) => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

describe("vault routes", () => {
  it("the real app requires a session", async () => {
    for (const path of ["/api/vault", "/api/vault/passphrase"]) {
      const res = await SELF.fetch(`https://klef.test${path}`);
      expect(res.status).toBe(401);
    }
  });

  it("reports no vault, then creates and returns the material", async () => {
    await seedUser("u1");
    const app = appForUser("u1");

    expect(await (await app.request("/", {}, env)).json()).toEqual({ exists: false });

    const created = await app.request("/", json(MATERIAL), env);
    expect(created.status).toBe(201);

    const body = (await (await app.request("/", {}, env)).json()) as {
      exists: boolean;
      keyMaterial: typeof MATERIAL;
    };
    expect(body.exists).toBe(true);
    expect(body.keyMaterial.wrappedDek.ciphertext).toBe(MATERIAL.wrappedDek.ciphertext);
    expect(body.keyMaterial.kdfParams.salt).toBe(MATERIAL.kdfParams.salt);
  });

  it("seeds a default workspace named after the user on first setup", async () => {
    await seedUser("u-seed");
    const app = appForUser("u-seed");
    await app.request("/", json(MATERIAL), env);

    const row = await env.DB.prepare(
      "SELECT name FROM workspaces WHERE user_id = ?",
    )
      .bind("u-seed")
      .first<{ name: string }>();
    // Stub session name is "Test", so the starter workspace is "Test's Workspace".
    expect(row?.name).toBe("Test's Workspace");
  });

  it("rejects a second setup with 409", async () => {
    await seedUser("u2");
    const app = appForUser("u2");
    await app.request("/", json(MATERIAL), env);
    const dup = await app.request("/", json(MATERIAL), env);
    expect(dup.status).toBe(409);
  });

  it("rejects invalid key material with 400", async () => {
    await seedUser("u3");
    const res = await appForUser("u3").request("/", json({ nope: true }), env);
    expect(res.status).toBe(400);
  });

  it("re-wraps on passphrase change, leaving recovery untouched", async () => {
    await seedUser("u4");
    const app = appForUser("u4");
    await app.request("/", json(MATERIAL), env);

    const upd = await app.request(
      "/passphrase",
      {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          kdfParams: { ...MATERIAL.kdfParams, salt: "bmV3c2FsdG5ldw==" },
          wrappedDek: { ...MATERIAL.wrappedDek, ciphertext: "bmV3Y2lwaGVy" },
        }),
      },
      env,
    );
    expect(upd.status).toBe(200);

    const body = (await (await app.request("/", {}, env)).json()) as {
      keyMaterial: typeof MATERIAL;
    };
    expect(body.keyMaterial.kdfParams.salt).toBe("bmV3c2FsdG5ldw==");
    expect(body.keyMaterial.wrappedDek.ciphertext).toBe("bmV3Y2lwaGVy");
    // recovery-wrapped DEK is unchanged by a passphrase change.
    expect(body.keyMaterial.wrappedDekRecovery.ciphertext).toBe(
      MATERIAL.wrappedDekRecovery.ciphertext,
    );
  });

  it("replaces only the recovery-wrapped DEK on rotation", async () => {
    await seedUser("u5");
    const app = appForUser("u5");
    await app.request("/", json(MATERIAL), env);

    const upd = await app.request(
      "/recovery",
      {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          wrappedDekRecovery: {
            ...MATERIAL.wrappedDekRecovery,
            ciphertext: "cm90YXRlZHJlYw==",
          },
        }),
      },
      env,
    );
    expect(upd.status).toBe(200);

    const body = (await (await app.request("/", {}, env)).json()) as {
      keyMaterial: typeof MATERIAL;
    };
    expect(body.keyMaterial.wrappedDekRecovery.ciphertext).toBe("cm90YXRlZHJlYw==");
    // Passphrase wrapping and KDF params are unchanged by a rotation.
    expect(body.keyMaterial.wrappedDek.ciphertext).toBe(MATERIAL.wrappedDek.ciphertext);
    expect(body.keyMaterial.kdfParams.salt).toBe(MATERIAL.kdfParams.salt);
  });

  it("rejects invalid or vault-less recovery rotations", async () => {
    await seedUser("u6");
    const app = appForUser("u6");

    // No vault yet.
    const missing = await app.request(
      "/recovery",
      {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ wrappedDekRecovery: MATERIAL.wrappedDekRecovery }),
      },
      env,
    );
    expect(missing.status).toBe(404);

    await app.request("/", json(MATERIAL), env);
    const bad = await app.request(
      "/recovery",
      {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ wrappedDekRecovery: { nope: true } }),
      },
      env,
    );
    expect(bad.status).toBe(400);
  });

  it("isolates vaults per user", async () => {
    await seedUser("alice");
    await seedUser("bob");
    await appForUser("alice").request("/", json(MATERIAL), env);

    const bobView = await (await appForUser("bob").request("/", {}, env)).json();
    expect(bobView).toEqual({ exists: false });
  });

  it("tracks recovery confirmation: unset, explicit confirm, and via rotation", async () => {
    await seedUser("u-rec1");
    const app = appForUser("u-rec1");
    await app.request("/", json(MATERIAL), env);

    // Fresh vault: never confirmed.
    let view = (await (await app.request("/", {}, env)).json()) as {
      recoveryConfirmedAt: string | null;
    };
    expect(view.recoveryConfirmedAt).toBeNull();

    // The setup checkbox posts an explicit confirmation.
    const confirmed = await app.request(
      "/recovery-confirmed",
      { method: "POST" },
      env,
    );
    expect(confirmed.status).toBe(200);
    view = (await (await app.request("/", {}, env)).json()) as {
      recoveryConfirmedAt: string | null;
    };
    expect(view.recoveryConfirmedAt).toBeTruthy();
  });

  it("rotation stamps recovery confirmation on the same write", async () => {
    await seedUser("u-rec2");
    const app = appForUser("u-rec2");
    await app.request("/", json(MATERIAL), env);

    const rotated = await app.request(
      "/recovery",
      {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ wrappedDekRecovery: MATERIAL.wrappedDekRecovery }),
      },
      env,
    );
    expect(rotated.status).toBe(200);

    const view = (await (await app.request("/", {}, env)).json()) as {
      recoveryConfirmedAt: string | null;
    };
    expect(view.recoveryConfirmedAt).toBeTruthy();
  });

  it("confirming without a vault is a 404", async () => {
    await seedUser("u-rec3");
    const res = await appForUser("u-rec3").request(
      "/recovery-confirmed",
      { method: "POST" },
      env,
    );
    expect(res.status).toBe(404);
  });
});

// --- passkey unlock wraps ----------------------------------------------------

async function seedPasskey(id: string, userId: string, credentialId: string) {
  await env.DB.prepare(
    `INSERT OR IGNORE INTO passkey (id, name, publicKey, "userId", "credentialID", counter, deviceType, backedUp, createdAt)
     VALUES (?, ?, ?, ?, ?, 0, 'singleDevice', 0, ?)`,
  )
    .bind(id, "Test key", "pk", userId, credentialId, new Date().toISOString())
    .run();
}

const PASSKEY_WRAP = {
  prfSalt: "cHJmc2FsdHByZnNhbHQ=",
  wrappedDek: { v: 1, alg: "AES-GCM", nonce: "cGtub25jZXBr", ciphertext: "cGtjaXBoZXI=" },
};

describe("vault passkey routes", () => {
  const put = (body: unknown) => ({
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

  it("rejects enrollment without a vault", async () => {
    await seedUser("pk-novault");
    await seedPasskey("pk-nv-1", "pk-novault", "cred-nv-1");
    const app = appForUser("pk-novault");
    const res = await app.request(
      "/passkey",
      put({ passkeyId: "pk-nv-1", credentialId: "cred-nv-1", ...PASSKEY_WRAP }),
      env,
    );
    expect(res.status).toBe(404);
  });

  it("rejects a passkey the user does not own or a mismatched credential", async () => {
    await seedUser("pk-owner");
    await seedUser("pk-thief");
    await seedPasskey("pk-o-1", "pk-owner", "cred-o-1");
    const owner = appForUser("pk-owner");
    const thief = appForUser("pk-thief");
    await owner.request("/", json(MATERIAL), env);
    await thief.request("/", json(MATERIAL), env);

    const stolen = await thief.request(
      "/passkey",
      put({ passkeyId: "pk-o-1", credentialId: "cred-o-1", ...PASSKEY_WRAP }),
      env,
    );
    expect(stolen.status).toBe(404);

    const mismatched = await owner.request(
      "/passkey",
      put({ passkeyId: "pk-o-1", credentialId: "cred-other", ...PASSKEY_WRAP }),
      env,
    );
    expect(mismatched.status).toBe(404);
  });

  it("enrolls, returns the wrap from GET, and upserts on re-enroll", async () => {
    await seedUser("pk-u1");
    await seedPasskey("pk-1", "pk-u1", "cred-1");
    const app = appForUser("pk-u1");
    await app.request("/", json(MATERIAL), env);

    const enrolled = await app.request(
      "/passkey",
      put({ passkeyId: "pk-1", credentialId: "cred-1", ...PASSKEY_WRAP }),
      env,
    );
    expect(enrolled.status).toBe(200);

    let body = (await (await app.request("/", {}, env)).json()) as {
      passkeyWraps: Array<{ passkeyId: string; credentialId: string; prfSalt: string }>;
    };
    expect(body.passkeyWraps).toHaveLength(1);
    expect(body.passkeyWraps[0]).toMatchObject({
      passkeyId: "pk-1",
      credentialId: "cred-1",
      prfSalt: PASSKEY_WRAP.prfSalt,
    });

    const rewrap = await app.request(
      "/passkey",
      put({
        passkeyId: "pk-1",
        credentialId: "cred-1",
        ...PASSKEY_WRAP,
        prfSalt: "bmV3c2FsdG5ld3NhbHQ=",
      }),
      env,
    );
    expect(rewrap.status).toBe(200);

    body = (await (await app.request("/", {}, env)).json()) as typeof body;
    expect(body.passkeyWraps).toHaveLength(1);
    expect(body.passkeyWraps[0]!.prfSalt).toBe("bmV3c2FsdG5ld3NhbHQ=");
  });

  it("removes a wrap and 404s when nothing is enrolled", async () => {
    await seedUser("pk-u2");
    await seedPasskey("pk-2", "pk-u2", "cred-2");
    const app = appForUser("pk-u2");
    await app.request("/", json(MATERIAL), env);
    await app.request(
      "/passkey",
      put({ passkeyId: "pk-2", credentialId: "cred-2", ...PASSKEY_WRAP }),
      env,
    );

    const removed = await app.request("/passkey/pk-2", { method: "DELETE" }, env);
    expect(removed.status).toBe(200);

    const body = (await (await app.request("/", {}, env)).json()) as {
      passkeyWraps: unknown[];
    };
    expect(body.passkeyWraps).toHaveLength(0);

    const again = await app.request("/passkey/pk-2", { method: "DELETE" }, env);
    expect(again.status).toBe(404);
  });

  it("drops the wrap when the passkey row is deleted (FK cascade)", async () => {
    await seedUser("pk-u3");
    await seedPasskey("pk-3", "pk-u3", "cred-3");
    const app = appForUser("pk-u3");
    await app.request("/", json(MATERIAL), env);
    await app.request(
      "/passkey",
      put({ passkeyId: "pk-3", credentialId: "cred-3", ...PASSKEY_WRAP }),
      env,
    );

    await env.DB.prepare("DELETE FROM passkey WHERE id = ?").bind("pk-3").run();

    const body = (await (await app.request("/", {}, env)).json()) as {
      passkeyWraps: unknown[];
    };
    expect(body.passkeyWraps).toHaveLength(0);
  });
});

// --- passkey-first vaults (no passphrase) ------------------------------------

const PASSKEY_FIRST = (passkeyId: string, credentialId: string) => ({
  wrappedDekRecovery: MATERIAL.wrappedDekRecovery,
  passkey: { passkeyId, credentialId, ...PASSKEY_WRAP },
});

describe("passkey-first vault setup", () => {
  it("creates a vault with no passphrase, its passkey wrap and a workspace", async () => {
    await seedUser("pf-u1");
    await seedPasskey("pf-pk-1", "pf-u1", "pf-cred-1");
    const app = appForUser("pf-u1");

    const created = await app.request("/", json(PASSKEY_FIRST("pf-pk-1", "pf-cred-1")), env);
    expect(created.status).toBe(201);

    const body = (await (await app.request("/", {}, env)).json()) as {
      exists: boolean;
      hasPassphrase: boolean;
      keyMaterial: { kdfParams: unknown; wrappedDek: unknown; wrappedDekRecovery: { ciphertext: string } };
      passkeyWraps: Array<{ passkeyId: string; credentialId: string; prfSalt: string }>;
    };
    expect(body.exists).toBe(true);
    expect(body.hasPassphrase).toBe(false);
    expect(body.keyMaterial.kdfParams).toBeNull();
    expect(body.keyMaterial.wrappedDek).toBeNull();
    expect(body.keyMaterial.wrappedDekRecovery.ciphertext).toBe(MATERIAL.wrappedDekRecovery.ciphertext);
    expect(body.passkeyWraps).toEqual([
      expect.objectContaining({ passkeyId: "pf-pk-1", credentialId: "pf-cred-1", prfSalt: PASSKEY_WRAP.prfSalt }),
    ]);

    const ws = await env.DB.prepare("SELECT name FROM workspaces WHERE user_id = ?").bind("pf-u1").first();
    expect(ws).not.toBeNull();
  });

  it("reports hasPassphrase for a passphrase vault", async () => {
    await seedUser("pf-u2");
    const app = appForUser("pf-u2");
    await app.request("/", json(MATERIAL), env);
    const body = (await (await app.request("/", {}, env)).json()) as { hasPassphrase: boolean };
    expect(body.hasPassphrase).toBe(true);
  });

  it("refuses a passkey that is someone else's or a mismatched credential, writing nothing", async () => {
    await seedUser("pf-owner");
    await seedUser("pf-other");
    await seedPasskey("pf-pk-o", "pf-owner", "pf-cred-o");

    const stolen = await appForUser("pf-other").request("/", json(PASSKEY_FIRST("pf-pk-o", "pf-cred-o")), env);
    expect(stolen.status).toBe(404);
    const mismatched = await appForUser("pf-owner").request("/", json(PASSKEY_FIRST("pf-pk-o", "pf-cred-x")), env);
    expect(mismatched.status).toBe(404);

    for (const user of ["pf-owner", "pf-other"]) {
      const row = await env.DB.prepare("SELECT 1 FROM vault WHERE user_id = ?").bind(user).first();
      expect(row).toBeNull();
    }
  });

  it("rejects malformed or mixed bodies with 400", async () => {
    await seedUser("pf-u3");
    await seedPasskey("pf-pk-3", "pf-u3", "pf-cred-3");
    const app = appForUser("pf-u3");
    const bad = [
      { wrappedDekRecovery: MATERIAL.wrappedDekRecovery },
      { wrappedDekRecovery: MATERIAL.wrappedDekRecovery, passkey: { passkeyId: "pf-pk-3", credentialId: "pf-cred-3" } },
      { ...PASSKEY_FIRST("pf-pk-3", "pf-cred-3"), passkey: { passkeyId: "pf-pk-3", credentialId: "pf-cred-3", prfSalt: "", wrappedDek: PASSKEY_WRAP.wrappedDek } },
      { ...PASSKEY_FIRST("pf-pk-3", "pf-cred-3"), wrappedDekRecovery: { nope: true } },
      // Half a passphrase wrap alongside a passkey: neither shape.
      { ...PASSKEY_FIRST("pf-pk-3", "pf-cred-3"), wrappedDek: MATERIAL.wrappedDek },
    ];
    for (const body of bad) {
      const res = await app.request("/", json(body), env);
      expect(res.status).toBe(400);
    }
  });

  it("is a 409 once a vault exists, either shape", async () => {
    await seedUser("pf-u4");
    await seedPasskey("pf-pk-4", "pf-u4", "pf-cred-4");
    const app = appForUser("pf-u4");
    await app.request("/", json(MATERIAL), env);
    const again = await app.request("/", json(PASSKEY_FIRST("pf-pk-4", "pf-cred-4")), env);
    expect(again.status).toBe(409);
  });

  it("adds a passphrase to a vault that has none, leaving recovery and passkey wraps alone", async () => {
    await seedUser("pf-u5");
    await seedPasskey("pf-pk-5", "pf-u5", "pf-cred-5");
    const app = appForUser("pf-u5");
    await app.request("/", json(PASSKEY_FIRST("pf-pk-5", "pf-cred-5")), env);

    const added = await app.request(
      "/passphrase",
      {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kdfParams: MATERIAL.kdfParams, wrappedDek: MATERIAL.wrappedDek }),
      },
      env,
    );
    expect(added.status).toBe(200);

    const body = (await (await app.request("/", {}, env)).json()) as {
      hasPassphrase: boolean;
      keyMaterial: typeof MATERIAL;
      passkeyWraps: unknown[];
    };
    expect(body.hasPassphrase).toBe(true);
    expect(body.keyMaterial.kdfParams.salt).toBe(MATERIAL.kdfParams.salt);
    expect(body.keyMaterial.wrappedDek.ciphertext).toBe(MATERIAL.wrappedDek.ciphertext);
    expect(body.keyMaterial.wrappedDekRecovery.ciphertext).toBe(MATERIAL.wrappedDekRecovery.ciphertext);
    expect(body.passkeyWraps).toHaveLength(1);
  });

  it("will not store half a passphrase wrap (the CHECK holds)", async () => {
    await seedUser("pf-u6");
    await seedPasskey("pf-pk-6", "pf-u6", "pf-cred-6");
    await appForUser("pf-u6").request("/", json(PASSKEY_FIRST("pf-pk-6", "pf-cred-6")), env);
    await expect(
      env.DB.prepare("UPDATE vault SET kdf_params = ? WHERE user_id = ?").bind("{}", "pf-u6").run(),
    ).rejects.toThrow(/CHECK/);
  });
});

describe("last unlock method", () => {
  async function passkeyOnlyVault(user: string, passkeys: string[]) {
    await seedUser(user);
    for (const id of passkeys) await seedPasskey(id, user, `cred-${id}`);
    const app = appForUser(user);
    await app.request("/", json(PASSKEY_FIRST(passkeys[0]!, `cred-${passkeys[0]}`)), env);
    return app;
  }
  const putWrap = (id: string) => ({
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ passkeyId: id, credentialId: `cred-${id}`, ...PASSKEY_WRAP }),
  });

  it("refuses turning off the only unlock passkey of a vault with no passphrase", async () => {
    const app = await passkeyOnlyVault("lm-u1", ["lm-pk-1"]);
    const res = await app.request("/passkey/lm-pk-1", { method: "DELETE" }, env);
    expect(res.status).toBe(409);
    const body = (await res.json()) as { error: string; code: string };
    expect(body.code).toBe("last_unlock_method");
    expect(body.error).toContain("Add another passkey or a passphrase first");
    const row = await env.DB.prepare("SELECT 1 FROM vault_passkey WHERE passkey_id = ?").bind("lm-pk-1").first();
    expect(row).not.toBeNull();
  });

  it("allows it once another passkey unlocks too", async () => {
    const app = await passkeyOnlyVault("lm-u2", ["lm-pk-2a", "lm-pk-2b"]);
    expect((await app.request("/passkey", putWrap("lm-pk-2b"), env)).status).toBe(200);
    expect((await app.request("/passkey/lm-pk-2a", { method: "DELETE" }, env)).status).toBe(200);
    // And now the remaining one is the last.
    expect((await app.request("/passkey/lm-pk-2b", { method: "DELETE" }, env)).status).toBe(409);
  });

  it("allows it once a passphrase is added", async () => {
    const app = await passkeyOnlyVault("lm-u3", ["lm-pk-3"]);
    await app.request(
      "/passphrase",
      {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kdfParams: MATERIAL.kdfParams, wrappedDek: MATERIAL.wrappedDek }),
      },
      env,
    );
    expect((await app.request("/passkey/lm-pk-3", { method: "DELETE" }, env)).status).toBe(200);
  });

  it("never refuses on a vault with a passphrase", async () => {
    await seedUser("lm-u4");
    await seedPasskey("lm-pk-4", "lm-u4", "cred-lm-pk-4");
    const app = appForUser("lm-u4");
    await app.request("/", json(MATERIAL), env);
    await app.request("/passkey", putWrap("lm-pk-4"), env);
    expect((await app.request("/passkey/lm-pk-4", { method: "DELETE" }, env)).status).toBe(200);
  });
});

// --- migration 0026: optional passphrase --------------------------------------

describe("migration 0026", () => {
  const migration = () => {
    const m = env.TEST_MIGRATIONS.find((x) => x.name.startsWith("0026_"));
    expect(m).toBeDefined();
    return m!;
  };

  it("keeps every existing row, column and default through the rebuild, from the old NOT NULL shape", async () => {
    await seedUser("mig-a");
    await seedUser("mig-b");
    // Put the table back in its pre-0026 shape (0002 plus 0008's column), with
    // rows as running code writes them.
    await env.DB.batch([
      env.DB.prepare("DROP TABLE vault"),
      env.DB.prepare(`CREATE TABLE vault (
        user_id              TEXT PRIMARY KEY REFERENCES user(id) ON DELETE CASCADE,
        kdf_params           TEXT NOT NULL,
        wrapped_dek          TEXT NOT NULL,
        wrapped_dek_recovery TEXT NOT NULL,
        created_at           TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at           TEXT NOT NULL DEFAULT (datetime('now')),
        recovery_confirmed_at TEXT)`),
      env.DB.prepare(
        "INSERT INTO vault (user_id, kdf_params, wrapped_dek, wrapped_dek_recovery, created_at, updated_at, recovery_confirmed_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      ).bind("mig-a", "KDF-A", "WRAP-A", "REC-A", "2026-01-01T00:00:00.000Z", "2026-02-01T00:00:00.000Z", "2026-01-02T00:00:00.000Z"),
      env.DB.prepare("INSERT INTO vault (user_id, kdf_params, wrapped_dek, wrapped_dek_recovery) VALUES (?, ?, ?, ?)").bind(
        "mig-b",
        "KDF-B",
        "WRAP-B",
        "REC-B",
      ),
    ]);

    await env.DB.prepare("DELETE FROM d1_migrations WHERE name = ?").bind(migration().name).run();
    await applyD1Migrations(env.DB, [migration()]);

    const rows = await env.DB.prepare(
      "SELECT user_id, kdf_params, wrapped_dek, wrapped_dek_recovery, created_at, updated_at, recovery_confirmed_at FROM vault WHERE user_id IN ('mig-a', 'mig-b') ORDER BY user_id",
    ).all();
    expect(rows.results[0]).toEqual({
      user_id: "mig-a",
      kdf_params: "KDF-A",
      wrapped_dek: "WRAP-A",
      wrapped_dek_recovery: "REC-A",
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-02-01T00:00:00.000Z",
      recovery_confirmed_at: "2026-01-02T00:00:00.000Z",
    });
    expect(rows.results[1]).toMatchObject({ user_id: "mig-b", kdf_params: "KDF-B", wrapped_dek: "WRAP-B", recovery_confirmed_at: null });

    // The passphrase pair is nullable now; the recovery wrap is not.
    const cols = await env.DB.prepare("PRAGMA table_info(vault)").all<{ name: string; notnull: number; dflt_value: string | null; pk: number }>();
    const col = (name: string) => cols.results.find((c) => c.name === name)!;
    expect(col("kdf_params").notnull).toBe(0);
    expect(col("wrapped_dek").notnull).toBe(0);
    expect(col("wrapped_dek_recovery").notnull).toBe(1);
    expect(col("user_id").pk).toBe(1);
    expect(col("created_at").dflt_value).toBe("datetime('now')");
    expect(col("updated_at").dflt_value).toBe("datetime('now')");

    await seedUser("mig-c");
    await seedUser("mig-d");
    await env.DB.prepare("INSERT INTO vault (user_id, wrapped_dek_recovery) VALUES (?, ?)").bind("mig-c", "REC-C").run();
    await expect(
      env.DB.prepare("INSERT INTO vault (user_id, wrapped_dek_recovery) VALUES (?, NULL)").bind("mig-d").run(),
    ).rejects.toThrow();

    // The user(id) cascade survived the rebuild.
    const fks = await env.DB.prepare("PRAGMA foreign_key_list(vault)").all<{ table: string; on_delete: string }>();
    expect(fks.results).toEqual([expect.objectContaining({ table: "user", on_delete: "CASCADE" })]);
    await env.DB.prepare("DELETE FROM user WHERE id = ?").bind("mig-c").run();
    expect(await env.DB.prepare("SELECT 1 FROM vault WHERE user_id = ?").bind("mig-c").first()).toBeNull();
  });
});
