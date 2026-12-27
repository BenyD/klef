import { env } from "cloudflare:test";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { keys } from "./keys.ts";
import { members } from "./members.ts";
import { share } from "./share.ts";
import { structure } from "./structure.ts";
import { teams } from "./teams.ts";
import type { AuthKind, AuthVariables } from "./middleware.ts";
import { decryptBlob, encryptBlob, importAesKey, randomBytes } from "../shared/crypto.ts";
import { effectiveEnvironment } from "../shared/env-from-name.ts";
import { generateUserKey, type UserKeypair } from "../shared/user-key.ts";
import { nextEnvKey, nextWorkspaceKey, openEnvKeyAsAdmin } from "../shared/team-keys.ts";
import type { PendingWraps, VaultTree, WorkspaceKeysResponse } from "../shared/api-types.ts";
import type { EncryptedBlob } from "../shared/types.ts";
import type { Bytes } from "../shared/encoding.ts";

// Making a private workspace shareable, against real D1, with keys and blobs
// made by the same core functions the browser uses.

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
  for (const routes of [teams, members, share, structure]) app.route("/", routes);
  return app;
}

const json = (method: string, body: unknown) => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const body = async <T,>(res: Response | Promise<Response>) => (await (await res).json()) as T;

interface Person {
  id: string;
  app: ReturnType<typeof appFor>;
  keypair: UserKeypair;
  dek: CryptoKey;
}

async function person(id: string): Promise<Person> {
  const now = new Date().toISOString();
  await env.DB.prepare("INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, ?, ?, 1, ?, ?)").bind(id, id, `${id}@test.dev`, now, now).run();
  const app = appFor(id);
  const dek = await importAesKey(randomBytes(32));
  const { record, keypair } = await generateUserKey(dek, id);
  expect((await app.request("/keys/me", json("PUT", record), env)).status).toBe(201);
  return { id, app, keypair, dek };
}

const make = async (p: Person, path: string, payload: unknown) => (await body<{ id: string }>(p.app.request(path, json("POST", payload), env))).id;
const save = async (p: Person, fileId: string, text: string, e: Env = env) =>
  p.app.request(`/files/${fileId}/versions`, json("POST", { blob: await encryptBlob(p.dek, text) }), e);
const tree = (p: Person) => body<VaultTree>(p.app.request("/tree", {}, env));

/** A private workspace: two projects, a labelled file with history, an unlabelled production file, an empty file. */
async function workspace(p: Person) {
  const ws = await make(p, "/workspaces", { name: `${p.id} home` });
  const web = await make(p, "/projects", { workspaceId: ws, name: "web" });
  const api = await make(p, "/projects", { workspaceId: ws, name: "api" });
  const dev = await make(p, "/files", { projectId: web, name: ".env.development", environment: "development" });
  const prod = await make(p, "/files", { projectId: web, name: ".env.production" });
  const plain = await make(p, "/files", { projectId: api, name: ".env" });
  await make(p, "/files", { projectId: api, name: ".env.staging", environment: "staging" });
  const texts = new Map<string, string[]>([
    [dev, ["A=1\n", "# note\r\nA=2\nB=\"é y\"\n\n"]],
    [prod, ["SECRET=live"]],
    [plain, ["P=1\n"]],
  ]);
  for (const [file, list] of texts) for (const t of list) expect((await save(p, file, t)).status).toBe(201);
  return { ws, web, api, dev, prod, plain, texts };
}

interface ShareRequest {
  wrappedKey: unknown;
  envKeys: { projectId: string; environment: string; adminWrapped: unknown }[];
  versions: { id: string; environment: string; blob: EncryptedBlob }[];
}

/** What the browser sends (shareWorkspace in src/web/team-files.ts). */
async function shareBody(p: Person, workspaceId: string): Promise<{ request: ShareRequest; key: Bytes }> {
  const self = { userId: "me", publicJwk: p.keypair.publicJwk, fingerprint: p.keypair.fingerprint };
  const made = await nextWorkspaceKey({ workspaceId, sender: p.keypair, admins: [self] });
  const request: ShareRequest = { wrappedKey: made.wraps[0]!.wrap, envKeys: [], versions: [] };
  for (const project of (await tree(p)).workspaces.find((w) => w.id === workspaceId)!.projects) {
    const envs = new Map<string, CryptoKey>();
    for (const f of project.files) {
      const environment = effectiveEnvironment(f.name, f.environment) ?? "";
      if (!envs.has(environment)) {
        const { generation, key } = await nextEnvKey({ workspaceId, projectId: project.id, environment, workspace: { gen: 1, key: made.key }, sender: p.keypair, grantees: [] });
        envs.set(environment, await importAesKey(key));
        request.envKeys.push({ projectId: project.id, environment, adminWrapped: generation.adminWrapped });
      }
      const { versions } = await body<{ versions: { id: string }[] }>(p.app.request(`/files/${f.id}/versions`, {}, env));
      for (const v of versions) {
        const { version } = await body<{ version: { blob: EncryptedBlob } }>(p.app.request(`/files/${f.id}/versions/${v.id}`, {}, env));
        request.versions.push({ id: v.id, environment, blob: await encryptBlob(envs.get(environment)!, await decryptBlob(p.dek, version.blob)) });
      }
    }
  }
  return { request, key: made.key };
}

const convert = (p: Person, id: string, request: unknown, e: Env = env) => p.app.request(`/workspaces/${id}/team`, json("POST", request), e);

/** An env that runs `meanwhile` after a route's reads, just before its batch of writes. */
function beforeBatch(meanwhile: () => Promise<void>): Env {
  const DB = new Proxy(env.DB, {
    get(target, prop) {
      if (prop === "batch") return async (statements: D1PreparedStatement[]) => (await meanwhile(), target.batch(statements));
      const value = Reflect.get(target, prop, target) as unknown;
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  return { ...env, DB };
}

/** Still private, and every version still opens with the owner's DEK. */
async function expectUntouched(p: Person, w: Awaited<ReturnType<typeof workspace>>) {
  expect((await tree(p)).workspaces.find((x) => x.id === w.ws)!.team).toBeNull();
  for (const [file, texts] of w.texts) {
    const { version } = await body<{ version: { blob: EncryptedBlob; keyScope: string | null } }>(p.app.request(`/files/${file}/current`, {}, env));
    expect(version.keyScope).toBeNull();
    expect(texts).toContain(await decryptBlob(p.dek, version.blob));
  }
  const left = await env.DB.prepare("SELECT (SELECT count(*) FROM workspace_members WHERE workspace_id = ?1) + (SELECT count(*) FROM env_keys WHERE project_id IN (?2, ?3)) AS n")
    .bind(w.ws, w.web, w.api)
    .first<{ n: number }>();
  expect(left!.n).toBe(0);
}

describe("sharing a private workspace", () => {
  it("re-keys every version in place, byte for byte, and keeps every id", async () => {
    const owner = await person("sh-owner");
    const w = await workspace(owner);
    const before = (await tree(owner)).workspaces.find((x) => x.id === w.ws)!;
    const { request, key } = await shareBody(owner, w.ws);
    expect((await convert(owner, w.ws, request)).status).toBe(200);

    const after = (await tree(owner)).workspaces.find((x) => x.id === w.ws)!;
    expect(after.team).toEqual({ keyGen: 1, role: "owner", members: 1 });
    expect(after.name).toBe(before.name);
    const ids = (n: typeof after) => n.projects.map((p) => [p.id, p.files.map((f) => f.id)]);
    expect(ids(after)).toEqual(ids(before));

    const held = await body<WorkspaceKeysResponse>(owner.app.request(`/workspaces/${w.ws}/keys`, {}, env));
    for (const [file, texts] of w.texts) {
      const { versions } = await body<{ versions: { id: string }[] }>(owner.app.request(`/files/${file}/versions`, {}, env));
      const opened = [];
      for (const v of versions) {
        const { version } = await body<{ version: { blob: EncryptedBlob; keyScope: string; keyGen: number } }>(owner.app.request(`/files/${file}/versions/${v.id}`, {}, env));
        const k = held.envKeys.find((e) => e.id === version.keyScope)!;
        const raw = await openEnvKeyAsAdmin(key, k.gens[0]!.adminWrapped!, { workspaceId: w.ws, projectId: k.projectId, environment: k.environment, gen: 1, workspaceGen: 1 });
        opened.push(await decryptBlob(await importAesKey(raw), version.blob));
      }
      expect(opened.sort()).toEqual([...texts].sort());
    }
  });

  it("gives an invited developer everything but production, even when the file had no label", async () => {
    const owner = await person("sh-inviter");
    const dev = await person("sh-dev");
    const w = await workspace(owner);
    expect((await convert(owner, w.ws, (await shareBody(owner, w.ws)).request)).status).toBe(200);
    const { invites } = await body<{ invites: { token: string }[] }>(owner.app.request(`/workspaces/${w.ws}/invites`, json("POST", { emails: ["sh-dev@test.dev"], role: "member", preset: "developer" }), env));
    expect((await dev.app.request(`/invites/${invites[0]!.token}/accept`, { method: "POST" }, env)).status).toBe(200);

    const pending = await body<PendingWraps>(owner.app.request(`/workspaces/${w.ws}/pending`, {}, env));
    expect(pending.grants.map((g) => g.environment).sort()).toEqual(["", "development", "staging"]);
    const seen = (await tree(dev)).workspaces.find((x) => x.id === w.ws)!.projects.flatMap((p) => p.files);
    expect(seen.find((f) => f.id === w.prod)).toMatchObject({ environment: "production", access: "none" });
    expect((await dev.app.request(`/files/${w.prod}/current`, {}, env)).status).toBe(404);
  });

  it("works on an empty workspace", async () => {
    const owner = await person("sh-empty");
    const ws = await make(owner, "/workspaces", { name: "Empty" });
    expect((await convert(owner, ws, (await shareBody(owner, ws)).request)).status).toBe(200);
    expect((await tree(owner)).workspaces[0]!.team?.members).toBe(1);
  });

  it("handles more than fits in one database parameter", async () => {
    const owner = await person("sh-large");
    const ws = await make(owner, "/workspaces", { name: "Large" });
    const project = await make(owner, "/projects", { workspaceId: ws, name: "p" });
    const file = await make(owner, "/files", { projectId: project, name: ".env" });
    const big = `K=${"x".repeat(700_000)}`;
    for (let i = 0; i < 4; i++) expect((await save(owner, file, `${big}${i}`)).status).toBe(201);
    expect((await convert(owner, ws, (await shareBody(owner, ws)).request)).status).toBe(200);
    const left = await env.DB.prepare("SELECT count(*) AS n FROM env_versions WHERE env_file_id = ? AND key_scope IS NULL").bind(file).first<{ n: number }>();
    expect(left!.n).toBe(0);
  });

  it("changes nothing when a version, file or label it did not cover turned up", async () => {
    const owner = await person("sh-stale");
    const w = await workspace(owner);
    const { request } = await shareBody(owner, w.ws);
    expect((await convert(owner, w.ws, { ...request, versions: request.versions.slice(1) })).status).toBe(409);
    expect((await convert(owner, w.ws, { ...request, envKeys: request.envKeys.slice(1) })).status).toBe(409);
    const mislabelled = request.versions.map((v) => (v.environment === "production" ? { ...v, environment: "development" } : v));
    expect((await convert(owner, w.ws, { ...request, versions: mislabelled })).status).toBe(409);
    await expectUntouched(owner, w);
  });

  it.each([
    ["a push", async (p: Person, w: { dev: string }) => save(p, w.dev, "A=2\n# note\r\nA=2\nB=\"é y\"\n\n")],
    ["a new label", async (p: Person, w: { plain: string }) => p.app.request(`/files/${w.plain}`, json("PATCH", { environment: "production" }), env)],
    ["a new file", async (p: Person, w: { web: string }) => p.app.request("/files", json("POST", { projectId: w.web, name: ".env.local" }), env)],
  ])("fails whole when %s lands between its checks and its writes", async (what, meanwhile) => {
    const owner = await person(`sh-race-${what.replaceAll(" ", "-")}`);
    const w = await workspace(owner);
    const { request } = await shareBody(owner, w.ws);
    let landed = 0;
    const late = beforeBatch(async () => {
      landed = (await meanwhile(owner, w)).status;
    });
    const res = await convert(owner, w.ws, request, late);
    expect(landed).toBeLessThan(300);
    expect(res.status).toBe(409);
    expect((await body<{ code: string }>(res)).code).toBe("workspace_changed");
    expect((await tree(owner)).workspaces.find((x) => x.id === w.ws)!.team).toBeNull();
  });

  it("refuses a push under the account key that was already on its way when the workspace was shared", async () => {
    const owner = await person("sh-late");
    const w = await workspace(owner);
    const { request } = await shareBody(owner, w.ws);
    const late = beforeBatch(async () => {
      expect((await convert(owner, w.ws, request)).status).toBe(200);
    });
    expect((await save(owner, w.dev, "LATE=1\n", late)).status).toBe(409);
    const stray = await env.DB.prepare("SELECT count(*) AS n FROM env_versions v WHERE v.env_file_id = ? AND v.key_scope IS NULL").bind(w.dev).first<{ n: number }>();
    expect(stray!.n).toBe(0);
  });

  it("is for the owner, in a browser, once, with their own key", async () => {
    const owner = await person("sh-rules");
    const other = await person("sh-other");
    const w = await workspace(owner);
    const { request } = await shareBody(owner, w.ws);
    expect((await convert(other, w.ws, request)).status).toBe(404);
    expect((await appFor("sh-rules", "token").request(`/workspaces/${w.ws}/team`, json("POST", request), env)).status).toBe(403);
    const forged = await nextWorkspaceKey({ workspaceId: w.ws, sender: other.keypair, admins: [{ userId: "me", publicJwk: owner.keypair.publicJwk, fingerprint: owner.keypair.fingerprint }] });
    expect((await convert(owner, w.ws, { ...request, wrappedKey: forged.wraps[0]!.wrap })).status).toBe(400);
    await expectUntouched(owner, w);
    expect((await convert(owner, w.ws, request)).status).toBe(200);
    const again = await convert(owner, w.ws, request);
    expect(again.status).toBe(409);
    expect((await body<{ code: string }>(again)).code).toBe("already_shared");
  });
});
