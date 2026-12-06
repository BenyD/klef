import { chmod, copyFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { encryptBlob, setupVault, type VaultSetupResult } from "../shared/crypto.ts";
import type { EncryptedBlob } from "../shared/types.ts";
import { parseArgs } from "./args.ts";
import { audit } from "./commands/audit.ts";
import { resetUi, setUiMode } from "./ui.ts";

// `klef audit vercel --vault`: which keys changed in the vault after Vercel's
// copy was last set. A fake `vercel` on PATH and a fake Klef server with real
// crypto. Dates only: no value from either side reaches the output.

const PASSPHRASE = "correct horse battery staple";
const SECRET = "sk_live_do_not_print_me";

let vault: VaultSetupResult;
let root: string;
let cwd: string;
let env: NodeJS.ProcessEnv;
let statePath: string;
let output: string[];
/** The vault file's versions, oldest first. */
let versions: { id: string; createdAt: string; blob: EncryptedBlob }[];
let fetched: string[];

beforeAll(async () => {
  vault = await setupVault(PASSPHRASE);
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

async function save(createdAt: string, text: string): Promise<void> {
  versions.push({ id: `v${versions.length + 1}`, createdAt, blob: await encryptBlob(vault.dek, text) });
}

async function fakeFetch(input: string | URL | Request): Promise<Response> {
  const url = new URL(typeof input === "string" ? input : input.toString());
  const p = url.pathname;
  if (p === "/api/vault") return json({ exists: true, keyMaterial: vault.keyMaterial });
  if (p === "/api/tree") {
    const files = [{ id: "f", name: ".env.production", currentVersionId: versions.at(-1)?.id ?? null, environment: "production", createdAt: "" }];
    return json({ workspaces: [{ id: "w", name: "Personal", icon: null, createdAt: "", projects: [{ id: "p", name: "site", framework: null, icon: null, createdAt: "", files }] }] });
  }
  if (p === "/api/files/f/versions") {
    return json({ versions: versions.map((v, i) => ({ id: v.id, createdAt: v.createdAt, isCurrent: i === versions.length - 1 })).reverse() });
  }
  const one = /^\/api\/files\/f\/versions\/(v\d+)$/.exec(p);
  if (one) {
    fetched.push(one[1]!);
    const v = versions.find((x) => x.id === one[1])!;
    return json({ version: { id: v.id, blob: v.blob, createdAt: v.createdAt } });
  }
  return new Response("not found", { status: 404 });
}

async function seedVercel(production: { key: string; updatedAt: string; type?: string }[]): Promise<void> {
  const vercel = {
    production: production.map((v) => ({ key: v.key, value: `${SECRET}_v`, type: v.type ?? "sensitive", updatedAt: Date.parse(v.updatedAt) })),
  };
  await writeFile(statePath, JSON.stringify({ calls: [], vercel, github: { repo: [], envs: {} }, cloudflare: [] }));
}

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "klef-audit-vault-"));
  cwd = path.join(root, "app");
  const bin = path.join(root, "bin");
  await mkdir(path.join(cwd, ".vercel"), { recursive: true });
  await mkdir(bin);
  await copyFile(path.join(import.meta.dirname, "test-fixtures", "fake-cli.mjs"), path.join(bin, "vercel"));
  await chmod(path.join(bin, "vercel"), 0o755);
  await writeFile(path.join(cwd, ".vercel", "project.json"), "{}");
  await writeFile(path.join(cwd, ".env.production"), `ANTHROPIC_API_KEY=${SECRET}_new\nREDIS_URL=${SECRET}_r\n`);
  await writeFile(
    path.join(cwd, ".klef.json"),
    JSON.stringify({ workspace: "Personal", project: "site", file: ".env.production", environment: "production" }),
  );
  statePath = path.join(root, "fake-state.json");
  env = {
    PATH: `${bin}${path.delimiter}${process.env.PATH}`,
    FAKE_STATE: statePath,
    KLEF_TOKEN: "klef_pat_test",
    KLEF_API_URL: "https://klef.test",
    KLEF_CONFIG_DIR: path.join(root, ".config"),
    KLEF_AGENT_SOCK: path.join(root, ".agent.sock"),
    KLEF_NO_KEYCHAIN: "1",
    KLEF_NO_REMEMBER: "1",
    KLEF_NO_INPUT: "1",
  };
  versions = [];
  fetched = [];
  output = [];
  vi.stubGlobal("fetch", fakeFetch);
  const capture = (...parts: unknown[]) => void output.push(parts.join(" "));
  vi.spyOn(console, "log").mockImplementation(capture);
  vi.spyOn(console, "error").mockImplementation(capture);
});

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  resetUi();
  await rm(root, { recursive: true, force: true });
  expect(output.join("\n")).not.toContain(SECRET);
});

const runAudit = (...argv: string[]) =>
  audit(parseArgs(["audit", "vercel", "--vault", ...argv]), env, cwd, { prompt: () => Promise.resolve(PASSPHRASE) });

describe("klef audit --vault", () => {
  it("names keys that changed in the vault after Vercel's copy was set", async () => {
    await save("2026-11-01T00:00:00Z", `ANTHROPIC_API_KEY=${SECRET}_old\nREDIS_URL=${SECRET}_r\n`);
    await save("2026-11-20T00:00:00Z", `ANTHROPIC_API_KEY=${SECRET}_new\nREDIS_URL=${SECRET}_r\n`);
    await seedVercel([
      { key: "ANTHROPIC_API_KEY", updatedAt: "2026-11-05T00:00:00Z" },
      { key: "REDIS_URL", updatedAt: "2026-11-05T00:00:00Z" },
    ]);
    setUiMode({ json: true }, "audit");

    expect(await runAudit("--json", "--exit-code")).toBe(10);
    const data = JSON.parse(output.join("\n")).data;
    const production = data.targets.find((t: { environment: string }) => t.environment === "production");
    expect(production.vault).toEqual({
      status: "ok",
      reason: null,
      file: ".env.production",
      changedSince: ["ANTHROPIC_API_KEY"],
      unknown: [],
    });
  });

  it("is quiet when Vercel was set after the vault changed, and reads only as far back as it needs", async () => {
    for (let i = 0; i < 12; i++) await save(`2026-10-${String(i + 1).padStart(2, "0")}T00:00:00Z`, `ANTHROPIC_API_KEY=${SECRET}_${i}\n`);
    await seedVercel([{ key: "ANTHROPIC_API_KEY", updatedAt: "2026-11-01T00:00:00Z" }]);

    expect(await runAudit()).toBe(0);
    expect(output).toContain("  nothing changed in the vault (.env.production) since Vercel was set");
    // The newest two versions date the key; older ones are never read.
    expect(fetched).toEqual(["v12", "v11", "v10", "v9", "v8"]);
  });

  it("says so when the local file isn't linked to the vault", async () => {
    await writeFile(path.join(cwd, ".klef.json"), JSON.stringify({ workspace: "Personal", project: "site", file: ".env.local", environment: null }));
    await seedVercel([{ key: "ANTHROPIC_API_KEY", updatedAt: "2026-11-01T00:00:00Z" }]);
    expect(await runAudit()).toBe(0);
    expect(output).toContain("  vault not checked: .env.production isn't a file .klef.json links to the vault");
  });

  it("needs the vault unlocked, and says how", async () => {
    await save("2026-11-01T00:00:00Z", "ANTHROPIC_API_KEY=x\n");
    await seedVercel([{ key: "ANTHROPIC_API_KEY", updatedAt: "2026-11-05T00:00:00Z" }]);
    await expect(audit(parseArgs(["audit", "vercel", "--vault"]), env, cwd)).rejects.toMatchObject({ code: "locked" });
  });
});
