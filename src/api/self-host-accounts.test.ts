import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { buildAuthOptions } from "./auth.ts";
import { INVITE_ONLY_MESSAGE, assertCanCreateAccount, maySignUp, signupDomains } from "./self-host-accounts.ts";

const selfHosted = { ...env, KLEF_SELF_HOSTED: "true" } as Env;

async function users(n: number) {
  await env.DB.prepare("DELETE FROM workspace_invites").run();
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

/** A team owned by sh-0, with an invite for `email` that expires `inMs` from now. */
async function invited(email: string, inMs: number, acceptedBy: string | null = null) {
  const now = new Date();
  const team = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO workspaces (id, user_id, name, key_gen) VALUES (?, 'sh-0', 'Team', 1)").bind(team).run();
  await env.DB.prepare(
    `INSERT INTO workspace_invites (id, workspace_id, email, role, preset, grants, token_hash, invited_by, expires_at, created_at, accepted_by)
     VALUES (?, ?, ?, 'member', 'read', NULL, ?, 'sh-0', ?, ?, ?)`,
  )
    .bind(crypto.randomUUID(), team, email, crypto.randomUUID(), new Date(now.getTime() + inMs).toISOString(), now.toISOString(), acceptedBy)
    .run();
}

describe("who may sign up", () => {
  it("is anyone on klef.sh", async () => {
    await users(3);
    expect(await maySignUp(env, "stranger@example.com")).toBe(true);
    await expect(assertCanCreateAccount(env, "stranger@example.com")).resolves.toBeUndefined();
  });

  it("is the owner first on a self-hosted server, then nobody uninvited", async () => {
    await users(0);
    await expect(assertCanCreateAccount(selfHosted, "owner@example.com")).resolves.toBeUndefined();

    await users(1);
    expect(await maySignUp(selfHosted, "stranger@example.com")).toBe(false);
    await expect(assertCanCreateAccount(selfHosted, "stranger@example.com")).rejects.toThrow(INVITE_ONLY_MESSAGE);
    expect(await maySignUp(selfHosted, undefined)).toBe(false);
  });

  it("lets in an address with a pending invite, in any case, but not an expired or used one", async () => {
    await users(1);
    await invited("bob@example.com", 86_400_000);
    expect(await maySignUp(selfHosted, "Bob@Example.com")).toBe(true);

    await invited("late@example.com", -1000);
    expect(await maySignUp(selfHosted, "late@example.com")).toBe(false);

    await invited("used@example.com", 86_400_000, "sh-0");
    expect(await maySignUp(selfHosted, "used@example.com")).toBe(false);
  });

  it("lets in the domains KLEF_SIGNUP_DOMAINS lists", async () => {
    await users(1);
    const domains = { ...selfHosted, KLEF_SIGNUP_DOMAINS: " Acme.com, @acme.io ,," } as Env;
    expect(signupDomains(domains.KLEF_SIGNUP_DOMAINS)).toEqual(["acme.com", "acme.io"]);
    expect(await maySignUp(domains, "ann@acme.com")).toBe(true);
    expect(await maySignUp(domains, "ann@acme.io")).toBe(true);
    expect(await maySignUp(domains, "ann@notacme.com")).toBe(false);
    expect(await maySignUp(domains, "ann@acme.com.evil.test")).toBe(false);
  });

  it('lets in anyone when KLEF_SIGNUP is "open"', async () => {
    await users(2);
    expect(await maySignUp({ ...selfHosted, KLEF_SIGNUP: "open" } as Env, "anyone@example.com")).toBe(true);
  });

  it("hands the new account's email to the check before Better Auth creates it", async () => {
    const seen: (string | undefined)[] = [];
    const options = buildAuthOptions({
      database: env.DB,
      secret: "x".repeat(32),
      baseURL: "https://klef.test",
      google: { clientId: "g", clientSecret: "g" },
      github: { clientId: "h", clientSecret: "h" },
      beforeCreateUser: async (user) => {
        seen.push(user.email);
      },
    });
    await options.databaseHooks!.user!.create!.before!({ email: "new@example.com" } as never, null as never);
    expect(seen).toEqual(["new@example.com"]);
  });
});
