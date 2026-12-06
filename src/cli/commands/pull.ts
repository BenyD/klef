// SPDX-License-Identifier: AGPL-3.0-or-later

import { command } from "../invocation.ts";
import path from "node:path";
import { requireApi } from "../session.ts";
import type { CurrentVersion } from "../api.ts";
import type { ProjectConfig } from "../project-config.ts";
import { requireAccess, resolveTarget } from "../resolve.ts";
import { requireConfig, requireVault, rerun, unlockedVault } from "../common.ts";
import { CliError, done, emit, warn } from "../ui.ts";
import { syncTargets } from "../targets.ts";
import { countVariables, describeWrite } from "../output.ts";
import { flagValue, hasFlag, type ParsedArgs } from "../args.ts";
import { resolveWritePath } from "../write-path.ts";
import { readLocalFile, writeEnvFile } from "../env-file.ts";
import { loadSyncState, recordSynced } from "../sync-state.ts";
import { vaultFiles } from "../vault-files.ts";

/**
 * Which file in the vault to pull. `--file` names a sibling in the same
 * project without re-linking the directory, which is how a repo holding both
 * .env.local and .env.production is handled; the linked file is the default.
 */
export function pullTarget(
  config: ProjectConfig,
  fileFlag: string | null,
): ProjectConfig {
  return fileFlag ? { ...config, file: fileFlag } : config;
}

/**
 * Write the vault's copy of this repo's env files to disk: the linked one, the
 * one `--file` names, or with `--all` every file `.klef.json` lists. However
 * many files, the vault is opened once, so `--all` asks for the passphrase at
 * most once and not at all while `klef unlock` holds the key.
 *
 * Note what is *not* here: no way to print a value, no --stdout, no --print.
 * The decrypted text goes to a file and nowhere else, because anything this
 * command writes to a terminal ends up in the context window of whatever agent
 * ran it. See docs/AGENT_ACCESS.md.
 */
export async function pull(
  args: ParsedArgs,
  env: NodeJS.ProcessEnv,
  cwd: string,
  prompt?: (question: string) => Promise<string>,
): Promise<number> {
  const config = await requireConfig(cwd);

  const targets = syncTargets(config, {
    all: hasFlag(args, "all"),
    file: flagValue(args, "file"),
    path: flagValue(args, "path"),
  });

  const api = await requireApi(env);
  const tree = await api.tree();

  // Resolve and check everything before writing anything, so `--all` either
  // writes every file or fails without touching the working tree.
  // Under --all, a team environment this person cannot open is skipped and
  // said so (a repo can list .env.production for a developer who holds only
  // development); named on its own, it is an error.
  const all = hasFlag(args, "all");
  const reachable = targets.filter((target) => {
    const resolved = resolveTarget(tree, pullTarget(config, target.file));
    if (all && resolved.access === "none") {
      warn(`Skipped ${resolved.fileName}: you do not have access to it in ${resolved.workspaceName}.`, "no_access");
      return false;
    }
    return true;
  });
  const planned = reachable.map((target) => {
    const resolved = requireAccess(resolveTarget(tree, pullTarget(config, target.file)));
    // Constrained to this directory on purpose: an agent that can be talked
    // into running `klef pull` must not be able to choose where the plaintext
    // lands.
    const destination = resolveWritePath(cwd, target.path ?? resolved.fileName);
    return { resolved, destination };
  });

  for (const { resolved } of planned) {
    if (!resolved.currentVersionId) {
      throw new CliError("not_found", `${resolved.fileName} has no saved version yet, so there is nothing to pull.`, {
        hint: "Push it first, or save it in the web app.",
        next: [command(`push --file ${resolved.fileName}`)],
      });
    }
  }

  const keyMaterial = await requireVault(api);

  const versions: CurrentVersion[] = [];
  for (const { resolved } of planned) {
    const { version } = await api.currentVersion(resolved.fileId);
    if (!version) {
      throw new CliError("server", "The current version disappeared between listing and fetching it.", {
        hint: "Something saved at the same moment. Run it again.",
      });
    }
    versions.push(version);
  }

  // Everything above this line handled ciphertext only. The unlock is local,
  // either in this process or in the unlock agent, and the key is
  // non-extractable in both.
  const cipher = await unlockedVault(keyMaterial, env, prompt);
  const files = vaultFiles(api, tree, cipher);
  const plaintexts = [];
  for (const version of versions) plaintexts.push(await files.decrypt(version));

  // Never lose an edit: a local file that differs from the vault and has
  // changed since it last matched it (or never matched it on this machine)
  // holds work the vault doesn't. Checked for every file before writing any,
  // so a refusal leaves the whole working tree as it was.
  if (!hasFlag(args, "force")) {
    const baselines = await loadSyncState(env);
    const edited: string[] = [];
    for (const [i, { destination }] of planned.entries()) {
      const local = await readLocalFile(destination);
      if (!local || local.text === plaintexts[i]) continue;
      const baseline = baselines[destination];
      const untouched = baseline && baseline.mtimeMs === local.mtimeMs && baseline.size === local.size;
      if (!untouched) edited.push(path.relative(cwd, destination) || destination);
    }
    if (edited.length > 0) {
      const which = edited.length === 1 ? `${edited[0]} has` : `${edited.join(", ")} have`;
      throw new CliError("conflict", `${which} edits that aren't in the vault. Nothing was written.`, {
        hint: "sync merges them with the vault; --force replaces them with the vault's copy.",
        next: [command("sync"), rerun("pull", args, ["--force"])],
      });
    }
  }

  const written: { file: string; path: string; variables: number; version: string }[] = [];
  for (const [i, { resolved, destination }] of planned.entries()) {
    const plaintext = plaintexts[i]!;
    await writeEnvFile(destination, plaintext, cwd);
    const shown = path.relative(cwd, destination) || resolved.fileName;
    const variables = countVariables(plaintext);
    written.push({ file: resolved.fileName, path: shown, variables, version: versions[i]!.id });
    done(describeWrite({ path: shown, variableCount: variables }));
  }
  // What `sync` measures "edited since" against.
  await recordSynced(
    env,
    planned.map(({ destination }, i) => ({ file: destination, versionId: versions[i]!.id })),
  );
  emit({ files: written });
  return 0;
}
