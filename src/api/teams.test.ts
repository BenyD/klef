import { SELF, env } from "cloudflare:test";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { keys } from "./keys.ts";
import { structure } from "./structure.ts";
import { teams } from "./teams.ts";
import { generateToken, hashToken, tokenDisplayPrefix } from "./access-token.ts";
import type { AuthKind, AuthVariables } from "./middleware.ts";
import { encryptBlob, importAesKey, randomBytes } from "../shared/crypto.ts";
import { generateUserKey, type UserKeypair, type UserKeyRecord } from "../shared/user-key.ts";
import { nextEnvKey, nextWorkspaceKey, openFromPerson, wrapToPerson } from "../shared/team-keys.ts";
import type { UserKeyResponse, VaultTree, WorkspaceKeysResponse } from "../shared/api-types.ts";
import type { Bytes } from "../shared/encoding.ts";

// Teams, the first slice: a team of one. Routes run behind a stub auth, as in
// structure.test.ts, with the auth kind and feature header settable so the
// old-CLI gate can be exercised; the real app's gates are checked via SELF.

function appFor(userId: string, authKind: AuthKind = "session") {
  const app = new Hono<{ Bindings: Env; Variables: AuthVariables }>();
  app.use("*", async (c, next) => {
    c.set("user", { id: userId, email: `${userId}@test.dev`, name: "Test" });
    c.set("sessionId", authKind === "session" ? "stub" : null);
    c.set("authKind", authKind);
    c.set("tokenId", null);
    await next();
  });
  app.route("/keys", keys);
  app.route("/", teams);
  app.route("/", structure);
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

async function seedToken(userId: string): Promise<string> {
  const token = generateToken();
  await env.DB.prepare(
    `INSERT INTO access_tokens (id, user_id, name, token_hash, prefix, created_at) VALUES (?, ?, 'cli', ?, ?, ?)`,
  )
    .bind(crypto.randomUUID(), userId, await hashToken(token), tokenDisplayPrefix(token), new Date().toISOString())
    .run();
  return token;
}

const json = (method: string, body: unknown, headers: Record<string, string> = {}) => ({
  method,
  headers: { "content-type": "application/json", ...headers },
  body: JSON.stringify(body),
});
const FEATURES = { "X-Klef-Features": "team-keys" };

interface Owner {
  app: ReturnType<typeof appFor>;
  userId: string;
  record: UserKeyRecord;
  keypair: UserKeypair;
}

async function ownerWithKey(userId: string): Promise<Owner> {
  await seedUser(userId);
  const app = appFor(userId);
  const { record, keypair } = await generateUserKey(await importAesKey(randomBytes(32)), userId);
  expect((await app.request("/keys/me", json("PUT", record), env)).status).toBe(201);
  return { app, userId, record, keypair };
}

/** Create a team with a real workspace key; returns its id and the key. */
async function createTeam(owner: Owner, name = "Acme") {
  const member = { userId: owner.userId, publicJwk: owner.keypair.publicJwk, fingerprint: owner.keypair.fingerprint };
  const id = crypto.randomUUID();
  const ws = await nextWorkspaceKey({ workspaceId: id, sender: owner.keypair, admins: [member] });
  const res = await owner.app.request("/workspaces", json("POST", { name, team: { id, wrappedKey: ws.wraps[0]!.wrap } }), env);
  expect(res.status).toBe(201);
  const body = (await res.json()) as { id: string };
  return { id: body.id, workspace: { gen: 1, key: ws.key } };
}

async function teamProjectWithFile(owner: Owner, wsId: string, environment: string | null = "development") {
  const projectId = ((await (await owner.app.request("/projects", json("POST", { workspaceId: wsId, name: "api" }), env)).json()) as { id: string }).id;
  const fileId = ((await (await owner.app.request("/files", json("POST", { projectId, name: ".env", environment }), env)).json()) as { id: string }).id;
  return { projectId, fileId };
}

async function addEnvKey(owner: Owner, wsId: string, projectId: string, workspace: { gen: number; key: Bytes }, environment: string) {
  const { generation, key } = await nextEnvKey({
    workspaceId: wsId,
    projectId,
    environment,
    workspace,
    sender: owner.keypair,
    grantees: [],
  });
  const res = await owner.app.request(
    `/projects/${projectId}/env-keys`,
    json("POST", { environment, gen: 1, workspaceGen: workspace.gen, adminWrapped: generation.adminWrapped }),
    env,
  );
  return { res, key };
}

describe("sharing keypairs", () => {
  it("are created once, returned to their owner, and never replaced through this route", async () => {
    await seedUser("k1");
    const app = appFor("k1");
    expect(((await (await app.request("/keys/me", {}, env)).json()) as UserKeyResponse).key).toBeNull();

    const { record } = await generateUserKey(await importAesKey(randomBytes(32)), "k1");
    expect((await app.request("/keys/me", json("PUT", record), env)).status).toBe(201);
    const got = ((await (await app.request("/keys/me", {}, env)).json()) as UserKeyResponse).key!;
    expect(got.fingerprint).toBe(record.fingerprint);
    expect(got.privateWrapped).toEqual(record.privateWrapped);
    expect(got.pins).toBeNull();

    const { record: second } = await generateUserKey(await importAesKey(randomBytes(32)), "k1");
    expect((await app.request("/keys/me", json("PUT", second), env)).status).toBe(409);
  });

  it("refuse a fingerprint that does not match the key, and a key already used by someone else", async () => {
    await seedUser("k2");
    await seedUser("k3");
    const { record } = await generateUserKey(await importAesKey(randomBytes(32)), "k2");
    const bad = { ...record, fingerprint: "00".repeat(16) };
    expect((await appFor("k2").request("/keys/me", json("PUT", bad), env)).status).toBe(400);
    expect((await appFor("k2").request("/keys/me", json("PUT", record), env)).status).toBe(201);
    expect((await appFor("k3").request("/keys/me", json("PUT", record), env)).status).toBe(400);
  });

  it("store pins, and the real app keeps pins browser-only", async () => {
    const owner = await ownerWithKey("k4");
    const pins = { v: 1, alg: "AES-GCM", nonce: "AAAAAAAAAAAAAAAA", ciphertext: "AAAA" };
    expect((await owner.app.request("/keys/me/pins", json("PUT", { pins }), env)).status).toBe(200);

    const token = await seedToken("k4");
    const auth = { Authorization: `Bearer ${token}` };
    expect((await SELF.fetch("https://klef.test/api/keys/me", { headers: auth })).status).toBe(200);
    expect((await SELF.fetch("https://klef.test/api/keys/me/pins", json("PUT", { pins }, auth))).status).toBe(403);
    expect((await SELF.fetch("https://klef.test/api/keys/me")).status).toBe(401);
  });
});

describe("creating a team", () => {
  it("needs a sharing key and a workspace key wrapped by the creator", async () => {
    await seedUser("t1");
    const app = appFor("t1");
    const { keypair } = await generateUserKey(await importAesKey(randomBytes(32)), "t1");
    const self = { userId: "t1", publicJwk: keypair.publicJwk, fingerprint: keypair.fingerprint };
    const id = crypto.randomUUID();
    const wrap = await wrapToPerson(randomBytes(32), { kind: "workspace", workspaceId: id }, 1, keypair, self);

    // No key on file yet.
    expect((await app.request("/workspaces", json("POST", { name: "Acme", team: { id, wrappedKey: wrap } }), env)).status).toBe(409);

    const owner = await ownerWithKey("t2");
    // Not a wrap, the wrong generation, or wrapped by someone else.
    for (const wrappedKey of [{}, { ...wrap, gen: 2 }, wrap]) {
      expect((await owner.app.request("/workspaces", json("POST", { name: "Acme", team: { id, wrappedKey } }), env)).status).toBe(400);
    }
    // A bad id, or one already taken.
    const own = await wrapToPerson(randomBytes(32), { kind: "workspace", workspaceId: id }, 1, owner.keypair, {
      publicJwk: owner.keypair.publicJwk,
      fingerprint: owner.keypair.fingerprint,
    });
    expect((await owner.app.request("/workspaces", json("POST", { name: "Acme", team: { id: "nope", wrappedKey: own } }), env)).status).toBe(400);
    const taken = ((await (await owner.app.request("/workspaces", json("POST", { name: "Mine" }), env)).json()) as { id: string }).id;
    expect((await owner.app.request("/workspaces", json("POST", { name: "Acme", team: { id: taken, wrappedKey: own } }), env)).status).toBe(409);
  });

  it("makes the creator its owner and shows it in the tree", async () => {
    const owner = await ownerWithKey("t3");
    const first = await createTeam(owner, "Acme");
    await createTeam(owner, "Beta");

    const tree = (await (await owner.app.request("/tree", {}, env)).json()) as VaultTree;
    const acme = tree.workspaces.find((w) => w.id === first.id)!;
    expect(acme.team).toEqual({ keyGen: 1, role: "owner", members: 1 });

    const keysRes = (await (await owner.app.request(`/workspaces/${first.id}/keys`, {}, env)).json()) as WorkspaceKeysResponse;
    expect(keysRes.workspace?.gen).toBe(1);
    expect(keysRes.workspace?.wrap.sender).toBe(owner.record.fingerprint);
    expect(keysRes.envKeys).toEqual([]);

    // What the server hands back opens to the key the owner made.
    const self = { publicJwk: owner.keypair.publicJwk, fingerprint: owner.keypair.fingerprint };
    const opened = await openFromPerson(keysRes.workspace!.wrap, { kind: "workspace", workspaceId: first.id }, 1, owner.keypair, self);
    expect(opened).toEqual(first.workspace.key);
  });

  it("is browser-only", async () => {
    const owner = await ownerWithKey("t4");
    const self = { userId: "t4", publicJwk: owner.keypair.publicJwk, fingerprint: owner.keypair.fingerprint };
    const id = crypto.randomUUID();
    const ws = await nextWorkspaceKey({ workspaceId: id, sender: owner.keypair, admins: [self] });
    const res = await appFor("t4", "token").request(
      "/workspaces",
      json("POST", { name: "Acme", team: { id, wrappedKey: ws.wraps[0]!.wrap } }, FEATURES),
      env,
    );
    expect(res.status).toBe(403);
  });

  it("counts as one of the owner's workspaces, and the last one stays", async () => {
    const owner = await ownerWithKey("t5");
    const personal = ((await (await owner.app.request("/workspaces", json("POST", { name: "Mine" }), env)).json()) as { id: string }).id;
    const team = await createTeam(owner, "Acme");
    expect((await owner.app.request(`/workspaces/${personal}`, { method: "DELETE" }, env)).status).toBe(200);
    expect((await owner.app.request(`/workspaces/${team.id}`, { method: "DELETE" }, env)).status).toBe(409);
  });

  it("is deleted only once its owner is alone in it", async () => {
    const owner = await ownerWithKey("t5b");
    await owner.app.request("/workspaces", json("POST", { name: "Mine" }), env);
    const team = await createTeam(owner, "Acme");
    for (const id of ["t5b-1", "t5b-2"]) {
      await seedUser(id);
      await env.DB.prepare("INSERT INTO workspace_members (workspace_id, user_id, role, preset, created_at) VALUES (?, ?, 'member', 'developer', ?)")
        .bind(team.id, id, new Date().toISOString())
        .run();
    }
    const tree = (await (await owner.app.request("/tree", {}, env)).json()) as VaultTree;
    expect(tree.workspaces.find((w) => w.id === team.id)!.team?.members).toBe(3);

    const refused = await owner.app.request(`/workspaces/${team.id}`, { method: "DELETE" }, env);
    expect(refused.status).toBe(409);
    expect(((await refused.json()) as { error: string }).error).toBe("Remove the 2 other people before deleting it.");

    await env.DB.prepare("DELETE FROM workspace_members WHERE workspace_id = ? AND user_id = 't5b-1'").bind(team.id).run();
    const one = await owner.app.request(`/workspaces/${team.id}`, { method: "DELETE" }, env);
    expect(((await one.json()) as { error: string }).error).toBe("Remove the other person before deleting it.");

    await env.DB.prepare("DELETE FROM workspace_members WHERE workspace_id = ? AND user_id = 't5b-2'").bind(team.id).run();
    expect((await owner.app.request(`/workspaces/${team.id}`, { method: "DELETE" }, env)).status).toBe(200);
  });

  it("keeps a member's own workspace names off the team's URL", async () => {
    const owner = await ownerWithKey("t8");
    const team = await createTeam(owner, "Acme");
    const memberId = "t8-1";
    await seedUser(memberId);
    await env.DB.prepare("INSERT INTO workspace_members (workspace_id, user_id, role, preset, created_at) VALUES (?, ?, 'member', 'developer', ?)")
      .bind(team.id, memberId, new Date().toISOString())
      .run();
    const member = appFor(memberId);

    const clash = await member.request("/workspaces", json("POST", { name: "acme!" }), env);
    expect(clash.status).toBe(400);
    expect(((await clash.json()) as { error: string }).error).toBe("A workspace with a similar name already exists");
    const mine = await member.request("/workspaces", json("POST", { name: "Mine" }), env);
    expect(mine.status).toBe(201);
    const mineId = ((await mine.json()) as { id: string }).id;
    expect((await member.request(`/workspaces/${mineId}`, json("PATCH", { name: "ACME" }), env)).status).toBe(400);

    // Someone outside the team can still use the name.
    await seedUser("t8-2");
    expect((await appFor("t8-2").request("/workspaces", json("POST", { name: "Acme" }), env)).status).toBe(201);
  });

  it("hides other people's teams", async () => {
    const owner = await ownerWithKey("t6");
    const team = await createTeam(owner);
    await seedUser("t7");
    expect((await appFor("t7").request(`/workspaces/${team.id}/keys`, {}, env)).status).toBe(404);
  });
});

describe("environment keys and team versions", () => {
  it("lets the owner add a key per environment, once", async () => {
    const owner = await ownerWithKey("e1");
    const team = await createTeam(owner);
    const { projectId } = await teamProjectWithFile(owner, team.id);

    expect((await addEnvKey(owner, team.id, projectId, team.workspace, "development")).res.status).toBe(201);
    expect((await addEnvKey(owner, team.id, projectId, team.workspace, "")).res.status).toBe(201);
    const again = await addEnvKey(owner, team.id, projectId, team.workspace, "development");
    expect(again.res.status).toBe(409);

    const keysRes = (await (await owner.app.request(`/workspaces/${team.id}/keys`, {}, env)).json()) as WorkspaceKeysResponse;
    expect(keysRes.envKeys.map((k) => k.environment).sort()).toEqual(["", "development"]);
    expect(keysRes.envKeys[0]!.gens).toHaveLength(1);
    expect(keysRes.envKeys[0]!.gens[0]!.prevWrapped).toBeNull();
  });

  it("refuses a malformed key, an unnormalised label, a stale workspace generation, and projects outside a team", async () => {
    const owner = await ownerWithKey("e2");
    const team = await createTeam(owner);
    const { projectId } = await teamProjectWithFile(owner, team.id);
    const { generation } = await nextEnvKey({
      workspaceId: team.id,
      projectId,
      environment: "production",
      workspace: team.workspace,
      sender: owner.keypair,
      grantees: [],
    });
    const send = (body: Record<string, unknown>) =>
      owner.app.request(`/projects/${projectId}/env-keys`, json("POST", { environment: "production", gen: 1, workspaceGen: 1, adminWrapped: generation.adminWrapped, ...body }), env);
    expect((await send({ adminWrapped: {} })).status).toBe(400);
    expect((await send({ gen: 2 })).status).toBe(400);
    expect((await send({ environment: "Production" })).status).toBe(400);
    expect((await send({ environment: "bad\nlabel" })).status).toBe(400);
    expect((await send({ workspaceGen: 2 })).status).toBe(409);

    const ws = ((await (await owner.app.request("/workspaces", json("POST", { name: "Mine" }), env)).json()) as { id: string }).id;
    const personal = ((await (await owner.app.request("/projects", json("POST", { workspaceId: ws, name: "p" }), env)).json()) as { id: string }).id;
    expect((await owner.app.request(`/projects/${personal}/env-keys`, json("POST", { environment: "", gen: 1, workspaceGen: 1, adminWrapped: generation.adminWrapped }), env)).status).toBe(404);
  });

  it("stores team versions under the named key generation, and refuses a missing or stale one", async () => {
    const owner = await ownerWithKey("e3");
    const team = await createTeam(owner);
    const { projectId, fileId } = await teamProjectWithFile(owner, team.id, "development");
    const blob = await encryptBlob(await importAesKey(randomBytes(32)), "A=1\n");
    const push = (body: Record<string, unknown>) => owner.app.request(`/files/${fileId}/versions`, json("POST", { blob, ...body }), env);

    // No key for this environment yet.
    const none = await push({ keyGen: 1 });
    expect(none.status).toBe(409);
    expect(((await none.json()) as { code: string }).code).toBe("no_env_key");

    await addEnvKey(owner, team.id, projectId, team.workspace, "development");
    expect((await push({})).status).toBe(400);
    const stale = await push({ keyGen: 2 });
    expect(stale.status).toBe(409);
    expect(((await stale.json()) as { code: string }).code).toBe("key_rotated");
    expect((await push({ keyGen: 1 })).status).toBe(201);

    const current = (await (await owner.app.request(`/files/${fileId}/current`, {}, env)).json()) as {
      version: { keyScope: string; keyGen: number; blob: unknown };
    };
    expect(current.version.keyGen).toBe(1);
    expect(current.version.keyScope).toMatch(/[0-9a-f-]{36}/);
    expect(current.version.blob).toEqual(blob);
  });

  it("keeps personal versions on the account key, and refuses a key generation for them", async () => {
    const owner = await ownerWithKey("e4");
    const ws = ((await (await owner.app.request("/workspaces", json("POST", { name: "Mine" }), env)).json()) as { id: string }).id;
    const { fileId } = await teamProjectWithFile(owner, ws);
    const blob = await encryptBlob(await importAesKey(randomBytes(32)), "A=1\n");
    expect((await owner.app.request(`/files/${fileId}/versions`, json("POST", { blob, keyGen: 1 }), env)).status).toBe(400);
    expect((await owner.app.request(`/files/${fileId}/versions`, json("POST", { blob }), env)).status).toBe(201);
    const current = (await (await owner.app.request(`/files/${fileId}/current`, {}, env)).json()) as {
      version: { keyScope: null; keyGen: null };
    };
    expect(current.version.keyScope).toBeNull();
    expect(current.version.keyGen).toBeNull();
  });

  it("will not relabel a team file with history, or move a project into or out of a team", async () => {
    const owner = await ownerWithKey("e5");
    const team = await createTeam(owner);
    const { projectId, fileId } = await teamProjectWithFile(owner, team.id, "development");
    await addEnvKey(owner, team.id, projectId, team.workspace, "development");
    const blob = await encryptBlob(await importAesKey(randomBytes(32)), "A=1\n");
    await owner.app.request(`/files/${fileId}/versions`, json("POST", { blob, keyGen: 1 }), env);

    expect((await owner.app.request(`/files/${fileId}`, json("PATCH", { environment: "production" }), env)).status).toBe(409);
    expect((await owner.app.request(`/files/${fileId}`, json("PATCH", { name: ".env.dev" }), env)).status).toBe(200);
    expect((await owner.app.request(`/files/${fileId}`, json("PATCH", { environment: "development" }), env)).status).toBe(200);

    const ws = ((await (await owner.app.request("/workspaces", json("POST", { name: "Mine" }), env)).json()) as { id: string }).id;
    expect((await owner.app.request(`/projects/${projectId}`, json("PATCH", { workspaceId: ws }), env)).status).toBe(409);
    const personal = ((await (await owner.app.request("/projects", json("POST", { workspaceId: ws, name: "p" }), env)).json()) as { id: string }).id;
    expect((await owner.app.request(`/projects/${personal}`, json("PATCH", { workspaceId: team.id }), env)).status).toBe(409);
  });

  describe("renaming a file", () => {
    const rename = (owner: Owner, fileId: string, body: unknown) =>
      owner.app.request(`/files/${fileId}`, json("PATCH", body), env);
    const stored = (fileId: string) =>
      env.DB.prepare("SELECT name, environment FROM env_files WHERE id = ?").bind(fileId).first<{ name: string; environment: string | null }>();
    async function addVersion(owner: Owner, fileId: string, keyGen?: number) {
      const blob = await encryptBlob(await importAesKey(randomBytes(32)), "A=1\n");
      const res = await owner.app.request(`/files/${fileId}/versions`, json("POST", { blob, keyGen }), env);
      expect(res.status).toBe(201);
    }

    it("labels an unlabelled team file without history by its new name", async () => {
      const owner = await ownerWithKey("rn1");
      const team = await createTeam(owner);
      const { fileId } = await teamProjectWithFile(owner, team.id, null);

      expect((await rename(owner, fileId, { name: "secrets.env" })).status).toBe(200);
      expect(await stored(fileId)).toEqual({ name: "secrets.env", environment: null });
      expect((await rename(owner, fileId, { name: ".env.production" })).status).toBe(200);
      expect(await stored(fileId)).toEqual({ name: ".env.production", environment: "production" });
    });

    it("refuses a name that implies an environment once an unlabelled team file has history", async () => {
      const owner = await ownerWithKey("rn2");
      const team = await createTeam(owner);
      const { projectId, fileId } = await teamProjectWithFile(owner, team.id, null);
      await addEnvKey(owner, team.id, projectId, team.workspace, "");
      await addVersion(owner, fileId, 1);

      const refused = await rename(owner, fileId, { name: ".env.production" });
      expect(refused.status).toBe(409);
      expect(((await refused.json()) as { error: string }).error).toMatch(/production.*new file/);
      expect(await stored(fileId)).toEqual({ name: ".env", environment: null });

      // A name that implies nothing leaves it under the key it has.
      expect((await rename(owner, fileId, { name: "secrets.env" })).status).toBe(200);
      expect(await stored(fileId)).toEqual({ name: "secrets.env", environment: null });
    });

    it("keeps an explicit label, with or without history", async () => {
      const owner = await ownerWithKey("rn3");
      const team = await createTeam(owner);
      const { projectId, fileId } = await teamProjectWithFile(owner, team.id, "development");
      expect((await rename(owner, fileId, { name: ".env.staging" })).status).toBe(200);
      expect(await stored(fileId)).toEqual({ name: ".env.staging", environment: "development" });

      await addEnvKey(owner, team.id, projectId, team.workspace, "development");
      await addVersion(owner, fileId, 1);
      expect((await rename(owner, fileId, { name: ".env.production" })).status).toBe(200);
      expect(await stored(fileId)).toEqual({ name: ".env.production", environment: "development" });
    });

    it("leaves a personal file's label alone, with or without history", async () => {
      const owner = await ownerWithKey("rn4");
      const ws = ((await (await owner.app.request("/workspaces", json("POST", { name: "Mine" }), env)).json()) as { id: string }).id;
      const { fileId } = await teamProjectWithFile(owner, ws, null);
      expect((await rename(owner, fileId, { name: ".env.staging" })).status).toBe(200);
      expect(await stored(fileId)).toEqual({ name: ".env.staging", environment: null });

      await addVersion(owner, fileId);
      expect((await rename(owner, fileId, { name: ".env.production" })).status).toBe(200);
      expect(await stored(fileId)).toEqual({ name: ".env.production", environment: null });
    });
  });
});

describe("clients from before teams", () => {
  it("do not see teams, and get 426 instead of a team's ciphertext", async () => {
    const owner = await ownerWithKey("l1");
    const team = await createTeam(owner);
    const { projectId, fileId } = await teamProjectWithFile(owner, team.id);
    await addEnvKey(owner, team.id, projectId, team.workspace, "development");

    const legacy = appFor("l1", "token");
    const tree = (await (await legacy.request("/tree", {}, env)).json()) as VaultTree;
    expect(tree.workspaces.find((w) => w.id === team.id)).toBeUndefined();
    for (const path of [`/files/${fileId}/current`, `/files/${fileId}/versions`, `/workspaces/${team.id}/keys`]) {
      expect((await legacy.request(path, {}, env)).status).toBe(426);
    }

    // The same token with the feature header is a current CLI.
    const current = (await (await legacy.request("/tree", { headers: FEATURES }, env)).json()) as VaultTree;
    expect(current.workspaces.find((w) => w.id === team.id)?.team?.role).toBe("owner");
    expect((await legacy.request(`/files/${fileId}/current`, { headers: FEATURES }, env)).status).toBe(200);
  });
});

describe("account deletion", () => {
  it("removes keys, teams, members and environment keys", async () => {
    const owner = await ownerWithKey("w1");
    const team = await createTeam(owner);
    const { projectId } = await teamProjectWithFile(owner, team.id);
    await addEnvKey(owner, team.id, projectId, team.workspace, "development");

    await env.DB.prepare("DELETE FROM user WHERE id = ?").bind("w1").run();
    const left = await env.DB.prepare(
      `SELECT
        (SELECT COUNT(*) FROM user_keys WHERE user_id = ?1) +
        (SELECT COUNT(*) FROM workspace_members WHERE user_id = ?1) +
        (SELECT COUNT(*) FROM env_keys WHERE project_id = ?2) +
        (SELECT COUNT(*) FROM env_key_gens g JOIN env_keys k ON k.id = g.env_key_id WHERE k.project_id = ?2) +
        (SELECT COUNT(*) FROM env_key_gens WHERE env_key_id NOT IN (SELECT id FROM env_keys)) +
        (SELECT COUNT(*) FROM workspace_events WHERE workspace_id = ?3) +
        (SELECT COUNT(*) FROM workspace_invites WHERE workspace_id = ?3) +
        (SELECT COUNT(*) FROM env_grants WHERE workspace_id = ?3) AS n`,
    )
      .bind("w1", projectId, team.id)
      .first<{ n: number }>();
    expect(left?.n).toBe(0);
  });
});
