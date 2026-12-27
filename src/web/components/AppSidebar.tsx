import { useEffect, useState, type ReactNode } from "react";
import {
  Bot,
  ChevronRight,
  Columns3,
  FilePlus2,
  FolderInput,
  Layers,
  LayoutGrid,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { cn } from "../lib/utils.ts";
import {
  type EnvFileNode,
  type Environment,
  type ProjectNode,
} from "../../shared/api-types.ts";
import { envTag, environmentChoices } from "../lib/env-meta.ts";
import { shortcutText } from "../lib/shortcuts.ts";
import { ProjectIcon } from "./ProjectIcon.tsx";
import { FileCountBadge } from "./FileCountBadge.tsx";
import { FRAMEWORK_LABELS } from "../lib/env-file-names.ts";
import { ProjectTreeSkeleton } from "./skeletons.tsx";
import { readLayoutHint, rememberLayout, treeHint } from "../lib/layout-hint.ts";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "./ui/context-menu.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu.tsx";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  useSidebar,
} from "./ui/sidebar.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip.tsx";

interface AppSidebarProps {
  /** Tree still loading; skeleton rows in the shape last seen here. */
  loading?: boolean;
  /** Workspace switcher, rendered at the top. */
  header: ReactNode;
  /** Account, lock and theme controls, pinned to the bottom. */
  footer: ReactNode;
  projects: ProjectNode[];
  selectedFileId: string | null;
  /** True on the workspace overview (no file open). */
  overviewActive: boolean;
  /** Moving is only offered when there is another workspace to move to. */
  canMoveProjects: boolean;
  /** The workspace is a team: a file with versions keeps its environment there. */
  teamFiles?: boolean;
  /**
   * False for a team member who is not an admin: they use projects but do
   * not reshape them, so project and file management is not offered.
   */
  canManage?: boolean;
  onShowOverview: () => void;
  onOpenPalette: () => void;
  onSelectFile: (project: ProjectNode, file: EnvFileNode) => void;
  onNewProject: () => void;
  onNewFile: (project: ProjectNode) => void;
  onRenameFile: (file: EnvFileNode) => void;
  onDeleteFile: (file: EnvFileNode) => void;
  onSetEnvironment: (file: EnvFileNode, env: Environment | null) => void;
  /** Opens the dialog for typing a custom environment label. */
  onCustomEnvironment: (file: EnvFileNode) => void;
  onEditProject: (project: ProjectNode) => void;
  onMoveProject: (project: ProjectNode) => void;
  onCompareEnvironments: (project: ProjectNode) => void;
  onDeleteProject: (project: ProjectNode) => void;
  /** Copies a prompt that has a coding agent set a repo up with the project. */
  onCopyAgentPrompt: (project: ProjectNode) => void;
}

// Which projects are expanded survives reloads on this device. Storage can be
// unavailable (private mode, tests); the tree then just starts collapsed.
const EXPANDED_KEY = "klef-sidebar-expanded";

function readExpanded(): Set<string> {
  try {
    const raw = localStorage.getItem(EXPANDED_KEY);
    const ids: unknown = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(ids) ? ids.filter((x) => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}

function writeExpanded(ids: ReadonlySet<string>) {
  try {
    localStorage.setItem(EXPANDED_KEY, JSON.stringify([...ids]));
  } catch {
    // Still holds for this session via state.
  }
}

/**
 * The one navigation surface (Linear-style): workspace switcher, search, the
 * overview, and every project as a collapsible row with its files beneath.
 * The content header only shows where you are; moving around happens here.
 * On phones the same tree opens as a sheet.
 */
export function AppSidebar({
  loading = false,
  header,
  footer,
  projects,
  selectedFileId,
  overviewActive,
  canMoveProjects,
  teamFiles = false,
  canManage = true,
  onShowOverview,
  onOpenPalette,
  onSelectFile,
  onNewProject,
  onNewFile,
  onRenameFile,
  onDeleteFile,
  onSetEnvironment,
  onCustomEnvironment,
  onEditProject,
  onMoveProject,
  onCompareEnvironments,
  onDeleteProject,
  onCopyAgentPrompt,
}: AppSidebarProps) {
  const { setOpenMobile } = useSidebar();
  const [expanded, setExpanded] = useState<Set<string>>(readExpanded);
  const [hint] = useState(readLayoutHint);

  // Remember the tree's shape for the next load's skeleton.
  useEffect(() => {
    if (!loading) rememberLayout(treeHint(projects, expanded));
  }, [loading, projects, expanded]);

  // Opening a file from anywhere (palette, tabs, overview) reveals it here.
  const selectedProjectId = selectedFileId
    ? (projects.find((p) => p.files.some((f) => f.id === selectedFileId))?.id ??
      null)
    : null;
  useEffect(() => {
    if (!selectedProjectId) return;
    setExpanded((prev) => {
      if (prev.has(selectedProjectId)) return prev;
      const next = new Set(prev).add(selectedProjectId);
      writeExpanded(next);
      return next;
    });
  }, [selectedProjectId]);

  function toggle(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      writeExpanded(next);
      return next;
    });
  }

  // On mobile the sidebar is a sheet; close it once a choice is made.
  function act(fn: () => void) {
    fn();
    setOpenMobile(false);
  }

  return (
    <Sidebar variant="inset" collapsible="offcanvas">
      <SidebarHeader className="gap-2 pb-1">
        {header}
        {/* Styled as a search field, not a nav row: it opens the command
            menu, the one place searching happens (# in it for key names). */}
        <button
          type="button"
          onClick={() => act(onOpenPalette)}
          className="bg-background text-muted-foreground hover:text-foreground hover:border-foreground/20 focus-ring flex h-8 w-full items-center gap-2 rounded-lg border px-2 text-sm shadow-raised transition-interactive"
        >
          <Search className="size-3.5 shrink-0" />
          <span>Search</span>
          <span className="ml-auto text-xs tracking-wide max-sm:hidden">
            {shortcutText("palette")}
          </span>
        </button>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              isActive={overviewActive}
              onClick={() => act(onShowOverview)}
            >
              <LayoutGrid />
              <span>All projects</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent>
        {/* 12px between the fixed navigation above and the tree: enough to
            read as a new section without a rule. */}
        <SidebarGroup className="pt-3">
          <SidebarGroupLabel>Projects</SidebarGroupLabel>
          {canManage && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <SidebarGroupAction
                    // Centred on the label, which the group's pt-3 moved
                    // down; 24px square so it is a real target.
                    className="top-3.5 w-6"
                    aria-label="New project"
                    onClick={() => act(onNewProject)}
                  />
                }
              >
                <Plus />
              </TooltipTrigger>
              <TooltipContent>New project</TooltipContent>
            </Tooltip>
          )}
          <SidebarGroupContent>
            <SidebarMenu aria-busy={loading || undefined}>
              {loading
                ? <ProjectTreeSkeleton hint={hint} />
                : projects.map((project) => {
                    const open = expanded.has(project.id);
                    return (
                      <SidebarMenuItem key={project.id}>
                        <SidebarMenuButton
                          aria-expanded={open}
                          onClick={() => toggle(project.id)}
                          className="group/project pl-1 pointer-fine:pr-2!"
                        >
                          {/* Always visible: a tree you can only discover by
                              hovering reads as broken on touch and jumps. */}
                          <ChevronRight
                            className={cn(
                              "text-muted-foreground size-3.5! shrink-0 transition-[rotate] duration-(--duration-fast)",
                              open && "rotate-90",
                            )}
                          />
                          <span
                            className="flex size-4 shrink-0 items-center justify-center"
                            title={project.framework ? FRAMEWORK_LABELS[project.framework] : undefined}
                          >
                            <ProjectIcon project={project} size="sm" />
                          </span>
                          <span className="truncate">{project.name}</span>
                          {/* With a mouse the ⋯ takes the count's place while
                              the row is pointed at or focused; on touch both
                              show. */}
                          <FileCountBadge
                            count={project.files.length}
                            className="ml-auto pointer-fine:pr-0.5 pointer-fine:group-hover/project:opacity-0 pointer-fine:group-focus-visible/project:opacity-0 pointer-fine:group-has-[>[data-sidebar=menu-action]:is(:hover,:focus-visible,[aria-expanded=true])]/menu-item:opacity-0"
                          />
                        </SidebarMenuButton>
                        <ProjectMenu
                          project={project}
                          canManage={canManage}
                          canMove={canMoveProjects}
                          onNewFile={() => act(() => onNewFile(project))}
                          onEdit={() => act(() => onEditProject(project))}
                          onMove={() => act(() => onMoveProject(project))}
                          onCompare={() =>
                            act(() => onCompareEnvironments(project))
                          }
                          onDelete={() => act(() => onDeleteProject(project))}
                          onCopyAgentPrompt={() => act(() => onCopyAgentPrompt(project))}
                        />
                        {open && (
                          <SidebarMenuSub>
                            {project.files.map((file) => {
                              const active = file.id === selectedFileId;
                              const menu = (parts: FileMenuParts) => (
                                <FileMenuItems
                                  parts={parts}
                                  file={file}
                                  locked={teamFiles && file.currentVersionId !== null}
                                  onRename={() => act(() => onRenameFile(file))}
                                  onSetEnvironment={(env) => onSetEnvironment(file, env)}
                                  onCustomEnvironment={() => act(() => onCustomEnvironment(file))}
                                  onDelete={() => act(() => onDeleteFile(file))}
                                />
                              );
                              return (
                              <SidebarMenuSubItem key={file.id}>
                                {/* The row opens the file. Right-click manages
                                    any file in place, and the open file shows
                                    a ⋯ with the same menu, so it never hides
                                    behind a right-click. */}
                                <ContextMenu>
                                  <ContextMenuTrigger
                                    render={
                                      <SidebarMenuSubButton
                                        render={<button type="button" />}
                                        isActive={active}
                                        className={cn("w-full font-mono text-xs", active && canManage && "pr-8")}
                                        onClick={() =>
                                          act(() => onSelectFile(project, file))
                                        }
                                      />
                                    }
                                  >
                                    <span className="truncate">
                                      {file.name}
                                    </span>
                                    {/* Only when the name doesn't already say
                                        it: .env.production needs no tag. */}
                                    {envTag(file.name, file.environment) && (
                                      <span className="text-muted-foreground ml-auto shrink-0 font-sans text-xs">
                                        {envTag(file.name, file.environment)}
                                      </span>
                                    )}
                                  </ContextMenuTrigger>
                                  {canManage && (
                                    <ContextMenuContent className="min-w-44">
                                      {menu(CONTEXT_PARTS)}
                                    </ContextMenuContent>
                                  )}
                                </ContextMenu>
                                {active && canManage && (
                                  <DropdownMenu>
                                    <Tooltip>
                                      <TooltipTrigger
                                        render={
                                          <DropdownMenuTrigger
                                            render={
                                              <button
                                                type="button"
                                                aria-label={`Actions for ${file.name}`}
                                                className="text-muted-foreground hover:text-sidebar-accent-foreground aria-expanded:text-sidebar-accent-foreground focus-ring-inset absolute top-0.5 right-0.5 flex size-6 items-center justify-center rounded-md transition-colors"
                                              />
                                            }
                                          />
                                        }
                                      >
                                        <MoreHorizontal className="size-4" />
                                      </TooltipTrigger>
                                      <TooltipContent side="right">File actions</TooltipContent>
                                    </Tooltip>
                                    <DropdownMenuContent side="right" align="start" className="w-auto min-w-44 whitespace-nowrap">
                                      {menu(DROPDOWN_PARTS)}
                                    </DropdownMenuContent>
                                  </DropdownMenu>
                                )}
                              </SidebarMenuSubItem>
                              );
                            })}
                            {/* Only an empty project gets a row for it: under
                                every project it was noise, and the project's
                                ⋯ menu already has New file. */}
                            {project.files.length === 0 && (
                              <SidebarMenuSubItem>
                                <SidebarMenuSubButton
                                  render={<button type="button" />}
                                  className="text-muted-foreground w-full text-xs"
                                  onClick={() => act(() => onNewFile(project))}
                                >
                                  <Plus className="text-muted-foreground! size-3.5!" />
                                  <span>New file</span>
                                </SidebarMenuSubButton>
                              </SidebarMenuSubItem>
                            )}
                          </SidebarMenuSub>
                        )}
                      </SidebarMenuItem>
                    );
                  })}
              {!loading && projects.length === 0 && canManage && (
                <SidebarMenuItem>
                  <SidebarMenuButton
                    className="text-muted-foreground"
                    onClick={() => act(onNewProject)}
                  >
                    <Plus />
                    <span>New project</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              )}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter className="flex-row items-center gap-2">
        {footer}
      </SidebarFooter>
    </Sidebar>
  );
}

// The file menu's Environment submenu: the trigger says what the file
// stands for, and the submenu has one check on it (see environmentChoices).
// A team file with versions keeps its environment: each one has its own
// key, and moving a file's history between keys is not built yet.
function EnvironmentSubmenu({
  parts: P,
  file,
  locked,
  onSet,
  onCustom,
}: {
  parts: FileMenuParts;
  file: EnvFileNode;
  locked: boolean;
  onSet: (env: Environment | null) => void;
  onCustom: () => void;
}) {
  const { current, choices, custom } = environmentChoices(file.name, file.environment);
  // Radio items keep the check in one column; "from name" sits in its own.
  const checkedKey = custom ? `custom:${custom}` : (choices.find((c) => c.checked)?.label ?? "");
  return (
    <P.Sub>
      <P.SubTrigger className="[&>svg:last-child]:ml-0">
        <Layers />
        Environment
        <span className="text-muted-foreground ml-auto pl-4 text-xs">{current ?? "None"}</span>
      </P.SubTrigger>
      <P.SubContent className="min-w-48">
        {locked ? (
          // Said in place: a disabled row would give no reason.
          <P.Item disabled className="max-w-60 text-xs text-pretty data-disabled:opacity-100">
            <span className="text-muted-foreground">A shared file keeps its environment once it has versions.</span>
          </P.Item>
        ) : (
          <>
            <P.RadioGroup
              value={checkedKey}
              onValueChange={(key) => {
                const choice = choices.find((c) => c.label === key);
                if (choice) onSet(choice.value as Environment | null);
              }}
            >
              {choices.map((c) => (
                <P.RadioItem key={c.label} value={c.label}>
                  {c.label}
                  {c.fromName && <span className="text-muted-foreground ml-auto pl-4 text-xs">from name</span>}
                </P.RadioItem>
              ))}
              {custom && <P.RadioItem value={`custom:${custom}`}>{custom}</P.RadioItem>}
            </P.RadioGroup>
            <P.Separator />
            <P.Item onClick={onCustom}>Custom...</P.Item>
          </>
        )}
      </P.SubContent>
    </P.Sub>
  );
}

// The file menu is the same in two shells: the right-click menu on any file
// row and the ⋯ on the open one. Both are Base UI Menu parts underneath, so
// one list of items renders in either.
const CONTEXT_PARTS = {
  Item: ContextMenuItem,
  Sub: ContextMenuSub,
  SubTrigger: ContextMenuSubTrigger,
  SubContent: ContextMenuSubContent,
  RadioGroup: ContextMenuRadioGroup,
  RadioItem: ContextMenuRadioItem,
  Separator: ContextMenuSeparator,
};
type FileMenuParts = typeof CONTEXT_PARTS;
const DROPDOWN_PARTS: FileMenuParts = {
  Item: DropdownMenuItem,
  Sub: DropdownMenuSub,
  SubTrigger: DropdownMenuSubTrigger,
  SubContent: DropdownMenuSubContent,
  RadioGroup: DropdownMenuRadioGroup,
  RadioItem: DropdownMenuRadioItem,
  Separator: DropdownMenuSeparator,
};

function FileMenuItems({
  parts: P,
  file,
  locked,
  onRename,
  onSetEnvironment,
  onCustomEnvironment,
  onDelete,
}: {
  parts: FileMenuParts;
  file: EnvFileNode;
  locked: boolean;
  onRename: () => void;
  onSetEnvironment: (env: Environment | null) => void;
  onCustomEnvironment: () => void;
  onDelete: () => void;
}) {
  return (
    <>
      <P.Item onClick={onRename}>
        <Pencil />
        Rename
      </P.Item>
      <EnvironmentSubmenu
        parts={P}
        file={file}
        locked={locked}
        onSet={onSetEnvironment}
        onCustom={onCustomEnvironment}
      />
      <P.Separator />
      <P.Item variant="destructive" onClick={onDelete}>
        <Trash2 />
        Delete
      </P.Item>
    </>
  );
}

// Without canManage (a member who is not an admin) the menu keeps Compare,
// which reads, and Move when allowed; the rest changes the project.
function ProjectMenu({
  project,
  canManage,
  canMove,
  onNewFile,
  onEdit,
  onMove,
  onCompare,
  onDelete,
  onCopyAgentPrompt,
}: {
  project: ProjectNode;
  canManage: boolean;
  canMove: boolean;
  onNewFile: () => void;
  onEdit: () => void;
  onMove: () => void;
  onCompare: () => void;
  onDelete: () => void;
  onCopyAgentPrompt: () => void;
}) {
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger
          render={
            <DropdownMenuTrigger
              render={
                // Always there on touch, where nothing hovers; with a mouse it
                // shows on the row being pointed at. 24px, a real target.
                <SidebarMenuAction
                  aria-label={`Actions for ${project.name}`}
                  className="text-muted-foreground hover:text-sidebar-accent-foreground aria-expanded:text-sidebar-accent-foreground w-6 pointer-fine:not-[:hover,:focus-visible,[aria-expanded=true]]:opacity-0 pointer-fine:peer-hover/menu-button:opacity-100! pointer-fine:peer-focus-visible/menu-button:opacity-100!"
                />
              }
            />
          }
        >
          <MoreHorizontal />
        </TooltipTrigger>
        <TooltipContent side="right">Project actions</TooltipContent>
      </Tooltip>
      <DropdownMenuContent
        side="right"
        align="start"
        className="min-w-52 whitespace-nowrap"
      >
        {canManage && (
          <DropdownMenuItem onClick={onNewFile}>
            <FilePlus2 />
            New file
          </DropdownMenuItem>
        )}
        {canManage && (
          <DropdownMenuItem onClick={onEdit}>
            <Pencil />
            Edit project
          </DropdownMenuItem>
        )}
        {canMove && (
          <DropdownMenuItem onClick={onMove}>
            <FolderInput />
            Move to workspace
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onClick={onCompare}>
          <Columns3 />
          Compare environments
        </DropdownMenuItem>
        <DropdownMenuItem onClick={onCopyAgentPrompt}>
          <Bot />
          Copy agent prompt
        </DropdownMenuItem>
        {canManage && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onClick={onDelete}>
              <Trash2 />
              Delete project
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
