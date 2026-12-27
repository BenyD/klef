// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ProjectNode, WorkspaceNode } from "../../../shared/api-types.ts";
import { MoveProjectDialog } from "./MoveProjectDialog.tsx";

afterEach(cleanup);

const project: ProjectNode = { id: "p", name: "Lensdrop", framework: null, icon: null, createdAt: "", files: [] };
const ws = (id: string, name: string, team: WorkspaceNode["team"] = null): WorkspaceNode =>
  ({ id, name, icon: null, createdAt: "", team, projects: [] });

function show(workspaces: WorkspaceNode[]) {
  const onMove = vi.fn();
  render(
    <MoveProjectDialog project={project} workspaces={workspaces} currentWorkspaceId="here" onClose={vi.fn()} onMove={onMove} />,
  );
  return onMove;
}
const move = () => screen.getByRole("button", { name: "Move project" }) as HTMLButtonElement;

it("moves only once a workspace is picked and confirmed", () => {
  const onMove = show([ws("here", "Here"), ws("a", "Alpha"), ws("t", "Crew", { keyGen: 1, role: "owner", members: 1 })]);
  expect(move().disabled).toBe(true);
  expect(screen.getByText(/Repos linked to it need the new workspace name/)).toBeTruthy();
  fireEvent.click(screen.getByText("Crew"));
  expect(screen.getByText(/encrypted again/)).toBeTruthy();
  expect(onMove).not.toHaveBeenCalled();
  fireEvent.click(move());
  expect(onMove).toHaveBeenCalledWith(project, "t");
});

it("says who gets access only when someone else is there", () => {
  show([ws("here", "Here"), ws("t", "Solo", { keyGen: 1, role: "owner", members: 1 })]);
  expect(screen.queryByText(/People in Solo/)).toBeNull();
  cleanup();
  show([ws("here", "Here"), ws("t", "Crew", { keyGen: 1, role: "owner", members: 3 })]);
  expect(screen.getByText(/People in Crew/)).toBeTruthy();
});

it("picks a lone destination, and leaves out teams you don't run", () => {
  const onMove = show([ws("here", "Here"), ws("a", "Alpha"), ws("t", "Crew", { keyGen: 1, role: "member", members: 2 })]);
  expect(screen.queryByText("Crew")).toBeNull();
  expect(screen.queryByText(/encrypted again/)).toBeNull();
  fireEvent.click(move());
  expect(onMove).toHaveBeenCalledWith(project, "a");
});
