import { env } from "cloudflare:test";
import { Hono } from "hono";
import { afterEach, describe, expect, it } from "vitest";
import { keys } from "./keys.ts";
import { members } from "./members.ts";
import { raceEnv } from "./race-env.ts";
import { structure } from "./structure.ts";
import { teams } from "./teams.ts";
import type { AuthKind, AuthVariables } from "./middleware.ts";
import { prepareAccountDeletion } from "./team-access.ts";
import { setMailTransport, type Outgoing } from "./mail.ts";
import { decryptBlob, encryptBlob, importAesKey, randomBytes } from "../shared/crypto.ts";
import { generateUserKey, type UserKeypair } from "../shared/user-key.ts";
import {
  envKeyAtGen,
  nextEnvKey,
  nextWorkspaceKey,
  openEnvKeyAsAdmin,
  openFromPerson,
  planRotation,
  wrapToPerson,
  type Member,
} from "../shared/team-keys.ts";
import type {
  PendingWraps,
  TeamMembersResponse,
  VaultTree,
  WorkspaceKeysResponse,
} from "../shared/api-types.ts";
import type { Bytes } from "../shared/encoding.ts";

// Teams with more than one person, end to end against real D1 and real
// crypto: what the server stores is exactly what the clients need to open
// what they were granted, and nothing for what they were not.

function appFor(userId: string, authKind: AuthKind = "session") {
  const app = new Hono<{ Bindings: Env; Variables: AuthVariables }>();
  app.use("*", async (c, next) => {
    c.set("user", { id: userId, email: `${userId}@test.dev`, name: userId });
    c.set("sessionId", authKind === "session" ? "stub" : null);
    c.set("authKind", authKind);
    c.set("tokenId", null);
    await next();
  });
  app.route("/keys", keys);
  app.route("/", teams);
  app.route("/", members);
  app.route("/", structure);
  return app;
}

const json = (method: string, body: unknown) => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

interface Person {
  id: string;
  app: ReturnType<typeof appFor>;
  keypair: UserKeypair;
  member: Member;
}

async function person(id: string): Promise<Person> {
  const now = new Date().toISOString();
  await env.DB.prepare("INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, ?, ?, 1, ?, ?)")
    .bind(id, id, `${id}@test.dev`, now, now)
    .run();
  const app = appFor(id);
  const { record, keypair } = await generateUserKey(await importAesKey(randomBytes(32)), id);
  expect((await app.request("/keys/me", json("PUT", record), env)).status).toBe(201);
  return { id, app, keypair, member: { userId: id, publicJwk: keypair.publicJwk, fingerprint: keypair.fingerprint } };
}

async function body<T>(res: Response | Promise<Response>): Promise<T> {
  return (await (await res).json()) as T;
}

/** A team with one project and keyed development and production files, each with a version. */
async function setup(prefix: string) {
  const owner = await person(`${prefix}-owner`);
  const teamId = crypto.randomUUID();
  const ws = await nextWorkspaceKey({ workspaceId: teamId, sender: owner.keypair, admins: [owner.member] });
  expect((await owner.app.request("/workspaces", json("POST", { name: `${prefix} team`, team: { id: teamId, wrappedKey: ws.wraps[0]!.wrap } }), env)).status).toBe(201);
  const workspace = { gen: 1, key: ws.key };

  const projectId = (await body<{ id: string }>(owner.app.request("/projects", json("POST", { workspaceId: teamId, name: "api" }), env))).id;
  const files: Record<string, { fileId: string; key: Bytes; text: string }> = {};
  for (const environment of ["development", "production"]) {
    const fileId = (await body<{ id: string }>(owner.app.request("/files", json("POST", { projectId, name: `.env.${environment}`, environment }), env))).id;
    const { generation, key } = await nextEnvKey({ workspaceId: teamId, projectId, environment, workspace, sender: owner.keypair, grantees: [] });
    expect(
      (await owner.app.request(`/projects/${projectId}/env-keys`, json("POST", { environment, gen: 1, workspaceGen: 1, adminWrapped: generation.adminWrapped }), env)).status,
    ).toBe(201);
    const text = `# ${environment}\nSECRET=${environment}-value\n`;
    const blob = await encryptBlob(await importAesKey(key), text);
    expect((await owner.app.request(`/files/${fileId}/versions`, json("POST", { blob, keyGen: 1 }), env)).status).toBe(201);
    files[environment] = { fileId, key, text };
  }
  return { owner, teamId, workspace, projectId, files };
}

async function invite(from: Person, teamId: string, to: string, role: "admin" | "member", preset: string, grants?: unknown) {
  const res = await from.app.request(`/workspaces/${teamId}/invites`, json("POST", { emails: [`${to}@test.dev`], role, preset, grants }), env);
  expect(res.status).toBe(201);
  return (await body<{ invites: { token: string }[] }>(res)).invites[0]!.token;
}

/** The owner's client doing what /pending asks: wrap every key someone is waiting for. */
async function fillPending(admin: Person, teamId: string, workspace: { gen: number; key: Bytes }, envKeys: Record<string, Bytes>, projectId: string) {
  const pending = await body<PendingWraps>(admin.app.request(`/workspaces/${teamId}/pending`, {}, env));
  const workspaceWraps = [];
  for (const a of pending.admins) {
    workspaceWraps.push({ userId: a.userId, wrap: await wrapToPerson(workspace.key, { kind: "workspace", workspaceId: teamId }, workspace.gen, admin.keypair, a) });
  }
  const grantWraps = [];
  for (const g of pending.grants) {
    const scope = { kind: "env" as const, workspaceId: teamId, projectId, environment: g.environment };
    grantWraps.push({ userId: g.userId, projectId: g.projectId, environment: g.environment, wrap: await wrapToPerson(envKeys[g.environment]!, scope, g.gen, admin.keypair, g) });
  }
  const res = await admin.app.request(`/workspaces/${teamId}/wraps`, json("PUT", { workspace: workspaceWraps, grants: grantWraps }), env);
  expect(res.status).toBe(200);
  return pending;
}

describe("a developer joins a team", () => {
  it("can read and write development, and cannot even see production's key", async () => {
    const { owner, teamId, workspace, projectId, files } = await setup("dev");
    const bob = await person("dev-bob");
    const token = await invite(owner, teamId, "dev-bob", "member", "developer");

    const preview = await body<{ workspaceName: string; emailMatches: boolean }>(bob.app.request(`/invites/${token}`, {}, env));
    expect(preview).toMatchObject({ workspaceName: "dev team", emailMatches: true });
    // Someone else signed in cannot use Bob's invite.
    const eve = await person("dev-eve");
    expect((await eve.app.request(`/invites/${token}/accept`, { method: "POST" }, env)).status).toBe(403);
    expect((await bob.app.request(`/invites/${token}/accept`, { method: "POST" }, env)).status).toBe(200);
    // An invite works once.
    expect((await bob.app.request(`/invites/${token}`, {}, env)).status).toBe(404);
    // Bob's own retry, after an answer lost on the way, is told he is in; nobody else can use it.
    expect(await body(bob.app.request(`/invites/${token}/accept`, { method: "POST" }, env))).toEqual({ ok: true, workspaceId: teamId });
    expect((await eve.app.request(`/invites/${token}/accept`, { method: "POST" }, env)).status).toBe(404);

    // Before an admin's client wraps anything, Bob sees names but no keys.
    const tree = await body<VaultTree>(bob.app.request("/tree", {}, env));
    const files_ = tree.workspaces.find((w) => w.id === teamId)!.projects[0]!.files;
    expect(tree.workspaces.find((w) => w.id === teamId)!.team?.role).toBe("member");
    expect(files_.find((f) => f.environment === "development")!.access).toBe("write");
    expect(files_.find((f) => f.environment === "production")).toMatchObject({ access: "none", currentVersionId: null });
    expect((await body<WorkspaceKeysResponse>(bob.app.request(`/workspaces/${teamId}/keys`, {}, env))).envKeys).toEqual([]);

    // The owner's client wraps what Bob is owed: development only.
    const pending = await fillPending(owner, teamId, workspace, { development: files.development!.key, production: files.production!.key }, projectId);
    expect(pending.grants.map((g) => `${g.userId}:${g.environment}`)).toEqual(["dev-bob:development"]);

    const bobKeys = await body<WorkspaceKeysResponse>(bob.app.request(`/workspaces/${teamId}/keys`, {}, env));
    expect(bobKeys.workspace).toBeNull();
    expect(bobKeys.envKeys.map((k) => k.environment)).toEqual(["development"]);
    const dev = bobKeys.envKeys[0]!;
    expect(dev.gens[0]!.adminWrapped).toBeNull();
    const sender = { publicJwk: bobKeys.senders[dev.grant!.wrap.sender]!, fingerprint: dev.grant!.wrap.sender };
    const devKey = await openFromPerson(dev.grant!.wrap, { kind: "env", workspaceId: teamId, projectId, environment: "development" }, 1, bob.keypair, sender);
    const current = await body<{ version: { blob: never } }>(bob.app.request(`/files/${files.development!.fileId}/current`, {}, env));
    expect(await decryptBlob(await importAesKey(devKey), current.version.blob)).toBe(files.development!.text);

    // Production stays out of reach, and Bob can push to development.
    expect((await bob.app.request(`/files/${files.production!.fileId}/current`, {}, env)).status).toBe(404);
    const blob = await encryptBlob(await importAesKey(devKey), "SECRET=from-bob\n");
    expect((await bob.app.request(`/files/${files.development!.fileId}/versions`, json("POST", { blob, keyGen: 1 }), env)).status).toBe(201);
    expect((await bob.app.request(`/files/${files.production!.fileId}/versions`, json("POST", { blob, keyGen: 1 }), env)).status).toBe(404);

    // Members use projects; they do not reshape them or invite people.
    expect((await bob.app.request(`/projects/${projectId}`, json("PATCH", { name: "renamed" }), env)).status).toBe(404);
    expect((await bob.app.request(`/files/${files.development!.fileId}`, { method: "DELETE" }, env)).status).toBe(404);
    expect((await bob.app.request(`/workspaces/${teamId}/invites`, json("POST", { emails: ["x@test.dev"], role: "member", preset: "read" }), env)).status).toBe(403);
    expect((await bob.app.request(`/workspaces/${teamId}/pending`, {}, env)).status).toBe(404);

    // Bob sees who is in the team, but not their grants or the invites.
    const list = await body<TeamMembersResponse>(bob.app.request(`/workspaces/${teamId}/members`, {}, env));
    expect(list.members.map((m) => m.userId).sort()).toEqual(["dev-bob", "dev-owner"]);
    expect(list.members[0]!.grants).toBeUndefined();
    expect(list.invites).toBeUndefined();
  });

  it("loses write when moved to read only, and the right keys rotate when he leaves", async () => {
    const { owner, teamId, workspace, projectId, files } = await setup("ro");
    const bob = await person("ro-bob");
    await bob.app.request(`/invites/${await invite(owner, teamId, "ro-bob", "member", "developer")}/accept`, { method: "POST" }, env);
    const envKeys = { development: files.development!.key, production: files.production!.key };
    await fillPending(owner, teamId, workspace, envKeys, projectId);

    const changed = await owner.app.request(`/workspaces/${teamId}/members/ro-bob`, json("PATCH", { preset: "read" }), env);
    expect(await changed.json()).toMatchObject({ rotate: { workspace: false, envKeys: [] } });
    const blob = await encryptBlob(await importAesKey(files.development!.key), "X=1\n");
    const ro = await bob.app.request(`/files/${files.development!.fileId}/versions`, json("POST", { blob, keyGen: 1 }), env);
    expect(ro.status).toBe(403);
    expect(((await ro.json()) as { code: string }).code).toBe("read_only");

    // Bob leaves. He held development's key, so exactly that is due.
    const left = await bob.app.request(`/workspaces/${teamId}/members/ro-bob`, { method: "DELETE" }, env);
    expect(await left.json()).toMatchObject({ rotate: { workspace: false, envKeys: [{ projectId, environment: "development" }] } });
    expect((await bob.app.request(`/files/${files.development!.fileId}/current`, {}, env)).status).toBe(404);
    const pending = await body<PendingWraps>(owner.app.request(`/workspaces/${teamId}/pending`, {}, env));
    expect(pending.rotationDue).toEqual({ workspace: false, envKeys: [{ projectId, environment: "development" }] });

    // A rotation that skips what is due is refused; the complete one lands.
    const { plan: wrongPlan } = await planRotation({
      workspaceId: teamId, sender: owner.keypair, workspace, rotateWorkspace: false, admins: [owner.member],
      envKeys: [{ projectId, environment: "production", gen: 1, key: files.production!.key, grantees: [] }],
    });
    expect((await owner.app.request(`/workspaces/${teamId}/rotate`, json("POST", wrongPlan), env)).status).toBe(409);

    const { plan, envKeys: rotated } = await planRotation({
      workspaceId: teamId, sender: owner.keypair, workspace, rotateWorkspace: false, admins: [owner.member],
      envKeys: [{ projectId, environment: "development", gen: 1, key: files.development!.key, grantees: [] }],
    });
    expect((await owner.app.request(`/workspaces/${teamId}/rotate`, json("POST", plan), env)).status).toBe(200);
    // Replaying the same rotation is a stale generation.
    expect((await owner.app.request(`/workspaces/${teamId}/rotate`, json("POST", plan), env)).status).toBe(400);

    // Writes on the old generation are refused; the owner still reads history.
    const stale = await owner.app.request(`/files/${files.development!.fileId}/versions`, json("POST", { blob, keyGen: 1 }), env);
    expect(((await stale.json()) as { code: string }).code).toBe("key_rotated");
    const ownerKeys = await body<WorkspaceKeysResponse>(owner.app.request(`/workspaces/${teamId}/keys`, {}, env));
    const dev = ownerKeys.envKeys.find((k) => k.environment === "development")!;
    expect(dev.gen).toBe(2);
    const gen2 = await openEnvKeyAsAdmin(workspace.key, dev.gens.find((g) => g.gen === 2)!.adminWrapped!, {
      workspaceId: teamId, projectId, environment: "development", gen: 2, workspaceGen: 1,
    });
    expect(gen2).toEqual(rotated.get(`${projectId}\ndevelopment`)!.key);
    const links = Object.fromEntries(dev.gens.map((g) => [g.gen, g.prevWrapped ?? undefined]));
    expect(await envKeyAtGen({ gen: 2, key: gen2 }, 1, links, { projectId, environment: "development" })).toEqual(files.development!.key);
    expect((await body<PendingWraps>(owner.app.request(`/workspaces/${teamId}/pending`, {}, env))).rotationDue.envKeys).toEqual([]);
  });
});

describe("admins", () => {
  it("get the workspace key, and demoting one rotates everything", async () => {
    const { owner, teamId, workspace, projectId, files } = await setup("adm");
    const carol = await person("adm-carol");
    await carol.app.request(`/invites/${await invite(owner, teamId, "adm-carol", "admin", "admin")}/accept`, { method: "POST" }, env);
    const envKeys = { development: files.development!.key, production: files.production!.key };
    const pending = await fillPending(owner, teamId, workspace, envKeys, projectId);
    expect(pending.admins.map((a) => a.userId)).toEqual(["adm-carol"]);

    const carolKeys = await body<WorkspaceKeysResponse>(carol.app.request(`/workspaces/${teamId}/keys`, {}, env));
    const ownerKey = { publicJwk: carolKeys.senders[carolKeys.workspace!.wrap.sender]!, fingerprint: carolKeys.workspace!.wrap.sender };
    const wsKey = await openFromPerson(carolKeys.workspace!.wrap, { kind: "workspace", workspaceId: teamId }, 1, carol.keypair, ownerKey);
    expect(wsKey).toEqual(workspace.key);
    expect(carolKeys.envKeys).toHaveLength(2);

    // Carol cannot touch the owner, and only the owner makes admins.
    expect((await carol.app.request(`/workspaces/${teamId}/members/adm-owner`, { method: "DELETE" }, env)).status).toBe(409);
    expect((await carol.app.request(`/workspaces/${teamId}/invites`, json("POST", { emails: ["z@test.dev"], role: "admin", preset: "admin" }), env)).status).toBe(403);

    // Demoted, Carol held everything: the workspace key and every environment key are due.
    const demoted = await owner.app.request(`/workspaces/${teamId}/members/adm-carol`, json("PATCH", { role: "member", preset: "read" }), env);
    expect(await demoted.json()).toMatchObject({ rotate: { workspace: true } });
    expect((await body<WorkspaceKeysResponse>(carol.app.request(`/workspaces/${teamId}/keys`, {}, env))).workspace).toBeNull();

    const held = (env: string) => ({ projectId, environment: env, gen: 1, key: envKeys[env as keyof typeof envKeys], grantees: [] });
    // Only the environment keys, not the workspace key: refused.
    const partial = await planRotation({ workspaceId: teamId, sender: owner.keypair, workspace, rotateWorkspace: false, admins: [owner.member], envKeys: [held("development"), held("production")] });
    expect((await owner.app.request(`/workspaces/${teamId}/rotate`, json("POST", partial.plan), env)).status).toBe(409);
    // The workspace key but not every environment key: refused.
    const short = await planRotation({ workspaceId: teamId, sender: owner.keypair, workspace, rotateWorkspace: true, admins: [owner.member], envKeys: [held("development")] });
    expect((await owner.app.request(`/workspaces/${teamId}/rotate`, json("POST", short.plan), env)).status).toBe(409);
    const full = await planRotation({ workspaceId: teamId, sender: owner.keypair, workspace, rotateWorkspace: true, admins: [owner.member], envKeys: [held("development"), held("production")] });
    expect(await body(owner.app.request(`/workspaces/${teamId}/rotate`, json("POST", full.plan), env))).toMatchObject({ ok: true, workspaceGen: 2 });

    const ownerKeys = await body<WorkspaceKeysResponse>(owner.app.request(`/workspaces/${teamId}/keys`, {}, env));
    expect(ownerKeys.workspace?.gen).toBe(2);
    expect(ownerKeys.envKeys.every((k) => k.gen === 2)).toBe(true);
  });
  it("refuses a workspace rotation when an environment key is created after the keys are read", async () => {
    const { owner, teamId, workspace, projectId, files } = await setup("adm-race");
    const held = (env: string) => ({ projectId, environment: env, gen: 1, key: files[env]!.key, grantees: [] });
    const full = await planRotation({ workspaceId: teamId, sender: owner.keypair, workspace, rotateWorkspace: true, admins: [owner.member], envKeys: [held("development"), held("production")] });

    // A second admin tab saves the first staging file meanwhile, creating its
    // key under workspace generation 1: after the route has read the
    // environment keys, before its batch.
    const staging = await nextEnvKey({ workspaceId: teamId, projectId, environment: "staging", workspace, sender: owner.keypair, grantees: [] });
    let created = 0;
    const racing = raceEnv(env, "SELECT user_id FROM workspace_members WHERE workspace_id = ? AND role IN ('owner', 'admin')", async () => {
      created = (await owner.app.request(`/projects/${projectId}/env-keys`, json("POST", { environment: "staging", gen: 1, workspaceGen: 1, adminWrapped: staging.generation.adminWrapped }), env)).status;
    });
    const res = await owner.app.request(`/workspaces/${teamId}/rotate`, json("POST", full.plan), racing);
    expect(created).toBe(201);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ ok: false, code: "rotation_incomplete" });

    // Nothing rotated, so the new key is still under the current workspace key.
    const keysNow = await body<WorkspaceKeysResponse>(owner.app.request(`/workspaces/${teamId}/keys`, {}, env));
    expect(keysNow.workspace?.gen).toBe(1);
    expect(keysNow.envKeys.every((k) => k.gen === 1)).toBe(true);
    expect(keysNow.envKeys.find((k) => k.environment === "staging")!.gens.map((g) => g.workspaceGen)).toEqual([1]);

    // A rotation that covers the new key too goes through.
    const all = await planRotation({
      workspaceId: teamId, sender: owner.keypair, workspace, rotateWorkspace: true, admins: [owner.member],
      envKeys: [held("development"), held("production"), { projectId, environment: "staging", gen: 1, key: staging.key, grantees: [] }],
    });
    expect(await body(owner.app.request(`/workspaces/${teamId}/rotate`, json("POST", all.plan), env))).toMatchObject({ ok: true, workspaceGen: 2 });
  });
});

describe("what tokens and strangers cannot do", () => {
  it("keeps every access change browser-only and every team private", async () => {
    const { owner, teamId } = await setup("tok");
    const asToken = appFor("tok-owner", "token");
    const paths: [string, RequestInit][] = [
      [`/workspaces/${teamId}/invites`, json("POST", { emails: ["a@test.dev"], role: "member", preset: "read" })],
      [`/workspaces/${teamId}/wraps`, json("PUT", { workspace: [], grants: [] })],
      [`/workspaces/${teamId}/rotate`, json("POST", { envKeys: [] })],
      [`/workspaces/${teamId}/members/someone`, json("PATCH", { preset: "read" })],
      [`/workspaces/${teamId}/members/someone`, { method: "DELETE" }],
      [`/workspaces/${teamId}/events`, {}],
    ];
    for (const [path, init] of paths) expect((await asToken.request(path, init, env)).status).toBe(403);

    const stranger = await person("tok-stranger");
    for (const path of [`/workspaces/${teamId}/members`, `/workspaces/${teamId}/pending`, `/workspaces/${teamId}/keys`]) {
      expect((await stranger.app.request(path, {}, env)).status).toBe(404);
    }
    const events = await body<{ events: { kind: string }[] }>(owner.app.request(`/workspaces/${teamId}/events`, {}, env));
    expect(events.events.map((e) => e.kind)).toContain("env_key.created");
  });

  it("refuses wraps made by someone else's key, or for the wrong generation", async () => {
    const { owner, teamId, workspace, projectId, files } = await setup("wr");
    const bob = await person("wr-bob");
    await bob.app.request(`/invites/${await invite(owner, teamId, "wr-bob", "member", "developer")}/accept`, { method: "POST" }, env);
    const scope = { kind: "env" as const, workspaceId: teamId, projectId, environment: "development" };
    const byBob = await wrapToPerson(files.development!.key, scope, 1, bob.keypair, bob.member);
    const wrongGen = await wrapToPerson(files.development!.key, scope, 2, owner.keypair, bob.member);
    for (const wrap of [byBob, wrongGen]) {
      const res = await owner.app.request(`/workspaces/${teamId}/wraps`, json("PUT", { grants: [{ userId: "wr-bob", projectId, environment: "development", wrap }] }), env);
      expect(res.status).toBe(400);
    }
    // A grant Bob does not have cannot be filled in.
    const prod = await wrapToPerson(files.production!.key, { ...scope, environment: "production" }, 1, owner.keypair, bob.member);
    expect((await owner.app.request(`/workspaces/${teamId}/wraps`, json("PUT", { grants: [{ userId: "wr-bob", projectId, environment: "production", wrap: prod }] }), env)).status).toBe(400);
    void workspace;
  });

  it("gives custom members exactly their grants, including environments added later", async () => {
    const { owner, teamId, workspace, projectId } = await setup("cu");
    const dan = await person("cu-dan");
    const token = await invite(owner, teamId, "cu-dan", "member", "custom", [{ projectId, environment: "production", access: "read" }]);
    await dan.app.request(`/invites/${token}/accept`, { method: "POST" }, env);
    const tree = await body<VaultTree>(dan.app.request("/tree", {}, env));
    const files = tree.workspaces.find((w) => w.id === teamId)!.projects[0]!.files;
    expect(files.find((f) => f.environment === "production")!.access).toBe("read");
    expect(files.find((f) => f.environment === "development")!.access).toBe("none");

    // A new environment gives developer-preset members access, custom ones none.
    const erin = await person("cu-erin");
    await erin.app.request(`/invites/${await invite(owner, teamId, "cu-erin", "member", "developer")}/accept`, { method: "POST" }, env);
    const { generation } = await nextEnvKey({ workspaceId: teamId, projectId, environment: "staging", workspace, sender: owner.keypair, grantees: [] });
    await owner.app.request(`/projects/${projectId}/env-keys`, json("POST", { environment: "staging", gen: 1, workspaceGen: 1, adminWrapped: generation.adminWrapped }), env);
    const pending = await body<PendingWraps>(owner.app.request(`/workspaces/${teamId}/pending`, {}, env));
    expect(pending.grants.map((g) => `${g.userId}:${g.environment}`).sort()).toEqual([
      "cu-dan:production",
      "cu-erin:development",
      "cu-erin:staging",
    ]);
  });
});

describe("a self-hosted server", () => {
  it("has no teams: it is for one person", async () => {
    const { owner, teamId } = await setup("sh");
    const selfHosted = { ...env, KLEF_SELF_HOSTED: "true" } as Env;

    const id = crypto.randomUUID();
    const ws = await nextWorkspaceKey({ workspaceId: id, sender: owner.keypair, admins: [owner.member] });
    const create = await owner.app.request("/workspaces", json("POST", { name: "Shared", team: { id, wrappedKey: ws.wraps[0]!.wrap } }), selfHosted);
    expect(create.status).toBe(403);
    expect(((await create.json()) as { code: string }).code).toBe("teams_disabled");

    const inviteRes = await owner.app.request(`/workspaces/${teamId}/invites`, json("POST", { emails: ["sh-x@test.dev"], role: "member", preset: "read" }), selfHosted);
    expect(inviteRes.status).toBe(403);

    const token = await invite(owner, teamId, "sh-bob", "member", "read");
    const bob = await person("sh-bob");
    expect((await bob.app.request(`/invites/${token}/accept`, { method: "POST" }, selfHosted)).status).toBe(403);
    // Personal workspaces are untouched.
    expect((await owner.app.request("/workspaces", json("POST", { name: "Mine" }), selfHosted)).status).toBe(201);
  });
});

describe("a team on its own", () => {
  it("never runs out: it keeps growing, free", async () => {
    const { owner, teamId, files } = await setup("lp");
    const dev = files.development!;
    expect((await owner.app.request("/projects", json("POST", { workspaceId: teamId, name: "web" }), env)).status).toBe(201);
    const blob = await encryptBlob(await importAesKey(dev.key), "SECRET=changed\n");
    expect((await owner.app.request(`/files/${dev.fileId}/versions`, json("POST", { blob, keyGen: 1 }), env)).status).toBe(201);
    const bob = await person("lp-bob");
    expect((await bob.app.request(`/invites/${await invite(owner, teamId, "lp-bob", "member", "read")}/accept`, { method: "POST" }, env)).status).toBe(200);
    expect((await body<VaultTree>(owner.app.request("/tree", {}, env))).workspaces.find((w) => w.id === teamId)!.team).toEqual({
      keyGen: 1,
      role: "owner",
      members: 2,
    });
  });
});

describe("review fixes", () => {
  it("labels a web-created .env.production in a team, so a Developer cannot open it", async () => {
    const { owner, teamId, workspace, projectId } = await setup("lbl");
    const dev = await person("lbl-dev");
    await dev.app.request(`/invites/${await invite(owner, teamId, "lbl-dev", "member", "developer")}/accept`, { method: "POST" }, env);
    // The web app creates files with no explicit label.
    const fileId = (await body<{ id: string }>(owner.app.request("/files", json("POST", { projectId, name: ".env.production.local" }), env))).id;
    const row = await env.DB.prepare("SELECT environment FROM env_files WHERE id = ?").bind(fileId).first<{ environment: string | null }>();
    expect(row?.environment).toBe("production");
    const tree = await body<VaultTree>(dev.app.request("/tree", {}, env));
    const file = tree.workspaces.find((w) => w.id === teamId)!.projects[0]!.files.find((f) => f.id === fileId)!;
    expect(file.access).toBe("none");
    expect((await dev.app.request(`/files/${fileId}/current`, {}, env)).status).toBe(404);
    // Clearing the label falls back to the name, not to "".
    expect((await owner.app.request(`/files/${fileId}`, json("PATCH", { environment: null }), env)).status).toBe(200);
    const after = await env.DB.prepare("SELECT environment FROM env_files WHERE id = ?").bind(fileId).first<{ environment: string | null }>();
    expect(after?.environment).toBe("production");
    void workspace;
  });

  it("spends every open invite on accept, and drops a removed member's invites", async () => {
    const { owner, teamId } = await setup("inv");
    const bob = await person("inv-bob");
    const first = await invite(owner, teamId, "inv-bob", "member", "read");
    const second = await invite(owner, teamId, "inv-bob", "member", "read");
    expect((await bob.app.request(`/invites/${first}/accept`, { method: "POST" }, env)).status).toBe(200);
    expect((await owner.app.request(`/workspaces/${teamId}/members/inv-bob`, { method: "DELETE" }, env)).status).toBe(200);
    // The leftover link does not bring him back.
    expect((await bob.app.request(`/invites/${second}/accept`, { method: "POST" }, env)).status).toBe(404);

    // Invites sent by a removed admin go too.
    const carol = await person("inv-carol");
    await carol.app.request(`/invites/${await invite(owner, teamId, "inv-carol", "admin", "admin")}/accept`, { method: "POST" }, env);
    const sent = await invite(carol, teamId, "inv-dan", "member", "read");
    await owner.app.request(`/workspaces/${teamId}/members/inv-carol`, { method: "DELETE" }, env);
    const dan = await person("inv-dan");
    expect((await dan.app.request(`/invites/${sent}/accept`, { method: "POST" }, env)).status).toBe(404);
  });

  it("answers the same person accepting twice at once with one join and a 409, never a 500", async () => {
    const { owner, teamId } = await setup("dbl");
    const gus = await person("dbl-gus");
    const token = await invite(owner, teamId, "dbl-gus", "member", "developer");
    const statuses = await Promise.all(
      [1, 2, 3].map(async () => (await gus.app.request(`/invites/${token}/accept`, { method: "POST" }, env)).status),
    );
    expect(statuses.filter((s) => s === 200)).toHaveLength(1);
    expect(statuses.filter((s) => s !== 200).every((s) => s === 409 || s === 404)).toBe(true);
    const rows = await env.DB.prepare("SELECT COUNT(*) AS n FROM workspace_members WHERE user_id = ?").bind("dbl-gus").first<{ n: number }>();
    expect(rows?.n).toBe(1);
  });

  it("needs a verified email to accept, and accepts atomically with stale custom grants dropped", async () => {
    const { owner, teamId, projectId } = await setup("acc");
    const eve = await person("acc-eve");
    await env.DB.prepare("UPDATE user SET emailVerified = 0 WHERE id = ?").bind("acc-eve").run();
    const token = await invite(owner, teamId, "acc-eve", "member", "read");
    expect((await eve.app.request(`/invites/${token}/accept`, { method: "POST" }, env)).status).toBe(403);

    const gone = (await body<{ id: string }>(owner.app.request("/projects", json("POST", { workspaceId: teamId, name: "gone" }), env))).id;
    const custom = await invite(owner, teamId, "acc-fay", "member", "custom", [
      { projectId: gone, environment: "development", access: "read" },
      { projectId, environment: "development", access: "write" },
    ]);
    expect((await owner.app.request(`/projects/${gone}`, { method: "DELETE" }, env)).status).toBe(200);
    const fay = await person("acc-fay");
    expect((await fay.app.request(`/invites/${custom}/accept`, { method: "POST" }, env)).status).toBe(200);
    const grants = await env.DB.prepare("SELECT project_id FROM env_grants WHERE user_id = ?").bind("acc-fay").all<{ project_id: string }>();
    expect(grants.results.map((g) => g.project_id)).toEqual([projectId]);
  });

  it("keeps custom grants when a change does not name them, and rotates nothing on promotion", async () => {
    const { owner, teamId, projectId } = await setup("pat");
    const gus = await person("pat-gus");
    await gus.app.request(
      `/invites/${await invite(owner, teamId, "pat-gus", "member", "custom", [{ projectId, environment: "development", access: "read" }])}/accept`,
      { method: "POST" },
      env,
    );
    await owner.app.request(`/workspaces/${teamId}/members/pat-gus`, json("PATCH", { preset: "custom" }), env);
    const kept = await env.DB.prepare("SELECT COUNT(*) AS n FROM env_grants WHERE user_id = ?").bind("pat-gus").first<{ n: number }>();
    expect(kept?.n).toBe(1);
    const promoted = await body<{ rotate: { workspace: boolean; envKeys: unknown[] } }>(
      owner.app.request(`/workspaces/${teamId}/members/pat-gus`, json("PATCH", { role: "admin" }), env),
    );
    expect(promoted.rotate).toEqual({ workspace: false, envKeys: [] });
  });

  it("keeps the pending list and invite previews browser-only", async () => {
    const { owner, teamId } = await setup("ses");
    const token = await invite(owner, teamId, "ses-x", "member", "read");
    const asToken = appFor("ses-owner", "token");
    expect((await asToken.request(`/workspaces/${teamId}/pending`, {}, env)).status).toBe(403);
    expect((await asToken.request(`/invites/${token}`, {}, env)).status).toBe(403);
  });
});

describe("deleting an account in a team", () => {
  it("is refused for an owner with other people in the team, and allowed once alone", async () => {
    const { owner, teamId } = await setup("del");
    const hal = await person("del-hal");
    await hal.app.request(`/invites/${await invite(owner, teamId, "del-hal", "member", "read")}/accept`, { method: "POST" }, env);
    expect(await prepareAccountDeletion(env.DB, "del-owner")).toMatch(/You own the team/);
    await owner.app.request(`/workspaces/${teamId}/members/del-hal`, { method: "DELETE" }, env);
    expect(await prepareAccountDeletion(env.DB, "del-owner")).toBeNull();
  });

  it("flags what a departing member or admin held, and their wraps still open after the account is gone", async () => {
    const { owner, teamId, workspace, projectId, files } = await setup("gone");
    const ivy = await person("gone-ivy");
    await ivy.app.request(`/invites/${await invite(owner, teamId, "gone-ivy", "member", "developer")}/accept`, { method: "POST" }, env);
    await fillPending(owner, teamId, workspace, { development: files.development!.key, production: files.production!.key }, projectId);
    expect(await prepareAccountDeletion(env.DB, "gone-ivy")).toBeNull();
    const due = await env.DB.prepare("SELECT environment FROM env_keys WHERE project_id = ? AND rotation_due = 1").bind(projectId).all<{ environment: string }>();
    expect(due.results.map((r) => r.environment)).toEqual(["development"]);

    // An admin who wrapped keys for others deletes their account: the
    // wraps name a sender whose key must still be served.
    const jo = await person("gone-jo");
    await jo.app.request(`/invites/${await invite(owner, teamId, "gone-jo", "admin", "admin")}/accept`, { method: "POST" }, env);
    await fillPending(owner, teamId, workspace, { development: files.development!.key, production: files.production!.key }, projectId);
    const kim = await person("gone-kim");
    await kim.app.request(`/invites/${await invite(owner, teamId, "gone-kim", "member", "read")}/accept`, { method: "POST" }, env);
    await fillPending(jo, teamId, workspace, { development: files.development!.key, production: files.production!.key }, projectId);
    expect(await prepareAccountDeletion(env.DB, "gone-jo")).toBeNull();
    await env.DB.prepare("DELETE FROM user WHERE id = ?").bind("gone-jo").run();
    const ws = await env.DB.prepare("SELECT rotation_due FROM workspaces WHERE id = ?").bind(teamId).first<{ rotation_due: number }>();
    expect(ws?.rotation_due).toBe(1);

    const kimKeys = await body<WorkspaceKeysResponse>(kim.app.request(`/workspaces/${teamId}/keys`, {}, env));
    const dev = kimKeys.envKeys.find((k) => k.environment === "development")!;
    const sender = dev.grant!.wrap.sender;
    expect(sender).toBe(jo.keypair.fingerprint);
    expect(kimKeys.senders[sender]).toBeDefined();
    expect(kimKeys.senderInfo?.[sender]).toEqual({ userId: "gone-jo", role: null });
    const opened = await openFromPerson(dev.grant!.wrap, { kind: "env", workspaceId: teamId, projectId, environment: "development" }, 1, kim.keypair, {
      publicJwk: kimKeys.senders[sender]!,
      fingerprint: sender,
    });
    expect(opened).toEqual(files.development!.key);
  });
});

describe("team emails", () => {
  let outbox: Outgoing[] = [];
  const to = (address: string) => outbox.filter((m) => m.to === address);
  afterEach(() => setMailTransport(null));
  function capture() {
    outbox = [];
    setMailTransport(async (_env, m) => {
      outbox.push(m);
      return true;
    });
  }

  it("emails the invite, tells the owner who joined, then tells the member they have access, once", async () => {
    const { owner, teamId, workspace, projectId, files } = await setup("mail");
    const bob = await person("mail-bob");
    capture();

    const token = await invite(owner, teamId, "mail-bob", "member", "developer");
    const [inv] = to("mail-bob@test.dev");
    expect(inv).toMatchObject({ subject: "mail-owner invited you to mail team on Klef" });
    expect(inv!.text).toContain(`/invite/${token}`);
    expect(inv!.text).toContain("Edits every environment except production");

    expect((await bob.app.request(`/invites/${token}/accept`, { method: "POST" }, env)).status).toBe(200);
    const [joined] = to("mail-owner@test.dev");
    expect(joined!.subject).toBe("mail-bob joined mail team. Give them access");
    expect(joined!.text).toContain("can't open any values until you give them access");

    const envKeys = { development: files.development!.key, production: files.production!.key };
    await fillPending(owner, teamId, workspace, envKeys, projectId);
    const access = to("mail-bob@test.dev").filter((m) => m.subject === "You have access to mail team");
    expect(access).toHaveLength(1);
    expect(access[0]!.text).toContain("development");
    expect(access[0]!.text).not.toContain("production");

    // Handing out keys again later is not news.
    await fillPending(owner, teamId, workspace, envKeys, projectId);
    expect(to("mail-bob@test.dev").filter((m) => m.subject === "You have access to mail team")).toHaveLength(1);
  });

  it("tells the owner when a member leaves, naming only what they could read", async () => {
    const { owner, teamId, workspace, projectId, files } = await setup("leave");
    const bob = await person("leave-bob");
    const token = await invite(owner, teamId, "leave-bob", "member", "developer");
    await bob.app.request(`/invites/${token}/accept`, { method: "POST" }, env);
    await fillPending(owner, teamId, workspace, { development: files.development!.key, production: files.production!.key }, projectId);
    capture();

    expect((await bob.app.request(`/workspaces/${teamId}/members/leave-bob`, { method: "DELETE" }, env)).status).toBe(200);
    const [left] = to("leave-owner@test.dev");
    expect(left!.subject).toBe("leave-bob left leave team");
    expect(left!.text).toContain("development");
    expect(left!.text).not.toContain("SECRET");
  });

  it("does not email the admin who removed someone", async () => {
    const { owner, teamId } = await setup("rm");
    const bob = await person("rm-bob");
    const token = await invite(owner, teamId, "rm-bob", "member", "read");
    await bob.app.request(`/invites/${token}/accept`, { method: "POST" }, env);
    capture();
    expect((await owner.app.request(`/workspaces/${teamId}/members/rm-bob`, { method: "DELETE" }, env)).status).toBe(200);
    expect(outbox).toEqual([]);
  });
});
