// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { InvitePage } from "./InvitePage.tsx";
import type { InvitePreview } from "../team-api.ts";

afterEach(cleanup);

function open(preview: InvitePreview | Error) {
  const api = {
    getInvite: vi.fn(async () => {
      if (preview instanceof Error) throw preview;
      return preview;
    }),
    acceptInvite: vi.fn(async () => ({ ok: true as const, workspaceId: "11111111-1111-4111-8111-111111111111" })),
  };
  render(
    <MemoryRouter initialEntries={["/invite/tok"]}>
      <Routes>
        <Route path="/invite/:token" element={<InvitePage email="bob@acme.dev" api={api} />} />
        <Route path="/:slug" element={<p>Workspace page</p>} />
      </Routes>
    </MemoryRouter>,
  );
  return api;
}

const preview: InvitePreview = {
  workspaceName: "Acme",
  inviterName: "Ada",
  role: "member",
  preset: "developer",
  emailMatches: true,
};

describe("InvitePage", () => {
  it("says who invited you to what, and joins on a click", async () => {
    const api = open(preview);
    // The title and the button both say it.
    expect(await screen.findByRole("button", { name: "Join Acme" })).toBeTruthy();
    expect(screen.getAllByText("Join Acme")).toHaveLength(2);
    // Who and as what, in bold, then what that role means.
    expect(screen.getByText("Ada").tagName).toBe("SPAN");
    expect(screen.getByText("Edits every environment except production")).toBeTruthy();
    expect(screen.getByText("bob@acme.dev")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Join Acme" }));
    expect(await screen.findByText("Workspace page")).toBeTruthy();
    expect(api.acceptInvite).toHaveBeenCalledWith("tok");
  });

  it("explains a different signed-in address instead of offering to join", async () => {
    open({ ...preview, emailMatches: false });
    expect(await screen.findByText(/This invite is for another email address/)).toBeTruthy();
    expect(screen.getByText("bob@acme.dev")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sign out and switch" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Join Acme" })).toBeNull();
  });

  it("shows the server's reason for a used or expired invite", async () => {
    open(new Error("This invite has expired or was already used"));
    expect(await screen.findByText("This invite has expired or was already used")).toBeTruthy();
  });
});
