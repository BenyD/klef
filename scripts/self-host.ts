// Deploys Klef from this repository to your own Cloudflare account:
//
//   pnpm self-host                       build, create the database, migrate, deploy
//   pnpm self-host --name my-klef        the same, under another Worker name
//   pnpm self-host --skip-build          reuse the build already in dist/
//
// Run it again to update: it rebuilds, applies new migrations to the same
// database and redeploys. It signs Wrangler in if needed, creates the D1
// database `<name>-db` the first time, writes dist/wrangler.self-host.json
// (scripts/self-host-lib.ts) and deploys with the repository's own Wrangler.
// The deployment is a self-hosted server (KLEF_SELF_HOSTED): invite-only,
// with teams, and no telemetry. It never reads a secret: it prints the
// commands that set them, and you run them.

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  databaseName,
  findDatabaseId,
  isWorkerName,
  parseDatabaseId,
  parseDeployUrl,
  optionalSteps,
  secretSteps,
  selfHostConfig,
  type BuiltConfig,
} from "./self-host-lib.ts";

const REPO = path.resolve(import.meta.dirname, "..");
const DIST = path.join(REPO, "dist");
const CONFIG = path.join(DIST, "wrangler.self-host.json");

function flag(name: string): string | null {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? null : (process.argv[i + 1] ?? null);
}

function fail(message: string): never {
  console.error(`\n${message}`);
  process.exit(1);
}

/** Runs a command in the repository. `capture` returns stdout as well as showing it (unless `quiet`). */
function run(cmd: string, args: string[], opts: { capture?: boolean; quiet?: boolean } = {}): { ok: boolean; out: string } {
  const res = spawnSync(cmd, args, {
    cwd: REPO,
    encoding: "utf8",
    // The decisions Wrangler would ask about (apply migrations, deploy) are
    // made by running this script at all.
    env: { ...process.env, CI: process.env.CI ?? "1" },
    stdio: ["inherit", opts.capture ? "pipe" : "inherit", "inherit"],
    shell: process.platform === "win32",
  });
  if (opts.capture && res.stdout && !opts.quiet) process.stdout.write(res.stdout);
  return { ok: res.status === 0, out: res.stdout ?? "" };
}

const wrangler = (args: string[], opts: { capture?: boolean; quiet?: boolean } = {}) =>
  run("pnpm", ["exec", "wrangler", ...args], opts);

const name = flag("name") ?? "klef";
if (!isWorkerName(name)) fail("Use lowercase letters, digits and dashes for the Worker name (--name).");

if (!process.argv.includes("--skip-build")) {
  console.log("Building...");
  if (!run("pnpm", ["run", "build:app"]).ok) fail("The build failed. Fix the error above and run the same command again.");
}
const generated = path.join(DIST, "klef_web", "wrangler.json");
if (!existsSync(generated) || !existsSync(path.join(DIST, "client", "index.html"))) {
  fail("No build in dist/. Run without --skip-build.");
}

const who = wrangler(["whoami"], { capture: true });
if (!who.ok || /not authenticated/i.test(who.out)) {
  console.log("Signing Wrangler in to your Cloudflare account...");
  if (!wrangler(["login"]).ok) fail("Wrangler could not sign in.");
}

const database = databaseName(name);
let databaseId = findDatabaseId(wrangler(["d1", "list", "--json"], { capture: true, quiet: true }).out, database);
if (!databaseId) {
  console.log(`\nCreating the database ${database}...`);
  const created = wrangler(["d1", "create", database], { capture: true });
  databaseId = parseDatabaseId(created.out) ?? findDatabaseId(wrangler(["d1", "list", "--json"], { capture: true, quiet: true }).out, database);
  if (!created.ok || !databaseId) fail("Could not create the database. Fix the error above and run the same command again.");
}

const built = JSON.parse(readFileSync(generated, "utf8")) as BuiltConfig;
writeFileSync(CONFIG, `${JSON.stringify(selfHostConfig(built, { name, databaseId }), null, 2)}\n`);

console.log("\nApplying the database schema...");
if (!wrangler(["d1", "migrations", "apply", "DB", "--remote", "--config", CONFIG]).ok) {
  fail("The migrations failed. Fix the error above and run the same command again.");
}

console.log("\nDeploying...");
const deployed = wrangler(["deploy", "--config", CONFIG], { capture: true });
if (!deployed.ok) fail("The deploy failed. Fix the error above and run the same command again.");
const url = parseDeployUrl(deployed.out) ?? "https://<your worker>.workers.dev";

console.log(`\nKlef is deployed${url.includes("<") ? "" : ` at ${url}`}.`);
console.log("On a first deploy, set the secrets: run each command and paste the value when Wrangler asks.");
console.log("Nothing here reads them; they go straight from you to Cloudflare.\n");
for (const step of secretSteps(url, name)) {
  console.log(`  ${step.command}`);
  console.log(`    ${step.hint}\n`);
}
console.log("Optional, any time later:\n");
for (const step of optionalSteps(name)) {
  console.log(`  ${step.command}`);
  console.log(`    ${step.hint}\n`);
}
console.log(`Then sign in at ${url}: the first account is yours, and anyone else joins through a team invite.`);
console.log(`Point the CLI at it with KLEF_API_URL=${url}`);
