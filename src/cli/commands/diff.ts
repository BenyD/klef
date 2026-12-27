// SPDX-License-Identifier: AGPL-3.0-or-later

import path from "node:path";
import { requireApi } from "../session.ts";
import { requireConfig, requireVault, unlockedVault } from "../common.ts";
import { CliError, emit, EXIT, say, style } from "../ui.ts";
import { command } from "../invocation.ts";
import { CONFIG_FILENAME, listedFile } from "../project-config.ts";
import { findFile } from "../resolve.ts";
import { syncTargets, targetFlags } from "../targets.ts";
import { hasFlag, type ParsedArgs } from "../args.ts";
import { formatKeyDiff, keyDiff } from "../key-diff.ts";
import { inspectProject } from "../project-sync.ts";

/**
 * Compare local files with the vault's copies without writing either: the
 * linked file, the one named (`diff <file>` or `--file`), or with `--all` every listed file.
 * Prints what `sync` would make of each and, where they differ, which keys
 * differ and how. Key names only; a value has no way into this output.
 *
 * Exits 0 whether or not anything differs, unless --exit-code asks for 10
 * on a difference: differences are the answer here, not a failure.
 */
export async function diff(
  args: ParsedArgs,
  env: NodeJS.ProcessEnv,
  cwd: string,
  prompt?: (question: string) => Promise<string>,
): Promise<number> {
  const config = await requireConfig(cwd);
  const targets = syncTargets(config, targetFlags(args));

  const api = await requireApi(env);
  const tree = await api.tree();
  // A name in neither place is a typo, and "absent" would read as an answer.
  for (const { file } of targets) {
    if (file === config.file || listedFile(config, file) || findFile(tree, { ...config, file })) continue;
    throw new CliError("not_found", `No file named "${file}" in "${config.project}", and ${CONFIG_FILENAME} does not list it.`, {
      hint: "Check the name:",
      next: [{ command: command("list"), description: "the files the vault has" }],
    });
  }
  const cipher = await unlockedVault(await requireVault(api), env, prompt);

  const entries = targets.map((t) => ({ file: t.file, path: t.path ?? t.file }));
  const files = await inspectProject({ api, tree, cipher, env }, cwd, config, entries);

  let differs = false;
  const out: Record<string, unknown>[] = [];
  for (const file of files) {
    const shown = path.relative(cwd, file.destination);
    const keys = file.local && file.vault ? keyDiff(file.local.text, file.vault.text) : null;
    const same = file.decision.action === "in-sync" || file.decision.action === "absent";
    if (!same) differs = true;
    say(`${style.bold(shown)}  ${same ? style.dim(file.decision.reason) : file.decision.reason}`);
    if (keys) for (const line of formatKeyDiff(keys, file.local!.text, file.vault!.text)) say(line);
    out.push({
      file: file.entry.file,
      path: shown,
      state: file.decision.action,
      reason: file.decision.reason,
      onlyLocal: keys?.onlyLocal ?? [],
      onlyVault: keys?.onlyVault ?? [],
      changed: keys?.changed ?? [],
      declaredUnsetLocal: keys?.declaredLocal ?? [],
      declaredUnsetVault: keys?.declaredVault ?? [],
    });
  }
  emit({ files: out });
  return differs && hasFlag(args, "exit-code") ? EXIT.differs : EXIT.ok;
}
