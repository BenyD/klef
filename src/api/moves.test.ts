import { env } from "cloudflare:test";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { keys } from "./keys.ts";
import { members } from "./members.ts";
import { moves } from "./moves.ts";
import { raceEnv } from "./race-env.ts";
import { structure } from "./structure.ts";
import { teams } from "./teams.ts";
import type { AuthKind, AuthVariables } from "./middleware.ts";
import { decryptBlob, encryptBlob, importAesKey, randomBytes } from "../shared/crypto.ts";
import { generateUserKey, type UserKeypair } from "../shared/user-key.ts";
import { nextEnvKey, nextWorkspaceKey, openEnvKeyAsAdmin, type Member } from "../shared/team-keys.ts";
import type { PendingWraps, VaultTree, WorkspaceKeysResponse } from "../shared/api-types.ts";
import type { Bytes } from "../shared/encoding.ts";

// Moving projects into and out of teams, against real D1, with blobs made by
// the same core functions the browser uses.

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
  app.route("/", moves);
  app.route("/", structure);
  return app;
}

const json = (method: string, body: unknown) => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const body = async <T,>(res: Response | Promise<Response>) => (await (await res).json()) as T;

interface Person {
  id: string;
  app: ReturnType<typeof appFor>;
  keypair: UserKeypair;
  member: Member;
  dek: CryptoKey;
}

async function person(id: string): Promise<Person> {
  const now = new Date().toISOString();
  await env.DB.prepare("INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, ?, ?, 1, ?, ?)").bind(id, id, `${id}@test.dev`, now, now).run();
  const app = appFor(id);
  const dek = await importAesKey(randomBytes(32));
  const { record, keypair } = await generateUserKey(dek, id);
  expect((await app.request("/keys/me", json("PUT", record), env)).status).toBe(201);
  return { id, app, keypair, dek, member: { userId: id, publicJwk: keypair.publicJwk, fingerprint: keypair.fingerprint } };
}

async function team(owner: Person, name: string) {
  const id = crypto.randomUUID();
  const ws = await nextWorkspaceKey({ workspaceId: id, sender: owner.keypair, admins: [owner.member] });
  expect((await owner.app.request("/workspaces", json("POST", { name, team: { id, wrappedKey: ws.wraps[0]!.wrap } }), env)).status).toBe(201);
  return { id, workspace: { gen: 1, key: ws.key } };
}

/** A personal project with a development file holding two versions, under the owner's DEK. */
async function personalProject(owner: Person) {
  const ws = (await body<{ id: string }>(owner.app.request("/workspaces", json("POST", { name: `${owner.id} home` }), env))).id;
  const projectId = (await body<{ id: string }>(owner.app.request("/projects", json("POST", { workspaceId: ws, name: "side" }), env))).id;
  const fileId = (await body<{ id: string }>(owner.app.request("/files", json("POST", { projectId, name: ".env.development", environment: "development" }), env))).id;
  const texts = ["A=1\n", "# comment\nA=2\nB=\"x y\"\n"];
  for (const t of texts) {
    expect((await owner.app.request(`/files/${fileId}/versions`, json("POST", { blob: await encryptBlob(owner.dek, t) }), env)).status).toBe(201);
  }
  return { ws, projectId, fileId, texts };
}

/** What the browser does for a move into a team: fresh keys, every version re-encrypted. */
async function intoTeamBody(owner: Person, target: { id: string; workspace: { gen: number; key: Bytes } }, projectId: string, fileId: string, texts: string[]) {
  const { generation, key } = await nextEnvKey({ workspaceId: target.id, projectId, environment: "development", workspace: target.workspace, sender: owner.keypair, grantees: [] });
  const list = await body<{ versions: { id: string; createdAt: string }[] }>(owner.app.request(`/files/${fileId}/versions`, {}, env));
  const ordered = [...list.versions].reverse(); // oldest first, matching texts
  const aes = await importAesKey(key);
  const versions = [];
  for (const [i, v] of ordered.entries()) versions.push({ id: v.id, blob: await encryptBlob(aes, texts[i]!), keyGen: 1 });
  return { body: { targetWorkspaceId: target.id, envKeys: [{ environment: "development", adminWrapped: generation.adminWrapped, workspaceGen: 1 }], versions }, key };
}

/** A personal project whose files carry no label: one production file with a version, two files without. */
async function unlabelledProject(owner: Person) {
  const ws = (await body<{ id: string }>(owner.app.request("/workspaces", json("POST", { name: `${owner.id} home` }), env))).id;
  const projectId = (await body<{ id: string }>(owner.app.request("/projects", json("POST", { workspaceId: ws, name: "side" }), env))).id;
  const file = async (name: string) => (await body<{ id: string }>(owner.app.request("/files", json("POST", { projectId, name }), env))).id;
  const prodId = await file(".env.production");
  const emptyId = await file("web.env.production");
  const plainId = await file(".env");
  expect((await owner.app.request(`/files/${prodId}/versions`, json("POST", { blob: await encryptBlob(owner.dek, "SECRET=live\n") }), env)).status).toBe(201);
  const { versions } = await body<{ versions: { id: string }[] }>(owner.app.request(`/files/${prodId}/versions`, {}, env));
  return { projectId, prodId, emptyId, plainId, versionId: versions[0]!.id };
}

/** The browser's half of moving unlabelledProject, with its one version under the named environment's key. */
async function unlabelledMove(owner: Person, target: { id: string; workspace: { gen: number; key: Bytes } }, projectId: string, versionId: string, environment: string) {
  const made = async (label: string) => ({ label, ...(await nextEnvKey({ workspaceId: target.id, projectId, environment: label, workspace: target.workspace, sender: owner.keypair, grantees: [] })) });
  const keys = [await made(""), await made(environment)];
  return {
    targetWorkspaceId: target.id,
    envKeys: keys.map((k) => ({ environment: k.label, adminWrapped: k.generation.adminWrapped, workspaceGen: 1 })),
    versions: [{ id: versionId, blob: await encryptBlob(await importAesKey(keys[1]!.key), "SECRET=live\n"), keyGen: 1 }],
  };
}

describe("moving a project into a team", () => {
  it("re-keys every version, keeps the project id, and gives preset members access", async () => {
    const owner = await person("mv-owner");
    const acme = await team(owner, "Acme");
    const dev = await person("mv-dev");
    const invite = await body<{ invites: { token: string }[] }>(owner.app.request(`/workspaces/${acme.id}/invites`, json("POST", { emails: ["mv-dev@test.dev"], role: "member", preset: "developer" }), env));
    await dev.app.request(`/invites/${invite.invites[0]!.token}/accept`, { method: "POST" }, env);

    const { projectId, fileId, texts } = await personalProject(owner);
    const { body: move, key } = await intoTeamBody(owner, acme, projectId, fileId, texts);
    expect((await owner.app.request(`/projects/${projectId}/move`, json("POST", move), env)).status).toBe(200);

    const tree = await body<VaultTree>(owner.app.request("/tree", {}, env));
    expect(tree.workspaces.find((w) => w.id === acme.id)!.projects.map((p) => p.id)).toContain(projectId);

    // Every version now names the new key, and opens with it to the same text.
    const keysRes = await body<WorkspaceKeysResponse>(owner.app.request(`/workspaces/${acme.id}/keys`, {}, env));
    const envKey = keysRes.envKeys.find((k) => k.projectId === projectId)!;
    const opened = await openEnvKeyAsAdmin(acme.workspace.key, envKey.gens[0]!.adminWrapped!, { workspaceId: acme.id, projectId, environment: "development", gen: 1, workspaceGen: 1 });
    expect(opened).toEqual(key);
    const current = await body<{ version: { keyScope: string; keyGen: number; blob: never } }>(owner.app.request(`/files/${fileId}/current`, {}, env));
    expect(current.version.keyScope).toBe(envKey.id);
    expect(await decryptBlob(await importAesKey(opened), current.version.blob)).toBe(texts[1]);

    // The developer member is owed development, as an admin's browser will see.
    const pending = await body<PendingWraps>(owner.app.request(`/workspaces/${acme.id}/pending`, {}, env));
    expect(pending.grants.map((g) => `${g.userId}:${g.projectId === projectId}:${g.environment}`)).toContain("mv-dev:true:development");
  });

  it("refuses a move that misses a version (a push landed mid-move), and changes nothing", async () => {
    const owner = await person("mv-race");
    const acme = await team(owner, "Race");
    const { projectId, fileId, texts } = await personalProject(owner);
    const { body: move } = await intoTeamBody(owner, acme, projectId, fileId, texts);
    move.versions.pop();
    expect((await owner.app.request(`/projects/${projectId}/move`, json("POST", move), env)).status).toBe(409);
    const row = await env.DB.prepare("SELECT workspace_id FROM projects WHERE id = ?").bind(projectId).first<{ workspace_id: string }>();
    expect(row?.workspace_id).not.toBe(acme.id);
  });

  it("refuses a move when a push lands after its versions are read, and the pushed version stays readable", async () => {
    const owner = await person("mv-push");
    const acme = await team(owner, "Push");
    const { projectId, fileId, texts } = await personalProject(owner);
    const { body: move } = await intoTeamBody(owner, acme, projectId, fileId, texts);

    // The CLI pushes under the owner's DEK while the browser's move is in
    // flight: after the route has counted the versions, before its batch.
    let pushed = 0;
    const racing = raceEnv(env, "preset IN ('developer', 'read')", async () => {
      pushed = (await owner.app.request(`/files/${fileId}/versions`, json("POST", { blob: await encryptBlob(owner.dek, "A=3\n") }), env)).status;
    });
    const res = await owner.app.request(`/projects/${projectId}/move`, json("POST", move), racing);
    expect(pushed).toBe(201);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: "The project changed while it was being moved. Try again." });

    // Nothing moved: the project, its versions, and their keys are as they were.
    const row = await env.DB.prepare("SELECT workspace_id FROM projects WHERE id = ?").bind(projectId).first<{ workspace_id: string }>();
    expect(row?.workspace_id).not.toBe(acme.id);
    const current = await body<{ version: { keyScope: string | null; blob: never } }>(owner.app.request(`/files/${fileId}/current`, {}, env));
    expect(current.version.keyScope).toBeNull();
    expect(await decryptBlob(owner.dek, current.version.blob)).toBe("A=3\n");
    const keyed = await env.DB.prepare(
      "SELECT count(*) AS n FROM env_versions v JOIN env_files f ON f.id = v.env_file_id WHERE f.project_id = ? AND v.key_scope IS NOT NULL",
    ).bind(projectId).first<{ n: number }>();
    expect(keyed?.n).toBe(0);

    // A retry from the new state goes through.
    const { body: retry } = await intoTeamBody(owner, acme, projectId, fileId, [...texts, "A=3\n"]);
    expect((await owner.app.request(`/projects/${projectId}/move`, json("POST", retry), env)).status).toBe(200);
  });

  it("refuses missing keys, the wrong generation, tokens, and people who are not admins on both sides", async () => {
    const owner = await person("mv-perm");
    const acme = await team(owner, "Perm");
    const { projectId, fileId, texts } = await personalProject(owner);
    const { body: move } = await intoTeamBody(owner, acme, projectId, fileId, texts);
    const post = (who: Person | ReturnType<typeof appFor>, b: unknown) =>
      ("app" in who ? who.app : who).request(`/projects/${projectId}/move`, json("POST", b), env);

    expect((await post(owner, { ...move, envKeys: [] })).status).toBe(400);
    expect((await post(owner, { ...move, versions: move.versions.map((v) => ({ ...v, keyGen: 2 })) })).status).toBe(400);
    expect((await post(appFor("mv-perm", "token"), move)).status).toBe(403);

    // Someone else cannot move the owner's personal project, or move into a team they do not run.
    const other = await person("mv-other");
    expect((await post(other, move)).status).toBe(404);
    const theirs = await team(other, "Theirs");
    expect((await post(owner, { ...move, targetWorkspaceId: theirs.id })).status).toBe(404);
  });

  it("puts an unlabelled production file under production, not under a key a Developer or Read only member is granted", async () => {
    const owner = await person("mv-prod");
    const acme = await team(owner, "Prod");
    for (const [id, preset] of [["mv-prod-dev", "developer"], ["mv-prod-read", "read"]] as const) {
      const member = await person(id);
      const invite = await body<{ invites: { token: string }[] }>(owner.app.request(`/workspaces/${acme.id}/invites`, json("POST", { emails: [`${id}@test.dev`], role: "member", preset }), env));
      expect((await member.app.request(`/invites/${invite.invites[0]!.token}/accept`, { method: "POST" }, env)).status).toBe(200);
    }

    const { projectId, prodId, plainId, emptyId, versionId } = await unlabelledProject(owner);
    const move = await unlabelledMove(owner, acme, projectId, versionId, "production");
    // Keys for the stored labels alone would leave production unlabelled.
    const stale = { ...move, envKeys: move.envKeys.filter((k) => k.environment === "") };
    expect((await owner.app.request(`/projects/${projectId}/move`, json("POST", stale), env)).status).toBe(400);
    expect((await owner.app.request(`/projects/${projectId}/move`, json("POST", move), env)).status).toBe(200);

    const files = await env.DB.prepare("SELECT id, environment FROM env_files WHERE project_id = ?").bind(projectId).all<{ id: string; environment: string | null }>();
    expect(Object.fromEntries(files.results.map((f) => [f.id, f.environment]))).toEqual({ [prodId]: "production", [emptyId]: "production", [plainId]: null });
    const scope = await env.DB.prepare("SELECT k.environment FROM env_versions v JOIN env_keys k ON k.id = v.key_scope WHERE v.id = ?").bind(versionId).first<{ environment: string }>();
    expect(scope?.environment).toBe("production");
    const grants = await env.DB.prepare("SELECT user_id, environment FROM env_grants WHERE project_id = ? ORDER BY user_id").bind(projectId).all();
    expect(grants.results).toEqual([
      { user_id: "mv-prod-dev", environment: "" },
      { user_id: "mv-prod-read", environment: "" },
    ]);
  });

  it("refuses a move when a file is renamed after its label is read", async () => {
    const owner = await person("mv-rename");
    const acme = await team(owner, "Rename");
    const { projectId, plainId, versionId } = await unlabelledProject(owner);
    const move = await unlabelledMove(owner, acme, projectId, versionId, "production");
    const racing = raceEnv(env, "preset IN ('developer', 'read')", async () => {
      expect((await owner.app.request(`/files/${plainId}`, json("PATCH", { name: ".env.production.local" }), env)).status).toBe(200);
    });
    expect((await owner.app.request(`/projects/${projectId}/move`, json("POST", move), racing)).status).toBe(409);
    const row = await env.DB.prepare("SELECT workspace_id FROM projects WHERE id = ?").bind(projectId).first<{ workspace_id: string }>();
    expect(row?.workspace_id).not.toBe(acme.id);
  });

  it("leaves labels alone when the target is a personal workspace", async () => {
    const owner = await person("mv-personal");
    const { projectId, prodId, versionId } = await unlabelledProject(owner);
    const other = (await body<{ id: string }>(owner.app.request("/workspaces", json("POST", { name: "Second" }), env))).id;
    const versions = [{ id: versionId, blob: await encryptBlob(owner.dek, "SECRET=live\n") }];
    expect((await owner.app.request(`/projects/${projectId}/move`, json("POST", { targetWorkspaceId: other, versions }), env)).status).toBe(200);
    const file = await env.DB.prepare("SELECT environment FROM env_files WHERE id = ?").bind(prodId).first<{ environment: string | null }>();
    expect(file?.environment).toBeNull();
  });
});

describe("moving a project out of a team", () => {
  it("goes only to the mover's own personal workspace, under their DEK, and drops the team's keys", async () => {
    const owner = await person("mo-owner");
    const acme = await team(owner, "Out");
    const { ws: home, projectId, fileId, texts } = await personalProject(owner);
    const { body: inMove } = await intoTeamBody(owner, acme, projectId, fileId, texts);
    expect((await owner.app.request(`/projects/${projectId}/move`, json("POST", inMove), env)).status).toBe(200);

    const list = await body<{ versions: { id: string }[] }>(owner.app.request(`/files/${fileId}/versions`, {}, env));
    const ordered = [...list.versions].reverse();
    const versions = [];
    for (const [i, v] of ordered.entries()) versions.push({ id: v.id, blob: await encryptBlob(owner.dek, texts[i]!) });
    expect((await owner.app.request(`/projects/${projectId}/move`, json("POST", { targetWorkspaceId: home, versions }), env)).status).toBe(200);

    const current = await body<{ version: { keyScope: null; keyGen: null; blob: never } }>(owner.app.request(`/files/${fileId}/current`, {}, env));
    expect(current.version.keyScope).toBeNull();
    expect(await decryptBlob(owner.dek, current.version.blob)).toBe(texts[1]);
    const keysLeft = await env.DB.prepare("SELECT COUNT(*) AS n FROM env_keys WHERE project_id = ?").bind(projectId).first<{ n: number }>();
    expect(keysLeft?.n).toBe(0);
  });
});
