// SPDX-License-Identifier: AGPL-3.0-or-later

import { command } from "../invocation.ts";
import { readLocalFile } from "../env-file.ts";
import { diffLines, diffStats, finalNewlineNote, isUnchanged } from "../../shared/diff.ts";
import { requireApi } from "../session.ts";
import { findFile, requireAccess, resolveProject, type ResolvedTarget } from "../resolve.ts";
import { confirmOrFail, requireConfig, requireVault, shellArg, unlockedVault } from "../common.ts";
import { CONFIG_FILENAME, listedFile, type ProjectConfig } from "../project-config.ts";
import { changedKeys } from "../key-diff.ts";
import { createVaultFile } from "../project-sync.ts";
import type { VaultTree } from "../../shared/api-types.ts";
import { CliError, done, emit, say, style, warn } from "../ui.ts";
import path from "node:path";
import { syncTargets, targetFlags, type SyncTarget } from "../targets.ts";
import { countVariables, describePush } from "../output.ts";
import { confirm } from "../prompt.ts";
import { pullTarget } from "./pull.ts";
import { resolveWritePath } from "../write-path.ts";
import type { ParsedArgs } from "../args.ts";
import { loadSyncState, recordSynced } from "../sync-state.ts";
import { vaultFiles } from "../vault-files.ts";

/**
 * Send this directory's env files to the vault as new versions: the linked
 * one, the one named (`push <file>` or `--file`), or with `--all` every file `.klef.json` lists.
 *
 * Two properties make this safer than it sounds. Saves are append-only, so the
 * previous version stays and a mistake is recoverable from the web app. And
 * the key comes from a passphrase typed at the terminal, either now or into
 * `klef unlock` earlier, so an agent cannot push unless a human unlocked.
 *
 * A file `.klef.json` lists that the vault does not have yet is created, as
 * `sync` does, under the same yes.
 *
 * The plaintext is uploaded exactly as it sits on disk. BLOB_FORMAT.md makes
 * the blob the source of truth byte-for-byte, so nothing here reformats,
 * sorts, or normalises line endings on the way up.
 */
export async function push(
  args: ParsedArgs,
  env: NodeJS.ProcessEnv,
  cwd: string,
  prompt?: (question: string) => Promise<string>,
  ask: (question: string) => Promise<boolean> = confirm,
): Promise<number> {
  const config = await requireConfig(cwd);

  const targets = syncTargets(config, targetFlags(args));

  // Read every file before touching the network, so a missing or empty one
  // stops the whole push rather than half of it.
  const local: { target: SyncTarget; source: string; plaintext: string; seen: { mtimeMs: number; size: number } }[] = [];
  for (const target of targets) {
    const shown = target.path ?? target.file;
    const source = resolveWritePath(cwd, shown);

    // The file as it is now; its mtime and size go in the sync record, so an
    // edit saved while "Push?" waits reads as not pushed.
    const read = await readLocalFile(source).catch((err: unknown) => {
      if (err instanceof CliError) throw err;
      return null;
    });
    if (!read && target.file !== config.file && !listedFile(config, target.file)) {
      throw new CliError("not_found", `Can't read ${shown} here, and ${CONFIG_FILENAME} does not list ${target.file}. Nothing pushed.`, {
        hint: "Check the name, or pull it first if the vault has it:",
        next: [{ command: command("list"), description: "the files the vault has" }, { command: command(`pull --file ${shellArg(target.file)}`) }],
      });
    }
    if (!read) {
      throw new CliError("not_found", `Can't read ${shown} here. Nothing pushed.`, {
        hint: "Pull it first, or check the path in .klef.json.",
        next: [command(`pull --file ${target.file}`)],
      });
    }
    const plaintext = read.text;
    const seen = { mtimeMs: read.mtimeMs, size: read.size };

    // An empty file is almost always a mistake rather than an intention, and
    // it would become the current version of everything that file holds.
    if (plaintext.trim() === "") {
      throw new CliError("usage", `${shown} is empty. Nothing pushed: an empty file would replace the saved one.`);
    }
    local.push({ target, source, plaintext, seen });
  }

  const api = await requireApi(env);
  const tree = await api.tree();
  const { workspace, project } = resolveProject(tree, config);
  const destinations = local.map(({ target, source }) => destinationOf(tree, config, target, path.relative(cwd, source)));

  const cipher = await unlockedVault(await requireVault(api), env, prompt);
  const files = vaultFiles(api, tree, cipher);

  // `added` and `removed` count lines; `keys` names the variables.
  type Stats = { new: boolean; variables: number; added: number; removed: number; keys: ReturnType<typeof changedKeys> };
  const pending: {
    fileName: string;
    /** Null for a file to create once the push has its yes. */
    fileId: string | null;
    source: string;
    plaintext: string;
    seen: { mtimeMs: number; size: number };
    summary: string;
    stats: Stats;
    base: string | null;
  }[] = [];
  // Which vault version each file last matched on this machine, to say when
  // someone else has saved since.
  const baselines = await loadSyncState(env);
  const results: Record<string, unknown>[] = [];
  // What `sync` measures "edited since" against: every file that now matches
  // the vault, whether it was pushed or already the same.
  const synced: { file: string; versionId: string; seen: { mtimeMs: number; size: number } }[] = [];
  for (const [i, { source, plaintext, seen }] of local.entries()) {
    const { fileName, resolved } = destinations[i]!;
    const version = resolved ? (await api.currentVersion(resolved.fileId)).version : null;
    const stored = version ? await files.decrypt(version) : "";

    const shown = path.relative(cwd, source);
    if (version && isUnchanged(stored, plaintext)) {
      done(`${fileName} is already up to date`);
      synced.push({ file: source, versionId: version.id, seen });
      const same: Stats = { new: false, variables: countVariables(plaintext), added: 0, removed: 0, keys: changedKeys(plaintext, stored) };
      results.push({ file: fileName, path: shown, action: "unchanged", ...same, version: version.id });
      continue;
    }

    const diff = diffStats(diffLines(stored, plaintext));
    const stats: Stats = { new: !resolved, variables: countVariables(plaintext), ...diff, keys: changedKeys(plaintext, stored) };
    const summary = describePush({ variableCount: stats.variables, added: diff.added, removed: diff.removed });

    say(
      version
        ? `Push ${style.bold(fileName)} to ${workspace.name} / ${project.name}: ${summary}`
        : resolved
          ? `Push ${style.bold(fileName)} as its first version: ${summary}`
          : `Push ${style.bold(fileName)} to ${workspace.name} / ${project.name} as a new file: ${summary}`,
    );
    const newline = finalNewlineNote(stored, plaintext);
    if (newline) say(`  ${newline}`);
    const baseline = baselines[path.resolve(source)];
    if (version && baseline && baseline.versionId !== version.id) {
      warn(
        `Someone saved a newer version of ${fileName} since you last synced it. Pushing replaces it; ${command("sync")} merges instead.`,
        "vault_changed",
      );
    }
    if (version) say(style.dim("  The version it replaces is kept and can be restored."));
    // The version this diff was made against: if another save lands before
    // ours, the server refuses ours rather than replacing theirs unseen.
    pending.push({ fileName, fileId: resolved?.fileId ?? null, source, plaintext, seen, summary, stats, base: version?.id ?? null });
  }

  if (pending.length === 0) {
    await recordSynced(env, synced);
    emit({ files: results });
    return 0;
  }

  // One question for the whole batch: the summaries above are the thing being
  // confirmed, and asking per file would turn --all back into a chore.
  const question = pending.length === 1 ? "Push?" : `Push ${pending.length} files?`;
  const plan = {
    files: pending.map((p) => ({ file: p.fileName, path: path.relative(cwd, p.source), ...p.stats })),
  };
  if (!(await confirmOrFail(question, "push", args, ask, plan))) {
    say("Nothing pushed.");
    return 1;
  }

  for (const { fileName, fileId, source, plaintext, seen, summary, stats, base } of pending) {
    const id = fileId ?? (await createVaultFile({ api, tree, files }, config, fileName)).id;
    const saved = await files.save(id, plaintext, base);
    synced.push({ file: source, versionId: saved.id, seen });
    results.push({ file: fileName, path: path.relative(cwd, source), action: "pushed", ...stats, version: saved.id });
    done(`Pushed ${summary} to ${fileName} (${stats.new ? "new file, " : ""}version ${saved.id.slice(0, 8)})`);
  }
  await recordSynced(env, synced);
  emit({ files: results });
  return 0;
}

/**
 * Where a target goes: the vault's file, checked for write access, or null for
 * one `.klef.json` lists that is not there yet. A name in neither is refused
 * rather than created, since a typo in `--file` would otherwise make a file.
 */
function destinationOf(
  tree: VaultTree,
  config: ProjectConfig,
  target: SyncTarget,
  shown: string,
): { fileName: string; resolved: ResolvedTarget | null } {
  const resolved = findFile(tree, pullTarget(config, target.file));
  if (resolved) return { fileName: requireAccess(resolved, true).fileName, resolved };

  const listed = listedFile(config, target.file);
  if (listed) return { fileName: listed.file, resolved: null };

  const { project } = resolveProject(tree, config);
  throw new CliError("not_found", `No file named "${target.file}" in "${project.name}", and ${CONFIG_FILENAME} does not list it. Nothing pushed.`, {
    hint: "Add it to the project, then push again, or check the name:",
    next: [
      { command: command(`link --add ${shellArg(shown)} --as ${shellArg(target.file)}`), description: `list it in ${CONFIG_FILENAME}` },
      { command: command("list"), description: "the files the vault has" },
    ],
  });
}
