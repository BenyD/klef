// The browser's keys for team workspaces (docs/SHARING_DESIGN.md, section
// 4). Personal files decrypt with the session DEK exactly as before; a team
// file's version names its environment key and generation, and this opens
// that key from what the server stores for the signed-in person:
//
//   DEK -> sharing private key -> workspace key (owners, admins)
//                              -> or a grant wrapped to me (members)
//       -> environment key -> chain back to the version's generation
//
// Everything opened here stays in memory for the unlocked session and is
// dropped with the DEK.

import type { VaultTree, WorkspaceKeysResponse } from "../shared/api-types.ts";
import { decryptBlob, encryptBlob } from "../shared/crypto.ts";
import { nextEnvKey } from "../shared/team-keys.ts";
import { envKeyAt, openTeamKeys, type EnvKeyState, type OpenedTeamKeys } from "../shared/team-unlock.ts";
import type { TeamRole } from "../shared/team-roles.ts";
import type { EncryptedBlob } from "../shared/types.ts";
import {
  generateUserKey,
  openPins,
  openUserKey,
  sealPins,
  type FingerprintPins,
  type UserKeypair,
} from "../shared/user-key.ts";
import { distrustMessage, trustSender } from "../shared/team-trust.ts";
import * as teamApi from "./team-api.ts";

/** A stored version as the API returns it. */
export interface KeyedVersion {
  blob: EncryptedBlob;
  keyScope?: string | null;
  keyGen?: number | null;
}

/** Where a file lives, from the tree. */
export interface FilePlace {
  workspaceId: string;
  projectId: string;
  environment: string | null;
  team: boolean;
}

export interface OpenedTeam extends OpenedTeamKeys {
  role: TeamRole;
  /** `${projectId}\n${environment}` to env key id. */
  byLabel: Map<string, string>;
}

const labelKey = (projectId: string, environment: string) => `${projectId}\n${environment}`;

export class NoEnvironmentKeyError extends Error {
  /** True when a key was there but its sender failed the trust check (team-trust.ts). */
  distrusted: boolean;
  constructor(message: string, distrusted = false) {
    super(message);
    this.distrusted = distrusted;
  }
}

type Api = Pick<typeof teamApi, "getMyKey" | "putMyKey" | "getWorkspaceKeys" | "createEnvKey" | "putPins">;

export class TeamKeyring {
  private places = new Map<string, FilePlace>();
  private roles = new Map<string, TeamRole>();
  private teams = new Map<string, Promise<OpenedTeam>>();
  private keypairPromise: Promise<UserKeypair> | null = null;
  private derived = new Map<string, Promise<CryptoKey>>();

  constructor(
    private readonly dek: CryptoKey,
    private readonly userId: string,
    private readonly api: Api = teamApi,
  ) {}

  /** Learn where every file lives and which workspaces are teams. */
  index(tree: VaultTree): void {
    this.places.clear();
    this.roles.clear();
    for (const ws of tree.workspaces) {
      if (ws.team) this.roles.set(ws.id, ws.team.role);
      for (const p of ws.projects) {
        for (const f of p.files) {
          this.places.set(f.id, { workspaceId: ws.id, projectId: p.id, environment: f.environment, team: !!ws.team });
        }
      }
    }
  }

  place(fileId: string): FilePlace | undefined {
    return this.places.get(fileId);
  }

  /** My sharing keypair, created and uploaded the first time it is needed. */
  keypair(): Promise<UserKeypair> {
    this.keypairPromise ??= (async () => {
      const { key } = await this.api.getMyKey();
      if (key) return openUserKey(this.dek, this.userId, key);
      const { record, keypair } = await generateUserKey(this.dek, this.userId);
      try {
        await this.api.putMyKey(record);
        return keypair;
      } catch (e) {
        // Another tab won the race: use the key that is stored now.
        if (e instanceof teamApi.TeamApiError && e.status === 409) {
          const again = await this.api.getMyKey();
          if (again.key) return openUserKey(this.dek, this.userId, again.key);
        }
        throw e;
      }
    })();
    this.keypairPromise.catch(() => (this.keypairPromise = null));
    return this.keypairPromise;
  }

  /** Drop what is cached for a team, after a rotation or a refused write. */
  forget(workspaceId: string): void {
    this.teams.delete(workspaceId);
    for (const key of [...this.derived.keys()]) if (key.startsWith(`${workspaceId}\n`)) this.derived.delete(key);
  }

  team(workspaceId: string): Promise<OpenedTeam> {
    let opened = this.teams.get(workspaceId);
    if (!opened) {
      opened = this.open(workspaceId);
      this.teams.set(workspaceId, opened);
      opened.catch(() => this.teams.delete(workspaceId));
    }
    return opened;
  }

  private async open(workspaceId: string): Promise<OpenedTeam> {
    this.refused = null;
    const [me, keys, pins] = await Promise.all([this.keypair(), this.api.getWorkspaceKeys(workspaceId), this.pins()]);
    // Each wrap's sender must be someone entitled to give out keys, with the
    // key this account has seen for them before (team-trust.ts). What fails
    // that, or fails to open, is skipped; the rest of the team still opens.
    const newPins: Record<string, string> = {};
    const opened = await openTeamKeys(me, workspaceId, keys, {
      trust: (fingerprint) => {
        const verdict = trustSender(fingerprint, keys.senderInfo?.[fingerprint], { ...pins, ...newPins });
        if (!verdict.ok) {
          this.refused = distrustMessage(verdict.reason);
          throw new NoEnvironmentKeyError(this.refused, true);
        }
        if (verdict.pin) newPins[verdict.pin.userId] = verdict.pin.fingerprint;
      },
    });
    if (Object.keys(newPins).length) void this.savePins(newPins).catch(() => {});
    const byLabel = new Map([...opened.envKeys.values()].map((k) => [labelKey(k.projectId, k.environment), k.id]));
    return { ...opened, role: this.roles.get(workspaceId) ?? (opened.workspace ? "admin" : "member"), byLabel };
  }

  /** The last wrap refused by the trust check, to say why a key is missing. */
  refused: string | null = null;

  private missing(plain: string): NoEnvironmentKeyError {
    return this.refused ? new NoEnvironmentKeyError(this.refused, true) : new NoEnvironmentKeyError(plain);
  }

  private pinsPromise: Promise<FingerprintPins> | null = null;

  /** This person's pinned fingerprints, opened with the DEK. */
  pins(): Promise<FingerprintPins> {
    this.pinsPromise ??= this.api
      .getMyKey()
      .then(({ key }) => openPins(this.dek, this.userId, key?.pins ?? null))
      .catch(() => ({}));
    return this.pinsPromise;
  }

  /** Add pins (people this account has now verified or seen as admins) and store them. */
  async savePins(add: FingerprintPins): Promise<void> {
    const merged = { ...(await this.pins()), ...add };
    this.pinsPromise = Promise.resolve(merged);
    await this.api.putPins(await sealPins(this.dek, this.userId, merged));
  }

  /** The environment key for one generation, as a non-extractable AES key. */
  private envKey(team: OpenedTeam, state: EnvKeyState, gen: number): Promise<CryptoKey> {
    const cacheKey = `${team.workspaceId}\n${state.id}\n${gen}`;
    let key = this.derived.get(cacheKey);
    if (!key) {
      if (!state.current) throw this.missing("You do not have the key for this environment yet.");
      key = envKeyAt(state, gen);
      this.derived.set(cacheKey, key);
      key.catch(() => this.derived.delete(cacheKey));
    }
    return key;
  }

  /**
   * Find which team holds an environment key id. With the file's id, only
   * its own team is looked at; otherwise every opened team, then the rest.
   * `fresh` refetches, for a version saved after another admin rotated.
   */
  private async findScope(scope: string, fileId?: string, fresh = false): Promise<{ team: OpenedTeam; state: EnvKeyState } | null> {
    const own = fileId ? this.places.get(fileId)?.workspaceId : undefined;
    if (own) {
      if (fresh) this.forget(own);
      const team = await this.team(own).catch(() => null);
      const state = team?.envKeys.get(scope);
      return team && state ? { team, state } : null;
    }
    for (const opened of this.teams.values()) {
      const team = await opened.catch(() => null);
      const state = team?.envKeys.get(scope);
      if (team && state && !fresh) return { team, state };
    }
    for (const workspaceId of this.roles.keys()) {
      if (fresh || !this.teams.has(workspaceId)) this.forget(workspaceId);
      const team = await this.team(workspaceId).catch(() => null);
      const state = team?.envKeys.get(scope);
      if (team && state) return { team, state };
    }
    return null;
  }

  /** Decrypt a stored version, whichever key it is under. Pass the file id when known. */
  async decrypt(version: KeyedVersion, fileId?: string): Promise<string> {
    if (!version.keyScope || version.keyGen == null) return decryptBlob(this.dek, version.blob);
    let found = await this.findScope(version.keyScope, fileId);
    // Saved under a generation newer than the one held here: someone rotated
    // since this team was opened. Fetch its keys again, once.
    if (found && version.keyGen > found.state.gen) found = await this.findScope(version.keyScope, fileId, true);
    if (!found) throw this.missing("You do not have the key for this environment.");
    return decryptBlob(await this.envKey(found.team, found.state, version.keyGen), version.blob);
  }

  /**
   * Encrypt text for a file: the DEK for personal files, the environment's
   * current key in a team. An owner or admin saving the first file of an
   * environment creates its key here.
   */
  async encryptFor(fileId: string, text: string): Promise<{ blob: EncryptedBlob; keyGen?: number }> {
    const place = this.places.get(fileId);
    if (!place?.team) return { blob: await encryptBlob(this.dek, text) };
    const environment = place.environment ?? "";
    let team = await this.team(place.workspaceId);
    let scope = team.byLabel.get(labelKey(place.projectId, environment));
    if (!scope) {
      if (!team.workspace) {
        throw new NoEnvironmentKeyError(
          this.roles.get(place.workspaceId) === "member"
            ? "This environment has no key yet. Ask a team admin to save its first file."
            : "You do not have the team's key yet. Another admin gives it to you from Members.",
        );
      }
      const { generation } = await nextEnvKey({
        workspaceId: place.workspaceId,
        projectId: place.projectId,
        environment,
        workspace: team.workspace,
        sender: await this.keypair(),
        grantees: [],
      });
      try {
        await this.api.createEnvKey(place.projectId, {
          environment,
          gen: 1,
          workspaceGen: team.workspace.gen,
          adminWrapped: generation.adminWrapped,
        });
      } catch (e) {
        // Someone else made it first: theirs is the one to use.
        if (!(e instanceof teamApi.TeamApiError && e.code === "env_key_exists")) throw e;
      }
      this.forget(place.workspaceId);
      team = await this.team(place.workspaceId);
      scope = team.byLabel.get(labelKey(place.projectId, environment));
      if (!scope) throw new NoEnvironmentKeyError("This environment's key could not be created.");
    }
    const state = team.envKeys.get(scope)!;
    return { blob: await encryptBlob(await this.envKey(team, state, state.gen), text), keyGen: state.gen };
  }
}

// --- the session's keyring ---------------------------------------------------

let session: { dek: CryptoKey; keyring: TeamKeyring } | null = null;
let lastTree: VaultTree | null = null;

/** Called by the vault provider whenever the DEK changes (unlock, lock). */
export function setSessionKeys(dek: CryptoKey | null, userId: string): void {
  if (!dek) {
    session = null;
    return;
  }
  if (session?.dek === dek) return;
  session = { dek, keyring: new TeamKeyring(dek, userId) };
  if (lastTree) ready(lastTree);
}

/**
 * Index the tree, and when there are teams make sure this person has a
 * sharing key: an admin can only give access to someone who has one, and an
 * invitee only reaches the app (and so an unlocked vault) after accepting.
 */
function ready(tree: VaultTree): void {
  if (!session) return;
  session.keyring.index(tree);
  if (tree.workspaces.some((w) => w.team)) void session.keyring.keypair().catch(() => {});
}

/** Called whenever the tree loads, so the keyring knows where files live. */
export function indexTree(tree: VaultTree): void {
  lastTree = tree;
  ready(tree);
}

/** The keyring for the unlocked session, if this DEK is the session's. */
export function keyringFor(dek: CryptoKey): TeamKeyring | null {
  return session?.dek === dek ? session.keyring : null;
}

/** Decrypt a version with the right key; personal versions use `dek` directly. */
export function decryptVersion(dek: CryptoKey, version: KeyedVersion, fileId?: string): Promise<string> {
  if (!version.keyScope) return decryptBlob(dek, version.blob);
  const keyring = keyringFor(dek);
  if (!keyring) throw new NoEnvironmentKeyError("Unlock the vault again to open team files.");
  return keyring.decrypt(version, fileId);
}

/** Encrypt a file's new text with the right key. */
export async function encryptForFile(dek: CryptoKey, fileId: string, text: string): Promise<{ blob: EncryptedBlob; keyGen?: number }> {
  const keyring = keyringFor(dek);
  return keyring ? keyring.encryptFor(fileId, text) : { blob: await encryptBlob(dek, text) };
}

export type { WorkspaceKeysResponse };
