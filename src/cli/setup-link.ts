// SPDX-License-Identifier: AGPL-3.0-or-later
//
// How `klef setup` links a directory: to a whole project rather than one
// file, so `pull --all` brings down .env.local and .env.production together.
// Pure, like listing.ts: a tree goes in, choices and a config come out.

import type { VaultTree, WorkspaceNode } from "../shared/api-types.ts";
import { environmentFor } from "./default-files.ts";
import type { ProjectConfig } from "./project-config.ts";

export interface ProjectChoice {
  workspace: string;
  project: string;
  /** The env files in it, by vault name, in tree order. */
  files: { name: string; environment: string | null }[];
}

/**
 * Every project, including a new one with no env files yet: linking that one
 * lists this directory's files instead, and `sync` creates them in the vault.
 */
export function projectChoices(tree: VaultTree): ProjectChoice[] {
  const out: ProjectChoice[] = [];
  for (const workspace of tree.workspaces) {
    for (const project of workspace.projects) {
      out.push({
        workspace: workspace.name,
        project: project.name,
        files: project.files.map((f) => ({ name: f.name, environment: f.environment })),
      });
    }
  }
  return out;
}

/** "Personal / lensdrop (.env.local, .env.production)", for a numbered list. */
export function describeChoice(choice: ProjectChoice): string {
  const files = choice.files.length ? choice.files.map((f) => f.name).join(", ") : "no files yet";
  return `${choice.workspace} / ${choice.project} (${files})`;
}

/**
 * The choice `--workspace` and `--project` name, matched without case like the
 * vault matches names. A project name alone is enough when it is unique.
 */
export function findChoice(
  choices: ProjectChoice[],
  workspace: string | null,
  project: string,
): ProjectChoice | null {
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const matches = choices.filter(
    (c) => same(c.project, project) && (workspace === null || same(c.workspace, workspace)),
  );
  return matches.length === 1 ? matches[0]! : null;
}

/**
 * Whether a project's name plausibly is this repo's: the same letters and
 * digits as the directory's name, ignoring case and punctuation.
 */
export function namesMatch(project: string, dirName: string): boolean {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  return norm(project) !== "" && norm(project) === norm(dirName);
}

/** Which file plain `pull` and `push` default to when no --file is given. */
const PREFERRED_DEFAULT = [".env.local", ".env"];

/**
 * A `.klef.json` for the whole project: every file listed for `--all`, each
 * living at its own name, and a sensible default for single-file commands.
 */
export function configForChoice(choice: ProjectChoice, localNames: readonly string[] = []): ProjectConfig {
  if (choice.files.length === 0) return configForEmpty(choice, localNames);
  const byName = (name: string) => choice.files.find((f) => f.name.toLowerCase() === name);
  const main = PREFERRED_DEFAULT.map(byName).find((f) => f !== undefined) ?? choice.files[0]!;
  return {
    workspace: choice.workspace,
    project: choice.project,
    file: main.name,
    environment: main.environment,
    files: choice.files.map((f) => ({ file: f.name, path: f.name })),
  };
}

/** In the order an empty project's linked file is picked from this directory's. */
const PREFERRED_LOCAL = [".env.local", ".env", ".env.development", ".dev.vars"];

/**
 * A `.klef.json` for a project with nothing in it yet: the env files in this
 * directory, each to be created in the vault under its own name by `sync`.
 * With none here, `.env`, the file `push` and `pull` have always defaulted to.
 */
function configForEmpty(choice: ProjectChoice, localNames: readonly string[]): ProjectConfig {
  const local = [...localNames];
  const main =
    PREFERRED_LOCAL.map((name) => local.find((n) => n.toLowerCase() === name)).find((n) => n !== undefined) ??
    local[0] ??
    ".env";
  const ordered = [main, ...local.filter((n) => n !== main)];
  return {
    workspace: choice.workspace,
    project: choice.project,
    file: main,
    environment: environmentFor(main),
    ...(ordered.length > 1 ? { files: ordered.map((file) => ({ file, path: file })) } : {}),
  };
}

/**
 * Whether this account may add a project to the workspace: its own, or a
 * team's it administers. The server decides in the end; this only keeps the
 * choices to ones that can work.
 */
export function canAddProjects(workspace: WorkspaceNode): boolean {
  return !workspace.team || workspace.team.role === "owner" || workspace.team.role === "admin";
}
