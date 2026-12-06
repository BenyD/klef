// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  EnvFileNode,
  ProjectNode,
  WorkspaceNode,
} from "../../shared/api-types.ts";

// Key names come from decrypting files; here they are handed in directly.
const names = new Map<string, string[]>();
vi.mock("../lib/use-key-names.ts", () => ({
  useKeyNames: () => ({ names, loading: false }),
}));

const { KeySearchDialog } = await import("./KeySearchDialog.tsx");

Element.prototype.scrollIntoView ??= () => {};
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

afterEach(() => {
  cleanup();
  names.clear();
});

const file = (id: string, name: string): EnvFileNode => ({
  id,
  name,
  currentVersionId: "v",
  environment: null,
  createdAt: "2026-01-01T00:00:00Z",
});
const project = (id: string, name: string, files: EnvFileNode[]): ProjectNode => ({
  id,
  name,
  framework: null,
  icon: null,
  createdAt: "2026-01-01T00:00:00Z",
  files,
});
const workspace = (id: string, name: string, projects: ProjectNode[]): WorkspaceNode => ({
  id,
  name,
  icon: null,
  createdAt: "2026-01-01T00:00:00Z",
  projects,
});

function open(workspaces: WorkspaceNode[]) {
  render(
    <KeySearchDialog
      open
      onClose={() => {}}
      workspaces={workspaces}
      onSelectFile={() => {}}
    />,
  );
}

describe("KeySearchDialog", () => {
  it("keeps the missing warning but no file count the chips already show", () => {
    names.set("a", ["API_URL", "STRIPE_KEY"]);
    names.set("b", ["API_URL"]);
    open([
      workspace("w1", "Personal", [
        project("p1", "web", [file("a", ".env.local"), file("b", ".env.production")]),
      ]),
    ]);
    expect(screen.getByTitle("Missing from 1 file")).toBeTruthy();
    expect(screen.queryByText(/\d+ files?$/)).toBeNull();
    // One workspace: no workspace name beside the project.
    expect(screen.queryAllByText("Personal")).toHaveLength(0);
    expect(screen.getByText("Names only, never values")).toBeTruthy();
  });

  it("names a row's workspace only while results span more than one", async () => {
    names.set("a", ["API_URL"]);
    names.set("b", ["API_URL"]);
    names.set("c", ["OTHER"]);
    open([
      workspace("w1", "Personal", [project("p1", "web", [file("a", ".env")])]),
      workspace("w2", "Team", [
        project("p2", "api", [file("b", ".env")]),
        project("p3", "jobs", [file("c", ".env")]),
      ]),
    ]);
    // API_URL lives in both workspaces: rows say which.
    expect(screen.getAllByText(/· Team$/).length).toBeGreaterThan(0);

    // Narrowed to one workspace, the names go.
    fireEvent.click(screen.getByRole("button", { name: /All workspaces/ }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Team" }));
    expect(
      screen.queryAllByText("Team").filter((el) => el.closest("[cmdk-item]")),
    ).toHaveLength(0);
  });
});
