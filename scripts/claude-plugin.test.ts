import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { pluginSkill } from "../src/cli/agent-setup.ts";

// The Claude Code plugin (plugins/klef) ships the same skill `klef setup`
// writes. Regenerate it with
// KLEF_WRITE_PLUGIN=1 pnpm vitest run scripts/claude-plugin.test.ts
const root = path.resolve(import.meta.dirname, "..");
const skillPath = path.join(root, "plugins/klef/skills/klef/SKILL.md");
const read = (p: string) => JSON.parse(readFileSync(path.join(root, p), "utf8"));

describe("the Claude Code plugin", () => {
  it("ships the skill klef setup writes, word for word", () => {
    if (process.env.KLEF_WRITE_PLUGIN) writeFileSync(skillPath, pluginSkill());
    expect(readFileSync(skillPath, "utf8")).toBe(pluginSkill());
  });

  it("is listed by the marketplace at the repo root", () => {
    const market = read(".claude-plugin/marketplace.json");
    const plugin = read("plugins/klef/.claude-plugin/plugin.json");
    expect(market.plugins).toEqual([expect.objectContaining({ name: plugin.name, source: "./plugins/klef" })]);
    expect(plugin.license).toBe("AGPL-3.0-or-later");
  });

  it("is a Cursor plugin too, from the same folder and skills", () => {
    const market = read(".cursor-plugin/marketplace.json");
    const cursor = read("plugins/klef/.cursor-plugin/plugin.json");
    const claude = read("plugins/klef/.claude-plugin/plugin.json");
    expect(market.plugins).toEqual([expect.objectContaining({ name: cursor.name, source: "./plugins/klef" })]);
    expect(cursor).toMatchObject({ name: claude.name, description: claude.description, license: "AGPL-3.0-or-later" });
    expect(existsSync(path.join(root, "plugins/klef", cursor.logo))).toBe(true);
  });
});

