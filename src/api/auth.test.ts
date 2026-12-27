import { env, SELF } from "cloudflare:test";
import { getAuthTables } from "better-auth/db";
import { makeSignature } from "better-auth/crypto";
import { describe, expect, it } from "vitest";
import app from "./index.ts";
import {
  createAuth,
  SESSION_COOKIE_CACHE_SECONDS,
  SESSION_EXPIRES_IN_SECONDS,
} from "./auth";

const DAY_MS = 24 * 60 * 60 * 1000;

async function seedUser(id: string) {
  const now = new Date().toISOString();
  await env.DB.prepare(
    "INSERT OR IGNORE INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?)",
  )
    .bind(id, "Test", `${id}@test.dev`, 0, now, now)
    .run();
}

/** The signed cookie a browser would send back for this session token. */
async function sessionCookie(token: string): Promise<string> {
  const signature = await makeSignature(token, env.BETTER_AUTH_SECRET);
  // https baseURL, so Better Auth uses the __Secure- prefixed name.
  return `__Secure-better-auth.session_token=${encodeURIComponent(`${token}.${signature}`)}`;
}

// Phase 1 — auth gating. We can't complete the Google OAuth round-trip without
// real credentials + a browser, so we prove the two things that matter here:
// the auth handler is mounted and backed by the migrated schema, and protected
// routes reject unauthenticated requests.
describe("auth", () => {
  it("mounts Better Auth and can read the session table", async () => {
    // get-session with no cookies hits the `session` table and returns null —
    // a 200 here proves the handler is wired AND the auth migration applied.
    const res = await SELF.fetch("https://klef.test/api/auth/get-session");
    expect(res.status).toBe(200);
    expect(await res.json()).toBeNull();
  });

  // Regression for production OAuth breakage: Better Auth 1.7.0–1.7.2 required
  // `account.issuer` while our D1 migration (and 1.7.3) did not. Sign-in start
  // still worked; the callback died on account insert → internal_server_error.
  // Compare runtime expected columns to applied migrations so the next schema
  // bump fails CI before deploy.
  it("D1 schema matches Better Auth expected tables and columns", async () => {
    const tables = getAuthTables(createAuth(env).options);
    const missing: string[] = [];
    for (const [key, table] of Object.entries(tables)) {
      const name = table.modelName;
      const info = await env.DB.prepare(`PRAGMA table_info(${name})`).all<{
        name: string;
      }>();
      if (!info.results?.length) {
        missing.push(`table ${name} (${key})`);
        continue;
      }
      const cols = new Set(info.results.map((row) => row.name));
      // Core tables set fieldName; plugin schemas (passkey) often omit it and
      // use the object key as the column name.
      for (const [fieldKey, field] of Object.entries(table.fields)) {
        const col = field.fieldName ?? fieldKey;
        if (!cols.has(col)) {
          missing.push(`${name}.${col}`);
        }
      }
    }
    expect(
      missing,
      `Auth schema drift — run pnpm db:generate, apply migrations, then redeploy. Missing: ${missing.join(", ") || "(none)"}`,
    ).toEqual([]);
  });

  it("401s on a session-gated route without a session", async () => {
    const res = await SELF.fetch("https://klef.test/api/me");
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ ok: false, error: "Unauthorized" });
  });

  it("exposes Google as a configured social sign-in", async () => {
    // Requesting a Google sign-in URL should not 404/500; Better Auth returns a
    // redirect URL to Google's consent screen (proves the provider is wired).
    const res = await SELF.fetch("https://klef.test/api/auth/sign-in/social", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ provider: "google", callbackURL: "/" }),
    });
    expect(res.status).toBeLessThan(500);
    const body = (await res.json()) as { url?: string; redirect?: boolean };
    expect(typeof body.url).toBe("string");
    expect(body.url).toContain("accounts.google.com");
  });

  it("exposes GitHub as a configured social sign-in", async () => {
    const res = await SELF.fetch("https://klef.test/api/auth/sign-in/social", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ provider: "github", callbackURL: "/" }),
    });
    expect(res.status).toBeLessThan(500);
    const body = (await res.json()) as { url?: string; redirect?: boolean };
    expect(typeof body.url).toBe("string");
    expect(body.url).toContain("github.com");
  });

  it("rejects email/password sign-up (login is OAuth or passkey only)", async () => {
    const res = await SELF.fetch("https://klef.test/api/auth/sign-up/email", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: "Ada",
        email: "ada@example.com",
        password: "correct-horse-battery",
      }),
    });
    expect(res.status).toBeGreaterThanOrEqual(400);
  });

  // A returning user on the same device should not be sent back to sign-in.
  // Better Auth's default lifetime is 7 days; Klef's is 30, and sliding.
  describe("session lifetime", () => {
    it("issues 30-day sessions", async () => {
      await seedUser("lifetime-user");
      const ctx = await createAuth(env).$context;
      const session = await ctx.internalAdapter.createSession("lifetime-user");
      const ttl = new Date(session.expiresAt).getTime() - Date.now();
      expect(ttl).toBeGreaterThan(29 * DAY_MS);
      expect(ttl).toBeLessThanOrEqual(SESSION_EXPIRES_IN_SECONDS * 1000);
    });

    it("slides the expiry forward when a day-old session is used", async () => {
      await seedUser("sliding-user");
      const ctx = await createAuth(env).$context;
      const session = await ctx.internalAdapter.createSession("sliding-user");
      // Pretend the session was last refreshed two days ago.
      const aged = new Date(Date.now() + SESSION_EXPIRES_IN_SECONDS * 1000 - 2 * DAY_MS);
      await env.DB.prepare("UPDATE session SET expiresAt = ? WHERE token = ?")
        .bind(aged.toISOString(), session.token)
        .run();

      const res = await SELF.fetch("https://klef.test/api/auth/get-session", {
        headers: { cookie: await sessionCookie(session.token) },
      });
      expect(res.status).toBe(200);
      const body = (await res.json()) as { user?: { id: string } } | null;
      expect(body?.user?.id).toBe("sliding-user");

      // The browser cookie is re-issued for the full window...
      const setCookie = res.headers.get("set-cookie") ?? "";
      expect(setCookie).toContain(`Max-Age=${SESSION_EXPIRES_IN_SECONDS}`);
      expect(setCookie).toMatch(/HttpOnly/i);
      expect(setCookie).toMatch(/Secure/i);
      expect(setCookie).toMatch(/SameSite=Lax/i);
      // ...and the stored expiry moved forward with it.
      const row = await env.DB.prepare("SELECT expiresAt FROM session WHERE token = ?")
        .bind(session.token)
        .first<{ expiresAt: string }>();
      expect(new Date(row!.expiresAt).getTime()).toBeGreaterThan(aged.getTime() + DAY_MS);
    });
  });

  // Opening klef.sh while signed in goes to the app, not the landing page.
  describe("the landing page when signed in", () => {
    const home = (cookie?: string) =>
      app.request("https://klef.test/", cookie ? { headers: { cookie } } : {}, {
        ...env,
        ASSETS: { fetch: async () => new Response("landing") } as unknown as Fetcher,
      });

    it("redirects a valid session to /app, uncached", async () => {
      await seedUser("home-user");
      const ctx = await createAuth(env).$context;
      const session = await ctx.internalAdapter.createSession("home-user");
      const res = await home(await sessionCookie(session.token));
      expect(res.status).toBe(302);
      expect(res.headers.get("location")).toBe("/app");
      expect(res.headers.get("cache-control")).toBe("no-store");
    });

    it("shows the landing page signed out, or with a dead session", async () => {
      for (const cookie of [undefined, await sessionCookie("no-such-session")]) {
        const res = await home(cookie);
        expect(res.status).toBe(200);
        expect(await res.text()).toBe("landing");
      }
    });
  });

  // Every API call checks the session; the signed cookie cache spares D1 that
  // lookup for SESSION_COOKIE_CACHE_SECONDS, at the cost of a revoked session
  // lingering that long on a device that still holds the cache cookie.
  describe("session cookie cache", () => {
    it("issues a short-lived signed copy of the session", async () => {
      await seedUser("cache-user");
      const ctx = await createAuth(env).$context;
      const session = await ctx.internalAdapter.createSession("cache-user");
      const res = await SELF.fetch("https://klef.test/api/auth/get-session", {
        headers: { cookie: await sessionCookie(session.token) },
      });
      expect(res.status).toBe(200);
      const cache = res.headers
        .getSetCookie()
        .find((c) => c.includes("session_data="));
      expect(cache).toBeDefined();
      expect(cache).toContain(`Max-Age=${SESSION_COOKIE_CACHE_SECONDS}`);
      expect(cache).toMatch(/HttpOnly/i);
    });

    it("answers from the cache without D1 until it expires", async () => {
      await seedUser("cached-revoked-user");
      const ctx = await createAuth(env).$context;
      const session = await ctx.internalAdapter.createSession("cached-revoked-user");
      const first = await SELF.fetch("https://klef.test/api/auth/get-session", {
        headers: { cookie: await sessionCookie(session.token) },
      });
      const cacheCookie = first.headers
        .getSetCookie()
        .find((c) => c.includes("session_data="))!
        .split(";")[0];
      // Revoke the session in the database; the cached copy still answers.
      await env.DB.prepare("DELETE FROM session WHERE token = ?").bind(session.token).run();
      const second = await SELF.fetch("https://klef.test/api/auth/get-session", {
        headers: { cookie: `${await sessionCookie(session.token)}; ${cacheCookie}` },
      });
      const body = (await second.json()) as { user?: { id: string } } | null;
      expect(body?.user?.id).toBe("cached-revoked-user");
      expect(SESSION_COOKIE_CACHE_SECONDS).toBeLessThanOrEqual(5 * 60);
    });

    // A cached session can outlive its user (account deleted, local database
    // reset). A write must not reach D1 as a foreign-key 500: it 401s and
    // clears the cookies, so the client lands on a sign-in page that works.
    it("signs out a cached session whose user is gone, on a write", async () => {
      await seedUser("vanished-user");
      const ctx = await createAuth(env).$context;
      const session = await ctx.internalAdapter.createSession("vanished-user");
      const tokenCookie = await sessionCookie(session.token);
      const first = await SELF.fetch("https://klef.test/api/auth/get-session", {
        headers: { cookie: tokenCookie },
      });
      const cacheCookie = first.headers
        .getSetCookie()
        .find((c) => c.includes("session_data="))!
        .split(";")[0];
      await env.DB.prepare("DELETE FROM session WHERE userId = ?").bind("vanished-user").run();
      await env.DB.prepare("DELETE FROM user WHERE id = ?").bind("vanished-user").run();

      const res = await SELF.fetch("https://klef.test/api/vault", {
        method: "POST",
        headers: {
          cookie: `${tokenCookie}; ${cacheCookie}`,
          "content-type": "application/json",
        },
        body: "{}",
      });
      expect(res.status).toBe(401);
      const cleared = res.headers.getSetCookie();
      expect(cleared.some((c) => c.includes("session_token=") && /Max-Age=0/i.test(c))).toBe(true);
    });
  });
});

// Deleting a passkey through Better Auth also drops its vault unlock wrap (FK
// cascade), so the plugin's delete is refused when that wrap is the vault's
// last way to unlock (unlock-methods.ts).
describe("passkey deletion and the last unlock method", () => {
  async function seedPasskey(id: string, userId: string) {
    await env.DB.prepare(
      `INSERT INTO passkey (id, name, publicKey, "userId", "credentialID", counter, deviceType, backedUp, createdAt)
       VALUES (?, 'Key', 'pk', ?, ?, 0, 'singleDevice', 0, ?)`,
    )
      .bind(id, userId, `cred-${id}`, new Date().toISOString())
      .run();
  }
  const WRAP = JSON.stringify({ v: 1, alg: "AES-GCM", nonce: "bm9uY2U=", ciphertext: "Y2lwaGVy" });

  async function vaultWith(userId: string, opts: { passphrase: boolean; unlockPasskeys: string[]; otherPasskeys?: string[] }) {
    await seedUser(userId);
    await env.DB.prepare(
      "INSERT INTO vault (user_id, kdf_params, wrapped_dek, wrapped_dek_recovery) VALUES (?, ?, ?, ?)",
    )
      .bind(userId, opts.passphrase ? '{"id":"argon2id","salt":"c2FsdA=="}' : null, opts.passphrase ? WRAP : null, WRAP)
      .run();
    for (const id of [...opts.unlockPasskeys, ...(opts.otherPasskeys ?? [])]) await seedPasskey(id, userId);
    for (const id of opts.unlockPasskeys) {
      await env.DB.prepare(
        "INSERT INTO vault_passkey (passkey_id, user_id, credential_id, prf_salt, wrapped_dek) VALUES (?, ?, ?, 'salt', ?)",
      )
        .bind(id, userId, `cred-${id}`, WRAP)
        .run();
    }
    const ctx = await createAuth(env).$context;
    const session = await ctx.internalAdapter.createSession(userId);
    return sessionCookie(session.token);
  }

  function deletePasskey(cookie: string, id: string) {
    return SELF.fetch("https://klef.test/api/auth/passkey/delete-passkey", {
      method: "POST",
      headers: { cookie, origin: "https://klef.test", "content-type": "application/json" },
      body: JSON.stringify({ id }),
    });
  }

  const exists = async (id: string) =>
    (await env.DB.prepare("SELECT 1 FROM passkey WHERE id = ?").bind(id).first()) !== null;

  it("refuses deleting the only unlock passkey of a vault with no passphrase", async () => {
    const cookie = await vaultWith("del-last", { passphrase: false, unlockPasskeys: ["del-last-pk"] });
    const res = await deletePasskey(cookie, "del-last-pk");
    expect(res.status).toBe(409);
    const body = (await res.json()) as { message?: string };
    expect(body.message).toContain("Add another passkey or a passphrase first");
    expect(await exists("del-last-pk")).toBe(true);
  });

  it("allows deleting a sign-in-only passkey beside it", async () => {
    const cookie = await vaultWith("del-signin", {
      passphrase: false,
      unlockPasskeys: ["del-signin-unlock"],
      otherPasskeys: ["del-signin-only"],
    });
    const res = await deletePasskey(cookie, "del-signin-only");
    expect(res.status).toBe(200);
    expect(await exists("del-signin-only")).toBe(false);
  });

  it("allows deleting an unlock passkey when another one unlocks", async () => {
    const cookie = await vaultWith("del-two", { passphrase: false, unlockPasskeys: ["del-two-a", "del-two-b"] });
    expect((await deletePasskey(cookie, "del-two-a")).status).toBe(200);
    expect(await exists("del-two-a")).toBe(false);
    expect((await deletePasskey(cookie, "del-two-b")).status).toBe(409);
  });

  it("allows deleting the only unlock passkey when there is a passphrase", async () => {
    const cookie = await vaultWith("del-pass", { passphrase: true, unlockPasskeys: ["del-pass-pk"] });
    expect((await deletePasskey(cookie, "del-pass-pk")).status).toBe(200);
    expect(await exists("del-pass-pk")).toBe(false);
  });
});
