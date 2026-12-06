import { useNavigate } from "react-router";
import { useTheme } from "next-themes";
import {
  BookOpen,
  Bug,
  Lock,
  LogOut,
  Monitor,
  Moon,
  Send,
  Settings,
  Sun,
} from "lucide-react";
import { signOut } from "../../auth.ts";
import { clearDek } from "../../dek-store.ts";
import { ShortcutKeys } from "../ShortcutKeys.tsx";
import type { SettingsTab } from "../SettingsDialog.tsx";
import { Avatar, AvatarFallback, AvatarImage } from "../ui/avatar.tsx";
import { IconButton } from "../ui/icon-button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu.tsx";
import { Segmented, SegmentedItem } from "../ui/segmented.tsx";

// The sidebar's account menu: who you are, then everything about this
// session in one place (settings, theme, locking, signing out), each with
// its shortcut. Replaces a row of unlabelled icon buttons.
export function UserMenu({
  name,
  email,
  image,
  onOpenSettings,
  onLock,
  onSendSecret,
  beforeSignOut,
}: {
  name: string;
  email: string;
  image?: string | null;
  onOpenSettings: (tab: SettingsTab) => void;
  onLock: () => void;
  onSendSecret: () => void;
  /** Owner-provided gate (e.g. the dirty-draft guard) around signing out. */
  beforeSignOut: (proceed: () => void) => void;
}) {
  const navigate = useNavigate();
  const { theme, setTheme } = useTheme();
  const displayName = name.trim() || email;
  const initial = displayName.charAt(0).toUpperCase();
  async function onSignOut() {
    await clearDek();
    await signOut();
    navigate("/");
  }

  function requestSignOut() {
    beforeSignOut(() => void onSignOut());
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button
            type="button"
            aria-label="Account menu"
            className="hover:bg-sidebar-hover aria-expanded:bg-sidebar-accent focus-ring flex h-10 min-w-0 flex-1 items-center gap-2 rounded-md px-1.5 text-left transition-interactive"
          />
        }
      >
        {/* One 32px axis: the avatar and the lock button next door share
            the height. Just the name here; the email, which only ever
            showed truncated, is inside the menu. */}
        <Avatar className="size-7 shrink-0">
          {image && (
            <AvatarImage src={image} alt="" referrerPolicy="no-referrer" />
          )}
          <AvatarFallback className="text-xs">{initial}</AvatarFallback>
        </Avatar>
        <span className="min-w-0 flex-1 truncate text-sm font-medium">
          {displayName}
        </span>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="min-w-64">
        {/* Who you are, once: name and email together. */}
        <DropdownMenuGroup>
          <DropdownMenuLabel className="flex items-center gap-2.5 py-2 font-normal">
            <Avatar className="size-8 shrink-0">
              {image && (
                <AvatarImage src={image} alt="" referrerPolicy="no-referrer" />
              )}
              <AvatarFallback className="text-xs">{initial}</AvatarFallback>
            </Avatar>
            <span className="flex min-w-0 flex-col">
              <span className="text-foreground truncate text-sm font-medium">
                {displayName}
              </span>
              {displayName !== email && (
                <span className="text-muted-foreground truncate text-xs">
                  {email}
                </span>
              )}
            </span>
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          {/* Security, auto-lock and the rest live in Settings; the menu
              keeps only what is done often. */}
          <DropdownMenuItem onClick={() => onOpenSettings("profile")}>
            <Settings />
            Settings
          </DropdownMenuItem>
          <DropdownMenuItem onClick={onSendSecret}>
            <Send />
            Send a secret
          </DropdownMenuItem>
          <DropdownMenuItem onClick={onLock}>
            <Lock />
            Lock vault
            <span className="ml-auto pl-4">
              <ShortcutKeys id="lock" />
            </span>
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        {/* Theme in place: three choices are faster as one row than as a
            submenu. */}
        <div className="flex items-center justify-between gap-3 px-2 py-1.5">
          <span className="text-sm">Theme</span>
          <Segmented
            aria-label="Theme"
            size="sm"
            value={theme ?? "system"}
            onValueChange={setTheme}
          >
            <SegmentedItem value="system" label="System">
              <Monitor />
            </SegmentedItem>
            <SegmentedItem value="light" label="Light">
              <Sun />
            </SegmentedItem>
            <SegmentedItem value="dark" label="Dark">
              <Moon />
            </SegmentedItem>
          </Segmented>
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem
            render={<a href="/docs/" target="_blank" rel="noreferrer" />}
          >
            <BookOpen />
            Docs
          </DropdownMenuItem>
          <DropdownMenuItem
            render={
              <a
                href="https://github.com/BenyD/klef/issues/new/choose"
                target="_blank"
                rel="noreferrer"
              />
            }
          >
            <Bug />
            Report a bug
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onClick={requestSignOut}>
          <LogOut />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// Locking is the one session action worth a permanent button: outlined so
// it reads as a control, with its shortcut a hover away.
export function LockButton({ lock }: { lock: () => void }) {
  return (
    // A quiet icon beside the name, not a second boxed control.
    <IconButton
      size="icon"
      label="Lock vault"
      shortcut={<ShortcutKeys id="lock" />}
      onClick={lock}
      className="text-muted-foreground hover:text-foreground shrink-0"
    >
      <Lock />
    </IconButton>
  );
}
