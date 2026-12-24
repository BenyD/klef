// @vitest-environment happy-dom
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SettingsDialog, type SettingsTab } from "./SettingsDialog.tsx";

vi.mock("./settings/ProfileSettings.tsx", () => ({ ProfileSection: () => null, DeleteAccountSection: () => null }));
vi.mock("./settings/PreferencesSettings.tsx", () => ({ PreferencesSection: () => null }));
vi.mock("./settings/SecuritySettings.tsx", () => ({ PasskeysSection: () => null, VaultSection: () => null }));
vi.mock("./settings/WorkspaceSettings.tsx", () => ({ WorkspaceSection: () => null, DangerZone: () => null }));
vi.mock("./AccessTokensPanel.tsx", () => ({ AccessTokensPanel: () => null }));
vi.mock("./TeamMembersPanel.tsx", () => ({ TeamMembersPanel: () => null }));

const revealed: string[] = [];
const original = Element.prototype.scrollIntoView;
beforeEach(() => {
  revealed.length = 0;
  Element.prototype.scrollIntoView = function (this: Element) {
    revealed.push(this.textContent ?? "");
  };
});
afterEach(() => {
  cleanup();
  Element.prototype.scrollIntoView = original;
});

const dialog = (tab: SettingsTab) => (
  <SettingsDialog
    open
    onOpenChange={() => {}}
    tab={tab}
    onTabChange={() => {}}
    name="Alex"
    email="alex@example.com"
    workspace={{ id: "w", name: "Studio", icon: null, createdAt: "", projects: [], team: { keyGen: 1, role: "owner", members: 2 } } as never}
    deleteWorkspaceBlock={null}
    onRenameWorkspace={async () => {}}
    onUpdateWorkspaceIcon={async () => {}}
    onRequestDeleteWorkspace={() => {}}
    onMembersChanged={() => {}}
  />
);

describe("SettingsDialog tabs", () => {
  it("brings the active tab into view, on open and on change", () => {
    const view = render(dialog("members"));
    expect(revealed.at(-1)).toBe("Members");
    view.rerender(dialog("profile"));
    expect(revealed.at(-1)).toBe("Profile");
  });
});
