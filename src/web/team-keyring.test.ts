import { describe, expect, it } from "vitest";
import type { VaultTree, WorkspaceKeysResponse } from "../shared/api-types.ts";
import { decryptBlob, encryptBlob, importAesKey, randomBytes } from "../shared/crypto.ts";
import { nextEnvKey, nextWorkspaceKey, planRotation, wrapToPerson, type Member } from "../shared/team-keys.ts";
import { generateUserKey, type UserKeyRecord } from "../shared/user-key.ts";
import type { WrappedKey } from "../shared/types.ts";
import { NoEnvironmentKeyError, TeamKeyring } from "./team-keyring.ts";

// The browser keyring against an in-memory stand-in for the server, built
// from the same core functions the real clients use.

const WS = "11111111-1111-4111-8111-111111111111";
const PROJECT = "project-1";

async function account(id: string) {
  const dek = await importAesKey(randomBytes(32));
  const { record, keypair } = await generateUserKey(dek, id);
  const member: Member = { userId: id, publicJwk: keypair.publicJwk, fingerprint: keypair.fingerprint };
  return { id, dek, record, keypair, member };
}

function tree(role: "owner" | "admin" | "member"): VaultTree {
  return {
    workspaces: [
      {
        id: WS,
        name: "Acme",
        icon: null,
        createdAt: "",
        team: { keyGen: 1, role, members: 1 },
        projects: [
          {
            id: PROJECT,
            name: "api",
            framework: null,
            icon: null,
            createdAt: "",
            files: [
              { id: "dev-file", name: ".env.development", currentVersionId: null, environment: "development", createdAt: "" },
              { id: "prod-file", name: ".env.production", currentVersionId: null, environment: "production", createdAt: "" },
            ],
          },
        ],
      },
      { id: "personal", name: "Mine", icon: null, createdAt: "", team: null, projects: [{ id: "p2", name: "x", framework: null, icon: null, createdAt: "", files: [{ id: "personal-file", name: ".env", currentVersionId: null, environment: null, createdAt: "" }] }] },
    ],
  };
}

function fakeApi(record: UserKeyRecord | null, keys: () => WorkspaceKeysResponse) {
  const created: { projectId: string; body: { environment: string; adminWrapped: WrappedKey } }[] = [];
  const pinsStored: WrappedKey[] = [];
  let stored = record;
  return {
    created,
    api: {
      getMyKey: async () => ({ key: stored ? { ...stored, pins: null, createdAt: "" } : null }),
      putMyKey: async (r: UserKeyRecord) => {
        stored = r;
        return { ok: true as const };
      },
      getWorkspaceKeys: async () => keys(),
      createEnvKey: async (projectId: string, body: { environment: string; gen: 1; workspaceGen: number; adminWrapped: WrappedKey }) => {
        created.push({ projectId, body });
        return { id: "new-key" };
      },
      putPins: async (p: WrappedKey) => {
        pinsStored.push(p);
        return { ok: true as const };
      },
    },
    pinsStored,
  };
}

describe("the browser keyring", () => {
  it("opens environment keys as an admin, through the workspace key, and reads old generations", async () => {
    const owner = await account("owner");
    const ws = await nextWorkspaceKey({ workspaceId: WS, sender: owner.keypair, admins: [owner.member] });
    const workspace = { gen: 1, key: ws.key };
    const g1 = await nextEnvKey({ workspaceId: WS, projectId: PROJECT, environment: "development", workspace, sender: owner.keypair, grantees: [] });
    const { plan, envKeys } = await planRotation({
      workspaceId: WS, sender: owner.keypair, workspace, rotateWorkspace: false, admins: [owner.member],
      envKeys: [{ projectId: PROJECT, environment: "development", gen: 1, key: g1.key, grantees: [] }],
    });
    const g2 = plan.envKeys[0]!;
    const response: WorkspaceKeysResponse = {
      workspace: { gen: 1, wrap: ws.wraps[0]!.wrap },
      envKeys: [{
        id: "dev-key", projectId: PROJECT, environment: "development", gen: 2,
        gens: [
          { gen: 1, workspaceGen: 1, adminWrapped: g1.generation.adminWrapped, prevWrapped: null },
          { gen: 2, workspaceGen: 1, adminWrapped: g2.adminWrapped, prevWrapped: g2.prevWrapped! },
        ],
      }],
      senders: { [owner.keypair.fingerprint]: owner.keypair.publicJwk },
      senderInfo: { [owner.keypair.fingerprint]: { userId: "owner", role: "owner" } },
    };
    const { api } = fakeApi(owner.record, () => response);
    const keyring = new TeamKeyring(owner.dek, "owner", api);
    keyring.index(tree("owner"));

    const old = await encryptBlob(await importAesKey(g1.key), "OLD=1\n");
    expect(await keyring.decrypt({ blob: old, keyScope: "dev-key", keyGen: 1 })).toBe("OLD=1\n");

    // New saves go under the current generation.
    const saved = await keyring.encryptFor("dev-file", "NEW=2\n");
    expect(saved.keyGen).toBe(2);
    expect(await decryptBlob(await importAesKey(envKeys.get(`${PROJECT}\ndevelopment`)!.key), saved.blob)).toBe("NEW=2\n");

    // Personal files are untouched by any of this.
    const personal = await keyring.encryptFor("personal-file", "P=1\n");
    expect(personal.keyGen).toBeUndefined();
    expect(await keyring.decrypt({ blob: personal.blob, keyScope: null, keyGen: null })).toBe("P=1\n");
  });

  it("opens only granted environments as a member", async () => {
    const owner = await account("owner");
    const bob = await account("bob");
    const workspace = { gen: 1, key: randomBytes(32) };
    const dev = await nextEnvKey({ workspaceId: WS, projectId: PROJECT, environment: "development", workspace, sender: owner.keypair, grantees: [bob.member] });
    const response: WorkspaceKeysResponse = {
      workspace: null,
      envKeys: [{
        id: "dev-key", projectId: PROJECT, environment: "development", gen: 1,
        gens: [{ gen: 1, workspaceGen: 1, adminWrapped: null, prevWrapped: null }],
        grant: { access: "write", keyGen: 1, wrap: dev.generation.grants[0]!.wrap },
      }],
      senders: { [owner.keypair.fingerprint]: owner.keypair.publicJwk },
      senderInfo: { [owner.keypair.fingerprint]: { userId: "owner", role: "owner" } },
    };
    const { api, created } = fakeApi(bob.record, () => response);
    const keyring = new TeamKeyring(bob.dek, "bob", api);
    keyring.index(tree("member"));

    const blob = await encryptBlob(await importAesKey(dev.key), "DEV=1\n");
    expect(await keyring.decrypt({ blob, keyScope: "dev-key", keyGen: 1 })).toBe("DEV=1\n");
    expect((await keyring.encryptFor("dev-file", "DEV=2\n")).keyGen).toBe(1);

    // Production has no key Bob can hold, and a member cannot make one.
    await expect(keyring.decrypt({ blob, keyScope: "prod-key", keyGen: 1 })).rejects.toBeInstanceOf(NoEnvironmentKeyError);
    await expect(keyring.encryptFor("prod-file", "X=1\n")).rejects.toBeInstanceOf(NoEnvironmentKeyError);
    expect(created).toEqual([]);
  });

  it("refuses a grant whose sender key the server swapped", async () => {
    const owner = await account("owner");
    const bob = await account("bob");
    const server = await account("server");
    const workspace = { gen: 1, key: randomBytes(32) };
    const scope = { kind: "env" as const, workspaceId: WS, projectId: PROJECT, environment: "development" };
    // The server makes its own key, wraps it to Bob, and claims the owner sent it.
    const forged = { ...(await wrapToPerson(randomBytes(32), scope, 1, server.keypair, bob.member)), sender: owner.keypair.fingerprint };
    const { api } = fakeApi(bob.record, () => ({
      workspace: null,
      envKeys: [{ id: "dev-key", projectId: PROJECT, environment: "development", gen: 1, gens: [{ gen: 1, workspaceGen: 1, adminWrapped: null, prevWrapped: null }], grant: { access: "write", keyGen: 1, wrap: forged } }],
      senders: { [owner.keypair.fingerprint]: owner.keypair.publicJwk },
      senderInfo: { [owner.keypair.fingerprint]: { userId: "owner", role: "owner" } },
    }));
    const keyring = new TeamKeyring(bob.dek, "bob", api);
    keyring.index(tree("member"));
    await expect(keyring.encryptFor("dev-file", "X=1\n")).rejects.toThrow();
    void workspace;
  });

  it("creates an environment's first key when an admin saves its first file, and its sharing key when missing", async () => {
    const owner = await account("owner");
    const ws = await nextWorkspaceKey({ workspaceId: WS, sender: owner.keypair, admins: [owner.member] });
    let envKeys: WorkspaceKeysResponse["envKeys"] = [];
    const { api, created } = fakeApi(null, () => ({
      workspace: { gen: 1, wrap: ws.wraps[0]!.wrap },
      envKeys,
      senders: { [owner.keypair.fingerprint]: owner.keypair.publicJwk },
      senderInfo: { [owner.keypair.fingerprint]: { userId: "owner", role: "owner" } },
    }));
    // The owner's stored key is the one their wrap was made to.
    await api.putMyKey(owner.record);
    const keyring = new TeamKeyring(owner.dek, "owner", {
      ...api,
      createEnvKey: async (projectId, body) => {
        const result = await api.createEnvKey(projectId, body);
        envKeys = [{ id: "dev-key", projectId, environment: body.environment, gen: 1, gens: [{ gen: 1, workspaceGen: 1, adminWrapped: body.adminWrapped, prevWrapped: null }] }];
        return result;
      },
    });
    keyring.index(tree("owner"));
    const saved = await keyring.encryptFor("dev-file", "FIRST=1\n");
    expect(saved.keyGen).toBe(1);
    expect(created).toHaveLength(1);
    expect(created[0]!.body.environment).toBe("development");
    expect(await keyring.decrypt({ blob: saved.blob, keyScope: "dev-key", keyGen: 1 })).toBe("FIRST=1\n");

    // Someone with no sharing key yet gets one made and uploaded.
    const fresh = await account("fresh");
    const { api: freshApi } = fakeApi(null, () => ({ workspace: null, envKeys: [], senders: {} }));
    const kp = await new TeamKeyring(fresh.dek, "fresh", freshApi).keypair();
    expect((await freshApi.getMyKey()).key?.fingerprint).toBe(kp.fingerprint);
  });

  it("uses a key only from a sender entitled to give it, and pins who that was", async () => {
    const owner = await account("owner");
    const bob = await account("bob");
    const mallory = await account("mallory");
    const workspace = { gen: 1, key: randomBytes(32) };
    const fromOwner = await nextEnvKey({ workspaceId: WS, projectId: PROJECT, environment: "development", workspace, sender: owner.keypair, grantees: [bob.member] });
    const fromMallory = await nextEnvKey({ workspaceId: WS, projectId: PROJECT, environment: "development", workspace, sender: mallory.keypair, grantees: [bob.member] });
    const response = (wrapBy: "owner" | "mallory", role: "owner" | "member", userId = wrapBy): WorkspaceKeysResponse => {
      const g = wrapBy === "owner" ? fromOwner : fromMallory;
      const kp = wrapBy === "owner" ? owner.keypair : mallory.keypair;
      return {
        workspace: null,
        envKeys: [{ id: "dev-key", projectId: PROJECT, environment: "development", gen: 1, gens: [{ gen: 1, workspaceGen: 1, adminWrapped: null, prevWrapped: null }], grant: { access: "write", keyGen: 1, wrap: g.generation.grants[0]!.wrap } }],
        senders: { [kp.fingerprint]: kp.publicJwk },
        senderInfo: { [kp.fingerprint]: { userId, role } },
      };
    };

    // A member (not an admin) gave the key: refused.
    const viaMember = fakeApi(bob.record, () => response("mallory", "member"));
    const k1 = new TeamKeyring(bob.dek, "bob", viaMember.api);
    k1.index(tree("member"));
    await expect(k1.encryptFor("dev-file", "X=1\n")).rejects.toThrow(/not a team admin/);

    // The owner gave it: accepted, and the owner's key pinned.
    const viaOwner = fakeApi(bob.record, () => response("owner", "owner"));
    const k2 = new TeamKeyring(bob.dek, "bob", viaOwner.api);
    k2.index(tree("member"));
    expect((await k2.encryptFor("dev-file", "X=1\n")).keyGen).toBe(1);
    await new Promise((r) => setTimeout(r, 0));
    expect(viaOwner.pinsStored).toHaveLength(1);

    // Later the server presents another key as the owner's: refused.
    const swapped = fakeApi({ ...bob.record }, () => response("mallory", "owner", "owner"));
    const k3 = new TeamKeyring(bob.dek, "bob", {
      ...swapped.api,
      getMyKey: async () => ({ key: { ...bob.record, pins: viaOwner.pinsStored[0]!, createdAt: "" } }),
    });
    k3.index(tree("member"));
    await expect(k3.encryptFor("dev-file", "X=1\n")).rejects.toThrow(/does not match/);
    // Marked as distrust, so the file pane warns instead of saying "waiting".
    await expect(k3.encryptFor("dev-file", "X=1\n")).rejects.toMatchObject({ distrusted: true });
  });
});
