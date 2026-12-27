// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { EnvFileNode, ProjectNode, VaultTree, WorkspaceNode } from "../../shared/api-types.ts";
import { VaultHome } from "./VaultHome.tsx";

// VaultHome wires the vault together: tabs, drafts, workspaces. The pieces
// it hosts are stubbed to what these tests drive: the sidebar opens and
// deletes files, the editor reports a draft, the palette's key rows pick a file.

const holder = vi.hoisted(() => ({
  tree: null as unknown as VaultTree,
  setTree: null as ((t: VaultTree) => void) | null,
  api: {
    createWorkspace: vi.fn(async (_name: string) => ({ id: "w-new" })),
    deleteFile: vi.fn(async (_id: string) => ({})),
  },
}));

vi.mock("../use-tree.ts", async () => {
  const React = await import("react");
  return {
    useTree: () => {
      const [tree, setTree] = React.useState<VaultTree>(holder.tree);
      holder.setTree = setTree;
      return { tree, loading: false, error: null, reload: async () => setTree(holder.tree) };
    },
  };
});

vi.mock("../vault-context.ts", () => ({
  useVault: () => ({ lock: vi.fn(), recoveryConfirmed: true, dek: null, passkeyWraps: [] }),
}));

vi.mock("../structure-api.ts", () => ({
  createWorkspace: (name: string) => holder.api.createWorkspace(name),
  deleteFile: (id: string) => holder.api.deleteFile(id),
}));

vi.mock("./AppSidebar.tsx", () => ({
  AppSidebar: (props: {
    header: React.ReactNode;
    footer: React.ReactNode;
    projects: ProjectNode[];
    onSelectFile: (p: ProjectNode, f: EnvFileNode) => void;
    onDeleteFile: (f: EnvFileNode) => void;
    onOpenPalette: () => void;
  }) => (
    <aside>
      {props.header}
      {props.projects.flatMap((p) =>
        p.files.map((f) => (
          <span key={f.id}>
            <button type="button" onClick={() => props.onSelectFile(p, f)}>
              Open {f.name}
            </button>
            <button type="button" onClick={() => props.onDeleteFile(f)}>
              Delete {f.name}
            </button>
          </span>
        )),
      )}
      <button type="button" onClick={props.onOpenPalette}>
        Open the palette
      </button>
      {props.footer}
    </aside>
  ),
}));

vi.mock("./FilePane.tsx", () => ({
  FilePane: (props: { file: { id: string; name: string }; onDirtyChange?: (d: boolean) => void }) => (
    <section aria-label={`Editor for ${props.file.name}`}>
      <button type="button" onClick={() => props.onDirtyChange?.(true)}>
        Edit {props.file.name}
      </button>
    </section>
  ),
}));

// The palette in "#" mode: key rows can open a file in any workspace.
vi.mock("./CommandPalette.tsx", () => ({
  CommandPalette: (props: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    workspaces: WorkspaceNode[];
    onSelectFile: (p: ProjectNode, f: EnvFileNode) => void;
  }) =>
    props.open ? (
      <div role="dialog" aria-label="Command palette">
        {props.workspaces.flatMap((w) =>
          w.projects.flatMap((p) =>
            p.files.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => {
                  props.onOpenChange(false);
                  props.onSelectFile(p, f);
                }}
              >
                Found in {f.name}
              </button>
            )),
          ),
        )}
      </div>
    ) : null,
}));

vi.mock("./SettingsDialog.tsx", () => ({ SettingsDialog: () => null }));

const file = (id: string, name: string): EnvFileNode => ({
  id,
  name,
  currentVersionId: null,
  environment: null,
  createdAt: "",
});
const workspace = (id: string, name: string, files: EnvFileNode[]): WorkspaceNode => ({
  id,
  name,
  icon: null,
  createdAt: "",
  team: null,
  projects: [{ id: `p-${id}`, name: "api", framework: null, icon: null, createdAt: "", files }],
});

const store = new Map<string, string>();
beforeAll(() => {
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
  });
});
beforeEach(() => {
  store.clear();
  holder.tree = {
    workspaces: [
      workspace("w1", "One", [file("a1", ".env.one")]),
      workspace("w2", "Two", [file("b1", ".env.two")]),
    ],
  };
  holder.api.createWorkspace.mockClear();
  holder.api.deleteFile.mockClear();
});
afterEach(cleanup);

let location = "";
function Where() {
  location = useLocation().pathname;
  return null;
}

function renderHome(at = "/one") {
  return render(
    <MemoryRouter initialEntries={[at]}>
      <Routes>
        <Route
          path="/:wsSlug"
          element={
            <>
              <VaultHome name="Test" email="t@test.dev" animateIn={false} />
              <Where />
            </>
          }
        />
      </Routes>
    </MemoryRouter>,
  );
}

async function openWithDraft(name: string) {
  fireEvent.click(await screen.findByRole("button", { name: `Open ${name}` }));
  fireEvent.click(await screen.findByRole("button", { name: `Edit ${name}` }));
}

function leavingIsGuarded() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

async function openWorkspaceMenu() {
  const trigger = screen
    .getAllByRole("button", { name: /One/ })
    .find((b) => b.getAttribute("aria-haspopup") === "menu")!;
  fireEvent.click(trigger);
  return screen.findByRole("menu");
}

describe("opening without a workspace in the address", () => {
  it("returns to the one used last on this device", async () => {
    renderHome("/two");
    await waitFor(() => expect(store.get("klef:last-workspace")).toBe("w2"));
    cleanup();
    renderHome("/app");
    await waitFor(() => expect(location).toBe("/two"));
  });

  it("opens the first when there is none, or it is gone", async () => {
    renderHome("/app");
    await waitFor(() => expect(location).toBe("/one"));
    cleanup();
    store.set("klef:last-workspace", "deleted");
    renderHome("/app");
    await waitFor(() => expect(location).toBe("/one"));
  });

  it("still follows an address that names one", async () => {
    store.set("klef:last-workspace", "w2");
    renderHome("/one");
    await waitFor(() => expect(store.get("klef:last-workspace")).toBe("w1"));
    expect(location).toBe("/one");
  });
});

describe("unsaved drafts", () => {
  it("are guarded before creating a workspace", async () => {
    renderHome();
    await openWithDraft(".env.one");
    expect(leavingIsGuarded()).toBe(true);

    await openWorkspaceMenu();
    fireEvent.click(await screen.findByRole("menuitem", { name: /New workspace/ }));

    expect(await screen.findByText("Discard unsaved edits?")).toBeTruthy();
    expect(screen.queryByLabelText("Workspace name")).toBeNull();
    expect(location).toBe("/one");
  });

  it("are guarded before creating a team", async () => {
    renderHome();
    await openWithDraft(".env.one");

    await openWorkspaceMenu();
    fireEvent.click(await screen.findByRole("menuitem", { name: /New team/ }));

    expect(await screen.findByText("Discard unsaved edits?")).toBeTruthy();
    expect(screen.queryByLabelText("Team name")).toBeNull();
  });

  it("stop warning once their file is deleted", async () => {
    renderHome();
    await openWithDraft(".env.one");
    expect(leavingIsGuarded()).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Delete .env.one" }));
    holder.tree = {
      ...holder.tree,
      workspaces: [workspace("w1", "One", []), holder.tree.workspaces[1]!],
    };
    fireEvent.click(await screen.findByRole("button", { name: "Delete" }));

    await waitFor(() => expect(screen.queryByLabelText("Editor for .env.one")).toBeNull());
    expect(holder.api.deleteFile).toHaveBeenCalledWith("a1");
    await waitFor(() => expect(leavingIsGuarded()).toBe(false));
  });

  it("stop warning once their tab is dropped from the tree", async () => {
    renderHome();
    await openWithDraft(".env.one");
    expect(leavingIsGuarded()).toBe(true);

    act(() => holder.setTree!({ ...holder.tree, workspaces: [workspace("w1", "One", []), holder.tree.workspaces[1]!] }));

    await waitFor(() => expect(screen.queryByLabelText("Editor for .env.one")).toBeNull());
    await waitFor(() => expect(leavingIsGuarded()).toBe(false));
  });
});

describe("the palette's key finder", () => {
  it("opens a file from another workspace there", async () => {
    renderHome();
    await screen.findByRole("button", { name: "Open .env.one" });
    fireEvent.click(screen.getByRole("button", { name: "Open the palette" }));
    fireEvent.click(await screen.findByRole("button", { name: "Found in .env.two" }));

    await waitFor(() => expect(location).toBe("/two"));
    expect(await screen.findByLabelText("Editor for .env.two")).toBeTruthy();
  });

  it("asks before leaving drafts behind for another workspace", async () => {
    renderHome();
    await openWithDraft(".env.one");
    fireEvent.click(screen.getByRole("button", { name: "Open the palette" }));
    fireEvent.click(await screen.findByRole("button", { name: "Found in .env.two" }));

    expect(await screen.findByText("Discard unsaved edits?")).toBeTruthy();
    expect(location).toBe("/one");
    fireEvent.click(screen.getByRole("button", { name: "Switch and discard" }));

    await waitFor(() => expect(location).toBe("/two"));
    expect(await screen.findByLabelText("Editor for .env.two")).toBeTruthy();
    await waitFor(() => expect(leavingIsGuarded()).toBe(false));
  });

  it("opens a file in this workspace as before", async () => {
    renderHome();
    fireEvent.click(await screen.findByRole("button", { name: "Open the palette" }));
    fireEvent.click(await screen.findByRole("button", { name: "Found in .env.one" }));
    expect(await screen.findByLabelText("Editor for .env.one")).toBeTruthy();
    expect(location).toBe("/one");
  });
});
