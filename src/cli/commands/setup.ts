// SPDX-License-Identifier: AGPL-3.0-or-later

import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { command, invocationName } from "../invocation.ts";
import { CLI_VERSION } from "../version.ts";
import {
  DEFAULT_TARGETS,
  GLOBAL_TARGETS,
  isSetupTarget,
  planSetup,
  SETUP_TARGETS,
  targetPath,
  type PlannedWrite,
  type SetupTarget,
} from "../agent-setup.ts";
import {
  canAddProjects,
  configForChoice,
  describeChoice,
  findChoice,
  namesMatch,
  projectChoices,
  type ProjectChoice,
} from "../setup-link.ts";
import { ApiError, KlefApi, UnauthorizedError } from "../api.ts";
import { findEnvFiles } from "../env-scan.ts";
import { loadToken } from "../credentials.ts";
import { apiBaseUrl } from "../paths.ts";
import { readProjectConfig, writeProjectConfig } from "../project-file.ts";
import { allFiles, CONFIG_FILENAME, type ProjectConfig } from "../project-config.ts";
import { resolveWritePath } from "../write-path.ts";
import { confirm, NoTerminalError, promptLine } from "../prompt.ts";
import { flagValue, hasFlag, parseArgs, type ParsedArgs } from "../args.ts";
import { confirmOrFail, shellArg } from "../common.ts";
import { CliError, cmd, done, emit, nested, note, say, style, uiMode, type NextStep } from "../ui.ts";
import { fileStates, type FileState } from "../file-states.ts";
import { QUICK_STATE_WORDS } from "../sync-plan.ts";
import type { VaultTree, WorkspaceNode } from "../../shared/api-types.ts";
import { login } from "./login.ts";
import { unlock } from "./unlock.ts";
import { pull } from "./pull.ts";
import { collectAudit, summarizeAudit, type AuditEntry } from "./audit.ts";
import { platformMissing, PLATFORMS } from "../audit.ts";
import { homedir } from "node:os";

/** Everything setup reaches outside itself for, so tests can stand it in. */
export interface SetupDeps {
  home: string;
  /** Yes/no at the terminal; throws NoTerminalError without one. */
  ask: (question: string) => Promise<boolean>;
  /** A line at the terminal; throws NoTerminalError without one. */
  line: (question: string) => Promise<string>;
  /** The signed-in account's email and vault tree, or null if not signed in. */
  account: () => Promise<{ email: string; tree: VaultTree } | null>;
  login: () => Promise<number>;
  unlock: () => Promise<number>;
  /** `klef audit` for the platforms set up here; optional so tests can leave it out. */
  audit?: () => Promise<AuditEntry[]>;
  /** Each linked file's state, as `status` reports it; optional so tests can leave it out. */
  states?: (config: ProjectConfig) => Promise<FileState[]>;
  /** Pull one vault file to one local path. */
  pullFile: (file: string, localPath: string) => Promise<number>;
  /** Add an empty project to a workspace: a name, nothing encrypted. */
  createProject: (workspaceId: string, name: string) => Promise<{ id: string; name: string }>;
}

export function defaultSetupDeps(args: ParsedArgs, env: NodeJS.ProcessEnv, cwd: string): SetupDeps {
  return {
    home: homedir(),
    ask: confirm,
    line: promptLine,
    async account() {
      const stored = await loadToken(env);
      if (!stored) return null;
      const api = new KlefApi(apiBaseUrl(env), stored.token);
      try {
        const { user } = await api.whoami();
        return { email: user.email, tree: await api.tree() };
      } catch (err) {
        if (err instanceof UnauthorizedError) return null;
        throw err;
      }
    },
    login: () => nested(() => login(parseArgs(["login", ...(hasFlag(args, "paste") ? ["--paste"] : [])]), env)),
    unlock: () => nested(() => unlock(parseArgs(["unlock"]), env)),
    audit: () => collectAudit(PLATFORMS.filter((p) => platformMissing(p, cwd) === null), cwd, env),
    async states(config) {
      const stored = await loadToken(env);
      const tree = stored ? await new KlefApi(apiBaseUrl(env), stored.token).tree().catch(() => null) : null;
      return fileStates(config, tree, cwd, env);
    },
    pullFile: (file, localPath) =>
      nested(() => pull(parseArgs(["pull", "--file", file, "--path", localPath]), env, cwd)),
    async createProject(workspaceId, name) {
      const stored = await loadToken(env);
      if (!stored) throw new CliError("not_signed_in", "Not signed in.", { next: [command("login")] });
      return new KlefApi(apiBaseUrl(env), stored.token).createProject(workspaceId, name);
    },
  };
}

/**
 * One command from nothing to a working repo: sign in, link this directory to
 * a project, teach Claude Code and Cursor how to use Klef, then unlock and
 * pull whatever is not on disk yet. Each step is skipped when it is already
 * done, so running it again is safe and is how the agent files get refreshed.
 *
 * Naming targets (`klef setup claude cursor`) or passing `--global` does only
 * the agent-files step.
 *
 * The same command works for a person and for an agent. Wherever a step
 * needs a human (approving the sign-in, choosing a project, the passphrase),
 * a person is asked at the terminal; an agent is told exactly what to hand
 * the user or which flags to rerun with once the user has answered in chat.
 */
export async function setup(
  args: ParsedArgs,
  cwd: string,
  deps: SetupDeps,
): Promise<number> {
  if (args.positionals.length > 0 || hasFlag(args, "global")) {
    return installAgentFiles(args, cwd, deps);
  }

  const step = (n: number, text: string) => say(`${style.dim(`${n}/4`)}  ${text}`);
  const report: Record<string, unknown> = { signedIn: false, email: null, linked: null, created: false, agentFiles: [], pulled: [] };

  // 1. Signed in.
  let account = await deps.account();
  if (!account) {
    step(1, "Sign in");
    const code = await deps.login();
    if (code !== 0) return code;
    account = await deps.account();
    if (!account) {
      throw new CliError("not_signed_in", "Still not signed in.", { next: [command("login"), command("setup")] });
    }
  } else {
    step(1, `Signed in as ${account.email}`);
  }
  report.signedIn = true;
  report.email = account.email;

  // 2. Linked, or what linking would write. Nothing is written or created
  // until the one yes that covers it and the agent files.
  const existing = await readProjectConfig(cwd);
  let link: PlannedLink | null = null;
  if (existing) {
    step(2, `Linked to ${existing.workspace} / ${existing.project}`);
  } else {
    const { choice, create } = hasFlag(args, "create")
      ? await planProject(args, account.tree, deps, path.basename(cwd))
      : { choice: await chooseProject(args, projectChoices(account.tree), deps, path.basename(cwd)), create: null };
    // Names only: an empty project links the env files found here, which
    // `sync` then creates in the vault. None of them is opened.
    const localNames = choice.files.length ? [] : await findEnvFiles(cwd, 0);
    link = { config: { ...configForChoice(choice, localNames), minVersion: CLI_VERSION }, create };
    const count = allFiles(link.config).length;
    step(2, `Link to ${link.config.workspace} / ${link.config.project} (${count} ${count === 1 ? "file" : "files"})`);
    if (create) say(`     ${VERB.create.padEnd(8)} project ${create.name} in ${create.workspace.name}`);
    say(`     ${VERB.create.padEnd(8)} ./${CONFIG_FILENAME} ${style.dim("(names only, safe to commit)")}`);
  }

  // 3. Agents taught.
  step(3, "Instructions for Claude Code and Cursor");
  const agents = await planAgentFiles(args, cwd, deps);
  report.agentFiles = agents.files;
  const agreed = await confirmWrites(args, deps, agents, link);
  if (!agreed && link) return 1;
  const config = link ? await applyLink(link, cwd, deps, report) : existing!;
  report.linked = { workspace: config.workspace, project: config.project, files: allFiles(config) };
  const agentCode = agreed ? await writeAgentFiles(agents) : 1;

  // 4. Files on disk. Only the missing ones: pull overwrites, and a local
  // file may hold edits that are not in the vault yet.
  // A file the vault does not have yet has nothing to pull: it is one this
  // directory brings, or one nobody has made.
  // That is every file of a project just created, which the tree, read
  // before it existed, does not have.
  const inVault = link?.create ? new Set<string>() : vaultFileNames(account.tree, config);
  const missing: { file: string; path: string }[] = [];
  let absent = 0;
  for (const entry of allFiles(config)) {
    if (await exists(resolveWritePath(cwd, entry.path))) continue;
    if (inVault && !inVault.has(entry.file.toLowerCase())) absent++;
    else missing.push(entry);
  }
  if (missing.length === 0) {
    step(4, absent ? "Nothing in the vault to pull yet" : "Every file is on disk");
    await finish(config, deps, report);
    return agentCode;
  }

  step(4, `Pull ${missing.map((m) => m.path).join(", ")}`);
  let unlocked: number;
  try {
    unlocked = await deps.unlock();
  } catch (err) {
    if (!(err instanceof NoTerminalError || (err instanceof CliError && err.code === "no_terminal"))) throw err;
    throw new CliError("locked", "Pulling needs the vault unlocked on this device, and that needs the user.", {
      hint: "Have the user approve a sign-in in the browser (it unlocks this device), or run klef unlock themselves, then pull:",
      next: [{ command: command("login"), description: "the user approves in the browser, which unlocks this device" }, { command: command("unlock"), description: "or the user types the passphrase in their own terminal" }, { command: command("pull --all") }],
      data: report,
    });
  }
  // Without the unlock agent (Windows) each pull asks on its own; still fine.
  if (unlocked !== 0 && process.platform !== "win32") return unlocked;

  for (const { file, path: localPath } of missing) {
    const code = await deps.pullFile(file, localPath);
    if (code !== 0) return code;
    (report.pulled as string[]).push(localPath);
  }
  await finish(config, deps, report);
  done("Done. New Claude Code and Cursor sessions in this repo already know how to use Klef");
  return agentCode;
}

/** How setup sees a file's state: "unknown" here means it has not been compared yet. */
const SETUP_WORDS: Record<FileState["state"], string> = {
  ...QUICK_STATE_WORDS,
  unknown: "on disk, not yet compared",
};

/**
 * End where `status` would: each file's state and what to run next, rather
 * than "already here", which said nothing about whether here matches the
 * vault. Never needs the passphrase.
 */
async function finish(config: ProjectConfig, deps: SetupDeps, report: Record<string, unknown>): Promise<void> {
  const files = deps.states ? await deps.states(config) : [];
  report.files = files;
  if (files.length) {
    const width = Math.max(...files.map((f) => f.path.length));
    for (const f of files) {
      const words = SETUP_WORDS[f.state];
      say(`     ${f.path.padEnd(width)}  ${f.state === "in-sync" ? style.dim(words) : words}`);
    }
  }
  const next: NextStep[] = [];
  if (files.some((f) => f.state === "unknown")) {
    next.push({ command: command("diff --all"), description: "compare them with the vault, by key" });
  }
  if (files.some((f) => !["in-sync", "unknown", "absent"].includes(f.state))) {
    next.push({ command: command("sync"), description: "bring them in line" });
  }
  report.next = next;
  if (next.length) {
    say();
    say("Next");
    const width = Math.max(...next.map((n) => n.command.length));
    for (const n of next) say(`  ${cmd(n.command.padEnd(width))}  ${style.dim(n.description ?? "")}`);
  } else if (files.length) {
    note(`${cmd(command("sync"), true)} keeps them in line with the vault from now on.`);
  }
  await auditSummary(deps, report);
  emit(report);
}

/**
 * The vault names of the linked project's files, lowercased, or null when the
 * tree does not have the project (renamed, or another account), in which case
 * every missing file is pulled and pull says what is wrong.
 */
function vaultFileNames(tree: VaultTree, config: ProjectConfig): Set<string> | null {
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const project = tree.workspaces
    .filter((w) => same(w.name, config.workspace))
    .flatMap((w) => w.projects)
    .find((p) => same(p.name, config.project));
  return project ? new Set(project.files.map((f) => f.name.toLowerCase())) : null;
}

/** The rerun that creates a project, for when nothing in the vault fits. */
const CREATE_NEXT = {
  command: command("setup --create --project <name>"),
  description: "once the user agrees, create a project for this repo (it defaults to this directory's name)",
};

async function chooseProject(
  args: ParsedArgs,
  choices: ProjectChoice[],
  deps: SetupDeps,
  dirName: string,
): Promise<ProjectChoice> {
  if (choices.length === 0) {
    throw new CliError("not_found", "Your vault has no projects yet.", {
      hint: "Create one for this repo:",
      next: [CREATE_NEXT],
    });
  }

  const named = flagValue(args, "project");
  if (named) {
    const found = findChoice(choices, flagValue(args, "workspace"), named);
    if (!found) {
      throw new CliError("not_found", `No single project called "${named}" in your vault.`, {
        hint: "Add --workspace if two workspaces have a project by that name, or create it:",
        next: [command("list"), CREATE_NEXT],
      });
    }
    return found;
  }
  // One project is taken as this repo's when its name matches the directory,
  // or when a person is there to see it. An agent in an unrelated repo would
  // otherwise link it to the only project and pull that project's files.
  const agentRun = !uiMode().input || uiMode().json;
  if (choices.length === 1 && (!agentRun || namesMatch(choices[0]!.project, dirName))) return choices[0]!;

  // An agent ran this, or nobody can answer. The choices are names only; the
  // user picks, and the agent reruns with the flags.
  const needChoice = new CliError("choice_required", "Which project is this directory? It needs a choice.", {
    hint: `Ask the user which one (${choices.map(describeChoice).join("; ")}), then rerun:`,
    next: [command("setup --workspace <workspace> --project <project>"), CREATE_NEXT],
    data: {
      choices: choices.map((c) => ({ workspace: c.workspace, project: c.project, files: c.files.map((f) => f.name) })),
    },
  });
  if (!uiMode().input || uiMode().json) throw needChoice;

  say(`${style.dim("2/4")}  Which project is this directory?`);
  choices.forEach((c, i) => say(`       ${i + 1}. ${describeChoice(c)}`));

  let answer: string;
  try {
    answer = await deps.line(`Number (1-${choices.length}): `);
  } catch (err) {
    if (!(err instanceof NoTerminalError)) throw err;
    throw needChoice;
  }
  const picked = choices[Number.parseInt(answer.trim(), 10) - 1];
  if (!picked) throw new CliError("usage", "Not one of the options. Nothing linked.");
  return picked;
}

/** The link setup makes once it has its yes. */
interface PlannedLink {
  config: ProjectConfig;
  /** The project to create first, or null when it is already in the vault. */
  create: { workspace: WorkspaceNode; name: string } | null;
}

/** After the yes: create the project if it needs one, then write `.klef.json`. */
async function applyLink(
  link: PlannedLink,
  cwd: string,
  deps: SetupDeps,
  report: Record<string, unknown>,
): Promise<ProjectConfig> {
  let config = link.config;
  if (link.create) {
    const created = await createProject(link.create, deps);
    report.created = true;
    config = { ...config, project: created.name };
    done(`Created ${created.name} in ${link.create.workspace.name}`, "     ");
  }
  await writeProjectConfig(cwd, config);
  done(`Linked to ${config.workspace} / ${config.project}`, "     ");
  return config;
}

/**
 * `setup --create`: the project this directory links to, named by
 * `--project` or after the directory, in the workspace `--workspace` names or
 * the only one this account can add projects to. A project by that name
 * already there is linked rather than duplicated, so rerunning is safe. This
 * only decides; `applyLink` creates it, after the yes.
 */
async function planProject(
  args: ParsedArgs,
  tree: VaultTree,
  deps: SetupDeps,
  dirName: string,
): Promise<{ choice: ProjectChoice; create: PlannedLink["create"] }> {
  const name = (flagValue(args, "project") ?? dirName).trim();
  if (!name) throw new CliError("usage", "Name the project.", { next: [command("setup --create --project <name>")] });
  const workspace = await createIn(args, tree, deps, name);

  const existing = workspace.projects.find((p) => p.name.toLowerCase() === name.toLowerCase());
  if (existing) {
    note(`${workspace.name} already has ${existing.name}; linking it.`);
    const files = existing.files.map((f) => ({ name: f.name, environment: f.environment }));
    return { choice: { workspace: workspace.name, project: existing.name, files }, create: null };
  }
  return { choice: { workspace: workspace.name, project: name, files: [] }, create: { workspace, name } };
}

/**
 * Create the planned project: a name and nothing else. The env files reach the
 * vault later, through `sync`, encrypted on this machine like any push.
 */
async function createProject(
  { workspace, name }: NonNullable<PlannedLink["create"]>,
  deps: SetupDeps,
): Promise<{ id: string; name: string }> {
  try {
    return await deps.createProject(workspace.id, name);
  } catch (err) {
    if (err instanceof ApiError && err.reason === "not_admin") {
      throw new CliError("no_access", `Only a team admin can add projects to ${workspace.name}.`, {
        hint: "Ask one to add it, or pick another workspace:",
        next: [command("setup --create --workspace <workspace> --project <name>")],
      });
    }
    throw err;
  }
}

/** Which workspace `setup --create` adds the project to. */
async function createIn(args: ParsedArgs, tree: VaultTree, deps: SetupDeps, name: string): Promise<WorkspaceNode> {
  const named = flagValue(args, "workspace");
  if (named) {
    const found = tree.workspaces.filter((w) => w.name.toLowerCase() === named.toLowerCase());
    if (found.length !== 1) {
      throw new CliError("not_found", `No single workspace called "${named}" in your vault.`, { next: [command("list")] });
    }
    if (!canAddProjects(found[0]!)) {
      throw new CliError("no_access", `Only a team admin can add projects to ${found[0]!.name}.`);
    }
    return found[0]!;
  }

  const open = tree.workspaces.filter(canAddProjects);
  if (open.length === 0) {
    throw new CliError("no_access", "There is no workspace you can add a project to.", {
      hint: "Create one at klef.sh, or ask a team admin to add the project.",
    });
  }
  if (open.length === 1) return open[0]!;

  const needChoice = new CliError("choice_required", "Which workspace should the project go in? It needs a choice.", {
    hint: `Ask the user which one (${open.map((w) => w.name).join("; ")}), then rerun:`,
    next: [command(`setup --create --workspace <workspace> --project ${shellArg(name)}`)],
    data: { workspaces: open.map((w) => w.name) },
  });
  if (!uiMode().input || uiMode().json) throw needChoice;

  say(`${style.dim("2/4")}  Which workspace should ${name} go in?`);
  open.forEach((w, i) => say(`       ${i + 1}. ${w.name}`));
  let answer: string;
  try {
    answer = await deps.line(`Number (1-${open.length}): `);
  } catch (err) {
    if (!(err instanceof NoTerminalError)) throw err;
    throw needChoice;
  }
  const picked = open[Number.parseInt(answer.trim(), 10) - 1];
  if (!picked) throw new CliError("usage", "Not one of the options. Nothing created.");
  return picked;
}

const VERB = { create: "create", update: "update" } as const;

/**
 * Write the instruction files agents load on their own: a Claude Code skill
 * and a Cursor rule by default, or CLAUDE.md and AGENTS.md when named. With
 * `--global` the Claude Code skill goes in the home directory and applies to
 * every project.
 *
 * Nothing is written without a yes: typed at the terminal, or `--yes` from an
 * agent that has already asked the user in its chat. Files we did not write
 * are never overwritten, and shared ones only ever have our marked block
 * replaced.
 */
async function installAgentFiles(args: ParsedArgs, cwd: string, deps: SetupDeps): Promise<number> {
  const agents = await planAgentFiles(args, cwd, deps);
  if (!(await confirmWrites(args, deps, agents, null))) return 1;
  const code = await writeAgentFiles(agents);
  emit({ agentFiles: agents.files });
  return code;
}

type AgentWrite = PlannedWrite & { action: "create" | "update"; contents: string };

interface AgentFilesPlan {
  /** The directory the paths are relative to, and how it is shown. */
  root: string;
  where: string;
  /** Every target and what happens to it, for --json. */
  files: { path: string; action: PlannedWrite["action"] }[];
  writes: AgentWrite[];
  /** Whether a file klef did not write was left alone. */
  conflict: boolean;
}

/** Work out the agent files and print the plan. Writes nothing. */
async function planAgentFiles(args: ParsedArgs, cwd: string, deps: SetupDeps): Promise<AgentFilesPlan> {
  const global = hasFlag(args, "global");
  const root = global ? deps.home : cwd;

  const named = args.positionals.includes("all")
    ? (global ? GLOBAL_TARGETS : SETUP_TARGETS)
    : args.positionals;
  const unknown = named.filter((name) => !isSetupTarget(name));
  if (unknown.length > 0) {
    throw new CliError("usage", `Unknown target "${unknown[0]}". Choose from: ${SETUP_TARGETS.join(", ")}, or all.`);
  }

  const targets = named.length > 0 ? (named as SetupTarget[]) : DEFAULT_TARGETS;
  const local = global ? targets.filter((t) => !GLOBAL_TARGETS.includes(t)) : [];
  if (local.length > 0) {
    // Cursor keeps user-wide rules in its settings rather than in a file, and
    // AGENTS.md is read per repository, so there is nowhere global to put them.
    throw new CliError("usage", `${local.join(", ")} can only be set up per project.`, {
      hint: "Run it inside one:",
      next: [command(`setup ${local.join(" ")}`)],
    });
  }

  const existing = new Map<string, string | null>();
  for (const target of targets) {
    const rel = targetPath(target, global).path;
    existing.set(rel, await readOrNull(path.join(root, rel)));
  }
  const plan = planSetup(targets, (rel) => existing.get(rel) ?? null, invocationName(), global);

  const where = global ? "~" : ".";
  const files = plan.map((item) => ({ path: `${where}/${item.path}`, action: item.action }));
  for (const item of plan) {
    if (item.action === "conflict") {
      say(`     ${style.yellow("skip".padEnd(8))} ${where}/${item.path} ${style.dim("(not written by klef; left alone)")}`);
    } else if (item.action === "unchanged") {
      say(`     ${style.dim("current".padEnd(8))} ${where}/${item.path}`);
    }
  }

  const writes = plan.filter(
    (item): item is AgentWrite =>
      item.contents !== null && (item.action === "create" || item.action === "update"),
  );
  const planned = { root, where, files, writes, conflict: plan.some((item) => item.action === "conflict") };
  if (writes.length === 0) {
    say(style.dim("     Nothing to write."));
    return planned;
  }

  for (const item of writes) say(`     ${VERB[item.action].padEnd(8)} ${where}/${item.path}`);
  say(
    style.dim(
      global
        ? "     They teach Claude Code in every project how to use Klef: commands and rules, never a value."
        : "     They teach coding agents here how to use Klef: commands and rules, never a value. Safe to commit.",
    ),
  );
  return planned;
}

/**
 * The one yes for everything setup is about to write or create. With nothing
 * to do it asks nothing. An agent may only go ahead once the user has said yes
 * in its chat, so without a terminal this fails with the exact command to
 * rerun with --yes, and in `data` everything that yes covers.
 */
async function confirmWrites(
  args: ParsedArgs,
  deps: SetupDeps,
  { writes, where }: AgentFilesPlan,
  link: PlannedLink | null,
): Promise<boolean> {
  const count = writes.length + (link ? 1 : 0);
  if (count === 0) return true;
  const what = count === 1 ? "it" : `${count} files`;
  const question = link?.create
    ? `Create the project and write ${count === 1 ? "1 file" : what}?`
    : `Write ${what}?`;
  const agentFiles = writes.map((item) => ({ path: `${where}/${item.path}`, action: item.action }));
  const plan = link
    ? {
        config: {
          path: `./${CONFIG_FILENAME}`,
          action: "create",
          workspace: link.config.workspace,
          project: link.config.project,
          files: allFiles(link.config),
        },
        createProject: link.create ? { workspace: link.create.workspace.name, project: link.create.name } : null,
        agentFiles,
      }
    : { agentFiles };
  const agreed = await confirmOrFail(question, "setup", args, deps.ask, plan);
  if (!agreed) say("     Nothing written.");
  return agreed;
}

/** Write the planned agent files, after the yes. Returns setup's exit code. */
async function writeAgentFiles({ root, writes, conflict }: AgentFilesPlan): Promise<number> {
  if (writes.length === 0) return conflict ? 1 : 0;
  for (const item of writes) {
    const file = path.join(root, item.path);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, item.contents);
  }
  const one = writes.length === 1;
  done(`Wrote ${writes.length} ${one ? "file" : "files"}. New agent sessions pick ${one ? "it" : "them"} up`, "     ");
  return 0;
}

async function readOrNull(file: string): Promise<string | null> {
  try {
    return await readFile(file, "utf8");
  } catch (err) {
    if (err instanceof Error && "code" in err && err.code === "ENOENT") return null;
    throw err;
  }
}

async function exists(file: string): Promise<boolean> {
  return access(file).then(() => true, () => false);
}

/**
 * The deploy platforms, checked the way `klef audit` does: names only and
 * read-only, as one line of counts per scope, so setup ends knowing whether
 * Vercel, GitHub or a Worker holds something this repo does not. A missing
 * or signed-out platform CLI is skipped quietly here; `klef audit` says why.
 */
async function auditSummary(deps: SetupDeps, report: Record<string, unknown>): Promise<void> {
  if (!deps.audit) return;
  let entries: AuditEntry[];
  try {
    entries = await deps.audit();
  } catch {
    return;
  }
  const lines = summarizeAudit(entries);
  report.audit = entries;
  if (lines.length === 0) return;
  say();
  say("Deploy platforms (names only)");
  for (const line of lines) say(`  ${line}`);
  note(`${cmd(command("audit"), true)} lists the names.`);
}
