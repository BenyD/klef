import { describe, expect, it } from "vitest";
import { formatListing, linkArgs, listFiles, listingJson } from "./listing.ts";
import type { VaultTree } from "../shared/api-types.ts";

const file = (name: string, environment: string | null, versionId: string | null) => ({
  id: `f-${name}`,
  name,
  currentVersionId: versionId,
  environment,
  createdAt: "2026-01-01",
});

const TREE: VaultTree = {
  workspaces: [
    {
      id: "w1",
      name: "Maxapp GmbH",
      icon: null,
      createdAt: "2026-01-01",
      projects: [
        {
          id: "p1",
          name: "Ewig",
          framework: null,
          icon: null,
          createdAt: "2026-01-01",
          files: [
            file(".env.local", "development", "v1"),
            file(".env.production", "production", null),
          ],
        },
      ],
    },
    {
      id: "w2",
      name: "Personal",
      icon: null,
      createdAt: "2026-01-01",
      projects: [
        {
          id: "p2",
          name: "klef",
          framework: null,
          icon: null,
          createdAt: "2026-01-01",
          files: [file(".dev.vars", null, "v2")],
        },
        // A project with no files contributes nothing to the listing.
        { id: "p3", name: "empty", framework: null, icon: null, createdAt: "2026-01-01", files: [] },
      ],
    },
  ],
};

const EMPTY: VaultTree = { workspaces: [] };

describe("listFiles", () => {
  it("flattens every file in tree order", () => {
    expect(listFiles(TREE).map((e) => `${e.project}/${e.file}`)).toEqual([
      "Ewig/.env.local",
      "Ewig/.env.production",
      "klef/.dev.vars",
    ]);
  });

  it("reports whether there is anything to pull", () => {
    const [local, production] = listFiles(TREE);
    expect(local?.hasVersion).toBe(true);
    expect(production?.hasVersion).toBe(false);
  });

  it("carries a null environment through unchanged", () => {
    expect(listFiles(TREE)[2]?.environment).toBeNull();
  });

  it("is empty for an empty vault", () => {
    expect(listFiles(EMPTY)).toEqual([]);
  });
});

describe("linkArgs", () => {
  it("produces a pasteable argument list", () => {
    expect(linkArgs(listFiles(TREE)[0]!)).toBe("'Maxapp GmbH' Ewig .env.local");
  });
});

describe("listingJson", () => {
  it("exposes names and flags, never ids", () => {
    const json = listingJson(TREE);
    expect(json.files).toHaveLength(3);
    expect(json.files[0]).toEqual({
      workspace: "Maxapp GmbH",
      project: "Ewig",
      file: ".env.local",
      environment: "development",
      hasVersion: true,
    });
    expect(JSON.stringify(json)).not.toContain("f-.env.local");
  });
});

describe("formatListing", () => {
  const commands = { link: "klef link", list: "klef list" };
  const render = (tree: VaultTree) => formatListing(listFiles(tree), commands).join("\n");

  it("groups files under workspace / project", () => {
    const out = render(TREE);
    expect(out).toContain("  Maxapp GmbH / Ewig");
    expect(out).toContain("  Personal / klef");
  });

  it("annotates an unsaved file, without repeating what the name says", () => {
    const out = render(TREE);
    // .env.production marked production: the label adds nothing.
    expect(out).toContain(".env.production  (no saved version yet)");
  });

  it("annotates an environment the name doesn't imply", () => {
    const tree: VaultTree = {
      workspaces: [
        {
          ...TREE.workspaces[0]!,
          projects: [
            {
              ...TREE.workspaces[0]!.projects[0]!,
              files: [file(".env", "production", "v1")],
            },
          ],
        },
      ],
    };
    expect(render(tree)).toContain(".env  (production)");
  });

  it("never offers an example with nothing to pull", () => {
    const unsaved: VaultTree = {
      workspaces: [
        {
          id: "w",
          name: "Solo",
          icon: null,
          createdAt: "2026-01-01",
          projects: [
            {
              id: "p",
              name: "site",
              framework: null,
              icon: null,
              createdAt: "2026-01-01",
              files: [file(".env", "development", null), file(".env.local", "development", "v1")],
            },
          ],
        },
      ],
    };
    expect(render(unsaved)).toContain("klef link Solo site .env.local");
  });

  it("prefers a name without an apostrophe over one with", () => {
    // Both are pullable and both need quoting; the one without the apostrophe
    // is the better thing to put in front of someone.
    const mixed: VaultTree = {
      workspaces: [
        {
          id: "w1",
          name: "Beny's Team",
          icon: null,
          createdAt: "2026-01-01",
          projects: [
            {
              id: "p1",
              name: "beny.one",
              framework: null,
              icon: null,
              createdAt: "2026-01-01",
              files: [file(".env", null, "v1")],
            },
          ],
        },
        {
          id: "w2",
          name: "Maxapp GmbH",
          icon: null,
          createdAt: "2026-01-01",
          projects: [
            {
              id: "p2",
              name: "Ewig",
              framework: null,
              icon: null,
              createdAt: "2026-01-01",
              files: [file(".env.local", "development", "v2")],
            },
          ],
        },
      ],
    };
    expect(render(mixed)).toContain("klef link 'Maxapp GmbH' Ewig .env.local");
  });

  it("still quotes correctly when every candidate needs it", () => {
    const spaced: VaultTree = {
      workspaces: [
        {
          id: "w",
          name: "Beny's Team",
          icon: null,
          createdAt: "2026-01-01",
          projects: [
            {
              id: "p",
              name: "beny.one",
              framework: null,
              icon: null,
              createdAt: "2026-01-01",
              files: [file(".env", null, "v1")],
            },
          ],
        },
      ],
    };
    expect(render(spaced)).toContain("klef link 'Beny'\\''s Team' beny.one .env");
  });

  it("leaves no trailing whitespace on an unannotated file", () => {
    const bare: VaultTree = {
      workspaces: [
        {
          id: "w",
          name: "Solo",
          icon: null,
          createdAt: "2026-01-01",
          projects: [
            {
              id: "p",
              name: "site",
              framework: null,
              icon: null,
              createdAt: "2026-01-01",
              files: [file(".env", null, "v1"), file(".env.production", "production", "v2")],
            },
          ],
        },
      ],
    };
    expect(render(bare)).toContain("\n    .env\n");
  });

  it("takes the first pullable entry when none needs an escape", () => {
    expect(render(TREE)).toContain("klef link 'Maxapp GmbH' Ewig .env.local");
  });

  it("points at the machine-readable form", () => {
    expect(render(TREE)).toContain("klef list --json");
  });

  it("says so when the vault is empty", () => {
    expect(render(EMPTY)).toBe("No env files in your vault yet. Create one in the web app first.");
  });
});

describe("team files in the listing", () => {
  it("marks teams, read-only files and files you cannot open", () => {
    const tree: VaultTree = {
      workspaces: [{
        id: "w", name: "Acme", icon: null, createdAt: "", team: { keyGen: 1, role: "member", members: 2 },
        projects: [{ id: "p", name: "api", framework: null, icon: null, createdAt: "", files: [
          { id: "a", name: ".env.development", currentVersionId: "v", environment: "development", createdAt: "", access: "write" },
          { id: "b", name: ".env.staging", currentVersionId: "v", environment: "staging", createdAt: "", access: "read" },
          { id: "c", name: ".env.production", currentVersionId: null, environment: "production", createdAt: "", access: "none" },
        ] }],
      }],
    };
    const lines = formatListing(listFiles(tree), { link: "klef link", list: "klef list" }).join("\n");
    expect(lines).toContain("Acme / api (team)");
    expect(lines).toMatch(/\.env\.staging\s+\(read only\)/);
    expect(lines).toMatch(/\.env\.production\s+\(no access\)/);
    expect(lines).toContain("klef link Acme api .env.development");
  });
});
