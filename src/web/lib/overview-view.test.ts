import { describe, expect, it } from "vitest";
import type { EnvFileNode, ProjectNode } from "../../shared/api-types.ts";
import {
  buildOverviewGroups,
  DEFAULT_OVERVIEW_OPTIONS,
  matchesFilter,
  NO_ENVIRONMENT,
  parseOverviewOptions,
  type OverviewOptions,
} from "./overview-view.ts";

function file(
  id: string,
  name: string,
  createdAt: string,
  environment: EnvFileNode["environment"] = null,
): EnvFileNode {
  return { id, name, currentVersionId: "v", environment, createdAt };
}

function project(id: string, name: string, files: EnvFileNode[]): ProjectNode {
  return {
    id,
    name,
    framework: null,
    icon: null,
    createdAt: "2026-01-01T00:00:00Z",
    files,
  };
}

const API = project("p1", "api", [
  file("a", ".env.production", "2026-03-01T00:00:00Z"),
  file("b", ".env.local", "2026-01-01T00:00:00Z"),
  file("c", "secrets.env", "2026-02-01T00:00:00Z", "staging"),
]);
const WEB = project("p2", "web", [
  file("d", ".env.development", "2026-04-01T00:00:00Z"),
  file("e", "notes.env", "2026-05-01T00:00:00Z"),
]);
const EMPTY = project("p3", "worker", []);
const PROJECTS = [API, WEB, EMPTY];

const opts = (o: Partial<OverviewOptions>) => ({
  ...DEFAULT_OVERVIEW_OPTIONS,
  ...o,
});
const ids = (g: { rows: { file: { id: string } }[] }) =>
  g.rows.map((r) => r.file.id);

describe("buildOverviewGroups", () => {
  it("groups by project in project order, empty projects included", () => {
    const groups = buildOverviewGroups(PROJECTS, opts({}), []);
    expect(groups.map((g) => g.key)).toEqual([
      "project:p1",
      "project:p2",
      "project:p3",
    ]);
    expect(groups[2]?.rows).toEqual([]);
  });

  it("hides empty projects when asked", () => {
    const groups = buildOverviewGroups(
      PROJECTS,
      opts({ showEmpty: false }),
      [],
    );
    expect(groups.map((g) => g.key)).toEqual(["project:p1", "project:p2"]);
  });

  it("orders by recency, name, or newest first", () => {
    const [recent] = buildOverviewGroups([API], opts({}), ["c"]);
    expect(ids(recent!)).toEqual(["c", "a", "b"]);
    const [byName] = buildOverviewGroups([API], opts({ ordering: "name" }), []);
    expect(ids(byName!)).toEqual(["b", "a", "c"]);
    const [newest] = buildOverviewGroups(
      [API],
      opts({ ordering: "created" }),
      [],
    );
    expect(ids(newest!)).toEqual(["a", "c", "b"]);
  });

  it("groups by environment: presets first, custom next, none last", () => {
    const groups = buildOverviewGroups(
      PROJECTS,
      opts({ grouping: "environment", ordering: "name" }),
      [],
    );
    expect(groups.map((g) => g.label)).toEqual([
      "Development",
      "Production",
      "staging",
      NO_ENVIRONMENT,
    ]);
    expect(ids(groups[0]!)).toEqual(["d", "b"]);
    expect(ids(groups[3]!)).toEqual(["e"]);
  });

  it("flattens to one group without grouping", () => {
    const groups = buildOverviewGroups(
      PROJECTS,
      opts({ grouping: "none", ordering: "created" }),
      [],
    );
    expect(groups).toHaveLength(1);
    expect(ids(groups[0]!)).toEqual(["e", "d", "a", "c", "b"]);
  });

  it("filters rows and drops groups with no match, empty ones too", () => {
    const groups = buildOverviewGroups(PROJECTS, opts({}), [], "prod");
    expect(groups.map((g) => g.key)).toEqual(["project:p1"]);
    expect(ids(groups[0]!)).toEqual(["a"]);
    expect(buildOverviewGroups(PROJECTS, opts({}), [], "zzz")).toEqual([]);
  });
});

describe("matchesFilter", () => {
  const row = { project: WEB, file: WEB.files[0]! };

  it("matches file name, project name, and implied environment", () => {
    expect(matchesFilter(row, "DEVELOP")).toBe(true);
    expect(matchesFilter(row, "web")).toBe(true);
    expect(matchesFilter({ project: API, file: API.files[1]! }, "development"))
      .toBe(true);
    expect(matchesFilter(row, "api")).toBe(false);
    expect(matchesFilter(row, "   ")).toBe(true);
  });
});

describe("parseOverviewOptions", () => {
  it("falls back to defaults for missing, corrupt, or unknown values", () => {
    expect(parseOverviewOptions(null)).toEqual(DEFAULT_OVERVIEW_OPTIONS);
    expect(parseOverviewOptions("{nope")).toEqual(DEFAULT_OVERVIEW_OPTIONS);
    expect(
      parseOverviewOptions(
        JSON.stringify({ grouping: "tags", ordering: "name", showEmpty: 1 }),
      ),
    ).toEqual({ ...DEFAULT_OVERVIEW_OPTIONS, ordering: "name" });
  });
});
