import { describe, expect, it } from "vitest";
import { flagValue, hasFlag, parseArgs } from "./args.ts";

describe("parseArgs", () => {
  it("reads a bare command", () => {
    const args = parseArgs(["status"]);
    expect(args.command).toBe("status");
    expect(args.positionals).toEqual([]);
    expect(args.flags.size).toBe(0);
  });

  it("returns a null command when given nothing", () => {
    expect(parseArgs([]).command).toBeNull();
  });

  it("treats value flags as taking the next argument", () => {
    const args = parseArgs(["pull", "--file", ".env.local"]);
    expect(args.command).toBe("pull");
    expect(flagValue(args, "file")).toBe(".env.local");
    expect(args.positionals).toEqual([]);
  });

  it("accepts --flag=value form", () => {
    expect(flagValue(parseArgs(["pull", "--file=.env"]), "file")).toBe(".env");
  });

  it("keeps unknown flags boolean rather than eating the next argument", () => {
    const args = parseArgs(["pull", "--force", "extra"]);
    expect(args.flags.get("force")).toBe(true);
    expect(args.positionals).toEqual(["extra"]);
  });

  it("does not consume a following flag as a value", () => {
    const args = parseArgs(["pull", "--file", "--force"]);
    expect(args.flags.get("file")).toBe(true);
    expect(args.flags.get("force")).toBe(true);
  });

  it("collects positionals after the command", () => {
    const args = parseArgs(["link", "personal", "klef"]);
    expect(args.command).toBe("link");
    expect(args.positionals).toEqual(["personal", "klef"]);
  });

  it("passes everything after -- through as positionals", () => {
    const args = parseArgs(["run", "--", "--not-a-flag", "x"]);
    expect(args.positionals).toEqual(["--not-a-flag", "x"]);
    expect(args.flags.has("not-a-flag")).toBe(false);
  });

  it("hands everything after run's first positional to the command being run", () => {
    const args = parseArgs(["run", "--file", ".env", "npm", "start", "--port", "3000", "-q"]);
    expect(args.command).toBe("run");
    expect(flagValue(args, "file")).toBe(".env");
    expect(args.positionals).toEqual(["npm", "start", "--port", "3000", "-q"]);
    expect(args.flags.has("port")).toBe(false);
    expect(args.flags.has("q")).toBe(false);
  });

  it("still takes run's own flags before the command, and -- as the boundary", () => {
    const args = parseArgs(["run", "--all", "--json", "--", "node", "-e", "1"]);
    expect(hasFlag(args, "all")).toBe(true);
    expect(hasFlag(args, "json")).toBe(true);
    expect(args.positionals).toEqual(["node", "-e", "1"]);
  });

  it("reads short flags as booleans", () => {
    expect(hasFlag(parseArgs(["-h"]), "h", "help")).toBe(true);
    expect(hasFlag(parseArgs(["--help"]), "h", "help")).toBe(true);
    expect(hasFlag(parseArgs(["status"]), "h", "help")).toBe(false);
  });

  it("ignores a boolean flag when a string was wanted", () => {
    expect(flagValue(parseArgs(["pull", "--file"]), "file")).toBeNull();
  });
});

describe("short flags", () => {
  it("map to the long names commands check", () => {
    const args = parseArgs(["push", "-y", "-q"]);
    expect(hasFlag(args, "yes")).toBe(true);
    expect(hasFlag(args, "quiet")).toBe(true);
  });

  it("bundle, and give a trailing value flag its value", () => {
    const args = parseArgs(["-qyC", "apps/web", "sync"]);
    expect(args.command).toBe("sync");
    expect(hasFlag(args, "quiet")).toBe(true);
    expect(hasFlag(args, "yes")).toBe(true);
    expect(flagValue(args, "cwd")).toBe("apps/web");
  });

  it("are accepted before the command as well as after", () => {
    const args = parseArgs(["--json", "-n", "sync"]);
    expect(args.command).toBe("sync");
    expect(hasFlag(args, "json")).toBe(true);
    expect(hasFlag(args, "dry-run")).toBe(true);
  });

  it("keep an unknown letter as itself, so it can be reported", () => {
    expect([...parseArgs(["pull", "-x"]).flags.keys()]).toEqual(["x"]);
  });
});
