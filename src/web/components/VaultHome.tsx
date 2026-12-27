import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import {
  Boxes,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronsUpDown,
  FileText,
  FolderPlus,
  Plus,
  Search,
} from "lucide-react";
import { toast } from "sonner";
import { projectSetupPrompt } from "../lib/agent-prompts.ts";
import { cn } from "../lib/utils.ts";
import {
  useAutoLock,
  useLockShortcut,
} from "../lib/auto-lock.ts";
import { usePaletteShortcut } from "../lib/command-palette.ts";
import { recordRecentFile } from "../lib/recent-files.ts";
import {
  closeTabs,
  cycleTab,
  moveTab,
  openTab,
  restoreTabs,
  serializeTabs,
  tabForDigit,
} from "../lib/file-tabs.ts";
import { useTree } from "../use-tree.ts";
import { useVault } from "../vault-context.ts";
import * as api from "../structure-api.ts";
import type { SelectedFile } from "../vault-types.ts";
import {
  isPresetEnvironment,
  normalizeEnvironment,
  type Environment,
  type EnvFileNode,
  type ProjectNode,
} from "../../shared/api-types.ts";
import { findWorkspace, workspacePath } from "../lib/workspace-route.ts";
import { parseAskLink } from "../../shared/ask-link.ts";
import { suggestedEnvFileNames } from "../lib/env-file-names.ts";
import { AppSidebar } from "./AppSidebar.tsx";
import { CommandPalette } from "./CommandPalette.tsx";
import { FileTabs } from "./FileTabs.tsx";
import { ProjectIcon } from "./ProjectIcon.tsx";
import { WorkspaceIcon } from "./WorkspaceIcon.tsx";
import { ProjectsOverview } from "./ProjectsOverview.tsx";
import {
  getCollapsedGroups,
  setCollapsedGroups,
} from "../lib/overview-view.ts";
import { CompareEnvironmentsDialog } from "./CompareEnvironmentsDialog.tsx";
import { createTeam, giveAccessToVerified, moveProject, rotateDueKeys } from "../team-files.ts";
import { getPending } from "../team-api.ts";
import { isAdmin } from "../../shared/team-roles.ts";
import { SendSecretDialog } from "./SendSecretDialog.tsx";
import { ShortcutsDialog } from "./ShortcutsDialog.tsx";
import { useShortcutsKey } from "../lib/shortcuts.ts";
import { envTag } from "../lib/env-meta.ts";
import { FilePane } from "./FilePane.tsx";
import { ShortcutKeys } from "./ShortcutKeys.tsx";
import { NoAccessPane } from "./NoAccessPane.tsx";
import { SettingsDialog, type SettingsTab } from "./SettingsDialog.tsx";
import { NameDialogView, type NameDialog } from "./vault/NameDialog.tsx";
import { getLastWorkspace, setLastWorkspace } from "../lib/last-workspace.ts";
import { orderWorkspaces, useWorkspaceOrder } from "../lib/workspace-order.ts";
import { MoveProjectDialog } from "./vault/MoveProjectDialog.tsx";
import { WorkspaceSwitcher } from "./vault/WorkspaceSwitcher.tsx";
import { LockButton, UserMenu } from "./vault/UserMenu.tsx";
import { NextStep, ProjectPreview } from "./vault/NextStep.tsx";
import { VaultBanner } from "./vault/VaultBanner.tsx";
import {
  DeleteDialog,
  DiscardDialog,
  type PendingDelete,
  type PendingDiscard,
} from "./vault/ConfirmDialogs.tsx";
import { Button } from "./ui/button.tsx";
import { IconButton } from "./ui/icon-button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip.tsx";
import { SkeletonText, Skeleton } from "./ui/skeleton.tsx";
import { LoadingStatus } from "./ui/loading-status.tsx";
import {
  ContentSkeleton,
  FileCrumbsSkeleton,
  WorkspaceSwitcherSkeleton,
} from "./skeletons.tsx";
import { readLayoutHint, rememberLayout } from "../lib/layout-hint.ts";
import { workspaceDeleteBlock } from "../lib/workspace-delete.ts";
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "./ui/sidebar.tsx";

// Deep-link into settings: pin the recovery section once the dialog settles.
// The open animation and the dialog's initial focus can each undo an early
// scroll, so re-apply it until the section actually sits at the top.
function scrollToSettingsSection(id: string) {
  for (const delay of [250, 550, 900]) {
    setTimeout(() => {
      const el = document.getElementById(id);
      const panel = el?.closest(".overflow-y-auto");
      if (!el || !panel) return;
      const offset =
        el.getBoundingClientRect().top - panel.getBoundingClientRect().top;
      if (Math.abs(offset) > 24) el.scrollIntoView({ block: "start" });
    }, delay);
  }
}


export function VaultHome({
  name,
  email,
  image,
  animateIn = true,
}: {
  name: string;
  email: string;
  image?: string | null;
  /**
   * Enter with the screen hand-off. Off when the boot skeleton was on screen
   * just before: that skeleton is this screen, so it should fill in, not
   * fade in from nothing.
   */
  animateIn?: boolean;
}) {
  const { tree, loading, error, reload } = useTree();
  const [layoutHint] = useState(readLayoutHint);
  const { lock, recoveryConfirmed, dek, passkeyWraps } = useVault();
  // Admins: how many people in this team are waiting for an admin's browser
  // to give them their keys. Checked when the team changes or the dialog closes.
  const [waitingCount, setWaitingCount] = useState(0);
  useAutoLock(lock);
  // The shortcut is a deliberate action, so it gets the dirty-draft guard
  // (requestLock below); only idle auto-lock skips it.
  useLockShortcut(() => requestLock());
  const [paletteOpen, setPaletteOpen] = useState(false);
  // What the palette opens onto: "#" when it is opened as the key finder.
  const [paletteSeed, setPaletteSeed] = useState("");
  usePaletteShortcut(
    useCallback(() => {
      setPaletteSeed("");
      setPaletteOpen((o) => !o);
    }, []),
  );
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  useShortcutsKey(useCallback(() => setShortcutsOpen(true), []));
  const navigate = useNavigate();
  // The workspace lives in the URL (klef.sh/<slug>); /app has no param and
  // falls through to the first workspace below.
  const { wsSlug } = useParams<{ wsSlug: string }>();
  const { search } = useLocation();
  // `klef ask NAME...` opens /app?file=<id>&ask=A,B&reason=...: that file,
  // with a page of just those keys to fill in (FilePane's AskPanel).
  const [searchParams, setSearchParams] = useSearchParams();
  const ask = useMemo(() => parseAskLink(searchParams), [searchParams]);
  const [selected, setSelected] = useState<SelectedFile | null>(null);
  // Open-file tabs, IDE style: every visited file stays open (and keeps its
  // draft mounted) until its tab is closed. `selected` is the active tab;
  // null shows the overview while tabs stay open.
  const [openFiles, setOpenFiles] = useState<SelectedFile[]>([]);
  const [dirtyIds, setDirtyIds] = useState<ReadonlySet<string>>(new Set());
  const [settingsTab, setSettingsTab] = useState<SettingsTab | null>(null);
  // Members is a settings page; the switcher, the palette and the banner
  // deep-link to it.
  const membersOpen = settingsTab === "members";
  const [sendOpen, setSendOpen] = useState(false);
  const [nameDialog, setNameDialog] = useState<NameDialog | null>(null);
  const [movingProject, setMovingProject] = useState<ProjectNode | null>(null);
  const [comparingProject, setComparingProject] = useState<ProjectNode | null>(
    null,
  );
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);
  // Any teardown that would silently drop dirty drafts (lock, sign out,
  // workspace switch, closing a dirty tab) funnels through one confirmation.
  // Auto-lock deliberately bypasses it: an idle vault must lock regardless.
  const [pendingDiscard, setPendingDiscard] = useState<PendingDiscard | null>(null);

  const unsavedNote = () =>
    dirtyIds.size === 1
      ? "1 file has unsaved edits."
      : `${dirtyIds.size} files have unsaved edits.`;

  function guardDirty(
    run: () => void,
    what: { verb: string; confirmLabel: string },
  ) {
    if (dirtyIds.size === 0) run();
    else {
      setPendingDiscard({
        description: `${unsavedNote()} ${what.verb} discards them.`,
        confirmLabel: what.confirmLabel,
        run,
      });
    }
  }

  function requestLock() {
    guardDirty(lock, { verb: "Locking", confirmLabel: "Lock and discard" });
  }

  const workspaceOrder = useWorkspaceOrder();
  const workspaces = useMemo(
    () => orderWorkspaces(tree?.workspaces ?? [], workspaceOrder),
    [tree, workspaceOrder],
  );
  // Match by id, or by slug (workspace-route.ts). On /app, an ask's file
  // decides the workspace, then the one used last on this device.
  const workspace =
    findWorkspace(workspaces, wsSlug) ??
    (ask
      ? workspaces.find((w) =>
          w.projects.some((p) => p.files.some((f) => f.id === ask.fileId)),
        )
      : undefined) ??
    workspaces.find((w) => w.id === getLastWorkspace()) ??
    workspaces[0] ??
    null;
  const projects = workspace?.projects ?? [];
  const allFiles = projects.flatMap((p) => p.files);

  // Canonicalize the address bar: /app, an unknown slug, or a stale slug
  // (after rename/delete) all settle on the resolved workspace's URL.
  useEffect(() => {
    if (!workspace) return;
    const path = workspacePath(workspace, workspaces);
    // The query rides along: it may be an ask still to open.
    if (`/${wsSlug}` !== path) navigate(`${path}${search}`, { replace: true });
  }, [workspace, workspaces, wsSlug, navigate, search]);

  const workspaceId = workspace?.id;
  useEffect(() => {
    if (workspaceId) setLastWorkspace(workspaceId);
  }, [workspaceId]);

  // RouteTitle only knows static paths; give workspace URLs their real name.
  useEffect(() => {
    if (workspace) document.title = `${workspace.name} - Klef`;
  }, [workspace]);

  // Drop a selection that no longer exists (e.g. after a delete elsewhere).
  useEffect(() => {
    if (selected && !allFiles.some((f) => f.id === selected.id)) {
      setSelected(null);
    }
  }, [allFiles, selected]);

  // Keep tabs honest against the tree: prune deleted files, follow renames
  // and environment changes. Bails out identity-stable so it can't loop.
  useEffect(() => {
    setOpenFiles((prev) => {
      let changed = false;
      const next: SelectedFile[] = [];
      for (const tab of prev) {
        const project = projects.find((p) =>
          p.files.some((f) => f.id === tab.id),
        );
        const live = project?.files.find((f) => f.id === tab.id);
        if (!project || !live) {
          changed = true;
          continue;
        }
        if (
          live.name !== tab.name ||
          live.environment !== tab.environment ||
          project.name !== tab.project
        ) {
          changed = true;
          next.push({
            ...tab,
            name: live.name,
            environment: live.environment,
            project: project.name,
          });
        } else {
          next.push(tab);
        }
      }
      return changed ? next : prev;
    });
  }, [projects]);

  // Open tabs survive a reload, per workspace and per device: ids only, the
  // names come back from the tree. Restoring happens once per workspace,
  // after its tree has loaded; saving only starts after that, so switching
  // workspaces never writes one workspace's tabs under another's key.
  const restoredFor = useRef<string | null>(null);
  // Tabs restored on load take over from the boot skeleton, which already
  // drew their editor's placeholder lines; they keep drawing them at once.
  const restoredIds = useRef<ReadonlySet<string>>(new Set());
  useEffect(() => {
    if (loading || !workspace || restoredFor.current === workspace.id) return;
    restoredFor.current = workspace.id;
    const ws = workspace;
    const restored = restoreTabs<SelectedFile>(
      readStored(tabsKey(ws.id)),
      (id) => {
        for (const p of ws.projects) {
          const f = p.files.find((x) => x.id === id);
          // A team file in an environment this person cannot open is not
          // restored as a tab; it would only fail to load.
          if (f?.access === "none") return null;
          if (f) {
            return {
              id: f.id,
              name: f.name,
              projectId: p.id,
              project: p.name,
              workspace: ws.name,
              environment: f.environment,
              ...(f.access ? { access: f.access } : {}),
            };
          }
        }
        return null;
      },
    );
    restoredIds.current = new Set(restored.tabs.map((t) => t.id));
    setOpenFiles(restored.tabs);
    setSelected(restored.tabs.find((t) => t.id === restored.activeId) ?? null);
  }, [loading, workspace]);

  // Open the asked-for file once its workspace's tabs are restored, so the
  // restore cannot take the active tab back.
  const openedAsk = useRef<string | null>(null);
  useEffect(() => {
    if (loading || !ask || !workspace || restoredFor.current !== workspace.id) return;
    const key = `${ask.fileId}:${ask.names.join(",")}`;
    if (openedAsk.current === key) return;
    for (const project of workspace.projects) {
      const file = project.files.find((f) => f.id === ask.fileId);
      if (file) {
        openedAsk.current = key;
        selectFile(project, file);
        return;
      }
    }
  }, [loading, workspace, ask]);

  // A file picked in another workspace (the key finder) opens the same way,
  // once that workspace's tabs are restored.
  const [pendingOpen, setPendingOpen] = useState<{ workspaceId: string; fileId: string } | null>(null);
  useEffect(() => {
    if (loading || !pendingOpen || !workspace || restoredFor.current !== workspace.id) return;
    if (workspace.id !== pendingOpen.workspaceId) return;
    setPendingOpen(null);
    for (const project of workspace.projects) {
      const file = project.files.find((f) => f.id === pendingOpen.fileId);
      if (file) return selectFile(project, file);
    }
  }, [loading, workspace, pendingOpen]);

  // Drafts live in open tabs; one whose tab went (its file was deleted, or
  // the workspace changed) no longer holds anything to warn about.
  useEffect(() => {
    setDirtyIds((prev) => {
      const open = new Set(openFiles.map((f) => f.id));
      if ([...prev].every((id) => open.has(id))) return prev;
      return new Set([...prev].filter((id) => open.has(id)));
    });
  }, [openFiles]);
  useEffect(() => {
    if (!workspace || restoredFor.current !== workspace.id) return;
    writeStored(
      tabsKey(workspace.id),
      serializeTabs({ tabs: openFiles, activeId: selected?.id ?? null }),
    );
    rememberLayout({ tabs: openFiles.length, fileOpen: selected !== null });
  }, [workspace, openFiles, selected]);

  const run = async (op: Promise<unknown>) => {
    await op;
    await reload();
  };

  function pickWorkspace(id: string, openFileId?: string) {
    guardDirty(
      () => {
        const ws = workspaces.find((w) => w.id === id);
        if (openFileId) setPendingOpen({ workspaceId: id, fileId: openFileId });
        if (ws) navigate(workspacePath(ws, workspaces));
        // Tabs are per-workspace: the restore effect swaps in the new
        // workspace's saved tabs. Drafts belong to the vault being left.
        setDirtyIds(new Set());
      },
      { verb: "Switching workspaces", confirmLabel: "Switch and discard" },
    );
  }

  // Open (or focus) a tab for the file and make it active.
  function openFileTab(entry: SelectedFile) {
    setOpenFiles((prev) => openTab({ tabs: prev, activeId: null }, entry).tabs);
    setSelected(entry);
  }

  function closeTabsNow(ids: readonly string[]) {
    const next = closeTabs(
      { tabs: openFiles, activeId: selected?.id ?? null },
      ids,
    );
    setOpenFiles(next.tabs);
    setDirtyIds((prev) => {
      if (!ids.some((id) => prev.has(id))) return prev;
      const copy = new Set(prev);
      for (const id of ids) copy.delete(id);
      return copy;
    });
    setSelected(next.tabs.find((t) => t.id === next.activeId) ?? null);
  }

  // Close one or several tabs (close others, close to the right); any with
  // unsaved edits go through the one discard confirmation.
  function closeFileTabs(ids: readonly string[]) {
    const dirty = ids.filter((id) => dirtyIds.has(id));
    if (dirty.length === 0) return closeTabsNow(ids);
    const name = openFiles.find((f) => f.id === dirty[0])?.name ?? "This file";
    setPendingDiscard({
      description:
        dirty.length === 1
          ? `"${name}" has unsaved edits. Closing discards them.`
          : `${dirty.length} files have unsaved edits. Closing discards them.`,
      confirmLabel: "Close and discard",
      run: () => closeTabsNow(ids),
    });
  }

  // Tab keys use Alt (Option): the browser keeps Cmd/Ctrl+1-9, Cmd/Ctrl+W and
  // Ctrl+Tab for its own tabs and never hands them to the page. e.code, not
  // e.key, because Option+1 on a Mac types "¡".
  const tabKeys = useRef<(e: KeyboardEvent) => void>(() => {});
  tabKeys.current = (e: KeyboardEvent) => {
    if (!e.altKey || e.metaKey || e.ctrlKey || openFiles.length === 0) return;
    const state = { tabs: openFiles, activeId: selected?.id ?? null };
    // e.key as a fallback for layouts and tools that leave e.code empty.
    const digit = /^Digit([1-9])$/.exec(e.code)?.[1] ?? /^[1-9]$/.exec(e.key)?.[0];
    let target: string | null = null;
    if (digit) {
      target = tabForDigit(openFiles, Number(digit));
    } else if (e.code === "BracketRight" || e.key === "]") {
      target = cycleTab(state, 1);
    } else if (e.code === "BracketLeft" || e.key === "[") {
      target = cycleTab(state, -1);
    } else if ((e.code === "KeyW" || e.key.toLowerCase() === "w") && selected) {
      e.preventDefault();
      closeFileTabs([selected.id]);
      return;
    } else {
      return;
    }
    e.preventDefault();
    const tab = openFiles.find((f) => f.id === target);
    if (tab) setSelected(tab);
  };
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => tabKeys.current(e);
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // The browser's own "leave site?" prompt is the only guard available for
  // closing the tab or navigating away with unsaved edits.
  useEffect(() => {
    if (dirtyIds.size === 0) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      // Chrome still requires returnValue to be set to show the prompt.
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirtyIds]);

  const markDirty = useCallback((id: string, dirty: boolean) => {
    setDirtyIds((prev) => {
      if (prev.has(id) === dirty) return prev;
      const next = new Set(prev);
      if (dirty) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  function selectFile(project: ProjectNode, file: EnvFileNode) {
    if (!workspace) return;
    // A file with no access still opens as a tab, showing why it is locked.
    if (file.access !== "none") recordRecentFile(file.id);
    openFileTab({
      id: file.id,
      name: file.name,
      projectId: project.id,
      project: project.name,
      workspace: workspace.name,
      environment: file.environment,
      ...(file.access ? { access: file.access } : {}),
    });
  }

  // The key finder searches every workspace; a file in another one opens
  // there, through the same guard as switching to it.
  function openFoundFile(project: ProjectNode, file: EnvFileNode) {
    const home = workspaces.find((w) => w.projects.some((p) => p.id === project.id));
    if (!home || home.id === workspace?.id) return selectFile(project, file);
    pickWorkspace(home.id, file.id);
  }

  function openPalette() {
    setPaletteSeed("");
    setPaletteOpen(true);
  }

  // "Go to project" from the palette: land on the overview with the
  // project's card in view.
  function showProject(project: ProjectNode) {
    setSelected(null);
    // A folded group would scroll to a bare header; open it first.
    const key = `project:${project.id}`;
    const folded = getCollapsedGroups();
    if (folded.includes(key)) {
      setCollapsedGroups(folded.filter((k) => k !== key));
    }
    requestAnimationFrame(() => {
      document
        .getElementById(`project-${project.id}`)
        ?.scrollIntoView({ block: "nearest" });
    });
  }

  function openNewWorkspace() {
    guardDirty(() => setNameDialog({
      title: "New workspace",
      label: "Workspace name",
      initial: "",
      withIcon: { initial: null },
      submit: async ({ name, icon }) => {
        const { id } = await api.createWorkspace(name, icon);
        await reload();
        // By id; the address bar then settles on its name.
        navigate(`/${id}`);
        setSelected(null);
      },
    }), { verb: "Creating a workspace", confirmLabel: "Discard and continue" });
  }
  function openDeleteWorkspace() {
    // Blocked deletes are explained in settings (and enforced server-side).
    if (!workspace || workspaceDeleteBlock(workspace, workspaces)) return;
    const ws = workspace;
    setPendingDelete({
      kind: "workspace",
      id: ws.id,
      name: ws.name,
      run: () => api.deleteWorkspace(ws.id),
    });
  }

  function openNewProject() {
    if (!workspace) return;
    const ws = workspace;
    setNameDialog({
      title: "New project",
      label: "Project name",
      initial: "",
      withFramework: { initial: null },
      withIcon: { initial: null, fromLink: true },
      submit: async ({ name, framework, icon }) => {
        await api.createProject(ws.id, name, framework, icon);
        await reload();
        // The moment someone has a project is the moment they want a repo
        // on it, so the prompt that does that is one click away.
        toast.success(`Created ${name}`, {
          description: "Your agent can set a repo up with it.",
          action: {
            label: "Copy agent prompt",
            onClick: () => copyPromptFor(ws.name, name, []),
          },
        });
      },
    });
  }
  /**
   * Copies the prompt that has a coding agent set a repo up with a project.
   * It carries names only, which are plaintext in Klef by design.
   */
  function copyPromptFor(workspaceName: string, project: string, files: string[]) {
    navigator.clipboard
      ?.writeText(projectSetupPrompt({ workspace: workspaceName, project, files }))
      .then(() =>
        toast.success("Agent prompt copied", {
          description: "Paste it into Claude Code or Cursor once.",
        }),
      )
      .catch(() => toast.error("Couldn't copy to the clipboard"));
  }
  function copyAgentPrompt(project: ProjectNode) {
    if (!workspace) return;
    copyPromptFor(
      workspace.name,
      project.name,
      project.files.map((f) => f.name),
    );
  }
  function openEditProject(project: ProjectNode) {
    setNameDialog({
      title: "Edit project",
      label: "Project name",
      initial: project.name,
      withFramework: { initial: project.framework },
      withIcon: { initial: project.icon, fromLink: true },
      submit: ({ name, framework, icon }) =>
        run(api.updateProject(project.id, { name, framework, icon })),
    });
  }
  function openDeleteProject(project: ProjectNode) {
    setPendingDelete({
      kind: "project",
      id: project.id,
      name: project.name,
      run: () => api.deleteProject(project.id),
    });
  }
  // Moving carries the project's files along (same DEK, no re-encryption). Only
  // offered when there's somewhere else to move to.
  function openMoveProject(project: ProjectNode) {
    if (workspaces.length > 1) setMovingProject(project);
  }
  async function moveProjectTo(project: ProjectNode, workspaceId: string) {
    setMovingProject(null);
    const target = workspaces.find((w) => w.id === workspaceId);
    // Into or out of a team, the history is encrypted again for where it goes.
    if (dek && target && (target.team || workspace?.team)) {
      const progress = toast.loading(`Moving "${project.name}"...`);
      try {
        await moveProject(dek, project, { id: target.id, team: !!target.team }, (done, total) =>
          toast.loading(`Encrypting ${done} of ${total} versions for ${target.name}...`, { id: progress }),
        );
        await reload();
        toast.success(`Moved "${project.name}" to ${target.name}`, { id: progress });
      } catch (e) {
        toast.error(e instanceof Error ? e.message : String(e), { id: progress });
      }
      return;
    }
    try {
      await run(api.updateProject(project.id, { workspaceId }));
      const dest = workspaces.find((w) => w.id === workspaceId);
      toast.success(`Moved "${project.name}" to ${dest?.name ?? "workspace"}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
  }
  function openCompareEnvironments(project: ProjectNode) {
    setComparingProject(project);
  }

  function openNewFile(project: ProjectNode) {
    if (!workspace) return;
    const ws = workspace;
    const taken = project.files.map((f) => f.name);
    setNameDialog({
      title: `New file in ${project.name}`,
      action: "Create file",
      label: "File name",
      initial: "",
      // The stack tunes these quietly; it is changed in project settings.
      suggestNames: suggestedEnvFileNames(project.framework).filter(
        (s) => !taken.includes(s.name),
      ),
      taken,
      // No environment: the name implies it, and the file's menu overrides.
      submit: async ({ name }) => {
        const { id } = await api.createFile(project.id, name, null);
        await reload();
        openFileTab({
          id,
          name,
          projectId: project.id,
          project: project.name,
          workspace: ws.name,
          environment: null,
        });
      },
    });
  }
  // File management works on any file (sidebar right-click), not just the
  // active one; open tabs and the selection follow via the sync effect.
  function openRenameFile(file: { id: string; name: string }) {
    setNameDialog({
      title: "Rename file",
      label: "File name",
      initial: file.name,
      submit: async ({ name }) => {
        await api.renameFile(file.id, name);
        await reload();
        setSelected((sel) => (sel?.id === file.id ? { ...sel, name } : sel));
      },
    });
  }
  function openDeleteFile(file: { id: string; name: string }) {
    setPendingDelete({
      kind: "file",
      id: file.id,
      name: file.name,
      run: () => api.deleteFile(file.id),
    });
  }

  async function setFileEnvironment(
    file: { id: string },
    environment: Environment | null,
  ) {
    try {
      await api.setFileEnvironment(file.id, environment);
      await reload();
      setSelected((sel) =>
        sel?.id === file.id ? { ...sel, environment } : sel,
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
  }

  function openCustomEnvironment(file: EnvFileNode) {
    setNameDialog({
      title: "Custom environment",
      label: "Environment label",
      initial:
        file.environment && !isPresetEnvironment(file.environment)
          ? file.environment
          : "",
      submit: async ({ name }) => {
        const environment = normalizeEnvironment(name);
        if (!environment) {
          toast.error(
            "Labels are letters, numbers, spaces, dots, or dashes (max 32).",
          );
          return;
        }
        await setFileEnvironment(file, environment);
      },
    });
  }

  const teamAdmin = !!workspace?.team && isAdmin(workspace.team.role);
  // Members of a team use its projects; owners and admins reshape them.
  const canManageWorkspace = !workspace?.team || teamAdmin;
  const canMoveProjects = workspaces.length > 1 && (!workspace?.team || teamAdmin);
  useEffect(() => {
    if (!teamAdmin || !workspace || membersOpen || !dek) return;
    let cancelled = false;
    const ws = workspace;
    (async () => {
      // An admin's browser is the only thing that can rotate or wrap, so it
      // does what is owed when the team opens: rotate keys someone who left
      // could open (design 8.5), and give keys to people whose fingerprints
      // this admin already checked. Only unverified people are left waiting.
      const first = await getPending(ws.id);
      if (first.rotationDue.workspace || first.rotationDue.envKeys.length) {
        await rotateDueKeys(dek, ws.id);
        if (!cancelled) toast.info(`Rotated ${ws.name}'s keys`, { description: "Someone who could open them has left." });
      }
      await giveAccessToVerified(dek, ws.id).catch(() => 0);
      const pending = await getPending(ws.id);
      if (!cancelled) setWaitingCount(new Set([...pending.admins, ...pending.grants].map((t) => t.userId)).size);
    })().catch(() => {});
    return () => {
      cancelled = true;
      setWaitingCount(0);
    };
  }, [teamAdmin, workspace, membersOpen, dek]);

  function openNewTeam() {
    guardDirty(() => setNameDialog({
      title: "New team",
      label: "Team name",
      initial: "",
      withIcon: { initial: null },
      submit: async ({ name, icon }) => {
        if (!dek) throw new Error("Unlock the vault first.");
        const { id } = await createTeam(dek, name, icon);
        await reload();
        // By id; the address bar then settles on its name.
        navigate(`/${id}`);
        setSelected(null);
      },
    }), { verb: "Creating a team", confirmLabel: "Discard and continue" });
  }

  const currentProject = selected
    ? (projects.find((p) => p.files.some((f) => f.id === selected.id)) ?? null)
    : null;

  return (
    <SidebarProvider
      defaultOpen
      className={cn(animateIn && "klef-screen", "h-svh overflow-hidden")}
    >
      <AppSidebar
        loading={loading}
        header={
          loading ? (
            <WorkspaceSwitcherSkeleton />
          ) : (
            <WorkspaceSwitcher
              workspaces={workspaces}
              workspace={workspace}
              onPick={pickWorkspace}
              onNew={openNewWorkspace}
              onNewTeam={openNewTeam}
              onMembers={workspace?.team ? () => setSettingsTab("members") : undefined}
              onOpenSettings={() => setSettingsTab("workspace")}
            />
          )
        }
        footer={
          <>
            <UserMenu
              name={name}
              email={email}
              image={image}
              onOpenSettings={setSettingsTab}
              onLock={requestLock}
              onSendSecret={() => setSendOpen(true)}
              beforeSignOut={(proceed) =>
                guardDirty(proceed, {
                  verb: "Signing out",
                  confirmLabel: "Sign out and discard",
                })
              }
            />
            <LockButton lock={requestLock} />
          </>
        }
        projects={projects}
        selectedFileId={selected?.id ?? null}
        // While loading, the overview is only active if no file is about
        // to be restored over it (the skeleton draws the same).
        overviewActive={!selected && !(loading && layoutHint.fileOpen)}
        canMoveProjects={canMoveProjects}
        teamFiles={!!workspace?.team}
        canManage={canManageWorkspace}
        onShowOverview={() => setSelected(null)}
        onOpenPalette={openPalette}
        onSelectFile={selectFile}
        onNewProject={openNewProject}
        onNewFile={openNewFile}
        onRenameFile={openRenameFile}
        onDeleteFile={openDeleteFile}
        onSetEnvironment={(file, env) => void setFileEnvironment(file, env)}
        onCustomEnvironment={openCustomEnvironment}
        onEditProject={openEditProject}
        onMoveProject={openMoveProject}
        onCompareEnvironments={openCompareEnvironments}
        onDeleteProject={openDeleteProject}
        onCopyAgentPrompt={copyAgentPrompt}
      />

      <SidebarInset className="min-h-0 overflow-hidden">
        <VaultBanner
          waitingCount={membersOpen ? 0 : waitingCount}
          workspaceName={workspace?.name}
          recoveryConfirmed={recoveryConfirmed}
          unlockPasskeys={passkeyWraps.length}
          onReviewMembers={() => setSettingsTab("members")}
          onOpenSecurity={(section) => {
            setSettingsTab("security");
            scrollToSettingsSection(section);
          }}
        />

        {/* Where you are, not how to get elsewhere: navigation lives in the
            sidebar. The file crumb still switches between the project's
            files, the one jump that's handy without leaving the editor. */}
        <header className="flex h-11 w-full shrink-0 items-center gap-1 border-b px-2 sm:px-3">
          {/* Mobile drill-down: a back arrow replaces the sheet trigger while
              a file is open. after:-inset-2 grows the hit area to ~44px. */}
          {selected && (
            <IconButton
              label="Back to projects"
              side="bottom"
              onClick={() => setSelected(null)}
              className="relative after:absolute after:-inset-2 sm:hidden"
            >
              <ChevronLeft />
            </IconButton>
          )}
          <Tooltip>
            <TooltipTrigger
              render={
                <SidebarTrigger
                  className={cn(
                    "text-muted-foreground",
                    selected && "max-sm:hidden",
                  )}
                />
              }
            />
            <TooltipContent className="flex items-center gap-2">
              Toggle sidebar
              <ShortcutKeys id="sidebar" />
            </TooltipContent>
          </Tooltip>
          {/* Splits the panel control from where you are. Hidden with the
              toggle on phones while a file is open. */}
          <span
            aria-hidden="true"
            className={cn("bg-border mx-1 h-4 w-px shrink-0", selected && "max-sm:hidden")}
          />

          <nav
            aria-label="Breadcrumb"
            className="flex min-w-0 items-center gap-0.5 text-sm"
          >
            <button
              type="button"
              onClick={() => setSelected(null)}
              aria-current={selected ? undefined : "page"}
              className={cn(
                "hover:bg-muted text-muted-foreground hover:text-foreground focus-ring flex h-7 min-w-0 items-center gap-1.5 rounded-md px-1.5 transition-interactive",
                !selected && "text-foreground font-medium",
                selected && "max-sm:hidden",
              )}
            >
              {loading ? (
                <>
                  <Skeleton className="size-4 shrink-0 rounded-sm" />
                  <SkeletonText className="w-24" />
                </>
              ) : (
                <>
                  <WorkspaceIcon workspace={workspace} />
                  <span className="truncate">{workspace?.name ?? "Workspace"}</span>
                </>
              )}
            </button>
            {!selected && loading && layoutHint.fileOpen && <FileCrumbsSkeleton />}
            {selected && currentProject && (
              <>
                <Crumb className="max-sm:hidden" />
                <button
                  type="button"
                  onClick={() => showProject(currentProject)}
                  className="hover:bg-muted text-muted-foreground hover:text-foreground focus-ring flex h-7 min-w-0 items-center gap-1.5 rounded-md px-1.5 transition-interactive max-sm:hidden"
                >
                  <ProjectIcon project={currentProject} size="sm" />
                  <span className="max-w-40 truncate">
                    {currentProject.name}
                  </span>
                </button>
                <Crumb className="max-sm:hidden" />
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-current="page"
                        className="min-w-0 gap-1.5 px-1.5"
                      />
                    }
                  >
                    <span className="truncate font-mono text-xs">
                      {selected.name}
                    </span>
                    {envTag(selected.name, selected.environment) && (
                      <span className="text-muted-foreground shrink-0 text-xs">
                        {envTag(selected.name, selected.environment)}
                      </span>
                    )}
                    <ChevronsUpDown className="text-muted-foreground size-3 shrink-0" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="min-w-56">
                    {currentProject.files.map((f) => (
                      <DropdownMenuItem
                        key={f.id}
                        className="font-mono text-xs"
                        onClick={() => selectFile(currentProject, f)}
                      >
                        <FileText />
                        <span className="truncate">{f.name}</span>
                        <span className="ml-auto flex items-center gap-1.5">
                          {envTag(f.name, f.environment) && (
                            <span className="text-muted-foreground font-sans">
                              {envTag(f.name, f.environment)}
                            </span>
                          )}
                          {f.id === selected.id && <Check className="size-4" />}
                        </span>
                      </DropdownMenuItem>
                    ))}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onClick={() => openNewFile(currentProject)}
                    >
                      <Plus />
                      New file
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </>
            )}
          </nav>

          {/* The sidebar's search is a sheet away on phones. */}
          <IconButton
            label="Search"
            side="bottom"
            className="text-muted-foreground relative ml-auto after:absolute after:-inset-1.5 md:hidden"
            onClick={() => setPaletteOpen(true)}
          >
            <Search />
          </IconButton>
        </header>

        {error && (
          <p className="text-destructive px-4 py-2 text-sm">{error}</p>
        )}

        {/* The strip belongs to the file area; the overview stands alone.
            Tabs (and their drafts) survive hidden and return with any file. */}
        {openFiles.length > 0 && selected && (
          <FileTabs
            files={openFiles}
            projectOf={(id) =>
              projects.find((p) => p.files.some((f) => f.id === id))
            }
            activeId={selected.id}
            dirtyIds={dirtyIds}
            onSelect={setSelected}
            onClose={closeFileTabs}
            onReorder={(from, to) =>
              setOpenFiles((prev) => moveTab(prev, from, to))
            }
          />
        )}

        <div className="flex flex-1 flex-col overflow-y-auto">
          {/* Every open file keeps its pane (and draft) mounted; only the
              active one is visible. The overview renders when no tab is
              active, with the strip still up top. */}
          {openFiles.map((f) => (
            <div
              key={f.id}
              className={cn(
                "flex min-h-0 flex-1 flex-col",
                selected?.id !== f.id && "hidden",
              )}
            >
              {f.access === "none" ? (
                <NoAccessPane file={f} />
              ) : (
                <FilePane
                  file={f}
                  instantSkeleton={restoredIds.current.has(f.id)}
                  onSaved={reload}
                  onGone={reload}
                  onDirtyChange={(dirty) => markDirty(f.id, dirty)}
                  ask={ask?.fileId === f.id ? ask : undefined}
                  onAskDone={() => setSearchParams({}, { replace: true })}
                />
              )}
            </div>
          ))}
          {selected ? null : loading ? (
            <div aria-busy="true" className="flex flex-1 flex-col">
              <LoadingStatus>Loading projects</LoadingStatus>
              <ContentSkeleton hint={layoutHint} />
            </div>
          ) : !workspace ? (
            // Unreachable through normal flows (setup seeds a workspace and
            // the last one can't be deleted); kept for legacy accounts.
            <NextStep
              icon={<Boxes />}
              title="Create a workspace"
              description="Your vault needs a workspace to hold projects."
              actionLabel="New workspace"
              onAction={openNewWorkspace}
            />
          ) : projects.length === 0 && !canManageWorkspace ? (
            // A member of a team that has no projects yet: nothing to do here
            // until an admin adds one.
            <NextStep
              icon={<FolderPlus />}
              title="No projects yet"
              description="A team admin adds them."
            />
          ) : projects.length === 0 ? (
            <NextStep
              icon={<FolderPlus />}
              title="Create your first project"
              description="A project holds the env files for one app or service."
              actionLabel="New project"
              onAction={openNewProject}
              preview={<ProjectPreview />}
            />
          ) : (
            <ProjectsOverview
              workspaceName={workspace.name}
              projects={projects}
              onSelectFile={selectFile}
              onNewFile={openNewFile}
              onNewProject={openNewProject}
              onEditProject={openEditProject}
              onMoveProject={canMoveProjects ? openMoveProject : null}
              onCompareEnvironments={openCompareEnvironments}
              onDeleteProject={openDeleteProject}
              onCopyAgentPrompt={copyAgentPrompt}
              canManage={canManageWorkspace}
            />
          )}
        </div>
      </SidebarInset>

      <CommandPalette
        open={paletteOpen}
        onOpenChange={(open) => {
          setPaletteOpen(open);
          if (!open) setPaletteSeed("");
        }}
        initialQuery={paletteSeed}
        workspaces={workspaces}
        workspace={workspace}
        selectedFileId={selected?.id ?? null}
        // Key rows can point into another workspace; this opens them there.
        onSelectFile={openFoundFile}
        onShowProject={showProject}
        onPickWorkspace={pickWorkspace}
        onNewFile={openNewFile}
        onNewProject={openNewProject}
        onNewWorkspace={openNewWorkspace}
        onNewTeam={openNewTeam}
        onMembers={workspace?.team ? () => setSettingsTab("members") : undefined}
        onSendSecret={() => setSendOpen(true)}
        onCompareEnvironments={openCompareEnvironments}
        onShowShortcuts={() => setShortcutsOpen(true)}
        onLock={requestLock}
        onOpenSettings={setSettingsTab}
      />
      <ShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />

      <SettingsDialog
        open={settingsTab !== null}
        onOpenChange={(open) => !open && setSettingsTab(null)}
        tab={settingsTab ?? "profile"}
        onTabChange={setSettingsTab}
        name={name}
        email={email}
        image={image}
        workspace={workspace}
        workspaces={workspaces}
        deleteWorkspaceBlock={
          workspace ? workspaceDeleteBlock(workspace, workspaces) : null
        }
        onRenameWorkspace={async (newName) => {
          if (!workspace) return;
          await run(api.renameWorkspace(workspace.id, newName));
          // Keep the address bar on this workspace under its new slug.
          navigate(
            workspacePath({ ...workspace, name: newName.trim() }, workspaces),
            { replace: true },
          );
        }}
        onUpdateWorkspaceIcon={async (icon) => {
          if (!workspace) return;
          await run(api.updateWorkspace(workspace.id, { icon }));
        }}
        onRequestDeleteWorkspace={openDeleteWorkspace}
        onMembersChanged={() => void reload()}
      />

      <NameDialogView
        dialog={nameDialog}
        onClose={() => setNameDialog(null)}
      />

      <MoveProjectDialog
        project={movingProject}
        workspaces={workspaces}
        currentWorkspaceId={workspace?.id ?? null}
        onClose={() => setMovingProject(null)}
        onMove={moveProjectTo}
      />

      <CompareEnvironmentsDialog
        project={comparingProject}
        onClose={() => setComparingProject(null)}
      />

      <SendSecretDialog open={sendOpen} onClose={() => setSendOpen(false)} />

      <DeleteDialog
        pending={pendingDelete}
        onCancel={() => setPendingDelete(null)}
        onConfirm={(pd) => {
          setPendingDelete(null);
          setSelected(null);
          void run(pd.run());
        }}
      />
      <DiscardDialog
        pending={pendingDiscard}
        onCancel={() => setPendingDiscard(null)}
        onConfirm={(pd) => {
          setPendingDiscard(null);
          pd.run();
        }}
      />
    </SidebarProvider>
  );
}

function Crumb({ className }: { className?: string }) {
  return (
    <ChevronRight
      className={cn("text-muted-foreground size-3.5 shrink-0", className)}
      aria-hidden="true"
    />
  );
}

// Open tabs persist per workspace, on this device only.
const tabsKey = (workspaceId: string) => `klef.open-tabs.${workspaceId}`;

function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStored(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private mode or blocked storage: tabs just won't survive a reload.
  }
}

