import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import {
  Bot,
  ChevronDown,
  ChevronsDownUp,
  ChevronsUpDown,
  Columns3,
  FilePlus2,
  FileText,
  FolderInput,
  Layers,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import type { EnvFileNode, ProjectNode } from "../../shared/api-types.ts";
import { FRAMEWORK_LABELS } from "../lib/env-file-names.ts";
import { rememberLayout } from "../lib/layout-hint.ts";
import { getRecentFileIds, recentFiles } from "../lib/recent-files.ts";
import { envTag } from "../lib/env-meta.ts";
import {
  buildOverviewGroups,
  DEFAULT_OVERVIEW_OPTIONS,
  setCollapsedGroups,
  setOverviewOptions,
  useCollapsedGroups,
  useOverviewOptions,
  type OverviewGroup,
  type OverviewGrouping,
  type OverviewOrdering,
} from "../lib/overview-view.ts";
import { cn } from "../lib/utils.ts";
import { ProjectIcon } from "./ProjectIcon.tsx";
import { Button } from "./ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu.tsx";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "./ui/input-group.tsx";
import { Kbd } from "./ui/kbd.tsx";
import { PageTitle } from "./ui/page-title.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover.tsx";
import { Switch } from "./ui/switch.tsx";
import { Segmented, SegmentedItem } from "./ui/segmented.tsx";
import { IconButton } from "./ui/icon-button.tsx";
import {
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "./ui/empty.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip.tsx";
import { isEditable } from "../lib/shortcuts.ts";

interface ProjectsOverviewProps {
  workspaceName: string;
  projects: ProjectNode[];
  onSelectFile: (project: ProjectNode, file: EnvFileNode) => void;
  onNewFile: (project: ProjectNode) => void;
  onNewProject: () => void;
  onEditProject: (project: ProjectNode) => void;
  /** Null when there is no other workspace to move to. */
  onMoveProject: ((project: ProjectNode) => void) | null;
  onCompareEnvironments: (project: ProjectNode) => void;
  onDeleteProject: (project: ProjectNode) => void;
  /** Copies a prompt that has a coding agent set a repo up with the project. */
  onCopyAgentPrompt: (project: ProjectNode) => void;
  /** False for a team member who is not an admin: no project management. */
  canManage?: boolean;
}

type ProjectActions = Pick<
  ProjectsOverviewProps,
  | "onNewFile"
  | "onEditProject"
  | "onMoveProject"
  | "onCompareEnvironments"
  | "onDeleteProject"
  | "onCopyAgentPrompt"
>;

const GROUPINGS: { value: OverviewGrouping; label: string }[] = [
  { value: "project", label: "Project" },
  { value: "environment", label: "Environment" },
  { value: "none", label: "None" },
];

const ORDERINGS: { value: OverviewOrdering; label: string }[] = [
  { value: "recent", label: "Recent" },
  { value: "name", label: "Name" },
  { value: "created", label: "Newest" },
];

// Rows the arrow keys walk: group toggles and file rows, in DOM order.
const NAV_ROW = "[data-nav-row]";

/**
 * The workspace home: the files opened last, then a card per project with its
 * files inside, side by side where there is room. Grouping by environment, or
 * not at all, makes each card a full-width list. Every row is one click (or
 * arrow + Enter) from the editor; `/` jumps to the filter.
 */
export function ProjectsOverview({
  workspaceName,
  projects,
  onSelectFile,
  onNewProject,
  canManage = true,
  ...actions
}: ProjectsOverviewProps) {
  const options = useOverviewOptions();
  const collapsed = useCollapsedGroups();
  const [query, setQuery] = useState("");
  const filterRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const groups = useMemo(
    () => buildOverviewGroups(projects, options, getRecentFileIds(), query),
    [projects, options, query],
  );
  const recent = useMemo(() => {
    const files = recentFiles(projects, getRecentFileIds());
    // One file is not a list to pick from.
    return files.length > 1 ? files : [];
  }, [projects]);
  // The loading skeleton leaves room for the row next time.
  useEffect(() => rememberLayout({ recent: recent.length }), [recent]);
  const fileCount = projects.reduce((n, p) => n + p.files.length, 0);
  const filtering = query.trim() !== "";
  const matchCount = groups.reduce((n, g) => n + g.rows.length, 0);
  // While filtering, every match shows: a folded group would hide results.
  const isCollapsed = (key: string) => !filtering && collapsed.includes(key);
  const allCollapsed =
    groups.length > 0 && groups.every((g) => collapsed.includes(g.key));
  const isDefault =
    options.grouping === DEFAULT_OVERVIEW_OPTIONS.grouping &&
    options.ordering === DEFAULT_OVERVIEW_OPTIONS.ordering &&
    options.showEmpty === DEFAULT_OVERVIEW_OPTIONS.showEmpty;

  function toggleGroup(key: string, open?: boolean) {
    const folded = collapsed.includes(key);
    if (open === !folded) return;
    setCollapsedGroups(
      folded ? collapsed.filter((k) => k !== key) : [...collapsed, key],
    );
  }

  // `/` focuses the filter from anywhere on the overview, like Linear.
  useEffect(() => {
    function onKey(e: globalThis.KeyboardEvent) {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      if (isEditable(e.target)) return;
      if (document.querySelector("[role=dialog]")) return;
      e.preventDefault();
      filterRef.current?.focus();
      filterRef.current?.select();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function focusRow(index: number) {
    const rows = listRef.current?.querySelectorAll<HTMLElement>(NAV_ROW);
    if (!rows || rows.length === 0) return;
    rows[Math.max(0, Math.min(rows.length - 1, index))]?.focus();
  }

  function onListKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const target = e.target as HTMLElement;
    if (!target.matches(NAV_ROW)) return;
    const rows = [
      ...(listRef.current?.querySelectorAll<HTMLElement>(NAV_ROW) ?? []),
    ];
    const at = rows.indexOf(target);
    const groupKey = target.dataset.groupKey;
    switch (e.key) {
      case "ArrowDown":
      case "j":
        e.preventDefault();
        focusRow(at + 1);
        break;
      case "ArrowUp":
      case "k":
        e.preventDefault();
        if (at === 0) filterRef.current?.focus();
        else focusRow(at - 1);
        break;
      case "Home":
        e.preventDefault();
        focusRow(0);
        break;
      case "End":
        e.preventDefault();
        focusRow(rows.length - 1);
        break;
      case "ArrowLeft":
        // On a header: fold. On a file: back up to its group's header.
        if (groupKey && target.dataset.header !== undefined) {
          e.preventDefault();
          toggleGroup(groupKey, false);
        } else if (groupKey) {
          e.preventDefault();
          listRef.current
            ?.querySelector<HTMLElement>(
              `[data-header][data-group-key="${CSS.escape(groupKey)}"]`,
            )
            ?.focus();
        }
        break;
      case "ArrowRight":
        if (groupKey && target.dataset.header !== undefined) {
          e.preventDefault();
          toggleGroup(groupKey, true);
        }
        break;
    }
  }

  return (
    // A container: the panel's width depends on the sidebar, not the
    // viewport, so the meta columns below answer to `@` sizes.
    <div className="@container flex w-full flex-1 flex-col">
      {/* What this is on the left; find and add on the right. In a
          narrow panel the filter takes a line of its own, and the lot
          scrolls away rather than holding on to a phone's screen. */}
      <div className="bg-background top-0 z-10 shrink-0 @2xl:sticky">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-2 gap-y-3 px-4 pt-5 pb-3 sm:px-6 @2xl:pt-7">
          <div className="mr-auto flex min-w-0 items-baseline gap-2.5">
            <PageTitle>
              <span className="sr-only">{workspaceName} </span>
              Projects
            </PageTitle>
            {/* Only while filtering: at rest the cards already say what is
                here, and a total repeated them. */}
            <span
              className="text-muted-foreground text-xs whitespace-nowrap tabular-nums"
              aria-live="polite"
            >
              {filtering &&
                `${matchCount} of ${fileCount} ${fileCount === 1 ? "file" : "files"}`}
            </span>
          </div>
          <InputGroup className="bg-muted-subtle hover:bg-muted has-[[data-slot=input-group-control]:focus-visible]:bg-background h-7 border-transparent @max-2xl:order-last @2xl:w-56">
            <InputGroupAddon>
              <Search className="size-3.5" />
            </InputGroupAddon>
            <InputGroupInput
              ref={filterRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  if (query) setQuery("");
                  else e.currentTarget.blur();
                } else if (e.key === "ArrowDown" || e.key === "Enter") {
                  e.preventDefault();
                  focusRow(0);
                }
              }}
              placeholder="Filter files and projects"
              aria-label="Filter files and projects"
              className="h-7"
            />
            <InputGroupAddon align="inline-end">
              {query ? (
                <InputGroupButton
                  size="icon-xs"
                  aria-label="Clear filter"
                  onClick={() => {
                    setQuery("");
                    filterRef.current?.focus();
                  }}
                >
                  <X />
                </InputGroupButton>
              ) : (
                <Kbd className="hidden @md:inline-flex">/</Kbd>
              )}
            </InputGroupAddon>
          </InputGroup>

          {canManage && (
            <Button size="sm" className="shrink-0" onClick={onNewProject}>
              <Plus />
              <span className="@max-md:sr-only">New project</span>
            </Button>
          )}
        </div>
      </div>

      {!filtering && recent.length > 0 && (
        <section
          aria-labelledby="overview-recent"
          className="mx-auto w-full max-w-6xl px-4 pt-2 pb-3 sm:px-6"
        >
          <h2 id="overview-recent" className="text-muted-foreground pb-2 text-xs font-medium">
            Recent
          </h2>
          {/* In a phone-width panel, one card with a line per file; a card
              each once there is room for two across. */}
          <ul className="bg-card shadow-raised flex flex-col gap-0.5 rounded-xl border p-1.5 @md:grid @md:grid-cols-2 @md:gap-3 @md:rounded-none @md:border-0 @md:bg-transparent @md:p-0 @md:shadow-none @3xl:grid-cols-4">
            {recent.map(({ project, file }) => (
              <li key={file.id} className="min-w-0">
                <button
                  type="button"
                  onClick={() => onSelectFile(project, file)}
                  className="@md:bg-card @md:shadow-raised flex h-11 w-full items-center gap-2.5 rounded-lg px-1.5 @md:h-auto @md:rounded-xl @md:border @md:p-2.5 hover:bg-muted @md:hover:border-foreground/20 @md:hover:bg-muted-subtle focus-ring text-left transition-interactive motion-safe:@md:active:scale-[0.98]"
                >
                  <IconTile project={project} />
                  <span className="flex min-w-0 flex-1 items-baseline justify-between gap-3 pr-1 @md:flex-col @md:items-stretch @md:gap-0 @md:pr-0">
                    <span className="max-w-full shrink-0 truncate font-mono text-xs">{file.name}</span>
                    <span className="text-muted-foreground min-w-0 truncate text-xs">{project.name}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* View sits with the list it changes, not in the toolbar between
          finding a file and adding a project. */}
      <div className="mx-auto flex w-full max-w-6xl items-center justify-between px-4 pt-1 sm:px-6">
        <h2 className="text-muted-foreground text-xs font-medium">
          {options.grouping === "project" ? "All projects" : "All files"}
        </h2>
        <Popover>
          <Tooltip>
            <TooltipTrigger
              render={
                <PopoverTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label="View options"
                      className="text-muted-foreground -mr-2"
                    />
                  }
                />
              }
            >
              <SlidersHorizontal />
              View
            </TooltipTrigger>
            <TooltipContent>View options</TooltipContent>
          </Tooltip>
          <PopoverContent align="end" className="flex flex-col">
            <div className="flex flex-col gap-3 p-3">
              <SegmentedField
                label="Grouping"
                value={options.grouping}
                options={GROUPINGS}
                onChange={(grouping) => setOverviewOptions({ grouping })}
              />
              <SegmentedField
                label="Ordering"
                value={options.ordering}
                options={ORDERINGS}
                onChange={(ordering) => setOverviewOptions({ ordering })}
              />
              <label
                className={cn(
                  "flex items-center justify-between gap-3 text-sm",
                  options.grouping !== "project" && "opacity-50",
                )}
              >
                Show empty projects
                <Switch
                  size="sm"
                  checked={options.showEmpty}
                  disabled={options.grouping !== "project"}
                  onCheckedChange={(showEmpty) =>
                    setOverviewOptions({ showEmpty })
                  }
                />
              </label>
            </div>
            {(groups.length > 1 || !isDefault) && (
              <div className="flex items-center justify-between border-t px-1.5 py-1.5">
                {groups.length > 1 ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-muted-foreground"
                    onClick={() =>
                      setCollapsedGroups(
                        allCollapsed
                          ? collapsed.filter(
                              (k) => !groups.some((g) => g.key === k),
                            )
                          : [...collapsed, ...groups.map((g) => g.key)],
                      )
                    }
                  >
                    {allCollapsed ? <ChevronsUpDown /> : <ChevronsDownUp />}
                    {allCollapsed ? "Expand all" : "Collapse all"}
                  </Button>
                ) : (
                  <span />
                )}
                {!isDefault && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-muted-foreground"
                    onClick={() => setOverviewOptions(DEFAULT_OVERVIEW_OPTIONS)}
                  >
                    Reset
                  </Button>
                )}
              </div>
            )}
          </PopoverContent>
        </Popover>
      </div>

      {groups.length === 0 ? (
        <Empty className="py-16">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Search />
            </EmptyMedia>
            <EmptyTitle>
              No files match{" "}
              <span className="font-mono text-xs">{query}</span>
            </EmptyTitle>
          </EmptyHeader>
          <EmptyContent>
            <Button variant="outline" size="sm" onClick={() => setQuery("")}>
              Clear filter
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        // Each group is a card with its files inside. Projects sit side by
        // side where there is room: a project is a handful of short names,
        // and a full-width row for each was mostly empty.
        <div
          ref={listRef}
          onKeyDown={onListKeyDown}
          className={cn(
            "mx-auto grid w-full max-w-6xl gap-3 px-4 pt-1 pb-8 sm:px-6",
            options.grouping === "project" && "@2xl:grid-cols-2 @5xl:grid-cols-3",
          )}
        >
          {groups.map((group) => (
            <Group
              key={group.key}
              group={group}
              grouping={options.grouping}
              collapsed={isCollapsed(group.key)}
              filtering={filtering}
              onToggle={() => toggleGroup(group.key)}
              onSelectFile={onSelectFile}
              actions={actions}
              canManage={canManage}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function Group({
  group,
  grouping,
  collapsed,
  filtering,
  onToggle,
  onSelectFile,
  actions,
  canManage,
}: {
  group: OverviewGroup;
  grouping: OverviewGrouping;
  collapsed: boolean;
  filtering: boolean;
  onToggle: () => void;
  onSelectFile: (project: ProjectNode, file: EnvFileNode) => void;
  actions: ProjectActions;
  canManage: boolean;
}) {
  const { project } = group;
  const bodyId = `group-${group.key.replace(/[^a-z0-9]/gi, "-")}`;
  return (
    // The project id is the scroll target for "go to project" (palette,
    // breadcrumb).
    <section
      id={project ? `project-${project.id}` : undefined}
      aria-label={group.label}
      className={cn(
        // A container of its own: a row's meta answers to the card's width.
        "bg-card shadow-raised @container min-w-0 overflow-hidden rounded-xl border",
        // Jumping to a project stops short of the sticky header.
        "scroll-mt-20 scroll-mb-4",
        // Cards in a row share a height; a folded one keeps its own.
        collapsed && "self-start",
      )}
    >
      {grouping !== "none" && (
        // One strip across the card, the fold target from edge to edge. The
        // actions lie on top of it, so pointing at them doesn't cut it short.
        <header className="relative">
          <h3>
          <button
            type="button"
            data-nav-row
            data-header
            data-group-key={group.key}
            aria-expanded={!collapsed}
            aria-controls={bodyId}
            onClick={onToggle}
            className={cn(
              "hover:bg-muted-subtle focus-ring-inset group/header flex h-12 w-full items-center gap-2.5 px-3 text-left transition-interactive",
              project && "pr-20",
              collapsed ? "rounded-xl" : "rounded-t-xl",
            )}
          >
            {project ? (
              // The stack is the icon's tooltip, not more row text.
              <IconTile project={project} />
            ) : (
              <span className="bg-muted-subtle text-muted-foreground flex size-8 shrink-0 items-center justify-center rounded-md">
                <Layers className="size-4" />
              </span>
            )}
            <span className="truncate text-sm font-medium">{group.label}</span>
            {/* Beside the name it folds. Quiet until the header is pointed at,
                but always there when the card is folded. */}
            <ChevronDown
              className={cn(
                "text-muted-foreground size-3.5 shrink-0 transition-[rotate,opacity] duration-(--duration-fast) ease-quick",
                collapsed
                  ? "-rotate-90"
                  : "pointer-fine:opacity-0 pointer-fine:group-hover/header:opacity-100 pointer-fine:group-focus-visible/header:opacity-100",
              )}
            />
          </button>
          </h3>
          {project && (
            <div className="absolute inset-y-0 right-2 flex items-center gap-0.5">
              {canManage && (
                <IconButton
                  size="icon-xs"
                  label={`New file in ${project.name}`}
                  className="text-muted-foreground max-sm:size-8"
                  onClick={() => actions.onNewFile(project)}
                >
                  <Plus />
                </IconButton>
              )}
              <ProjectMenu project={project} actions={actions} canManage={canManage} />
            </div>
          )}
        </header>
      )}

      {!collapsed && (
        <div id={bodyId} className={cn("p-1.5", grouping !== "none" && "border-t")}>
          {group.rows.length > 0 && (
            <ul className="flex flex-col gap-0.5">
              {group.rows.map(({ project: owner, file }) => (
                <li key={file.id}>
                  <FileRow
                    file={file}
                    project={owner}
                    groupKey={grouping === "none" ? undefined : group.key}
                    showProject={grouping !== "project"}
                    showEnvironment={grouping !== "environment"}
                    onSelect={() => onSelectFile(owner, file)}
                  />
                </li>
              ))}
            </ul>
          )}
          {/* An empty project says what to do next. Once it has files, adding
              one is the header's +, so the rows are only files. */}
          {project && canManage && group.rows.length === 0 && !filtering && (
              <button
                type="button"
                data-nav-row
                data-group-key={group.key}
                onClick={() => actions.onNewFile(project)}
                className="text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:bg-muted focus-ring-inset flex h-8 pointer-coarse:h-10 w-full items-center gap-2.5 rounded-lg px-1.5 text-left text-xs transition-interactive"
              >
                <span className="flex w-8 shrink-0 items-center justify-center">
                  <Plus className="size-3.5" />
                </span>
                Add the first file
              </button>
          )}
          {group.rows.length === 0 && !(project && canManage && !filtering) && (
            <p className="text-muted-foreground flex h-8 items-center px-1.5 text-xs">No files</p>
          )}
        </div>
      )}
    </section>
  );
}

function FileRow({
  file,
  project,
  groupKey,
  showProject,
  showEnvironment,
  onSelect,
}: {
  file: EnvFileNode;
  project: ProjectNode;
  groupKey: string | undefined;
  showProject: boolean;
  /** Off under environment grouping, where the header already says it. */
  showEnvironment: boolean;
  onSelect: () => void;
}) {
  const tag = showEnvironment ? envTag(file.name, file.environment) : null;
  const created = new Date(file.createdAt);
  return (
    <button
      type="button"
      data-nav-row
      data-group-key={groupKey}
      onClick={onSelect}
      className="hover:bg-muted focus-visible:bg-muted focus-ring-inset flex h-8 pointer-coarse:h-10 w-full items-center gap-2.5 rounded-lg pr-2.5 pl-1.5 text-left transition-interactive"
    >
      {/* As wide as the header's icon tile, so names share one left edge. */}
      <span className="flex w-8 shrink-0 items-center justify-center">
        <FileText className="text-muted-foreground size-3.5" />
      </span>
      <span className="flex min-w-0 flex-1 items-baseline gap-2">
        <span className="truncate font-mono text-xs">{file.name}</span>
        {file.access !== "none" && file.access !== "read" && file.currentVersionId === null && (
          <span className="text-muted-foreground shrink-0 text-xs">empty</span>
        )}
      </span>
      {/* Meta only where it says something: the project outside project
          grouping, the environment when the name doesn't, an empty file. */}
      {showProject && (
        <span className="text-muted-foreground flex min-w-0 shrink items-center gap-1.5 text-xs">
          <ProjectIcon project={project} size="sm" />
          <span className="hidden max-w-40 truncate @md:inline">
            {project.name}
          </span>
        </span>
      )}
      {tag && (
        <span
          title={tag}
          className="text-muted-foreground max-w-28 shrink-0 truncate text-xs @lg:max-w-40"
        >
          {tag}
        </span>
      )}
      {file.access === "none" ? (
        <span className="text-muted-foreground hidden shrink-0 text-xs @md:inline">
          No access
        </span>
      ) : file.access === "read" ? (
        <span className="text-muted-foreground hidden shrink-0 text-xs @md:inline">
          Read only
        </span>
      ) : null}
      {file.currentVersionId !== null && (
      <time
        dateTime={file.createdAt}
        title={`Created ${created.toLocaleDateString(undefined, { dateStyle: "medium" })}`}
        className="text-muted-foreground hidden w-14 shrink-0 text-right text-xs whitespace-nowrap tabular-nums @3xs:inline"
      >
        {shortDate(created)}
      </time>
      )}
    </button>
  );
}

/** A project's icon on a quiet tile; the stack is its tooltip, not more text. */
function IconTile({ project }: { project: ProjectNode }) {
  return (
    <span
      className="bg-muted-subtle flex size-8 shrink-0 items-center justify-center rounded-md"
      title={project.framework ? FRAMEWORK_LABELS[project.framework] : undefined}
    >
      <ProjectIcon project={project} size="sm" />
    </span>
  );
}

/** "Oct 12" this year, "Dec 2025" before it. */
function shortDate(date: Date, now = new Date()): string {
  return date.getFullYear() === now.getFullYear()
    ? date.toLocaleDateString(undefined, { month: "short", day: "numeric" })
    : date.toLocaleDateString(undefined, { month: "short", year: "numeric" });
}

// Without canManage (a member who is not an admin) the menu keeps Compare,
// which reads, and Move when allowed; the rest changes the project.
function ProjectMenu({
  project,
  actions,
  canManage,
}: {
  project: ProjectNode;
  actions: ProjectActions;
  canManage: boolean;
}) {
  const {
    onNewFile,
    onEditProject,
    onMoveProject,
    onCompareEnvironments,
    onDeleteProject,
    onCopyAgentPrompt,
  } = actions;
  return (
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <IconButton
              size="icon-xs"
              label={`Actions for ${project.name}`}
              className="text-muted-foreground max-sm:size-8"
            >
              <MoreHorizontal />
            </IconButton>
          }
        />
        <DropdownMenuContent align="end" className="min-w-52 whitespace-nowrap">
          {canManage && <DropdownMenuItem onClick={() => onNewFile(project)}>
            <FilePlus2 />
            New file
          </DropdownMenuItem>}
          {canManage && <DropdownMenuItem onClick={() => onEditProject(project)}>
            <Pencil />
            Edit project
          </DropdownMenuItem>}
          {onMoveProject && (
            <DropdownMenuItem onClick={() => onMoveProject(project)}>
              <FolderInput />
              Move to workspace
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onClick={() => onCompareEnvironments(project)}>
            <Columns3 />
            Compare environments
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => onCopyAgentPrompt(project)}>
            <Bot />
            Copy agent prompt
          </DropdownMenuItem>
          {canManage && <DropdownMenuSeparator />}
          {canManage && <DropdownMenuItem
            variant="destructive"
            onClick={() => onDeleteProject(project)}
          >
            <Trash2 />
            Delete project
          </DropdownMenuItem>}
        </DropdownMenuContent>
      </DropdownMenu>
  );
}

/**
 * A labelled row of mutually exclusive choices, all visible at once (the
 * View options panel's grouping and ordering). Pressed is the active step, as in
 * every other toggle.
 */
function SegmentedField<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-muted-foreground text-xs font-medium">{label}</span>
      <Segmented aria-label={label} size="sm" value={value} onValueChange={onChange}>
        {options.map((o) => (
          <SegmentedItem key={o.value} value={o.value} className="flex-1">
            {o.label}
          </SegmentedItem>
        ))}
      </Segmented>
    </div>
  );
}
