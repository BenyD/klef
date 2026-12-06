import { describe, expect, it } from "vitest";
import {
  databaseName,
  findDatabaseId,
  isWorkerName,
  parseDatabaseId,
  parseDeployUrl,
  secretSteps,
  selfHostConfig,
} from "./self-host-lib.ts";

const ID = "0b2a6a4e-6a4f-4f7e-9a7e-1b2c3d4e5f60";

describe("selfHostConfig", () => {
  it("runs the build as klef.sh does, on its own database, as a self-hosted server", () => {
    const config = selfHostConfig(
      {
        compatibility_date: "2026-06-25",
        compatibility_flags: ["nodejs_compat"],
        rules: [{ type: "ESModule", globs: ["**/*.js"] }],
        assets: { not_found_handling: "single-page-application", run_worker_first: ["/", "/api/*"] },
        observability: { enabled: true },
      },
      { name: "klef", databaseId: ID },
    );
    expect(config).toEqual({
      name: "klef",
      main: "klef_web/index.js",
      compatibility_date: "2026-06-25",
      compatibility_flags: ["nodejs_compat"],
      rules: [{ type: "ESModule", globs: ["**/*.js"] }],
      no_bundle: true,
      assets: {
        binding: "ASSETS",
        directory: "client",
        not_found_handling: "single-page-application",
        run_worker_first: ["/", "/api/*"],
      },
      d1_databases: [{ binding: "DB", database_name: "klef-db", database_id: ID, migrations_dir: "../db/migrations" }],
      vars: { KLEF_SELF_HOSTED: "true" },
      observability: { enabled: true },
    });
  });

  it("carries nothing that is klef.sh's alone", () => {
    const text = JSON.stringify(selfHostConfig({ compatibility_date: "2026-06-25" }, { name: "mine", databaseId: ID }));
    for (const own of ["klef.sh", "routes", "CONTACT", "ratelimits", "send_email"]) expect(text).not.toContain(own);
  });
});

describe("parsers", () => {
  it("reads the database id from `d1 create`, in TOML or JSON", () => {
    expect(parseDatabaseId(`database_id = "${ID}"`)).toBe(ID);
    expect(parseDatabaseId(`"database_id": "${ID}"`)).toBe(ID);
    expect(parseDatabaseId("no id here")).toBeNull();
  });

  it("finds a database by name in `d1 list --json`", () => {
    const listed = JSON.stringify([{ name: "other-db", uuid: "x" }, { name: databaseName("klef"), uuid: ID }]);
    expect(findDatabaseId(listed, "klef-db")).toBe(ID);
    expect(findDatabaseId(listed, "missing-db")).toBeNull();
    expect(findDatabaseId("not json", "klef-db")).toBeNull();
  });

  it("reads the workers.dev address from `wrangler deploy`", () => {
    expect(parseDeployUrl("Deployed klef triggers\n  https://klef.someone.workers.dev\n")).toBe("https://klef.someone.workers.dev");
    expect(parseDeployUrl("nothing")).toBeNull();
  });
});

describe("checks", () => {
  it("accepts only Worker names Cloudflare does", () => {
    expect(isWorkerName("klef")).toBe(true);
    expect(isWorkerName("my-klef-2")).toBe(true);
    for (const bad of ["", "-klef", "klef-", "Klef", "klef_x", "a".repeat(55), "../x"]) expect(isWorkerName(bad), bad).toBe(false);
  });
});

describe("secretSteps", () => {
  it("names every secret the Worker needs, for this Worker, and holds no value", () => {
    const steps = secretSteps("https://klef.someone.workers.dev", "klef");
    expect(steps.map((s) => s.command.split(" ")[5])).toEqual([
      "BETTER_AUTH_SECRET",
      "BETTER_AUTH_URL",
      "GOOGLE_CLIENT_ID",
      "GOOGLE_CLIENT_SECRET",
      "GITHUB_CLIENT_ID",
      "GITHUB_CLIENT_SECRET",
    ]);
    for (const s of steps) expect(s.command).toMatch(/^pnpm exec wrangler secret put [A-Z_]+ --name klef$/);
    expect(steps[2]!.hint).toContain("https://klef.someone.workers.dev/api/auth/callback/google");
  });
});
