// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PendingWraps, TeamMembersResponse, WorkspaceNode } from "../../shared/api-types.ts";

const api = vi.hoisted(() => ({
  getMembers: vi.fn(),
  getPending: vi.fn(),
  createInvites: vi.fn(),
  cancelInvite: vi.fn(),
  updateMember: vi.fn(),
  removeMember: vi.fn(),
}));
const files = vi.hoisted(() => ({
  giveAccess: vi.fn(async () => 1),
  rotateDueKeys: vi.fn(async () => true),
  shareWorkspace: vi.fn(async (_dek: unknown, _id: string, _onProgress?: unknown) => {}),
  exposedKeyNames: vi.fn(async () => ({ names: ["STRIPE_KEY"], files: 1 })),
}));
vi.mock("../team-api.ts", () => api);
vi.mock("../team-files.ts", () => files);
vi.mock("../vault-context.ts", () => ({ useVault: () => ({ dek: {} as CryptoKey }) }));

const { TeamMembersPanel } = await import("./TeamMembersPanel.tsx");

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const team: WorkspaceNode = {
  id: "ws",
  name: "Acme",
  icon: null,
  createdAt: "",
  team: { keyGen: 1, role: "owner", members: 1 },
  projects: [],
};

const roster = (role: "owner" | "member"): TeamMembersResponse => ({
  role,
  members: [
    { userId: "ada", name: "Ada", email: "ada@acme.dev", role: "owner", preset: "admin", fingerprint: "00".repeat(16) },
    {
      userId: "bob",
      name: "Bob",
      email: "bob@acme.dev",
      role: "member",
      preset: "developer",
      fingerprint: "ff".repeat(16),
      ...(role === "owner" ? { grants: [{ projectId: "p", environment: "development", access: "write" as const, ready: false }] } : {}),
    },
  ],
  ...(role === "owner" ? { invites: [] } : {}),
});

const nothingPending: PendingWraps = { workspaceGen: 1, admins: [], grants: [], rotationDue: { workspace: false, envKeys: [] } };

function open(role: "owner" | "member", pending: PendingWraps = nothingPending) {
  api.getMembers.mockResolvedValue(roster(role));
  api.getPending.mockResolvedValue(pending);
  render(<TeamMembersPanel workspace={team} myName="Ada" myEmail={role === "owner" ? "ada@acme.dev" : "bob@acme.dev"} onLeft={() => {}} onChanged={() => {}} />);
}

describe("TeamMembersPanel", () => {
  it("shows a fingerprint only to check before giving access, and gives access to the key shown", async () => {
    open("owner");
    expect(await screen.findByText("bob@acme.dev")).toBeTruthy();
    expect(screen.getByText("ZZZZ ZZZZ ZZZZ ZZZZ")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Give access" }));
    await waitFor(() =>
      expect(files.giveAccess).toHaveBeenCalledWith(expect.anything(), "ws", { userId: "bob", fingerprint: "ff".repeat(16) }),
    );
  });

  it("says by name what a removed member could read", async () => {
    open("owner");
    api.removeMember.mockResolvedValue({ ok: true, rotate: { workspace: false, envKeys: [] } });
    fireEvent.click((await screen.findAllByRole("button", { name: "Remove" }))[0]!);
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(files.exposedKeyNames).toHaveBeenCalled());
    expect((files.exposedKeyNames.mock.calls[0] as unknown[])[2]).toEqual([]);
  });

  const invited = (id: string, email: string) => ({
    ...roster("owner"),
    invites: [{ id, email, role: "member" as const, preset: "developer", expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString(), createdAt: "" }],
  });

  it("puts a new invite in the list with its link, copied when it is one person", async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    open("owner");
    api.createInvites.mockResolvedValue({ invites: [{ id: "i", email: "cy@acme.dev", token: "tok" }], skipped: [], expiresAt: "" });
    fireEvent.change(await screen.findByPlaceholderText(/name@company.com/), { target: { value: "Cy@acme.dev" } });
    api.getMembers.mockResolvedValue(invited("i", "cy@acme.dev"));
    fireEvent.click(screen.getByRole("button", { name: "Invite" }));
    expect(await screen.findByRole("button", { name: "Copy link" })).toBeTruthy();
    expect(screen.getByText("Invited as Developer, expires in 7 days")).toBeTruthy();
    expect(api.createInvites).toHaveBeenCalledWith("ws", { emails: ["cy@acme.dev"], role: "member", preset: "developer" });
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(expect.stringMatching(/\/invite\/tok$/)));
  });

  it("makes a fresh link for an older invite, whose token only the server's hash remembers", async () => {
    api.getMembers.mockResolvedValue(invited("old", "dee@acme.dev"));
    api.getPending.mockResolvedValue(nothingPending);
    api.createInvites.mockResolvedValue({ invites: [{ id: "new", email: "dee@acme.dev", token: "fresh" }], skipped: [], expiresAt: "" });
    api.cancelInvite.mockResolvedValue({ ok: true });
    render(<TeamMembersPanel workspace={team} myName="Ada" myEmail="ada@acme.dev" onLeft={() => {}} onChanged={() => {}} />);
    expect(screen.queryByRole("button", { name: "Copy link" })).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "New link" }));
    await waitFor(() => expect(api.cancelInvite).toHaveBeenCalledWith("ws", "old"));
    expect(api.createInvites).toHaveBeenCalledWith("ws", { emails: ["dee@acme.dev"], role: "member", preset: "developer" });
    expect(await screen.findByRole("button", { name: "Copy link" })).toBeTruthy();
  });

  it("offers a rotation when keys are due", async () => {
    open("owner", { ...nothingPending, rotationDue: { workspace: false, envKeys: [{ projectId: "p", environment: "development" }] } });
    fireEvent.click(await screen.findByRole("button", { name: "Rotate keys" }));
    await waitFor(() => expect(files.rotateDueKeys).toHaveBeenCalledWith(expect.anything(), "ws"));
  });

  it("shows members the team but no invites, access controls or pending list", async () => {
    open("member");
    expect(await screen.findByText("ada@acme.dev")).toBeTruthy();
    expect(screen.queryByPlaceholderText(/name@company.com/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Remove" })).toBeNull();
    expect(screen.getByRole("button", { name: "Leave" })).toBeTruthy();
    expect(api.getPending).not.toHaveBeenCalled();
  });

  describe("in a workspace nobody was invited to yet", () => {
    const file = { id: "f", name: ".env", environment: null } as WorkspaceNode["projects"][number]["files"][number];
    const solo: WorkspaceNode = { ...team, team: null, projects: [{ id: "p", name: "web", files: [file] } as WorkspaceNode["projects"][number]] };
    const show = (workspace = solo) => {
      const onChanged = vi.fn();
      render(<TeamMembersPanel workspace={workspace} myName="Ada" myEmail="ada@acme.dev" onLeft={() => {}} onChanged={onChanged} />);
      return onChanged;
    };
    const invite = async (emails: string) => {
      fireEvent.change(await screen.findByPlaceholderText(/name@company.com/), { target: { value: emails } });
      fireEvent.click(screen.getByRole("button", { name: "Invite" }));
    };

    it("lists only you, without asking the server, and says what the first invite does", async () => {
      show();
      expect(await screen.findByText("ada@acme.dev")).toBeTruthy();
      expect(screen.getByText(/The first invite encrypts this workspace again/)).toBeTruthy();
      expect(screen.queryByText(/has not unlocked Klef/)).toBeNull();
      expect(api.getMembers).not.toHaveBeenCalled();
      cleanup();
      show({ ...solo, projects: [] });
      expect(await screen.findByText("ada@acme.dev")).toBeTruthy();
      expect(screen.queryByText(/The first invite/)).toBeNull();
    });

    it("shares the workspace, then invites", async () => {
      const onChanged = show();
      api.getMembers.mockResolvedValue(invited("i", "cy@acme.dev"));
      api.getPending.mockResolvedValue(nothingPending);
      api.createInvites.mockResolvedValue({ invites: [{ id: "i", email: "cy@acme.dev", token: "tok" }], skipped: [], expiresAt: "" });
      await invite("cy@acme.dev");
      expect(await screen.findByRole("button", { name: "Copy link" })).toBeTruthy();
      expect(files.shareWorkspace.mock.calls[0]!.slice(0, 2)).toEqual([expect.anything(), "ws"]);
      expect(files.shareWorkspace.mock.invocationCallOrder[0]!).toBeLessThan(api.createInvites.mock.invocationCallOrder[0]!);
      expect(onChanged).toHaveBeenCalled();
      expect(screen.queryByText(/The first invite/)).toBeNull();
    });

    it("invites nobody when sharing fails, and keeps what was typed", async () => {
      show();
      files.shareWorkspace.mockRejectedValueOnce(new Error("offline"));
      await invite("cy@acme.dev");
      await waitFor(() => expect((screen.getByRole("button", { name: "Invite" }) as HTMLButtonElement).disabled).toBe(false));
      expect(api.createInvites).not.toHaveBeenCalled();
      expect((screen.getByPlaceholderText(/name@company.com/) as HTMLInputElement).value).toBe("cy@acme.dev");
    });

    it("does not share a workspace for an invite to yourself", async () => {
      show();
      await invite("Ada@acme.dev");
      expect(files.shareWorkspace).not.toHaveBeenCalled();
      expect(api.createInvites).not.toHaveBeenCalled();
    });
  });
});
