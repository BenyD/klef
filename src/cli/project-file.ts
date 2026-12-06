// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Reading and writing `.klef.json` on disk. The parsing and validation is pure
// and lives in project-config.ts; this is only the filesystem half.

import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  CONFIG_FILENAME,
  parseProjectConfig,
  serializeProjectConfig,
  type ProjectConfig,
} from "./project-config.ts";

/** The config in `cwd`, or null if this directory isn't linked. */
export async function readProjectConfig(cwd: string): Promise<ProjectConfig | null> {
  return (await findProjectConfig(cwd))?.config ?? null;
}

/**
 * The config that links `cwd`, and the directory it was read from: `cwd`
 * itself, or, in a git worktree with none of its own, the main checkout.
 * `.klef.json` is often left uncommitted, and a worktree (where coding
 * agents usually work) then has none, though it is the same repo.
 */
export async function findProjectConfig(cwd: string): Promise<{ config: ProjectConfig; dir: string } | null> {
  const own = await readConfigIn(cwd);
  if (own) return { config: own, dir: cwd };
  const main = await mainCheckoutOf(cwd);
  const inherited = main ? await readConfigIn(main) : null;
  return inherited && main ? { config: inherited, dir: main } : null;
}

async function readConfigIn(dir: string): Promise<ProjectConfig | null> {
  try {
    return parseProjectConfig(await readFile(path.join(dir, CONFIG_FILENAME), "utf8"));
  } catch (err) {
    // A malformed config is a real error worth surfacing; a missing one just
    // means "not linked".
    if (err instanceof Error && "code" in err && err.code === "ENOENT") return null;
    throw err;
  }
}

/**
 * The main checkout of the git worktree rooted at `dir`, or null when `dir`
 * isn't the root of a linked worktree. Read from the files git leaves, with
 * no git binary: a worktree's `.git` is a file naming its git dir, whose
 * `commondir` points at the main checkout's `.git`. A submodule has no
 * `commondir` and a bare repository's common dir isn't a `.git`, so both
 * give null.
 */
export async function mainCheckoutOf(dir: string): Promise<string | null> {
  try {
    const pointer = /^gitdir:\s*(.+?)\s*$/m.exec(await readFile(path.join(dir, ".git"), "utf8"));
    if (!pointer) return null;
    const gitDir = path.resolve(dir, pointer[1]!);
    const common = path.resolve(gitDir, (await readFile(path.join(gitDir, "commondir"), "utf8")).trim());
    if (path.basename(common) !== ".git") return null;
    const main = path.dirname(common);
    return main === path.resolve(dir) ? null : main;
  } catch {
    // No .git here, or it is a directory (a main checkout), or git's files
    // aren't where a worktree keeps them.
    return null;
  }
}

export async function writeProjectConfig(
  cwd: string,
  config: ProjectConfig,
): Promise<string> {
  const file = path.join(cwd, CONFIG_FILENAME);
  await writeFile(file, serializeProjectConfig(config));
  return file;
}
