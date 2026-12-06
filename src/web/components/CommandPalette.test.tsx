// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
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

const { CommandPalette } = await import("./CommandPalette.tsx");
const { SidebarProvider } = await import("./ui/sidebar.tsx");

Element.prototype.scrollIntoView ??= () => {};
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

const store = new Map<string, string>();
beforeAll(() => {
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
  });
});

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

function open(
  workspaces: WorkspaceNode[],
  { initialQuery, onSelectFile = () => {} }: {
    initialQuery?: string;
    onSelectFile?: (p: ProjectNode, f: EnvFileNode) => void;
  } = {},
) {
  const noop = () => {};
  render(
    <SidebarProvider>
      <CommandPalette
        open
        onOpenChange={noop}
        initialQuery={initialQuery}
        workspaces={workspaces}
        workspace={workspaces[0] ?? null}
        selectedFileId={null}
        onSelectFile={onSelectFile}
        onShowProject={noop}
        onPickWorkspace={noop}
        onNewFile={noop}
        onNewProject={noop}
        onNewWorkspace={noop}
        onNewTeam={noop}
        onSendSecret={noop}
        onCompareEnvironments={noop}
        onShowShortcuts={noop}
        onLock={noop}
        onOpenSettings={noop}
      />
    </SidebarProvider>,
  );
}

const input = () => screen.getByPlaceholderText("Search files, keys and commands") as HTMLInputElement;

describe("CommandPalette key mode (#)", () => {
  it("says in words where a key is missing, and where it is set", () => {
    names.set("a", ["API_URL", "STRIPE_KEY"]);
    names.set("b", ["API_URL"]);
    open(
      [
        workspace("w1", "Personal", [
          project("p1", "web", [file("a", ".env.local"), file("b", ".env.production")]),
        ]),
      ],
      { initialQuery: "#" },
    );
    expect(screen.getByTitle("Not set in .env.production")).toBeTruthy();
    expect(screen.getByTitle("Set in .env.local, .env.production")).toBeTruthy();
    // Missing first: that is usually why you looked.
    const rows = screen.getAllByRole("option").map((o) => o.textContent ?? "");
    expect(rows[0]).toContain("STRIPE_KEY");
    // One workspace, one project: no context next to the key.
    expect(screen.queryAllByText("Personal")).toHaveLength(0);
  });

  it("searches every workspace, naming a row's workspace only while results span more than one", () => {
    names.set("a", ["API_URL"]);
    names.set("b", ["API_URL"]);
    names.set("c", ["OTHER"]);
    open(
      [
        workspace("w1", "Personal", [project("p1", "web", [file("a", ".env")])]),
        workspace("w2", "Team", [
          project("p2", "api", [file("b", ".env")]),
          project("p3", "jobs", [file("c", ".env")]),
        ]),
      ],
      { initialQuery: "#" },
    );
    expect(screen.getAllByText(/· Team/).length).toBeGreaterThan(0);

    fireEvent.change(input(), { target: { value: "#OTHER" } });
    expect(screen.getAllByRole("option")).toHaveLength(1);
    expect(screen.queryAllByText(/Team/)).toHaveLength(0);
  });

  it("opens the file that is missing the key, wherever it lives", () => {
    names.set("a", ["API_URL"]);
    names.set("b", []);
    const onSelectFile = vi.fn();
    const missing = file("b", ".env.production");
    open(
      [
        workspace("w1", "Personal", []),
        workspace("w2", "Team", [project("p2", "api", [file("a", ".env.local"), missing])]),
      ],
      { initialQuery: "#API", onSelectFile },
    );
    fireEvent.click(screen.getByRole("option", { name: /Missing in/ }));
    expect(onSelectFile).toHaveBeenCalledWith(expect.objectContaining({ id: "p2" }), missing);
  });

  it("is where Find a key goes", () => {
    open([workspace("w1", "Personal", [])]);
    fireEvent.click(screen.getByRole("option", { name: /Find a key/ }));
    expect(input().value).toBe("#");
  });
});
