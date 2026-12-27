// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Which files a pull or push covers. Pure: the flags and `.klef.json` in, a
// list of (vault name, local path) out, so `--all` and its edge cases are
// tested without a vault.

import { flagValue, hasFlag, type ParsedArgs } from "./args.ts";
import { CliError } from "./ui.ts";
import { allFiles, localPathFor, type ProjectConfig } from "./project-config.ts";

export interface SyncTarget {
  /** The file's name in the vault. */
  file: string;
  /**
   * Where it lives locally, relative to cwd. Null means "the file's own
   * name", which pull takes from the vault's casing and push from the request.
   */
  path: string | null;
}

export class UsageError extends CliError {
  constructor(message: string) {
    super("usage", message);
  }
}

export interface TargetFlags {
  all: boolean;
  file: string | null;
  path: string | null;
}

/** `--file`, refused with nothing after it rather than read as the linked file. */
export function fileFlag(args: ParsedArgs): string | null {
  const file = flagValue(args, "file");
  if (hasFlag(args, "file") && !file) throw new UsageError("--file needs a name.");
  return file;
}

/**
 * What `push`, `pull` and `diff` were asked to cover. A file name on its own
 * is `--file`: dropping it would act on the linked file instead of the one
 * that was named.
 */
export function targetFlags(args: ParsedArgs): TargetFlags {
  const [named, ...more] = args.positionals;
  const all = hasFlag(args, "all");
  if (more.length > 0) {
    throw new UsageError("Name one file at a time, or use --all for every file in .klef.json.");
  }
  if (named !== undefined && hasFlag(args, "file")) {
    throw new UsageError("Name the file once: as an argument or with --file, not both.");
  }
  if (named !== undefined && all) {
    throw new UsageError("--all covers every file in .klef.json, so it takes no file name.");
  }
  if (named === "") throw new UsageError("The file name is empty.");

  const path = flagValue(args, "path");
  if (hasFlag(args, "path") && !path) throw new UsageError("--path needs a path.");
  return { all, file: named ?? fileFlag(args), path };
}

export function syncTargets(
  config: ProjectConfig,
  options: TargetFlags,
): SyncTarget[] {
  if (options.all) {
    if (options.file || options.path) {
      throw new UsageError(
        "--all covers every file in .klef.json, so it takes no --file or --path.",
      );
    }
    return allFiles(config);
  }

  const file = options.file ?? config.file;
  return [{ file, path: options.path ?? localPathFor(config, file) }];
}
