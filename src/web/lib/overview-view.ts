// The workspace overview's view options (Linear's "Display" menu): how files
// are grouped and ordered, and which groups are folded. The shaping is pure
// and headless; the options persist per device, like the other preferences.

import { useSyncExternalStore } from "react";
import type { EnvFileNode, ProjectNode } from "../../shared/api-types.ts";
import { effectiveEnvLabel } from "./env-meta.ts";
import { sortByRecency } from "./recent-files.ts";

export type OverviewGrouping = "project" | "environment" | "none";
export type OverviewOrdering = "recent" | "name" | "created";

export interface OverviewOptions {
  grouping: OverviewGrouping;
  ordering: OverviewOrdering;
  /** Show projects with no files (project grouping, no filter). */
  showEmpty: boolean;
}

export const DEFAULT_OVERVIEW_OPTIONS: OverviewOptions = {
  grouping: "project",
  ordering: "recent",
  showEmpty: true,
};

export interface OverviewRow {
  project: ProjectNode;
  file: EnvFileNode;
}

export interface OverviewGroup {
  /** Stable across renders: `project:<id>`, `env:<label>`, or `all`. */
  key: string;
  label: string;
  /** Set when the group is a project, for its icon and actions. */
  project: ProjectNode | null;
  rows: OverviewRow[];
}

/** Files without an environment group last, under this label. */
export const NO_ENVIRONMENT = "No environment";

/** Case-insensitive match on the file name, its project, or its environment. */
export function matchesFilter(row: OverviewRow, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const env = effectiveEnvLabel(row.file.name, row.file.environment) ?? "";
  return [row.file.name, row.project.name, env].some((s) =>
    s.toLowerCase().includes(q),
  );
}

function orderRows(
  rows: OverviewRow[],
  ordering: OverviewOrdering,
  recentIds: string[],
): OverviewRow[] {
  if (ordering === "recent") {
    return sortByRecency(
      rows.map((r) => ({ id: r.file.id, row: r })),
      recentIds,
    ).map((x) => x.row);
  }
  const sorted = [...rows];
  if (ordering === "name") {
    sorted.sort((a, b) =>
      a.file.name.localeCompare(b.file.name, undefined, { numeric: true }),
    );
  } else {
    // Newest first, like every other "created" list in the app.
    sorted.sort((a, b) => b.file.createdAt.localeCompare(a.file.createdAt));
  }
  return sorted;
}

/**
 * Shape the workspace into the groups the overview renders. Project groups
 * keep the projects' own order; environment groups run presets in a fixed
 * order, then custom ones alphabetically, then files with none. A filter
 * hides empty groups, so "no results" is simply an empty array.
 */
export function buildOverviewGroups(
  projects: ProjectNode[],
  options: OverviewOptions,
  recentIds: string[],
  query = "",
): OverviewGroup[] {
  const filtering = query.trim() !== "";
  const visible = (rows: OverviewRow[]) =>
    orderRows(
      rows.filter((r) => matchesFilter(r, query)),
      options.ordering,
      recentIds,
    );

  if (options.grouping === "project") {
    return projects
      .map((project) => ({
        key: `project:${project.id}`,
        label: project.name,
        project,
        rows: visible(project.files.map((file) => ({ project, file }))),
      }))
      .filter(
        (g) =>
          g.rows.length > 0 ||
          (!filtering && options.showEmpty && g.project.files.length === 0),
      );
  }

  const all = projects.flatMap((project) =>
    project.files.map((file) => ({ project, file })),
  );

  if (options.grouping === "none") {
    const rows = visible(all);
    return rows.length > 0
      ? [{ key: "all", label: "All files", project: null, rows }]
      : [];
  }

  const byEnv = new Map<string, OverviewRow[]>();
  for (const row of all) {
    const label =
      effectiveEnvLabel(row.file.name, row.file.environment) ?? NO_ENVIRONMENT;
    byEnv.set(label, [...(byEnv.get(label) ?? []), row]);
  }
  const PRESET_ORDER = ["Development", "Preview", "Production"];
  const rank = (label: string) => {
    if (label === NO_ENVIRONMENT) return [2, label] as const;
    const i = PRESET_ORDER.indexOf(label);
    return i >= 0 ? ([0, String(i)] as const) : ([1, label] as const);
  };
  return [...byEnv.keys()]
    .sort((a, b) => {
      const [ra, sa] = rank(a);
      const [rb, sb] = rank(b);
      return ra - rb || sa.localeCompare(sb);
    })
    .map((label) => ({
      key: `env:${label}`,
      label,
      project: null,
      rows: visible(byEnv.get(label) ?? []),
    }))
    .filter((g) => g.rows.length > 0);
}

// Persistence: one JSON blob for the options, one list of folded group keys.

const OPTIONS_KEY = "klef:overview-options";
const COLLAPSED_KEY = "klef:overview-collapsed";
const CHANGE_EVENT = "klef:overview-changed";

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

function readRaw(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeRaw(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage unavailable: the in-page event still updates this tab.
  }
  memory.set(key, value);
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

// Fallback when localStorage throws, so the menu still works for the session.
const memory = new Map<string, string>();

function read(key: string): string | null {
  return readRaw(key) ?? memory.get(key) ?? null;
}

/** Parse stored options, dropping anything unknown back to the default. */
export function parseOverviewOptions(raw: string | null): OverviewOptions {
  let parsed: Partial<Record<keyof OverviewOptions, unknown>> = {};
  try {
    parsed = raw ? (JSON.parse(raw) as typeof parsed) : {};
  } catch {
    // Corrupt value: defaults.
  }
  const d = DEFAULT_OVERVIEW_OPTIONS;
  return {
    grouping: (["project", "environment", "none"] as const).includes(
      parsed.grouping as OverviewGrouping,
    )
      ? (parsed.grouping as OverviewGrouping)
      : d.grouping,
    ordering: (["recent", "name", "created"] as const).includes(
      parsed.ordering as OverviewOrdering,
    )
      ? (parsed.ordering as OverviewOrdering)
      : d.ordering,
    showEmpty:
      typeof parsed.showEmpty === "boolean" ? parsed.showEmpty : d.showEmpty,
  };
}

// useSyncExternalStore needs a stable snapshot, so cache by the raw string.
let optionsCache: { raw: string | null; value: OverviewOptions } | null = null;
function getOptions(): OverviewOptions {
  const raw = read(OPTIONS_KEY);
  if (!optionsCache || optionsCache.raw !== raw) {
    optionsCache = { raw, value: parseOverviewOptions(raw) };
  }
  return optionsCache.value;
}

export function setOverviewOptions(patch: Partial<OverviewOptions>): void {
  writeRaw(OPTIONS_KEY, JSON.stringify({ ...getOptions(), ...patch }));
}

export function useOverviewOptions(): OverviewOptions {
  return useSyncExternalStore(subscribe, getOptions, () => DEFAULT_OVERVIEW_OPTIONS);
}

const NONE: readonly string[] = [];
let collapsedCache: { raw: string | null; value: readonly string[] } | null =
  null;
export function getCollapsedGroups(): readonly string[] {
  const raw = read(COLLAPSED_KEY);
  if (!collapsedCache || collapsedCache.raw !== raw) {
    let value: readonly string[] = NONE;
    try {
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) value = parsed.filter((x) => typeof x === "string");
    } catch {
      // Corrupt value: nothing folded.
    }
    collapsedCache = { raw, value };
  }
  return collapsedCache.value;
}

export function setCollapsedGroups(keys: readonly string[]): void {
  writeRaw(COLLAPSED_KEY, JSON.stringify([...new Set(keys)]));
}

export function useCollapsedGroups(): readonly string[] {
  return useSyncExternalStore(subscribe, getCollapsedGroups, () => NONE);
}
