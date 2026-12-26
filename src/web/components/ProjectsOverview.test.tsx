// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EnvFileNode, ProjectNode } from "../../shared/api-types.ts";
import {
  DEFAULT_OVERVIEW_OPTIONS,
  setCollapsedGroups,
  setOverviewOptions,
} from "../lib/overview-view.ts";
import { ProjectsOverview } from "./ProjectsOverview.tsx";

// happy-dom here has no localStorage; the view options fall back to memory,
// which outlives a test, so reset them after each.
afterEach(() => {
  cleanup();
  setOverviewOptions(DEFAULT_OVERVIEW_OPTIONS);
  setCollapsedGroups([]);
});

const file = (id: string, name: string): EnvFileNode => ({
  id,
  name,
  currentVersionId: "v",
  environment: null,
  createdAt: "2026-01-01T00:00:00Z",
});
const project = (
  id: string,
  name: string,
  files: EnvFileNode[],
): ProjectNode => ({
  id,
  name,
  framework: null,
  icon: null,
  createdAt: "2026-01-01T00:00:00Z",
  files,
});

const API = project("p1", "api", [
  file("a", ".env.production"),
  file("b", ".env.local"),
]);
const WEB = project("p2", "web", [file("c", ".env.development")]);

function overview(onSelectFile = vi.fn(), canManage = true, onMoveProject: (() => void) | null = null) {
  render(
    <ProjectsOverview
      workspaceName="Acme"
      canManage={canManage}
      projects={[API, WEB]}
      onSelectFile={onSelectFile}
      onNewFile={() => {}}
      onNewProject={() => {}}
      onEditProject={() => {}}
      onMoveProject={onMoveProject}
      onCompareEnvironments={() => {}}
      onDeleteProject={() => {}}
      onCopyAgentPrompt={() => {}}
    />,
  );
  return onSelectFile;
}
const fileRows = () =>
  screen
    .queryAllByRole("button")
    .map((b) => b.textContent ?? "")
    .filter((t) => t.startsWith(".env"));
const filter = () => screen.getByRole("textbox", { name: "Filter files and projects" });

describe("ProjectsOverview", () => {
  it("gives a team member who is not an admin Compare, the agent prompt, and nothing that changes the project", async () => {
    overview(vi.fn(), false);
    expect(screen.queryByRole("button", { name: "New file in api" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Actions for api" }));
    const items = (await screen.findAllByRole("menuitem")).map((i) => i.textContent);
    expect(items).toEqual(["Compare environments", "Copy agent prompt"]);
  });

  it("keeps Move when the project may move but not be managed", async () => {
    overview(vi.fn(), false, () => {});
    fireEvent.click(screen.getByRole("button", { name: "Actions for api" }));
    const items = (await screen.findAllByRole("menuitem")).map((i) => i.textContent);
    expect(items).toEqual(["Move to workspace", "Compare environments", "Copy agent prompt"]);
  });

  it("folds a project group from its header", () => {
    overview();
    const header = screen.getByRole("button", { name: /^api/ });
    expect(header.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(header);
    expect(header.getAttribute("aria-expanded")).toBe("false");
    expect(fileRows().map((t) => t.slice(0, 12))).toEqual([".env.develop"]);
  });

  it("filters rows and offers to clear when nothing matches", () => {
    overview();
    fireEvent.change(filter(), { target: { value: "local" } });
    expect(fileRows()).toHaveLength(1);
    fireEvent.change(filter(), { target: { value: "nothing-here" } });
    expect(fileRows()).toHaveLength(0);
    // The empty state's button, not the X inside the field.
    fireEvent.click(screen.getAllByRole("button", { name: "Clear filter" }).at(-1)!);
    expect(fileRows()).toHaveLength(3);
  });

  it("shows folded groups' matches while filtering", () => {
    overview();
    fireEvent.click(screen.getByRole("button", { name: /^api/ }));
    fireEvent.change(filter(), { target: { value: "production" } });
    expect(fileRows()).toHaveLength(1);
  });

  it("focuses the filter on / and walks rows with the arrow keys", () => {
    const onSelect = overview();
    fireEvent.keyDown(document.body, { key: "/" });
    expect(document.activeElement).toBe(filter());

    fireEvent.keyDown(filter(), { key: "ArrowDown" });
    const apiHeader = screen.getByRole("button", { name: /^api/ });
    expect(document.activeElement).toBe(apiHeader);

    fireEvent.keyDown(apiHeader, { key: "ArrowLeft" });
    expect(apiHeader.getAttribute("aria-expanded")).toBe("false");
    fireEvent.keyDown(apiHeader, { key: "ArrowRight" });
    expect(apiHeader.getAttribute("aria-expanded")).toBe("true");

    fireEvent.keyDown(apiHeader, { key: "j" });
    const first = document.activeElement as HTMLElement;
    expect(first.textContent).toContain(".env.");
    fireEvent.click(first);
    expect(onSelect).toHaveBeenCalledWith(API, expect.anything());

    fireEvent.keyDown(first, { key: "k" });
    expect(document.activeElement).toBe(apiHeader);
  });

  it("keeps headers to the name: the files are listed right below", () => {
    overview();
    expect(screen.getByRole("button", { name: /^api/ }).textContent).not.toMatch(/[0-9]+ files?/);
    // Adding a file is the header's +, so a card's rows are only its files.
    expect(screen.getByRole("button", { name: "New file in api" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "New file" })).toBeNull();
  });

  it("keeps View options with the list they change, not in the toolbar", () => {
    overview();
    const view = screen.getByRole("button", { name: "View options" });
    expect(view.parentElement!.textContent).toContain("All projects");
    expect(view.parentElement!.contains(filter())).toBe(false);
    // No resting totals: the groups already show them.
    expect(screen.queryByText(/2 projects/)).toBeNull();
    fireEvent.change(filter(), { target: { value: "local" } });
    expect(screen.getByText("1 of 3 files")).toBeTruthy();
  });

  it("drops project headers without grouping and names each file's project", () => {
    setOverviewOptions({ grouping: "none" });
    overview();
    expect(screen.queryByRole("button", { name: /^api/ })).toBeNull();
    expect(fileRows()).toHaveLength(3);
    expect(fileRows().some((t) => t.includes("web"))).toBe(true);
  });

  it("offers the files opened last, and hides them while filtering", () => {
    vi.stubGlobal("localStorage", {
      getItem: (key: string) =>
        key === "klef.recent-files" ? JSON.stringify(["c", "a"]) : null,
      setItem: () => {},
      removeItem: () => {},
    });
    try {
      const onSelect = overview();
      const recent = screen.getByRole("region", { name: "Recent" });
      const cards = within(recent).getAllByRole("button");
      expect(cards.map((b) => b.textContent)).toEqual([
        ".env.developmentweb",
        ".env.productionapi",
      ]);
      fireEvent.click(cards[0]!);
      expect(onSelect).toHaveBeenCalledWith(WEB, WEB.files[0]);
      fireEvent.change(filter(), { target: { value: "local" } });
      expect(screen.queryByRole("region", { name: "Recent" })).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("leaves Recent out until there is something to pick from", () => {
    overview();
    expect(screen.queryByRole("region", { name: "Recent" })).toBeNull();
  });
});
