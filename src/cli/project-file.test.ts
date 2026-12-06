import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { findProjectConfig, mainCheckoutOf, readProjectConfig } from "./project-file.ts";

// A coding agent usually works in a git worktree, where an uncommitted
// .klef.json isn't. The link then comes from the main checkout.

let root: string;
const link = (project: string) =>
  JSON.stringify({ workspace: "Beny's Team", project, file: ".env.local", environment: null });

beforeEach(async () => {
  root = await realpath(await mkdtemp(path.join(tmpdir(), "klef-worktree-")));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

/** The layout `git worktree add` leaves, written by hand. */
async function fakeWorktree(): Promise<{ main: string; tree: string }> {
  const main = path.join(root, "repo");
  const tree = path.join(root, "trees", "feature");
  const gitDir = path.join(main, ".git", "worktrees", "feature");
  await mkdir(gitDir, { recursive: true });
  await mkdir(tree, { recursive: true });
  await writeFile(path.join(gitDir, "commondir"), "../..\n");
  await writeFile(path.join(tree, ".git"), `gitdir: ${gitDir}\n`);
  return { main, tree };
}

describe("a git worktree's link", () => {
  it("comes from the main checkout when the worktree has none", async () => {
    const { main, tree } = await fakeWorktree();
    await writeFile(path.join(main, ".klef.json"), link("lensdrop"));

    expect(await mainCheckoutOf(tree)).toBe(main);
    expect(await findProjectConfig(tree)).toMatchObject({ dir: main, config: { project: "lensdrop" } });
    expect((await readProjectConfig(tree))?.project).toBe("lensdrop");
  });

  it("is the worktree's own when it has one", async () => {
    const { main, tree } = await fakeWorktree();
    await writeFile(path.join(main, ".klef.json"), link("lensdrop"));
    await writeFile(path.join(tree, ".klef.json"), link("other"));
    expect(await findProjectConfig(tree)).toMatchObject({ dir: tree, config: { project: "other" } });
  });

  it("is missing when the main checkout isn't linked either", async () => {
    const { tree } = await fakeWorktree();
    expect(await findProjectConfig(tree)).toBeNull();
  });

  it("still reports a broken .klef.json in the main checkout", async () => {
    const { main, tree } = await fakeWorktree();
    await writeFile(path.join(main, ".klef.json"), "{");
    await expect(findProjectConfig(tree)).rejects.toThrow(".klef.json is not valid JSON");
  });

  it("isn't looked for outside a worktree, in a submodule, or in a bare repository", async () => {
    const { main } = await fakeWorktree();
    // The main checkout: .git is a directory.
    expect(await mainCheckoutOf(main)).toBeNull();
    // No git at all.
    expect(await mainCheckoutOf(path.join(root, "trees"))).toBeNull();
    // A submodule: .git names a git dir with no commondir.
    const sub = path.join(root, "sub");
    await mkdir(path.join(root, "modules", "sub"), { recursive: true });
    await mkdir(sub);
    await writeFile(path.join(sub, ".git"), `gitdir: ../modules/sub\n`);
    expect(await mainCheckoutOf(sub)).toBeNull();
    // A worktree of a bare repository: the common dir isn't a .git.
    const bare = path.join(root, "bare.git", "worktrees", "w");
    const wt = path.join(root, "w");
    await mkdir(bare, { recursive: true });
    await mkdir(wt);
    await writeFile(path.join(bare, "commondir"), "../..\n");
    await writeFile(path.join(wt, ".git"), `gitdir: ${bare}\n`);
    expect(await mainCheckoutOf(wt)).toBeNull();
  });

  it("matches what git itself sets up", async () => {
    const main = path.join(root, "repo");
    const tree = path.join(root, "tree");
    await mkdir(main);
    const git = (...args: string[]) => execFileSync("git", args, { cwd: main, stdio: "ignore" });
    git("init", "-q");
    git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "--allow-empty", "-m", "init");
    git("worktree", "add", "-q", tree);
    await writeFile(path.join(main, ".klef.json"), link("lensdrop"));

    expect(await mainCheckoutOf(tree)).toBe(main);
    expect((await readProjectConfig(tree))?.project).toBe("lensdrop");
  });
});
