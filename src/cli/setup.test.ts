import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseArgs } from "./args.ts";
import { setup, type SetupDeps } from "./commands/setup.ts";
import { NoTerminalError } from "./prompt.ts";
import { resetUi, setUiMode } from "./ui.ts";
import type { VaultTree } from "../shared/api-types.ts";

// `klef setup` against real directories and a stand-in account: what it
// writes, what it refuses to write, that nothing lands without a yes, and
// that an agent running it is told what to hand the user rather than stuck.

let cwd: string;
let home: string;
let output: string[];

beforeEach(async () => {
  cwd = await mkdtemp(path.join(tmpdir(), "klef-setup-cwd-"));
  home = await mkdtemp(path.join(tmpdir(), "klef-setup-home-"));
  output = [];
  const record = (...parts: unknown[]) => void output.push(parts.join(" "));
  vi.spyOn(console, "log").mockImplementation(record);
  vi.spyOn(console, "error").mockImplementation(record);
});

afterEach(async () => {
  vi.restoreAllMocks();
  await rm(cwd, { recursive: true, force: true });
  await rm(home, { recursive: true, force: true });
});

const yes = async () => true;
const no = async () => false;

function deps(overrides: Partial<SetupDeps> = {}): SetupDeps {
  return {
    home,
    ask: yes,
    line: async () => "1",
    account: async () => ({ email: "me@example.com", tree: TREE }),
    login: async () => 0,
    unlock: async () => 0,
    pullFile: async (_file, localPath) => {
      await writeFile(path.join(cwd, localPath), "# pulled\n");
      return 0;
    },
    createProject: async (_workspaceId, name) => ({ id: `new-${name}`, name }),
    ...overrides,
  };
}

function run(argv: string, ask: (q: string) => Promise<boolean> = yes, more: Partial<SetupDeps> = {}) {
  return setup(parseArgs(argv.split(" ").filter(Boolean)), cwd, deps({ ask, ...more }));
}

function project(name: string, files: string[]) {
  return {
    id: name,
    name,
    framework: null,
    icon: null,
    createdAt: "",
    files: files.map((f) => ({ id: f, name: f, environment: null, currentVersionId: "v1" })),
  };
}

const TREE = {
  workspaces: [
    {
      id: "w",
      name: "Personal",
      icon: null,
      createdAt: "",
      projects: [
        project("lensdrop", [".env.production", ".env.local"]),
        project("empty", []),
        project("blog", [".env"]),
      ],
    },
  ],
} as unknown as VaultTree;

const NO_TERMINAL = async (): Promise<never> => {
  throw new NoTerminalError();
};

async function exists(file: string): Promise<boolean> {
  return readFile(file).then(() => true, () => false);
}

describe("klef setup <targets>", () => {
  it("writes the Claude Code skill and Cursor rule by default, after a yes", async () => {
    const ask = vi.fn(yes);
    expect(await run("setup claude cursor", ask)).toBe(0);
    expect(ask).toHaveBeenCalledWith("Write 2 files?");
    expect(await readFile(path.join(cwd, ".claude/skills/klef/SKILL.md"), "utf8")).toMatch(/^---\nname: klef/);
    expect(await readFile(path.join(cwd, ".cursor/rules/klef.mdc"), "utf8")).toMatch(/alwaysApply: true/);
  });

  it("writes nothing when the answer is no", async () => {
    expect(await run("setup claude", no)).toBe(1);
    expect(await exists(path.join(cwd, ".claude/skills/klef/SKILL.md"))).toBe(false);
  });

  // An agent has no terminal to answer on. It should be told to ask in chat
  // and rerun with --yes, not handed the generic terminal error.
  it("tells an agent with no terminal how to proceed once the user agrees", async () => {
    await expect(run("setup cursor", NO_TERMINAL)).rejects.toMatchObject({
      code: "confirmation_required",
      exitCode: 2,
      next: [{ command: "klef setup cursor --yes" }],
      // What a yes would write, for the agent to show the user first.
      data: { agentFiles: [{ path: "./.cursor/rules/klef.mdc", action: "create" }] },
    });
    expect(await exists(path.join(cwd, ".cursor/rules/klef.mdc"))).toBe(false);
  });

  it("skips the question with --yes", async () => {
    const ask = vi.fn(no);
    expect(await run("setup claude --yes", ask)).toBe(0);
    expect(ask).not.toHaveBeenCalled();
    expect(await exists(path.join(cwd, ".claude/skills/klef/SKILL.md"))).toBe(true);
  });

  it("is a no-op the second time, without asking", async () => {
    await run("setup all --yes");
    const ask = vi.fn(yes);
    output = [];
    expect(await run("setup all", ask)).toBe(0);
    expect(ask).not.toHaveBeenCalled();
    expect(output.at(-1)).toBe("     Nothing to write.");
  });

  it("keeps the user's own CLAUDE.md and AGENTS.md content", async () => {
    await writeFile(path.join(cwd, "CLAUDE.md"), "# House rules\nUse pnpm.\n");
    expect(await run("setup claude-md agents --yes")).toBe(0);
    const claude = await readFile(path.join(cwd, "CLAUDE.md"), "utf8");
    expect(claude.startsWith("# House rules\nUse pnpm.\n")).toBe(true);
    expect(claude).toContain("klef:start");
    expect(await readFile(path.join(cwd, "AGENTS.md"), "utf8")).toContain("klef:start");
  });

  it("leaves a rule it did not write alone", async () => {
    await mkdir(path.join(cwd, ".cursor/rules"), { recursive: true });
    await writeFile(path.join(cwd, ".cursor/rules/klef.mdc"), "mine\n");
    expect(await run("setup cursor --yes")).toBe(1);
    expect(await readFile(path.join(cwd, ".cursor/rules/klef.mdc"), "utf8")).toBe("mine\n");
    expect(output.join("\n")).toMatch(/not written by klef/);
  });

  it("installs the skill for every project with --global", async () => {
    await expect(run("setup --global --yes")).rejects.toThrow(/cursor can only be set up per project/);

    expect(await run("setup claude --global --yes")).toBe(0);
    expect(await exists(path.join(home, ".claude/skills/klef/SKILL.md"))).toBe(true);
    expect(await exists(path.join(cwd, ".claude"))).toBe(false);
  });

  it("rejects a target it does not know", async () => {
    await expect(run("setup vscode --yes")).rejects.toMatchObject({
      code: "usage",
      message: expect.stringMatching(/Unknown target "vscode"/),
    });
  });
});

describe("klef setup (everything)", () => {
  it("ends with each file's state and what to run next, not just 'already here'", async () => {
    await writeFile(path.join(cwd, ".klef.json"), JSON.stringify({ workspace: "Personal", project: "lensdrop", file: ".env.local", environment: null, files: [{ file: ".env.local" }, { file: ".env.production" }] }));
    await writeFile(path.join(cwd, ".env.local"), "A=1\n");
    await writeFile(path.join(cwd, ".env.production"), "A=1\n");
    const code = await run("setup --yes", yes, {
      account: async () => ({ email: "me@example.com", tree: TREE }),
      states: async () => [
        { file: ".env.local", path: ".env.local", local: true, inVault: true, state: "in-sync" },
        { file: ".env.production", path: ".env.production", local: true, inVault: true, state: "unknown" },
      ],
    });
    expect(code).toBe(0);
    expect(output).toEqual(expect.arrayContaining([
      "4/4  Every file is on disk",
      "     .env.local       in sync",
      "     .env.production  on disk, not yet compared",
      "  klef diff --all  compare them with the vault, by key",
    ]));
  });

  it("records the CLI's version as minVersion when it writes .klef.json", async () => {
    await run("setup --project lensdrop --yes", yes, { account: async () => ({ email: "me@example.com", tree: TREE }), unlock: async () => 0 });
    const config = JSON.parse(await readFile(path.join(cwd, ".klef.json"), "utf8"));
    expect(config.minVersion).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("signs in, links the whole project, writes agent files, unlocks, and pulls", async () => {
    let signedIn = false;
    const login = vi.fn(async () => {
      signedIn = true;
      return 0;
    });
    const unlock = vi.fn(async () => 0);
    const pulled: string[] = [];
    const code = await run("setup", yes, {
      account: async () => (signedIn ? { email: "me@example.com", tree: TREE } : null),
      login,
      unlock,
      pullFile: async (file, localPath) => {
        pulled.push(`${file}->${localPath}`);
        return 0;
      },
    });

    expect(code).toBe(0);
    expect(login).toHaveBeenCalledOnce();
    const config = JSON.parse(await readFile(path.join(cwd, ".klef.json"), "utf8"));
    expect(config).toMatchObject({
      workspace: "Personal",
      project: "lensdrop",
      file: ".env.local",
      files: [
        { file: ".env.production", path: ".env.production" },
        { file: ".env.local", path: ".env.local" },
      ],
    });
    expect(await exists(path.join(cwd, ".claude/skills/klef/SKILL.md"))).toBe(true);
    expect(await exists(path.join(cwd, ".cursor/rules/klef.mdc"))).toBe(true);
    expect(unlock).toHaveBeenCalledOnce();
    expect(pulled).toEqual([".env.production->.env.production", ".env.local->.env.local"]);
  });

  it("ends with the deploy platforms' names compared, as counts only", async () => {
    const audit = async () => [
      { platform: "vercel" as const, environment: "production", label: "Vercel Production", file: ".env.production", compareTo: "file" as const, status: "ok" as const, reason: null, onlyOnPlatform: ["OLD_KEY"], onlyLocal: [], both: ["A"] },
      { platform: "vercel" as const, environment: "development", label: "Vercel Development", file: ".env.local", compareTo: "file" as const, status: "empty" as const, reason: "x", onlyOnPlatform: [], onlyLocal: [], both: [] },
      { platform: "github" as const, environment: null, label: "GitHub Actions secrets", file: ".github/workflows", compareTo: "workflows" as const, status: "skipped" as const, reason: "gh is not installed" },
    ];
    expect(await run("setup", yes, { audit })).toBe(0);
    const text = output.join("\n");
    expect(text).toContain("Deploy platforms (names only)");
    expect(text).toContain("Vercel Production: 1 only there");
    expect(text).toContain("Vercel Development: unused environment");
    expect(text).not.toContain("OLD_KEY");
    expect(text).not.toContain("GitHub");
  });

  it("finishes even when the audit fails", async () => {
    expect(await run("setup", yes, { audit: async () => { throw new Error("boom"); } })).toBe(0);
    expect(output.join("\n")).not.toContain("Deploy platforms");
  });

  it("skips every finished step on a second run, and never overwrites a local file", async () => {
    expect(await run("setup")).toBe(0);
    const unlock = vi.fn(async () => 0);
    const pullFile = vi.fn(async () => 0);
    const login = vi.fn(async () => 0);
    expect(await run("setup", yes, { unlock, pullFile, login })).toBe(0);
    expect(login).not.toHaveBeenCalled();
    expect(unlock).not.toHaveBeenCalled();
    expect(pullFile).not.toHaveBeenCalled();
  });

  it("pulls only the files that are not on disk yet", async () => {
    await writeFile(path.join(cwd, ".env.local"), "# mine, with unsaved edits\n");
    const pulled: string[] = [];
    await run("setup", yes, {
      pullFile: async (file) => {
        pulled.push(file);
        return 0;
      },
    });
    expect(pulled).toEqual([".env.production"]);
    expect(await readFile(path.join(cwd, ".env.local"), "utf8")).toBe("# mine, with unsaved edits\n");
  });

  it("offers a menu when there is more than one project", async () => {
    const line = vi.fn(async () => "3");
    expect(await run("setup", yes, { line })).toBe(0);
    expect(output.join("\n")).toContain("1. Personal / lensdrop (.env.production, .env.local)");
    // A project with no files is offered too: linking it is how its files get in.
    expect(output.join("\n")).toContain("2. Personal / empty (no files yet)");
    expect(JSON.parse(await readFile(path.join(cwd, ".klef.json"), "utf8")).project).toBe("blog");
  });

  it("links an empty project to the env files here, pulling nothing", async () => {
    await writeFile(path.join(cwd, ".env.local"), "A=1\n");
    await writeFile(path.join(cwd, ".env.production"), "A=2\n");
    await writeFile(path.join(cwd, ".env.example"), "A=\n");
    const pullFile = vi.fn(async () => 0);
    const unlock = vi.fn(async () => 0);
    expect(await run("setup --project empty --yes", yes, { pullFile, unlock })).toBe(0);
    const config = JSON.parse(await readFile(path.join(cwd, ".klef.json"), "utf8"));
    expect(config.project).toBe("empty");
    expect(config.file).toBe(".env.local");
    expect(config.files.map((f: { file: string }) => f.file)).toEqual([".env.local", ".env.production"]);
    expect(pullFile).not.toHaveBeenCalled();
    expect(unlock).not.toHaveBeenCalled();
    expect(await readFile(path.join(cwd, ".env.local"), "utf8")).toBe("A=1\n");
  });

  it("does not try to pull a file the vault does not have", async () => {
    const pullFile = vi.fn(async () => 0);
    expect(await run("setup --project empty --yes", yes, { pullFile })).toBe(0);
    expect(pullFile).not.toHaveBeenCalled();
    expect(output).toContain("4/4  Nothing in the vault to pull yet");
  });

  it("links the project --project names, without a menu", async () => {
    const line = vi.fn(async () => "1");
    expect(await run("setup --project BLOG", yes, { line })).toBe(0);
    expect(line).not.toHaveBeenCalled();
    expect(JSON.parse(await readFile(path.join(cwd, ".klef.json"), "utf8")).file).toBe(".env");
  });

  // Run by an agent: every step that needs the user says what to hand them.
  it("tells an agent to ask the user which project", async () => {
    await expect(run("setup", yes, { line: NO_TERMINAL })).rejects.toMatchObject({
      code: "choice_required",
      next: [{ command: "klef setup --workspace <workspace> --project <project>" }, { command: "klef setup --create --project <name>" }],
    });
    expect(await exists(path.join(cwd, ".klef.json"))).toBe(false);
  });

  describe("with one project in the vault", () => {
    const ONE = { ...TREE, workspaces: [{ ...TREE.workspaces[0]!, projects: [project("lensdrop", [".env.local"])] }] } as unknown as VaultTree;
    afterEach(() => resetUi());

    it("does not let an agent link an unrelated repo to it", async () => {
      setUiMode({ input: false });
      await expect(run("setup --yes", yes, { account: async () => ({ email: "me@example.com", tree: ONE }) })).rejects.toMatchObject({
        code: "choice_required",
      });
      expect(await exists(path.join(cwd, ".klef.json"))).toBe(false);
    });

    it("links it for an agent when the repo is named after it", async () => {
      setUiMode({ input: false });
      const named = path.join(cwd, "lensdrop");
      await mkdir(named);
      const pullFile = vi.fn(async () => 0);
      await setup(parseArgs(["setup", "--yes"]), named, deps({ account: async () => ({ email: "me@example.com", tree: ONE }), pullFile }));
      expect(JSON.parse(await readFile(path.join(named, ".klef.json"), "utf8")).project).toBe("lensdrop");
    });

    it("still links it for a person, who sees the name", async () => {
      await run("setup --yes", yes, { account: async () => ({ email: "me@example.com", tree: ONE }) });
      expect(JSON.parse(await readFile(path.join(cwd, ".klef.json"), "utf8")).project).toBe("lensdrop");
    });
  });

  describe("before the yes", () => {
    afterEach(() => resetUi());
    const CONFIG = ".klef.json";
    const AGENT_FILES = [
      { path: "./.claude/skills/klef/SKILL.md", action: "create" },
      { path: "./.cursor/rules/klef.mdc", action: "create" },
    ];

    it("writes nothing for an agent, and lists .klef.json with the agent files", async () => {
      setUiMode({ json: true });
      await expect(run("setup --project lensdrop --json")).rejects.toMatchObject({
        code: "confirmation_required",
        next: [{ command: "klef setup --project lensdrop --json --yes" }],
        data: {
          config: {
            path: "./.klef.json",
            action: "create",
            workspace: "Personal",
            project: "lensdrop",
            files: [{ file: ".env.production", path: ".env.production" }, { file: ".env.local", path: ".env.local" }],
          },
          createProject: null,
          agentFiles: AGENT_FILES,
        },
      });
      expect(await readdir(cwd)).toEqual([]);
    });

    it("creates no project for an agent, and lists the one it would create", async () => {
      setUiMode({ input: false });
      const createProject = vi.fn(async (_w: string, name: string) => ({ id: "p", name }));
      await expect(run("setup --create --project api", yes, { createProject })).rejects.toMatchObject({
        code: "confirmation_required",
        next: [{ command: "klef setup --create --project api --yes" }],
        data: { createProject: { workspace: "Personal", project: "api" }, config: { project: "api" }, agentFiles: AGENT_FILES },
      });
      expect(createProject).not.toHaveBeenCalled();
      expect(await readdir(cwd)).toEqual([]);
    });

    it("needs the yes for .klef.json alone when the agent files are current", async () => {
      await run("setup claude cursor --yes");
      setUiMode({ input: false });
      await expect(run("setup --project lensdrop")).rejects.toMatchObject({
        code: "confirmation_required",
        data: { config: { path: "./.klef.json" }, agentFiles: [] },
      });
      expect(await exists(path.join(cwd, CONFIG))).toBe(false);
    });

    it("asks a person once for everything, and stops with nothing written on a no", async () => {
      const ask = vi.fn(no);
      const unlock = vi.fn(async () => 0);
      const createProject = vi.fn(async (_w: string, name: string) => ({ id: "p", name }));
      expect(await run("setup --create --project api", ask, { createProject, unlock })).toBe(1);
      expect(ask.mock.calls).toEqual([["Create the project and write 3 files?"]]);
      expect(createProject).not.toHaveBeenCalled();
      expect(unlock).not.toHaveBeenCalled();
      expect(await readdir(cwd)).toEqual([]);
    });

    it("writes nothing when the project cannot be created after the yes", async () => {
      const createProject = async (): Promise<never> => {
        throw new Error("offline");
      };
      await expect(run("setup --create --project api --yes", yes, { createProject })).rejects.toThrow("offline");
      expect(await readdir(cwd)).toEqual([]);
    });

    it("asks nothing when the repo is linked and the agent files are current", async () => {
      await run("setup --project lensdrop --yes");
      setUiMode({ input: false });
      const before = await readFile(path.join(cwd, CONFIG), "utf8");
      expect(await run("setup")).toBe(0);
      expect(await readFile(path.join(cwd, CONFIG), "utf8")).toBe(before);
    });
  });

  it("still pulls every missing file when the vault does not have the linked project", async () => {
    await writeFile(path.join(cwd, ".klef.json"), JSON.stringify({ workspace: "Personal", project: "renamed", file: ".env" }));
    const pullFile = vi.fn(async () => 0);
    expect(await run("setup --yes", yes, { pullFile })).toBe(0);
    expect(pullFile).toHaveBeenCalledWith(".env", ".env");
  });

  it("hands the passphrase step to the user when an agent runs it", async () => {
    const pullFile = vi.fn(async () => 0);
    await expect(
      run("setup --project lensdrop --yes", NO_TERMINAL, { unlock: NO_TERMINAL, pullFile }),
    ).rejects.toMatchObject({
      code: "locked",
      exitCode: 4,
      next: [{ command: "klef login" }, { command: "klef unlock" }, { command: "klef pull --all" }],
    });
    // Agent files went in, because --yes says the user already agreed.
    expect(await exists(path.join(cwd, ".claude/skills/klef/SKILL.md"))).toBe(true);
    expect(pullFile).not.toHaveBeenCalled();
  });

  it("stops when the vault has nothing to link, and says how to create a project", async () => {
    const account = async () => ({ email: "me@example.com", tree: { workspaces: [] } });
    await expect(run("setup", yes, { account })).rejects.toMatchObject({
      message: expect.stringMatching(/no projects yet/),
      next: [{ command: "klef setup --create --project <name>" }],
    });
  });

  describe("--create", () => {
    const TEAM = {
      workspaces: [
        TREE.workspaces[0]!,
        { id: "t", name: "Acme", icon: null, createdAt: "", team: { role: "member" }, projects: [] },
      ],
    } as unknown as VaultTree;
    afterEach(() => resetUi());

    it("creates a project named after the directory and links it to the files here", async () => {
      const named = path.join(cwd, "lensdrop-web");
      await mkdir(named);
      await writeFile(path.join(named, ".env"), "A=1\n");
      const createProject = vi.fn(async (_w: string, name: string) => ({ id: "p", name }));
      const code = await setup(parseArgs(["setup", "--create", "--yes"]), named, deps({ account: async () => ({ email: "me@example.com", tree: TEAM }), createProject }));
      expect(code).toBe(0);
      // Only the workspace this account can add to: Acme is a team it is a member of.
      expect(createProject).toHaveBeenCalledWith("w", "lensdrop-web");
      const config = JSON.parse(await readFile(path.join(named, ".klef.json"), "utf8"));
      expect(config).toMatchObject({ workspace: "Personal", project: "lensdrop-web", file: ".env" });
      expect(output.join("\n")).toContain("Created lensdrop-web in Personal");
    });

    // The tree was read before the project existed, so its absence there says
    // nothing: a project setup just made has no files to pull.
    it("pulls nothing into an empty directory for the project it just created", async () => {
      const createProject = vi.fn(async (_w: string, name: string) => ({ id: "p", name }));
      const unlock = vi.fn(async () => 0);
      const pullFile = vi.fn(async () => 0);
      expect(await run("setup --create --project api --yes", yes, { createProject, unlock, pullFile })).toBe(0);
      expect(createProject).toHaveBeenCalledWith("w", "api");
      expect(unlock).not.toHaveBeenCalled();
      expect(pullFile).not.toHaveBeenCalled();
      expect(output).toContain("4/4  Nothing in the vault to pull yet");
    });

    it("links the project by that name instead of making a second", async () => {
      const createProject = vi.fn(async (_w: string, name: string) => ({ id: "p", name }));
      expect(await run("setup --create --project BLOG --yes", yes, { createProject })).toBe(0);
      expect(createProject).not.toHaveBeenCalled();
      expect(JSON.parse(await readFile(path.join(cwd, ".klef.json"), "utf8")).project).toBe("blog");
    });

    it("refuses a team workspace this account does not administer", async () => {
      const createProject = vi.fn(async (_w: string, name: string) => ({ id: "p", name }));
      await expect(
        run("setup --create --workspace acme --project api --yes", yes, { account: async () => ({ email: "me@example.com", tree: TEAM }), createProject }),
      ).rejects.toMatchObject({ code: "no_access" });
      expect(createProject).not.toHaveBeenCalled();
    });

    it("asks an agent which workspace when there is more than one", async () => {
      setUiMode({ input: false });
      const TWO = { workspaces: [TREE.workspaces[0]!, { id: "w2", name: "Work", icon: null, createdAt: "", projects: [] }] } as unknown as VaultTree;
      const createProject = vi.fn(async (_w: string, name: string) => ({ id: "p", name }));
      await expect(
        run("setup --create --project api --yes", yes, { account: async () => ({ email: "me@example.com", tree: TWO }), createProject }),
      ).rejects.toMatchObject({
        code: "choice_required",
        data: { workspaces: ["Personal", "Work"] },
        next: [{ command: "klef setup --create --workspace <workspace> --project api" }],
      });
      expect(createProject).not.toHaveBeenCalled();
      expect(await exists(path.join(cwd, ".klef.json"))).toBe(false);
    });
  });
});
