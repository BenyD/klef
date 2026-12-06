import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { buildAuthOptions } from "./auth.ts";
import { ONE_ACCOUNT_MESSAGE, accountsLeft, assertCanCreateAccount } from "./self-host-accounts.ts";

const selfHosted = { ...env, KLEF_SELF_HOSTED: "true" };

async function users(n: number) {
  await env.DB.prepare("DELETE FROM user").run();
  const now = new Date().toISOString();
  for (let i = 0; i < n; i++) {
    await env.DB.prepare(
      "INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, 'U', ?, 0, ?, ?)",
    )
      .bind(`sh-${i}`, `sh-${i}@test.dev`, now, now)
      .run();
  }
}

describe("one account on a self-hosted server", () => {
  it("has no limit on klef.sh", async () => {
    await users(3);
    expect(await accountsLeft(env)).toBeNull();
    await expect(assertCanCreateAccount(env)).resolves.toBeUndefined();
  });

  it("lets the owner create the first account, and refuses a second", async () => {
    await users(0);
    expect(await accountsLeft(selfHosted)).toBe(1);
    await expect(assertCanCreateAccount(selfHosted)).resolves.toBeUndefined();

    await users(1);
    expect(await accountsLeft(selfHosted)).toBe(0);
    await expect(assertCanCreateAccount(selfHosted)).rejects.toThrow(ONE_ACCOUNT_MESSAGE);
  });

  it("never goes below zero on a server that already has more", async () => {
    await users(3);
    expect(await accountsLeft(selfHosted)).toBe(0);
  });

  it("runs the check before Better Auth creates any account", async () => {
    let called = 0;
    const options = buildAuthOptions({
      database: env.DB,
      secret: "x".repeat(32),
      baseURL: "https://klef.test",
      google: { clientId: "g", clientSecret: "g" },
      github: { clientId: "h", clientSecret: "h" },
      beforeCreateUser: async () => {
        called++;
      },
    });
    await options.databaseHooks!.user!.create!.before!({} as never, null as never);
    expect(called).toBe(1);
  });
});
