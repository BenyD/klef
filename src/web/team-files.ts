// Reading and saving file text with the right key: the session DEK for
// personal files, the environment's key for team files (team-keyring.ts).
import { getCurrentVersion, saveVersion } from "./structure-api.ts";
import type { EncryptedBlob, WrappedKey } from "../shared/types.ts";
import { TeamApiError } from "./team-api.ts";
import { decryptVersion, encryptForFile, keyringFor, NoEnvironmentKeyError } from "./team-keyring.ts";
import type { ProjectNode, TeamMember, WorkspaceNode } from "../shared/api-types.ts";
import { decryptBlob, encryptBlob, importAesKey } from "../shared/crypto.ts";
import { keysOf } from "../shared/env-drift.ts";
import { effectiveEnvironment } from "../shared/env-from-name.ts";
import { getTree, getVersion, listVersions } from "./structure-api.ts";
import {
  nextEnvKey,
  nextWorkspaceKey,
  planRotation,
  wrapToPerson,
  type HeldEnvKey,
  type Member,
} from "../shared/team-keys.ts";
import { isAdmin } from "../shared/team-roles.ts";
import { mapPool } from "./lib/map-pool.ts";
import * as teamApi from "./team-api.ts";

export { decryptVersion };

/**
 * Encrypt and save a new version. If a team's key was rotated since it was
 * fetched, refetch the team's keys once and save under the new generation.
 * With `baseVersionId`, the save is refused (`version_conflict`) if someone
 * saved a newer version since the edit began.
 */
export async function saveFileText(dek: CryptoKey, fileId: string, text: string, baseVersionId?: string | null) {
  const first = await encryptForFile(dek, fileId, text);
  try {
    return await saveVersion(fileId, first.blob, first.keyGen, baseVersionId);
  } catch (e) {
    const keyring = keyringFor(dek);
    const place = keyring?.place(fileId);
    if (!(e instanceof TeamApiError && e.code === "key_rotated" && keyring && place?.team)) throw e;
    keyring.forget(place.workspaceId);
    const again = await encryptForFile(dek, fileId, text);
    return saveVersion(fileId, again.blob, again.keyGen, baseVersionId);
  }
}

// --- team administration, from this browser ---------------------------------
//
// Only an owner's or admin's client can make a key or a wrap; the server
// stores them. These run the steps the design describes: share a workspace, give
// waiting people their keys, and rotate what someone could open.


function keyringOrThrow(dek: CryptoKey) {
  const keyring = keyringFor(dek);
  if (!keyring) throw new NoEnvironmentKeyError("Unlock the vault again first.");
  return keyring;
}

/**
 * Make a workspace shareable, just before its first invite (design 6.2). It
 * keeps its id; its files, history included, go from this person's DEK to
 * fresh environment keys under a new workspace key. Nothing changes on the
 * server until everything is encrypted, and then all of it does at once, so
 * closing the tab part way leaves the workspace as it was. Does nothing when
 * it is already shareable (another tab got there first).
 */
export async function shareWorkspace(
  dek: CryptoKey,
  workspaceId: string,
  onProgress?: (done: number, total: number) => void,
): Promise<void> {
  const keyring = keyringOrThrow(dek);
  // Fresh, because the server refuses anything but the files as they are now.
  const node = (await getTree()).workspaces.find((w) => w.id === workspaceId);
  if (!node) throw new Error("This workspace is gone.");
  if (node.team) return;

  const me = await keyring.keypair();
  const self = { userId: "me", publicJwk: me.publicJwk, fingerprint: me.fingerprint };
  const ws = await nextWorkspaceKey({ workspaceId, sender: me, admins: [self] });
  const envKeys: { projectId: string; environment: string; adminWrapped: WrappedKey }[] = [];
  const files: { fileId: string; environment: string; key: CryptoKey }[] = [];
  for (const project of node.projects) {
    const keys = new Map<string, CryptoKey>();
    for (const f of project.files) {
      // The server gives an unlabelled file the label its name implies.
      const environment = effectiveEnvironment(f.name, f.environment) ?? "";
      let key = keys.get(environment);
      if (!key) {
        const made = await nextEnvKey({
          workspaceId,
          projectId: project.id,
          environment,
          workspace: { gen: 1, key: ws.key },
          sender: me,
          grantees: [],
        });
        key = await importAesKey(made.key);
        made.key.fill(0);
        keys.set(environment, key);
        envKeys.push({ projectId: project.id, environment, adminWrapped: made.generation.adminWrapped });
      }
      files.push({ fileId: f.id, environment, key });
    }
  }
  ws.key.fill(0);

  const versions = await reencrypt(dek, files, "Nothing was changed.", onProgress);
  try {
    await teamApi.shareWorkspaceRequest(workspaceId, {
      wrappedKey: ws.wraps[0]!.wrap,
      envKeys,
      versions: versions.map(({ id, file, blob }) => ({ id, environment: file.environment, blob })),
    });
  } catch (e) {
    // Another tab shared it while this one was encrypting: that is the
    // outcome asked for, and this tab's keys were never stored.
    if (!(e instanceof TeamApiError && e.code === "already_shared")) throw e;
  }
  keyring.forget(workspaceId);
}

/**
 * Wrap every key one person is waiting for: the workspace key if they are an
 * admin without it, and the environment keys their grants call for. Only to
 * the exact key whose fingerprint the admin was shown (and checked with the
 * person): if the server now offers a different key for them, nothing is
 * wrapped. Giving access pins that fingerprint. Returns how many were stored.
 */
export async function giveAccess(
  dek: CryptoKey,
  workspaceId: string,
  person: { userId: string; fingerprint: string },
): Promise<number> {
  const keyring = keyringOrThrow(dek);
  keyring.forget(workspaceId);
  const [me, team, pending] = await Promise.all([keyring.keypair(), keyring.team(workspaceId), teamApi.getPending(workspaceId)]);
  if (!team.workspace) throw new NoEnvironmentKeyError("You need the team's key to give access.");
  const theirs = [...pending.admins, ...pending.grants].filter((t) => t.userId === person.userId);
  if (theirs.some((t) => t.fingerprint !== person.fingerprint)) {
    throw new Error("The key the server offers for this person is not the one shown. Nothing was given; check fingerprints again.");
  }
  const workspace = [];
  for (const a of pending.admins.filter((t) => t.userId === person.userId)) {
    workspace.push({
      userId: a.userId,
      wrap: await wrapToPerson(team.workspace.key, { kind: "workspace", workspaceId }, team.workspace.gen, me, a),
    });
  }
  const grants = [];
  for (const g of pending.grants.filter((t) => t.userId === person.userId)) {
    const state = [...team.envKeys.values()].find((k) => k.projectId === g.projectId && k.environment === g.environment);
    if (!state?.current || state.gen !== g.gen) continue;
    const scope = { kind: "env" as const, workspaceId, projectId: g.projectId, environment: g.environment };
    grants.push({ userId: g.userId, projectId: g.projectId, environment: g.environment, wrap: await wrapToPerson(state.current, scope, g.gen, me, g) });
  }
  await keyring.savePins({ [person.userId]: person.fingerprint }).catch(() => {});
  if (workspace.length + grants.length === 0) return 0;
  const { stored } = await teamApi.putWraps(workspaceId, { workspace, grants });
  return stored;
}

/**
 * Keys owed to people whose fingerprints this account has already checked
 * (pinned): a new environment, a moved project, a rotation for someone who
 * had no sharing key yet. Safe to run whenever an admin opens the team,
 * because it only wraps to keys that match a pin.
 */
export async function giveAccessToVerified(dek: CryptoKey, workspaceId: string): Promise<number> {
  const keyring = keyringOrThrow(dek);
  const [pending, pins] = await Promise.all([teamApi.getPending(workspaceId), keyring.pins()]);
  const people = new Map<string, string>();
  for (const t of [...pending.admins, ...pending.grants]) if (pins[t.userId] === t.fingerprint) people.set(t.userId, t.fingerprint);
  let stored = 0;
  for (const [userId, fingerprint] of people) stored += await giveAccess(dek, workspaceId, { userId, fingerprint });
  return stored;
}

function asMember(m: TeamMember): Member | null {
  return m.fingerprint && m.publicJwk ? { userId: m.userId, fingerprint: m.fingerprint, publicJwk: m.publicJwk } : null;
}

/**
 * Rotate whatever is due: everything when the workspace key is due (an admin
 * left), otherwise the environment keys someone lost. New generations are
 * wrapped to everyone who still has access and has a sharing key; anyone
 * without one is filled in later by giveAccess.
 */
export async function rotateDueKeys(dek: CryptoKey, workspaceId: string): Promise<boolean> {
  const keyring = keyringOrThrow(dek);
  keyring.forget(workspaceId);
  const [me, team, pending, roster] = await Promise.all([
    keyring.keypair(),
    keyring.team(workspaceId),
    teamApi.getPending(workspaceId),
    teamApi.getMembers(workspaceId),
  ]);
  if (!team.workspace) throw new NoEnvironmentKeyError("You need the team's key to rotate it.");
  const due = pending.rotationDue;
  if (!due.workspace && due.envKeys.length === 0) return false;

  const admins = roster.members.filter((m) => isAdmin(m.role)).flatMap((m) => asMember(m) ?? []);
  const states = [...team.envKeys.values()].filter(
    (k) => due.workspace || due.envKeys.some((d) => d.projectId === k.projectId && d.environment === k.environment),
  );
  const envKeys: HeldEnvKey[] = states.map((k) => {
    if (!k.current) throw new NoEnvironmentKeyError("A key due for rotation could not be opened.");
    return {
      projectId: k.projectId,
      environment: k.environment,
      gen: k.gen,
      key: k.current,
      grantees: roster.members
        .filter((m) => !isAdmin(m.role) && m.grants?.some((g) => g.projectId === k.projectId && g.environment === k.environment))
        .flatMap((m) => asMember(m) ?? []),
    };
  });
  const { plan } = await planRotation({
    workspaceId,
    sender: me,
    workspace: team.workspace,
    rotateWorkspace: due.workspace,
    admins,
    envKeys,
  });
  await teamApi.rotateKeys(workspaceId, plan);
  keyring.forget(workspaceId);
  return true;
}

// Versions fetched at once in a move. Each is its own request, and waiting on
// them one by one is what made a long history slow; the encryption is not.
const MOVE_CONCURRENCY = 8;

/**
 * Every stored version of these files, decrypted here and encrypted again
 * under each file's new key. The contract: each new blob is checked to
 * decrypt to the same text, byte for byte, before any of it is sent.
 */
async function reencrypt<F extends { fileId: string; key: CryptoKey }>(
  dek: CryptoKey,
  files: readonly F[],
  unchanged: string,
  onProgress?: (done: number, total: number) => void,
): Promise<{ id: string; file: F; blob: EncryptedBlob }[]> {
  const all = (
    await mapPool(files, MOVE_CONCURRENCY, async (file) => (await listVersions(file.fileId)).versions.map((v) => ({ file, id: v.id })))
  ).flat();
  let done = 0;
  return mapPool(all, MOVE_CONCURRENCY, async ({ file, id }) => {
    const { version } = await getVersion(file.fileId, id);
    const text = await decryptVersion(dek, version, file.fileId);
    const blob = await encryptBlob(file.key, text);
    if ((await decryptBlob(file.key, blob)) !== text) throw new Error(`A version did not survive re-encryption. ${unchanged}`);
    onProgress?.(++done, all.length);
    return { id, file, blob };
  });
}

/**
 * Move a project to another workspace (design 6.3): every version of every
 * file, history included, is decrypted here and encrypted again for the
 * target, under fresh environment keys for a team or this person's DEK for
 * their personal workspace. Each new blob is checked to decrypt to the same
 * text before anything is sent; the server swaps it all in one batch.
 */
export async function moveProject(
  dek: CryptoKey,
  project: ProjectNode,
  target: { id: string; team: boolean },
  onProgress?: (done: number, total: number) => void,
): Promise<void> {
  const keyring = keyringOrThrow(dek);
  // The server gives an unlabelled file the label its name implies.
  const labelOf = (f: ProjectNode["files"][number]) => effectiveEnvironment(f.name, f.environment) ?? "";
  const labels = [...new Set(project.files.map(labelOf))];

  // Fresh keys for a team target, made under its workspace key.
  const envKeys = new Map<string, { key: CryptoKey; adminWrapped: WrappedKey }>();
  let workspaceGen = 0;
  if (target.team) {
    keyring.forget(target.id);
    const team = await keyring.team(target.id);
    if (!team.workspace) throw new NoEnvironmentKeyError("You need the target team's key to move a project into it.");
    workspaceGen = team.workspace.gen;
    const me = await keyring.keypair();
    for (const environment of labels) {
      const { generation, key } = await nextEnvKey({
        workspaceId: target.id,
        projectId: project.id,
        environment,
        workspace: team.workspace,
        sender: me,
        grantees: [],
      });
      envKeys.set(environment, { key: await importAesKey(key), adminWrapped: generation.adminWrapped });
      key.fill(0);
    }
  }

  const out = await reencrypt(
    dek,
    project.files.map((f) => ({ fileId: f.id, key: target.team ? envKeys.get(labelOf(f))!.key : dek })),
    "Nothing was moved.",
    onProgress,
  );

  await teamApi.moveProjectRequest(project.id, {
    targetWorkspaceId: target.id,
    envKeys: [...envKeys].map(([environment, k]) => ({ environment, adminWrapped: k.adminWrapped, workspaceGen })),
    versions: out.map(({ id, blob }) => (target.team ? { id, blob, keyGen: 1 } : { id, blob })),
  });
  for (const id of new Set([target.id, keyring.place(project.files[0]?.id ?? "")?.workspaceId ?? ""])) {
    if (id) keyring.forget(id);
  }
}

/**
 * What someone could read in a team, by key name (design 8.4): the current
 * version of every file in the environments they held, decrypted here and
 * reduced to names. Shown when they are removed or lose access, because the
 * only way to take a value back is to rotate it at its provider. Never values.
 */
export async function exposedKeyNames(
  dek: CryptoKey,
  workspace: WorkspaceNode,
  held: "everything" | readonly { projectId: string; environment: string }[],
): Promise<{ names: string[]; files: number }> {
  const names = new Set<string>();
  let files = 0;
  for (const project of workspace.projects) {
    for (const file of project.files) {
      const label = file.environment ?? "";
      if (held !== "everything" && !held.some((h) => h.projectId === project.id && h.environment === label)) continue;
      const { version } = await getCurrentVersion(file.id).catch(() => ({ version: null }));
      if (!version) continue;
      const text = await decryptVersion(dek, version, file.id).catch(() => null);
      if (text === null) continue;
      files++;
      for (const key of keysOf(text)) names.add(key);
    }
  }
  return { names: [...names].sort(), files };
}
