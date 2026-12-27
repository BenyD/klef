import {
  Boxes,
  ShieldCheck,
  SlidersHorizontal,
  UserRound,
  Users,
} from "lucide-react";
import type { WorkspaceNode } from "../../shared/api-types.ts";
import { useIsMobile } from "../hooks/use-mobile.ts";
import { cn } from "../lib/utils.ts";
import { AccessTokensPanel } from "./AccessTokensPanel.tsx";
import { TeamMembersPanel } from "./TeamMembersPanel.tsx";
import { SettingsPage } from "./settings-layout.tsx";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./ui/tabs.tsx";
import { DeleteAccountSection, ProfileSection } from "./settings/ProfileSettings.tsx";
import { PreferencesSection } from "./settings/PreferencesSettings.tsx";
import { PasskeysSection, VaultSection } from "./settings/SecuritySettings.tsx";
import { WorkspaceOrderSection } from "./settings/WorkspaceOrderSection.tsx";
import { DangerZone, WorkspaceSection } from "./settings/WorkspaceSettings.tsx";

export type SettingsTab =
  | "profile"
  | "preferences"
  | "security"
  | "workspace"
  | "members";

interface SettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tab: SettingsTab;
  onTabChange: (tab: SettingsTab) => void;
  name: string;
  email: string;
  image?: string | null;
  workspace: WorkspaceNode | null;
  /** Every workspace, in the order they are listed. */
  workspaces: WorkspaceNode[];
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
  workspaces,
  deleteWorkspaceBlock,
  onRenameWorkspace,
  onUpdateWorkspaceIcon,
  onRequestDeleteWorkspace,
  onMembersChanged,
}: SettingsDialogProps) {
  const team = workspace?.team ? workspace : null;
  // Members only exists for a team; a stale deep link lands on Workspace.
  const current = tab === "members" && !team ? "workspace" : tab;
  // A left tab rail on desktop. On phones the dialog takes the whole screen
  // and the rail becomes a tab bar, icon over label, so all five sections
  // stay in view without scrolling sideways.
  const isMobile = useIsMobile();
  // min-w-0 lets the panel shrink inside the vertical tab row; without it a
  // wide child would push the whole dialog past its max width and clip. Each
  // page brings its own heading and padding (settings-layout.tsx).
  const panelClass = "min-h-0 min-w-0 overflow-y-auto";
  // Linear-style settings: a quiet nav column on the canvas colour, the
  // section filling the rest. The active row lifts off it, as in the sidebar.
  const navItem = cn(
    "rounded-lg font-normal text-muted-foreground after:hidden hover:bg-sidebar-hover data-active:bg-sidebar-active! data-active:shadow-raised! data-active:border-border! data-active:font-medium data-active:text-foreground",
    isMobile
      ? "h-12 flex-auto flex-col gap-1 px-0.5 text-xs"
      : "h-8 w-full flex-none justify-start gap-2 px-2",
  );
  const tabProps = (value: SettingsTab) => ({
    value,
    className: navItem,
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        // The close button rides above each page's sticky header.
        className="gap-0 overflow-hidden p-0 max-md:inset-0 max-md:h-dvh max-md:max-h-none max-w-none max-md:translate-none max-md:rounded-none max-md:ring-0 sm:max-w-none md:max-w-3xl [&>[data-slot=dialog-close]]:z-20 [&>[data-slot=dialog-close]]:top-2.5 md:[&>[data-slot=dialog-close]]:top-4 md:[&>[data-slot=dialog-close]]:right-4"
      >
        <Tabs
          orientation={isMobile ? "horizontal" : "vertical"}
          value={current}
          onValueChange={(value) => onTabChange(value as SettingsTab)}
          // min-w-0: as a grid item the tabs would otherwise widen to fit a
          // wide child and push every page past the dialog's edge.
          className="h-dvh min-w-0 gap-0 md:h-[min(40rem,85svh)]"
        >
          <div className="bg-sidebar flex shrink-0 flex-col gap-1 border-b px-2 pb-2 md:w-48 md:border-r md:border-b-0 md:p-3">
            <DialogTitle className={isMobile ? "flex h-12 items-center px-2" : "px-2 pt-1 pb-2 text-sm"}>
              Settings
            </DialogTitle>
            <TabsList
              variant="line"
              className="w-full gap-0.5 p-0 group-data-horizontal/tabs:h-auto md:flex-col md:items-stretch md:justify-start"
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
              <WorkspaceOrderSection workspaces={workspaces} />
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
