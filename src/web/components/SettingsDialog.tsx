import {
  Boxes,
  ShieldCheck,
  SlidersHorizontal,
  UserRound,
  Users,
} from "lucide-react";
import type { WorkspaceNode } from "../../shared/api-types.ts";
import { useIsMobile } from "../hooks/use-mobile.ts";
import { AccessTokensPanel } from "./AccessTokensPanel.tsx";
import { TeamMembersPanel } from "./TeamMembersPanel.tsx";
import { SettingsPage } from "./settings-layout.tsx";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./ui/tabs.tsx";
import { DeleteAccountSection, ProfileSection } from "./settings/ProfileSettings.tsx";
import { PreferencesSection } from "./settings/PreferencesSettings.tsx";
import { PasskeysSection, VaultSection } from "./settings/SecuritySettings.tsx";
import { DangerZone, WorkspaceSection } from "./settings/WorkspaceSettings.tsx";

export type SettingsTab =
  | "profile"
  | "preferences"
  | "security"
  | "workspace"
  | "members";

/** On phones the tabs scroll sideways; keep the active one on screen. */
const revealTab = (tab: HTMLElement | null) =>
  tab?.scrollIntoView?.({ block: "nearest", inline: "center" });

interface SettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tab: SettingsTab;
  onTabChange: (tab: SettingsTab) => void;
  name: string;
  email: string;
  image?: string | null;
  workspace: WorkspaceNode | null;
  /** False while this is the account's only workspace. */
  /** Why the workspace can't be deleted, or null when it can. */
  deleteWorkspaceBlock: string | null;
  onRenameWorkspace: (name: string) => Promise<void>;
  /** Persists an uploaded workspace icon (data URL) or clears it with null. */
  onUpdateWorkspaceIcon: (icon: string | null) => Promise<void>;
  /** Opens the delete confirmation (the dialog closes itself first). */
  onRequestDeleteWorkspace: () => void;
  /** A change on the Members page that the vault tree should reflect. */
  onMembersChanged: () => void;
}

// Profile = the person (avatar, display name). Security = secrets and locking
// (passkeys, passphrase, auto-lock, recovery key). Workspace = the data,
// including its destructive actions — those live only here, not in the
// sidebar switcher. Members = who is in a team workspace (teams only).
export function SettingsDialog({
  open,
  onOpenChange,
  tab,
  onTabChange,
  name,
  email,
  image,
  workspace,
  deleteWorkspaceBlock,
  onRenameWorkspace,
  onUpdateWorkspaceIcon,
  onRequestDeleteWorkspace,
  onMembersChanged,
}: SettingsDialogProps) {
  const team = workspace?.team ? workspace : null;
  // Members only exists for a team; a stale deep link lands on Workspace.
  const current = tab === "members" && !team ? "workspace" : tab;
  // Landscape layout with a left tab rail on desktop; on phones the dialog is
  // near-square, so the rail folds back into a horizontal strip up top.
  const isMobile = useIsMobile();
  // min-w-0 lets the panel shrink inside the vertical tab row; without it a
  // wide child would push the whole dialog past its max width and clip. Each
  // page brings its own sticky heading and padding (settings-layout.tsx).
  const panelClass = "min-w-0 max-h-[65svh] overflow-y-auto sm:max-h-none";
  // Linear-style settings: a quiet nav column on the canvas colour, the
  // section filling the rest. The active row lifts off it, as in the sidebar.
  const navItem =
    "h-8 flex-none rounded-lg justify-start gap-2 px-2 font-normal text-muted-foreground after:hidden hover:bg-sidebar-hover data-active:bg-sidebar-active! data-active:shadow-raised! data-active:border-border! data-active:font-medium data-active:text-foreground sm:w-full";
  const tabProps = (value: SettingsTab) => ({
    value,
    className: navItem,
    ref: value === current ? revealTab : undefined,
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        // The close button rides above each page's sticky header.
        className="gap-0 overflow-hidden p-0 sm:max-w-3xl [&>[data-slot=dialog-close]]:z-20 [&>[data-slot=dialog-close]]:top-3 [&>[data-slot=dialog-close]]:right-4 sm:[&>[data-slot=dialog-close]]:top-4"
      >
        <Tabs
          orientation={isMobile ? "horizontal" : "vertical"}
          value={current}
          onValueChange={(value) => onTabChange(value as SettingsTab)}
          // min-w-0: as a grid item the tabs would otherwise widen to fit the
          // phone tab strip and push every page past the dialog's edge.
          className="min-w-0 gap-0 sm:h-[min(40rem,85svh)]"
        >
          <div className="bg-sidebar flex shrink-0 flex-col gap-1 border-b p-2 sm:w-48 sm:border-r sm:border-b-0 sm:p-3">
            <DialogTitle className="px-2 pt-1 pb-1 text-sm sm:pb-2">
              Settings
            </DialogTitle>
            <TabsList
              variant="line"
              className="no-scrollbar w-full justify-start gap-0.5 overflow-x-auto p-0 sm:flex-col sm:items-stretch"
            >
              <TabsTrigger {...tabProps("profile")}>
                <UserRound />
                Profile
              </TabsTrigger>
              <TabsTrigger {...tabProps("preferences")}>
                <SlidersHorizontal />
                Preferences
              </TabsTrigger>
              <TabsTrigger {...tabProps("security")}>
                <ShieldCheck />
                Security
              </TabsTrigger>
              <TabsTrigger {...tabProps("workspace")}>
                <Boxes />
                Workspace
              </TabsTrigger>
              {team && (
                <TabsTrigger {...tabProps("members")}>
                  <Users />
                  Members
                </TabsTrigger>
              )}
            </TabsList>
          </div>

          <TabsContent value="profile" className={panelClass}>
            <SettingsPage title="Profile">
              <ProfileSection name={name} email={email} image={image} />
              <DeleteAccountSection email={email} />
            </SettingsPage>
          </TabsContent>

          <TabsContent value="preferences" className={panelClass}>
            <SettingsPage
              title="Preferences"
              description="Saved on this device only."
            >
              <PreferencesSection />
            </SettingsPage>
          </TabsContent>

          <TabsContent value="security" className={panelClass}>
            {/* Signing in first (passkeys, then the CLI's tokens), unlocking
                after (the vault, with its recovery key): auth is not unlock. */}
            <SettingsPage title="Security">
              <PasskeysSection />
              <AccessTokensPanel />
              <VaultSection email={email} />
            </SettingsPage>
          </TabsContent>

          <TabsContent value="workspace" className={panelClass}>
            <SettingsPage title="Workspace">
              <WorkspaceSection
                workspace={workspace}
                onRename={onRenameWorkspace}
                onUpdateIcon={onUpdateWorkspaceIcon}
              />
              <DangerZone
                workspace={workspace}
                block={deleteWorkspaceBlock}
                onDelete={() => {
                  onOpenChange(false);
                  onRequestDeleteWorkspace();
                }}
              />
            </SettingsPage>
          </TabsContent>

          {team && (
            <TabsContent value="members" className={panelClass}>
              <SettingsPage
                title="Members"
                description="Each person opens only the environments their access covers."
              >
                <TeamMembersPanel
                  key={team.id}
                  workspace={team}
                  myEmail={email}
                  onChanged={onMembersChanged}
                  onLeft={() => {
                    onOpenChange(false);
                    onMembersChanged();
                  }}
                />
              </SettingsPage>
            </TabsContent>
          )}
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
