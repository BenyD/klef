// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { WorkspaceNode } from "../../../shared/api-types.ts";
import { WorkspaceSwitcher } from "./WorkspaceSwitcher.tsx";

afterEach(cleanup);

function show(members: number | null) {
  const workspace: WorkspaceNode = {
    id: "w",
    name: "Crew",
    icon: null,
    createdAt: "",
    team: members === null ? null : { keyGen: 1, role: "owner", members },
    projects: [],
  };
  render(
    <WorkspaceSwitcher workspaces={[workspace]} workspace={workspace} onPick={vi.fn()} onNew={vi.fn()} onMembers={vi.fn()} onOpenSettings={vi.fn()} />,
  );
}

it("reads the same for every workspace only you are in", () => {
  for (const members of [null, 1]) {
    show(members);
    expect(screen.getByText("0 projects")).toBeTruthy();
    cleanup();
  }
});

it("counts the people in a shared one", () => {
  show(3);
  expect(screen.getByText("3 people, 0 projects")).toBeTruthy();
});
