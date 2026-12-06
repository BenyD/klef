import {
  useEffect,
  useMemo,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { useTheme } from "next-themes";
import {
  Clipboard,
  Columns3,
  FilePlus2,
  FileText,
  FolderPlus,
  Keyboard,
  KeyRound,
  Lock,
  Moon,
  PanelLeft,
  Plus,
  Send,
  Settings,
  Sun,
  TriangleAlert,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { effectiveEnvLabel, envTag } from "../lib/env-meta.ts";
import { getRecentFileIds, sortByRecency } from "../lib/recent-files.ts";
import {
  highlightRuns,
  searchItems,
  type SearchField,
  type SearchResult,
} from "../lib/palette-search.ts";
import {
  filterKeyGroups,
  groupKeys,
  type FileRef,
  type KeyedFile,
  type RankedKeyGroup,
} from "../lib/key-groups.ts";
import { useKeyNames } from "../lib/use-key-names.ts";
import { useDelayedLoading } from "../lib/use-delayed-loading.ts";
import { Spinner } from "./ui/spinner.tsx";
import { SETUP_COMMAND } from "../lib/agent-prompts.ts";
import { effectiveEnvironment } from "../../shared/env-from-name.ts";
import type {
  EnvFileNode,
  ProjectNode,
  WorkspaceNode,
} from "../../shared/api-types.ts";
import { ShortcutKeys } from "./ShortcutKeys.tsx";
import { ProjectIcon } from "./ProjectIcon.tsx";
import { WorkspaceIcon } from "./WorkspaceIcon.tsx";
import type { SettingsTab } from "./SettingsDialog.tsx";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from "./ui/command.tsx";
import { Kbd, KbdGroup } from "./ui/kbd.tsx";
import { useSidebar } from "./ui/sidebar.tsx";

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** What the input holds when the palette opens ("#" for key names). */
  initialQuery?: string;
  workspaces: WorkspaceNode[];
  workspace: WorkspaceNode | null;
  /** Picks the target project for "New file" (falls back to the first). */
  selectedFileId: string | null;
  /**
   * Opens a file. Key rows in "#" mode can point into another workspace, so
   * this must handle files outside the current one.
   */
  onSelectFile: (project: ProjectNode, file: EnvFileNode) => void;
  onShowProject: (project: ProjectNode) => void;
  onPickWorkspace: (id: string) => void;
  onNewFile: (project: ProjectNode) => void;
  onNewProject: () => void;
  onNewWorkspace: () => void;
  /** Absent where teams are off. */
  onNewTeam?: () => void;
  /** Present when the current workspace is a team. */
  onMembers?: () => void;
  onSendSecret: () => void;
  onCompareEnvironments: (project: ProjectNode) => void;
  onShowShortcuts: () => void;
  onLock: () => void;
  onOpenSettings: (tab: SettingsTab) => void;
}

// What the list is built from. Every kind goes through the same matcher; the
// fields decide what a query can hit and how much each hit counts.
type Entry =
  | {
      kind: "file";
      id: string;
      fields: SearchField[];
      project: ProjectNode;
      file: EnvFileNode;
    }
  | {
      kind: "key";
      id: string;
      fields: SearchField[];
      key: string;
      /** Every file holding the key, most recently opened first. */
      hits: { project: ProjectNode; file: EnvFileNode }[];
    }
  | { kind: "project"; id: string; fields: SearchField[]; project: ProjectNode }
  | {
      kind: "action";
      id: string;
      fields: SearchField[];
      label: string;
      icon: ReactNode;
      shortcut?: ReactNode;
      run: () => void;
    };
type ActionEntry = Extract<Entry, { kind: "action" }>;

// How many rows each group shows for a query: enough to pick from, few
// enough that the best match is always in view.
const LIMIT = { files: 8, keys: 6, projects: 5, actions: 6, keyMode: 50 } as const;
const RECENT_LIMIT = 5;
// Key names only join the results once a query is specific enough to mean
// one; a single letter would flood the list with every key in the vault.
const KEY_MIN_QUERY = 2;

/**
 * Cmd+K everything-finder: files, key names, projects and actions in the
 * current workspace, ranked by one fuzzy matcher (lib/palette-search.ts) with
 * the matched characters marked. Empty, it shows recent files and actions
 * rather than the whole vault. This is the app's one search; the sidebar has
 * no filter box.
 *
 * "#" turns it into the key finder: every key name across all workspaces,
 * one row each, saying where it is missing (or where it is set). Files are
 * decrypted in the browser while it is open; only names reach the list,
 * never values.
 */
export function CommandPalette({
  open,
  onOpenChange,
  initialQuery,
  workspaces,
  workspace,
  selectedFileId,
  onSelectFile,
  onShowProject,
  onPickWorkspace,
  onNewFile,
  onNewProject,
  onNewWorkspace,
  onNewTeam,
  onMembers,
  onSendSecret,
  onCompareEnvironments,
  onShowShortcuts,
  onLock,
  onOpenSettings,
}: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  // The highlighted row (cmdk's value), so Cmd/Ctrl+C knows which key.
  const [selected, setSelected] = useState("");
  const { resolvedTheme, setTheme } = useTheme();
  const { toggleSidebar } = useSidebar();

  // Opening into a mode: "Find a key" elsewhere opens straight onto "#".
  useEffect(() => {
    if (open) setQuery(initialQuery ?? "");
  }, [open, initialQuery]);

  const q = query.trim();
  const searching = q !== "";
  // "#" switches to key names only: "#stripe", or "#" alone to browse them.
  const keyMode = q.startsWith("#");
  const keyQuery = keyMode ? q.slice(1).trim() : q;

  // Key names come from the current workspace, or every workspace in "#"
  // mode. One hook, so the per-file cache carries across the switch.
  const scope = useMemo(() => (workspace ? [workspace] : []), [workspace]);
  const { names: keyNames, loading: keysLoading } = useKeyNames(
    keyMode ? workspaces : scope,
    open,
  );
  const showKeysLoading = useDelayedLoading(keysLoading);

  const projects = useMemo(() => workspace?.projects ?? [], [workspace]);
  // "New file" lands next to what's being worked on: the selected file's
  // project when there is one, the first project otherwise.
  const fileTarget =
    projects.find((p) => p.files.some((f) => f.id === selectedFileId)) ??
    projects[0] ??
    null;

  // Close first so a follow-up dialog (New file, settings) isn't fighting
  // the palette for focus.
  function run(action: () => void) {
    onOpenChange(false);
    setQuery("");
    setSelected("");
    action();
  }

  // Most recently opened first, so ties in the ranking (and the empty
  // state) favour the files actually in use. Recency is read on open.
  const files = useMemo(() => {
    const entries = projects.flatMap((project) =>
      project.files.map(
        (file): Extract<Entry, { kind: "file" }> => ({
          kind: "file",
          id: `file:${file.id}`,
          fields: [
            { text: file.name },
            { text: project.name, weight: 0.8 },
            {
              // Search by the environment a file stands for, explicit or from
              // its name, so "production" finds .env.production unlabeled.
              text: effectiveEnvLabel(file.name, file.environment) ?? "",
              weight: 0.6,
            },
          ],
          project,
          file,
        }),
      ),
    );
    const order = new Map(
      sortByRecency(
        entries.map((e) => ({ id: e.file.id })),
        open ? getRecentFileIds() : [],
      ).map((e, i) => [e.id, i]),
    );
    return entries.sort(
      (a, b) => (order.get(a.file.id) ?? 0) - (order.get(b.file.id) ?? 0),
    );
  }, [projects, open]);

  // One row per key name, however many files hold it: the same key in
  // .env.local and .env.production is one thing to find, not two rows.
  const keys = useMemo(() => {
    const byName = new Map<string, Extract<Entry, { kind: "key" }>>();
    for (const { project, file } of files) {
      for (const key of keyNames.get(file.id) ?? []) {
        const entry = byName.get(key);
        if (entry) entry.hits.push({ project, file });
        else
          byName.set(key, {
            kind: "key",
            id: `key:${key}`,
            fields: [{ text: key }],
            key,
            hits: [{ project, file }],
          });
      }
    }
    return [...byName.values()];
  }, [files, keyNames]);

  // "#" mode's model (lib/key-groups.ts): every key across all workspaces,
  // with the files in each project that are missing it.
  const { nav, keyGroups } = useMemo(() => {
    const nav = new Map<string, { project: ProjectNode; file: EnvFileNode }>();
    const keyed: KeyedFile[] = [];
    if (!keyMode) return { nav, keyGroups: [] };
    for (const w of workspaces) {
      for (const p of w.projects) {
        for (const f of p.files) {
          nav.set(f.id, { project: p, file: f });
          const names = keyNames.get(f.id);
          if (!names) continue;
          keyed.push({
            fileId: f.id,
            fileName: f.name,
            projectId: p.id,
            project: p.name,
            workspaceId: w.id,
            workspace: w.name,
            // What the file stands for: its label, else its name, so the
            // "missing in" gaps count .env.production as production.
            environment: effectiveEnvironment(f.name, f.environment),
            keys: names,
          });
        }
      }
    }
    return { nav, keyGroups: groupKeys(keyed) };
  }, [keyMode, workspaces, keyNames]);

  // Keys missing somewhere come first: that is usually why you looked.
  const keyResults = useMemo(
    () =>
      keyMode
        ? filterKeyGroups(keyGroups, { query: keyQuery })
            .sort(
              (a, b) => Number(b.group.gaps > 0) - Number(a.group.gaps > 0),
            )
            .slice(0, LIMIT.keyMode)
        : [],
    [keyMode, keyGroups, keyQuery],
  );
  // A row names its workspace only when the rows on screen come from more
  // than one.
  const showWorkspace =
    new Set(
      keyResults.flatMap(({ group }) => group.projects.map((p) => p.workspaceId)),
    ).size > 1;

  const projectEntries = useMemo(
    () =>
      projects.map(
        (project): Entry => ({
          kind: "project",
          id: `project:${project.id}`,
          fields: [{ text: project.name }],
          project,
        }),
      ),
    [projects],
  );

  const dark = resolvedTheme === "dark";
  const actions: ActionEntry[] = [
    ...(fileTarget
      ? [
          action({
            id: "new-file",
            label: `New file in ${fileTarget.name}`,
            keywords: "create env",
            icon: <FilePlus2 />,
            run: () => run(() => onNewFile(fileTarget)),
          }),
        ]
      : []),
    ...(workspace
      ? [
          action({
            id: "new-project",
            label: "New project",
            keywords: "create",
            icon: <FolderPlus />,
            run: () => run(onNewProject),
          }),
        ]
      : []),
    ...(fileTarget
      ? [
          action({
            id: "compare",
            label: `Compare environments in ${fileTarget.name}`,
            keywords: "diff drift missing files side by side",
            icon: <Columns3 />,
            run: () => run(() => onCompareEnvironments(fileTarget)),
          }),
        ]
      : []),
    action({
      id: "find-key",
      label: "Find a key",
      keywords: "search variable all workspaces every missing",
      icon: <KeyRound />,
      shortcut: <ShortcutKeys id="key-mode" />,
      // Stays open: it is this palette, narrowed to key names.
      run: () => setQuery("#"),
    }),
    action({
      id: "send-secret",
      label: "Send a secret",
      keywords: "share link one-time value",
      icon: <Send />,
      run: () => run(onSendSecret),
    }),
    ...(onMembers
      ? [
          action({
            id: "members",
            label: "Members",
            keywords: "team people invite access roles",
            icon: <Users />,
            run: () => run(onMembers),
          }),
        ]
      : []),
    action({
      id: "copy-setup",
      label: "Copy setup command",
      keywords: "cli agent npx terminal claude cursor",
      icon: <Clipboard />,
      run: () =>
        run(() => {
          navigator.clipboard
            .writeText(SETUP_COMMAND)
            .then(() => toast.success("Setup command copied"))
            .catch(() => toast.error("Couldn't copy to the clipboard"));
        }),
    }),
    action({
      id: "theme",
      label: dark ? "Switch to light theme" : "Switch to dark theme",
      keywords: "theme appearance mode",
      icon: dark ? <Sun /> : <Moon />,
      // A keyboard action, so no reveal animation: it just switches.
      run: () => run(() => setTheme(dark ? "light" : "dark")),
    }),
    action({
      id: "sidebar",
      label: "Toggle sidebar",
      keywords: "navigation",
      icon: <PanelLeft />,
      shortcut: <ShortcutKeys id="sidebar" />,
      run: () => run(toggleSidebar),
    }),
    action({
      id: "lock",
      label: "Lock vault",
      keywords: "security",
      icon: <Lock />,
      shortcut: <ShortcutKeys id="lock" />,
      run: () => run(onLock),
    }),
    action({
      id: "shortcuts",
      label: "Keyboard shortcuts",
      keywords: "keys hotkeys help",
      icon: <Keyboard />,
      shortcut: <ShortcutKeys id="shortcuts" />,
      run: () => run(onShowShortcuts),
    }),
    action({
      id: "settings",
      label: "Settings",
      keywords:
        "profile account passphrase auto-lock recovery passkey preferences",
      icon: <Settings />,
      run: () => run(() => onOpenSettings("profile")),
    }),
    ...workspaces
      .filter((w) => w.id !== workspace?.id)
      .map((w) =>
        action({
          id: `workspace:${w.id}`,
          label: `Switch to ${w.name}`,
          keywords: "workspace",
          icon: <WorkspaceIcon workspace={w} />,
          run: () => run(() => onPickWorkspace(w.id)),
        }),
      ),
    action({
      id: "new-workspace",
      label: "New workspace",
      keywords: "create",
      icon: <Plus />,
      run: () => run(onNewWorkspace),
    }),
    ...(onNewTeam
      ? [
          action({
            id: "new-team",
            label: "New team",
            keywords: "create workspace share members",
            icon: <Users />,
            run: () => run(onNewTeam),
          }),
        ]
      : []),
  ];

  const manyProjects = projects.length > 1;

  // For a query, each group is ranked on its own and the groups are then
  // ordered by their best hit, so the best match leads the list wherever it
  // lives.
  const groups = searching && !keyMode
    ? [
        { heading: "Files", results: searchItems(files, q).slice(0, LIMIT.files) },
        {
          heading: "Keys",
          results:
            q.length >= KEY_MIN_QUERY
              ? searchItems(keys, q).slice(0, LIMIT.keys)
              : [],
        },
        {
          heading: "Projects",
          results: searchItems(projectEntries, q).slice(0, LIMIT.projects),
        },
        {
          heading: "Commands",
          results: searchItems(actions, q).slice(0, LIMIT.actions),
        },
      ]
        .filter((g) => g.results.length > 0)
        .sort((a, b) => (b.results[0]?.score ?? 0) - (a.results[0]?.score ?? 0))
    : [];

  function copyName(key: string) {
    navigator.clipboard
      .writeText(key)
      .then(() => toast.success(`Copied ${key}`))
      .catch(() => toast.error("Couldn't copy to the clipboard"));
  }

  // Cmd/Ctrl+C on a key row copies its name, unless text is selected (then
  // the browser's own copy wins).
  function onKeyDown(e: KeyboardEvent) {
    if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "c") return;
    if (window.getSelection()?.toString()) return;
    if (!selected.startsWith("key:")) return;
    e.preventDefault();
    copyName(selected.slice("key:".length));
  }

  function renderKeyGroup({ group, highlight }: RankedKeyGroup) {
    const many = group.projects.length > 1;
    const label = (f: FileRef, project: string) =>
      many ? `${project}/${f.fileName}` : f.fileName;
    const missing = group.projects.flatMap((p) =>
      p.missing.map((f) => ({ f, text: label(f, p.project) })),
    );
    const present = group.projects.flatMap((p) =>
      p.present.map((f) => ({ f, text: label(f, p.project) })),
    );
    // Enter opens the file to fix, else the most recent one holding it.
    const recent = getRecentFileIds();
    const target =
      missing[0]?.f ??
      [...present].sort(
        (a, b) => rank(recent, a.f.fileId) - rank(recent, b.f.fileId),
      )[0]?.f;
    const where = (list: typeof missing) =>
      list.length <= 2 ? list.map((x) => x.text).join(", ") : `${list.length} files`;
    const context =
      many || showWorkspace
        ? [
            ...new Set(
              group.projects.map((p) =>
                showWorkspace ? `${p.project} · ${p.workspace}` : p.project,
              ),
            ),
          ].join(", ")
        : null;
    return (
      <CommandItem
        key={group.key}
        value={`key:${group.key}`}
        onSelect={() => {
          const hit = target && nav.get(target.fileId);
          if (hit) run(() => onSelectFile(hit.project, hit.file));
        }}
      >
        <KeyRound className="text-muted-foreground" />
        <Marked
          className="min-w-0 shrink-0 truncate font-mono text-xs"
          text={group.key}
          indices={highlight}
        />
        {context && (
          <span className="text-muted-foreground min-w-0 truncate text-xs">
            {context}
          </span>
        )}
        {missing.length > 0 ? (
          <span
            className="text-warning ml-auto flex min-w-0 shrink items-center gap-1.5 text-xs"
            title={`Not set in ${missing.map((x) => x.text).join(", ")}`}
          >
            <TriangleAlert className="size-3.5" aria-hidden="true" />
            <span className="truncate">
              Missing in <span className="font-mono">{where(missing)}</span>
            </span>
          </span>
        ) : (
          <span
            className="text-muted-foreground ml-auto min-w-0 shrink truncate text-xs"
            title={`Set in ${present.map((x) => x.text).join(", ")}`}
          >
            In <span className="font-mono">{where(present)}</span>
          </span>
        )}
      </CommandItem>
    );
  }

  function renderEntry(entry: Entry, highlights: number[][] = []) {
    switch (entry.kind) {
      case "file":
        return (
          <CommandItem
            key={entry.id}
            value={entry.id}
            onSelect={() => run(() => onSelectFile(entry.project, entry.file))}
          >
            <FileText className="text-muted-foreground" />
            <Marked
              className="min-w-0 truncate font-mono text-xs"
              text={entry.file.name}
              indices={highlights[0]}
            />
            <RowTrail
              project={manyProjects ? entry.project : null}
              projectIndices={highlights[1]}
              file={entry.file}
              environmentIndices={highlights[2]}
            />
          </CommandItem>
        );
      case "key": {
        // Names only: a key row never shows, or even has, the value. Enter
        // opens the most recently used file that holds it.
        const first = entry.hits[0]!;
        return (
          <CommandItem
            key={entry.id}
            value={entry.id}
            onSelect={() => run(() => onSelectFile(first.project, first.file))}
          >
            <KeyRound className="text-muted-foreground" />
            <Marked
              className="min-w-0 truncate font-mono text-xs"
              text={entry.key}
              indices={highlights[0]}
            />
            <CommandShortcut className="min-w-0 shrink truncate font-mono tracking-normal">
              {whereKey(entry.hits, manyProjects)}
            </CommandShortcut>
          </CommandItem>
        );
      }
      case "project":
        return (
          <CommandItem
            key={entry.id}
            value={entry.id}
            onSelect={() => run(() => onShowProject(entry.project))}
          >
            <ProjectIcon project={entry.project} size="sm" />
            <Marked
              className="min-w-0 truncate"
              text={entry.project.name}
              indices={highlights[0]}
            />
            <CommandShortcut className="tracking-normal tabular-nums">
              {entry.project.files.length}{" "}
              {entry.project.files.length === 1 ? "file" : "files"}
            </CommandShortcut>
          </CommandItem>
        );
      case "action":
        return (
          <ActionItem key={entry.id} action={entry} indices={highlights[0]} />
        );
    }
  }

  const onKeyRow = selected.startsWith("key:");

  return (
    <CommandDialog
      open={open}
      onOpenChange={(next) => {
        // Every open starts clean; a stale query reads as a broken menu.
        if (!next) {
          setQuery("");
          setSelected("");
        }
        onOpenChange(next);
      }}
      title="Command palette"
      description="Search files, keys, projects, and actions"
    >
      {/* Ranking is ours (palette-search), so cmdk only drives the list:
          arrows, Enter, wrap-around. */}
      <Command
        shouldFilter={false}
        loop
        value={selected}
        onValueChange={setSelected}
        onKeyDown={onKeyDown}
      >
        <CommandInput
          value={query}
          onValueChange={setQuery}
          placeholder="Search files, keys and commands"
        />
        <CommandList>
          {keyMode ? (
            <>
              <CommandEmpty>
                {keysLoading && keyGroups.length === 0
                  ? "Reading key names..."
                  : keyGroups.length === 0
                    ? "No saved env files yet. Saved key names appear here; values never do."
                    : `No key matches "${keyQuery}".`}
              </CommandEmpty>
              {keyResults.length > 0 && (
                <CommandGroup heading="Keys in every workspace">
                  {keyResults.map(renderKeyGroup)}
                </CommandGroup>
              )}
            </>
          ) : searching ? (
            <>
              <CommandEmpty>
                {keysLoading ? "Searching key names..." : `Nothing matches "${q}".`}
              </CommandEmpty>
              {groups.map((g) => (
                <CommandGroup key={g.heading} heading={g.heading}>
                  {g.results.map((r: SearchResult<Entry>) =>
                    renderEntry(r.item, r.highlights),
                  )}
                </CommandGroup>
              ))}
            </>
          ) : (
            <>
              {files.length > 0 && (
                // Before anything has been opened on this device it's just
                // the first few files, so it says so.
                <CommandGroup
                  heading={
                    files.some((f) => getRecentFileIds().includes(f.file.id))
                      ? "Recent"
                      : "Files"
                  }
                >
                  {files.slice(0, RECENT_LIMIT).map((f) => renderEntry(f))}
                </CommandGroup>
              )}
              <CommandGroup heading="Commands">
                {actions.map((a) => renderEntry(a))}
              </CommandGroup>
            </>
          )}
        </CommandList>
        {/* Keyboard legend: the palette is the app's keyboard home, so it
            says how to drive it. Phones have no keys to show. */}
        <div className="text-muted-foreground flex h-9 shrink-0 items-center gap-4 border-t px-4 text-xs max-sm:hidden">
          <span className="flex items-center gap-1.5">
            <KbdGroup>
              <Kbd>↑</Kbd>
              <Kbd>↓</Kbd>
            </KbdGroup>
            Move
          </span>
          <span className="flex items-center gap-1.5">
            <Kbd>↵</Kbd>
            {keyMode ? "Open file" : "Open"}
          </span>
          {onKeyRow ? (
            <span className="flex items-center gap-1.5">
              <ShortcutKeys id="copy-key" />
              Copy name
            </span>
          ) : (
            !keyMode && (
              <span className="flex items-center gap-1.5">
                <ShortcutKeys id="key-mode" />
                Keys only
              </span>
            )
          )}
          <span className="ml-auto flex items-center gap-1.5">
            {searching && showKeysLoading && (
              <>
                <Spinner className="size-3" />
                Reading key names...
              </>
            )}
          </span>
          <span className="flex items-center gap-1.5">
            <Kbd>esc</Kbd>
            Close
          </span>
        </div>
      </Command>
    </CommandDialog>
  );
}

/** Position in the recent list; files never opened sort after the rest. */
function rank(recent: readonly string[], id: string): number {
  const i = recent.indexOf(id);
  return i === -1 ? Number.MAX_SAFE_INTEGER : i;
}

// Actions are searched by their label first, then by quieter keywords
// ("theme" finds "Switch to dark theme" even if it said "appearance").
function action(a: {
  id: string;
  label: string;
  keywords: string;
  icon: ReactNode;
  shortcut?: ReactNode;
  run: () => void;
}): ActionEntry {
  return {
    kind: "action",
    id: `action:${a.id}`,
    fields: [{ text: a.label }, { text: a.keywords, weight: 0.5 }],
    label: a.label,
    icon: a.icon,
    shortcut: a.shortcut,
    run: a.run,
  };
}

function ActionItem({
  action,
  indices,
}: {
  action: ActionEntry;
  indices?: readonly number[];
}) {
  return (
    <CommandItem value={action.id} onSelect={action.run}>
      <span className="text-muted-foreground flex size-4 shrink-0 items-center justify-center">
        {action.icon}
      </span>
      <Marked className="min-w-0 truncate" text={action.label} indices={indices} />
      {action.shortcut && <CommandShortcut>{action.shortcut}</CommandShortcut>}
    </CommandItem>
  );
}

/**
 * Text with the matched characters marked: brighter and heavier, no fill, so
 * a row still reads as one name rather than a string of highlights.
 */
function Marked({
  text,
  indices,
  className,
}: {
  text: string;
  indices?: readonly number[];
  className?: string;
}) {
  if (!indices || indices.length === 0) {
    return <span className={className}>{text}</span>;
  }
  return (
    <span className={className}>
      {highlightRuns(text, indices).map((part, i) =>
        part.match ? (
          <mark key={i} className="text-foreground bg-transparent font-semibold">
            {part.text}
          </mark>
        ) : (
          <span key={i}>{part.text}</span>
        ),
      )}
    </span>
  );
}

// Where a key lives, at the right of its row: the file, or the files when a
// few hold it, or a count past that. Project names only when there are
// several projects to tell apart.
function whereKey(
  hits: { project: ProjectNode; file: EnvFileNode }[],
  manyProjects: boolean,
): string {
  const name = (h: (typeof hits)[number]) =>
    manyProjects ? `${h.project.name}/${h.file.name}` : h.file.name;
  if (hits.length <= 2) return hits.map(name).join(" · ");
  return `${name(hits[0]!)} +${hits.length - 1}`;
}

// The right end of a file row: the project (logo and name) when there are
// several, then the environment, but only when the name doesn't say it.
function RowTrail({
  project,
  projectIndices,
  file,
  environmentIndices,
}: {
  project: ProjectNode | null;
  projectIndices?: readonly number[];
  file: EnvFileNode;
  environmentIndices?: readonly number[];
}) {
  const tag = envTag(file.name, file.environment);
  if (!project && !tag) return null;
  return (
    <CommandShortcut className="flex min-w-0 shrink items-center gap-3 tracking-normal">
      {project && (
        <span className="flex min-w-0 items-center gap-1.5">
          <ProjectIcon project={project} size="sm" />
          <Marked
            className="min-w-0 truncate"
            text={project.name}
            indices={projectIndices}
          />
        </span>
      )}
      {/* A shown tag is the explicit label, the same text the search field
          holds, so the match marks still line up. */}
      {tag && <Marked text={tag} indices={environmentIndices} />}
    </CommandShortcut>
  );
}
