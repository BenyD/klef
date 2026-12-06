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
import { getRecentFileIds } from "../lib/recent-files.ts";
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
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover.tsx";
import { Switch } from "./ui/switch.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip.tsx";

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

function isEditable(el: EventTarget | null): boolean {
  return (
    el instanceof HTMLElement &&
    (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))
  );
}

/**
 * The workspace home as one list (Linear-style): a view bar to filter and
 * pick how files are grouped and ordered, then full-width group headers that
 * fold, with file rows beneath. Every row is one click (or arrow + Enter)
 * from the editor; `/` jumps to the filter.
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
      <h1 className="sr-only">{workspaceName}</h1>

      {/* The view bar: filter on the left, how-to-show on the right. */}
      <div className="bg-background sticky top-0 z-10 flex h-11 shrink-0 items-center gap-2 border-b px-4 sm:px-6">
        <InputGroup className="bg-muted/60 hover:bg-muted has-[[data-slot=input-group-control]:focus-visible]:bg-background h-7 max-w-60 border-transparent dark:bg-muted/60">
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
            className="h-7 text-sm max-sm:text-base"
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

        {/* Only while filtering: at rest the group headers already say what
            is here, and a total repeated them. */}
        <span
          className="text-muted-foreground ml-auto hidden text-xs whitespace-nowrap tabular-nums @2xl:inline"
          aria-live="polite"
        >
          {filtering &&
            `${matchCount} of ${fileCount} ${fileCount === 1 ? "file" : "files"}`}
        </span>

        <div className="flex shrink-0 items-center gap-1.5 @max-2xl:ml-auto">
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
                        className="text-muted-foreground"
                      />
                    }
                  />
                }
              >
                <SlidersHorizontal />
                <span className="@max-md:sr-only">View</span>
              </TooltipTrigger>
              <TooltipContent>View options</TooltipContent>
            </Tooltip>
            <PopoverContent className="flex flex-col">
              <div className="flex flex-col gap-3 p-3">
                <Segmented
                  label="Grouping"
                  value={options.grouping}
                  options={GROUPINGS}
                  onChange={(grouping) => setOverviewOptions({ grouping })}
                />
                <Segmented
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
                      size="xs"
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
                      size="xs"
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
          {canManage && (
            <Button size="sm" onClick={onNewProject}>
              <Plus />
              <span className="@max-md:sr-only">New project</span>
            </Button>
          )}
        </div>
      </div>

      {groups.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 px-4 py-16 text-center">
          <Search className="text-muted-foreground size-5" />
          <p className="text-muted-foreground text-sm text-pretty">
            No files match{" "}
            <span className="text-foreground font-mono text-xs">{query}</span>
          </p>
          <Button variant="outline" size="sm" onClick={() => setQuery("")}>
            Clear filter
          </Button>
        </div>
      ) : (
        // Each group is a card with its files inside, so where one project
        // ends and the next begins is plain without a band per header.
        <div
          ref={listRef}
          onKeyDown={onListKeyDown}
          className="flex flex-col gap-3 px-4 pt-4 pb-8 sm:px-6"
        >
          {groups.map((group) => (
            <Group
              key={group.key}
              group={group}
              grouping={options.grouping}
              collapsed={isCollapsed(group.key)}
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
  onToggle,
  onSelectFile,
  actions,
  canManage,
}: {
  group: OverviewGroup;
  grouping: OverviewGrouping;
  collapsed: boolean;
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
      className="bg-card overflow-hidden rounded-lg border"
    >
      {grouping !== "none" && (
        <header
          className={cn(
            "group/header flex h-11 items-center gap-1 pr-2 pl-1.5",
            !collapsed && "border-b",
          )}
        >
          <h2 className="flex min-w-0 flex-1">
          <button
            type="button"
            data-nav-row
            data-header
            data-group-key={group.key}
            aria-expanded={!collapsed}
            aria-controls={bodyId}
            onClick={onToggle}
            className="hover:bg-muted focus-ring flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-left transition-interactive"
          >
            <ChevronDown
              className={cn(
                "text-muted-foreground size-3.5 shrink-0 transition-transform duration-(--duration-fast) ease-(--ease-quick)",
                collapsed && "-rotate-90",
              )}
            />
            {project ? (
              // The stack is the icon's tooltip, not more row text.
              <span
                className="flex size-5 shrink-0 items-center justify-center"
                title={
                  project.framework
                    ? FRAMEWORK_LABELS[project.framework]
                    : undefined
                }
              >
                <ProjectIcon project={project} size="sm" />
              </span>
            ) : (
              <Layers className="text-muted-foreground size-3.5 shrink-0" />
            )}
            <span className="truncate text-sm font-medium">{group.label}</span>
            {/* Every header, project or environment, says what it counts,
                in the same right-hand column. */}
            <span className="text-muted-foreground ml-auto shrink-0 pl-2 text-xs whitespace-nowrap tabular-nums">
              {fileCountLabel(group.rows.length)}
            </span>
          </button>
          </h2>
          {project && <ProjectMenu project={project} actions={actions} canManage={canManage} />}
        </header>
      )}

      {!collapsed && (
        <div id={bodyId}>
          {group.rows.length > 0 ? (
            <ul className="divide-y">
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
          ) : (
            project && canManage && (
              <button
                type="button"
                data-nav-row
                data-group-key={group.key}
                onClick={() => actions.onNewFile(project)}
                className="text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:bg-muted focus-ring-inset flex h-10 w-full items-center gap-2 pr-4 pl-[2.375rem] text-left text-xs transition-interactive"
              >
                <span className="flex size-5 shrink-0 items-center justify-center">
                  <Plus className="size-3.5" />
                </span>
                Add the first file
              </button>
            )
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
      className={cn(
        "hover:bg-muted focus-visible:bg-muted focus-ring-inset flex h-10 w-full items-center gap-2 pr-4 text-left transition-interactive",
        // Under a header the file icon sits in the project icon's column.
        groupKey ? "pl-[2.375rem]" : "pl-4",
      )}
    >
      <span className="flex size-5 shrink-0 items-center justify-center">
        <FileText className="text-muted-foreground size-3.5" />
      </span>
      <span className="min-w-0 flex-1 truncate font-mono text-xs">
        {file.name}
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
      ) : file.currentVersionId === null && (
        <span className="text-muted-foreground hidden shrink-0 text-xs @md:inline">
          Empty
        </span>
      )}
      <time
        dateTime={file.createdAt}
        title={`Created ${created.toLocaleDateString(undefined, { dateStyle: "medium" })}`}
        className="text-muted-foreground hidden w-16 shrink-0 text-right text-xs whitespace-nowrap tabular-nums @lg:inline"
      >
        {shortDate(created)}
      </time>
    </button>
  );
}

/** "1 file", "4 files": a header count says what it counts. */
function fileCountLabel(n: number): string {
  return `${n} ${n === 1 ? "file" : "files"}`;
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
    // Two different actions, so they don't sit flush like twins: "+" does
    // something and answers hover at full contrast; "..." stays quiet.
    <div className="ml-1 flex shrink-0 items-center gap-1.5">
      {canManage && (
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={`New file in ${project.name}`}
                className="text-muted-foreground hover:bg-accent hover:text-foreground dark:hover:bg-accent max-sm:size-8"
                onClick={() => onNewFile(project)}
              >
                <Plus />
              </Button>
            }
          />
          <TooltipContent>New file</TooltipContent>
        </Tooltip>
      )}
      <DropdownMenu>
        <Tooltip>
          <TooltipTrigger
            render={
              <DropdownMenuTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`Actions for ${project.name}`}
                    className="text-muted-foreground max-sm:size-8"
                  >
                    <MoreHorizontal />
                  </Button>
                }
              />
            }
          />
          <TooltipContent>More</TooltipContent>
        </Tooltip>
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
    </div>
  );
}

/**
 * A labelled row of mutually exclusive choices, all visible at once (the
 * View options panel's grouping and ordering). Pressed is the active step, as in
 * every other toggle.
 */
function Segmented<T extends string>({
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
      <div role="group" aria-label={label} className="bg-muted flex gap-0.5 rounded-md p-0.5">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={value === o.value}
            onClick={() => onChange(o.value)}
            className="text-muted-foreground hover:text-foreground aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-raised focus-ring h-6 flex-1 rounded-[calc(var(--radius)-2px)] px-2 text-xs font-medium transition-interactive"
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}
