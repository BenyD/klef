import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectNode } from "../shared/api-types.ts";
import { decryptBlob, encryptBlob, importAesKey, randomBytes } from "../shared/crypto.ts";
import { nextWorkspaceKey, openEnvKeyAsAdmin } from "../shared/team-keys.ts";
import { generateUserKey } from "../shared/user-key.ts";

// The browser's half of a project move. The server is replaced by one version
// per file and a recorder for the request; the encryption is real.

const state = vi.hoisted(() => ({ blobs: new Map<string, unknown>(), keyring: null as unknown, sent: vi.fn() }));

vi.mock("./structure-api.ts", () => ({
  listVersions: async (fileId: string) => ({ versions: [{ id: `${fileId}-v1` }] }),
  getVersion: async (fileId: string, id: string) => ({ version: { id, blob: state.blobs.get(fileId), keyScope: null, keyGen: null } }),
}));
vi.mock("./team-api.ts", async (original) => ({ ...(await original<object>()), moveProjectRequest: state.sent }));
vi.mock("./team-keyring.ts", async (original) => ({ ...(await original<object>()), keyringFor: () => state.keyring }));

import { moveProject } from "./team-files.ts";
import type * as teamApi from "./team-api.ts";

type MoveBody = Parameters<typeof teamApi.moveProjectRequest>[1];

const TARGET = "11111111-1111-4111-8111-111111111111";
const file = (id: string, name: string, environment: string | null) => ({ id, name, environment, currentVersionId: `${id}-v1`, createdAt: "" });
const project: ProjectNode = {
  id: "project-1",
  name: "api",
  framework: null,
  icon: null,
  createdAt: "",
  files: [file("prod", ".env.production", null), file("plain", ".env", null), file("set", ".env.local", "staging")],
};

async function setup() {
  const dek = await importAesKey(randomBytes(32));
  const { keypair } = await generateUserKey(dek, "me");
  const ws = await nextWorkspaceKey({ workspaceId: TARGET, sender: keypair, admins: [{ userId: "me", publicJwk: keypair.publicJwk, fingerprint: keypair.fingerprint }] });
  for (const f of project.files) state.blobs.set(f.id, await encryptBlob(dek, `FROM=${f.id}\n`));
  state.keyring = { keypair: async () => keypair, team: async () => ({ workspace: { gen: 1, key: ws.key } }), forget: () => {}, place: () => undefined };
  return { dek, workspaceKey: ws.key };
}

const sentBody = () => state.sent.mock.calls[0]![1] as MoveBody;

describe("moveProject", () => {
  beforeEach(() => {
    state.sent.mockReset();
    state.sent.mockResolvedValue({ ok: true });
  });

  it("encrypts an unlabelled file under the environment its name implies when moving into a team", async () => {
    const { dek, workspaceKey } = await setup();
    await moveProject(dek, project, { id: TARGET, team: true });
    const { envKeys, versions } = sentBody();
    expect(envKeys.map((k) => k.environment).sort()).toEqual(["", "production", "staging"]);

    const open = async (environment: string, fileId: string) => {
      const { adminWrapped } = envKeys.find((k) => k.environment === environment)!;
      const key = await openEnvKeyAsAdmin(workspaceKey, adminWrapped, { workspaceId: TARGET, projectId: project.id, environment, gen: 1, workspaceGen: 1 });
      return decryptBlob(await importAesKey(key), versions.find((v) => v.id === `${fileId}-v1`)!.blob);
    };
    expect(await open("production", "prod")).toBe("FROM=prod\n");
    expect(await open("", "plain")).toBe("FROM=plain\n");
    expect(await open("staging", "set")).toBe("FROM=set\n");
    // The key Developers are given does not open the production file.
    await expect(open("", "prod")).rejects.toThrow();
  });

  it("makes no environment keys when moving to a personal workspace", async () => {
    const { dek } = await setup();
    await moveProject(dek, project, { id: TARGET, team: false });
    const { envKeys, versions } = sentBody();
    expect(envKeys).toEqual([]);
    expect(await decryptBlob(dek, versions.find((v) => v.id === "prod-v1")!.blob)).toBe("FROM=prod\n");
  });
});
