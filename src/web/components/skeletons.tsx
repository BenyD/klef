// Loading placeholders for the vault screens, each drawn with the same
// containers, heights and paddings as the component it stands in for, so
// content lands without moving anything. The boot shell (AppShellSkeleton)
// and the app's own loading states both use these, so the hand-over between
// them is invisible.
//
// Light on purpose: the boot shell sits in the entry chunk, so nothing here
// pulls in the sidebar primitives or the editor. Where a class string copies
// one from a real component, the comment names it; change both together.

import {
  Bot,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  Code,
  Copy,
  Download,
  History,
  LayoutGrid,
  Lock,
  PanelLeft,
  Plus,
  Save,
  Search,
  Send,
  Table2,
} from "lucide-react";
import { cn } from "../lib/utils.ts";
import { isMacPlatform } from "../lib/auto-lock.ts";
import type { LayoutHint } from "../lib/layout-hint.ts";
import { Skeleton, SkeletonText } from "./ui/skeleton.tsx";

// Text widths cycle through these so a list reads as names of different
// lengths without being random (random widths jump on every remount).
const NAME_WIDTHS = ["w-24", "w-16", "w-28", "w-20", "w-14", "w-24", "w-20"];
const FILE_WIDTHS = ["w-24", "w-32", "w-20", "w-28", "w-16", "w-24"];
const pick = (widths: string[], i: number) => widths[i % widths.length];

// ---------------------------------------------------------------------------
// Sidebar

/** VaultHome's WorkspaceSwitcher trigger. */
export function WorkspaceSwitcherSkeleton() {
  return (
    <div className="flex h-11 w-full min-w-0 items-center gap-2.5 rounded-md px-1.5">
      <Skeleton className="size-7 shrink-0" />
      <span className="flex min-w-0 flex-col leading-tight">
        <span className="text-sm font-semibold">
          <SkeletonText className="w-24" />
        </span>
        <span className="text-xs">
          <SkeletonText className="w-16" />
        </span>
      </span>
      <ChevronsUpDown className="text-muted-foreground ml-auto size-3.5 shrink-0" />
    </div>
  );
}

/**
 * The project rows of AppSidebar's tree, as list items for its SidebarMenu:
 * a 32px row per project and, under an expanded one, its files
 * (SidebarMenuSub / SidebarMenuSubButton).
 */
export function ProjectTreeSkeleton({
  hint,
}: {
  hint: Pick<LayoutHint, "files" | "expanded">;
}) {
  return hint.files.map((files, i) => (
    <li key={i} className="relative">
      <div className="flex h-8 items-center gap-2 rounded-md px-2">
        <Skeleton className="size-4 shrink-0 rounded-sm" />
        <span className="min-w-0 text-sm">
          <SkeletonText className={pick(NAME_WIDTHS, i)} />
        </span>
      </div>
      {hint.expanded[i] && (
        <ul className="border-sidebar-border mr-0 ml-4 flex min-w-0 translate-x-px flex-col gap-0.5 border-l py-0.5 pl-2">
          {Array.from({ length: files }, (_, j) => (
            <li key={j} className="flex h-7 -translate-x-px items-center px-2 text-xs">
              <SkeletonText className={pick(FILE_WIDTHS, i + j)} />
            </li>
          ))}
        </ul>
      )}
    </li>
  ));
}

/** VaultHome's UserMenu trigger. */
function UserMenuSkeleton() {
  return (
    <div className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-md px-1.5">
      <Skeleton className="size-8 shrink-0 rounded-full" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-sm/4">
          <SkeletonText className="w-20" />
        </span>
        <span className="text-xs/4">
          <SkeletonText className="w-28" />
        </span>
      </span>
      <ChevronsUpDown className="text-muted-foreground ml-auto size-3.5 shrink-0" />
    </div>
  );
}

/**
 * AppSidebar (variant="inset") with its data drawn as placeholders. The fixed
 * parts (search, All projects, the Projects label) are drawn for real:
 * they never change, so they never need to load.
 */
function SidebarSkeleton({ hint }: { hint: LayoutHint }) {
  const row =
    "flex h-8 w-full items-center gap-2 rounded-md px-2 text-sm [&>svg]:size-4 [&>svg]:shrink-0";
  return (
    // Sidebar's gap + container: 15rem wide, p-2 around the inner column.
    <div className="text-sidebar-foreground hidden w-60 shrink-0 md:block">
      <div className="flex h-svh w-60 flex-col p-2">
        {/* SidebarHeader className="gap-2 pb-1" */}
        <div className="flex flex-col gap-2 p-2 pb-1">
          <WorkspaceSwitcherSkeleton />
          <div className="bg-background text-muted-foreground shadow-raised flex h-8 w-full items-center gap-2 rounded-lg border px-2 text-sm">
            <Search className="size-3.5 shrink-0" />
            <span>Search</span>
            <span className="ml-auto text-xs tracking-wide">
              {isMacPlatform() ? "⌘K" : "Ctrl K"}
            </span>
          </div>
          <ul className="flex w-full min-w-0 flex-col gap-0.5">
            <li
              className={cn(
                row,
                !hint.fileOpen &&
                  "bg-sidebar-active shadow-raised ring-sidebar-border text-sidebar-accent-foreground font-medium ring-1 ring-inset",
              )}
            >
              <LayoutGrid />
              <span>All projects</span>
            </li>
          </ul>
        </div>

        {/* SidebarContent > SidebarGroup className="pt-3" */}
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <div className="relative flex w-full min-w-0 flex-col px-2 pt-3 pb-1">
            <div className="text-muted-foreground flex h-7 shrink-0 items-center rounded-md px-2 text-xs font-medium">
              Projects
            </div>
            <span className="absolute top-4 right-3 flex w-5 items-center justify-center">
              <Plus className="size-4" />
            </span>
            <ul className="flex w-full min-w-0 flex-col gap-0.5 text-sm">
              <ProjectTreeSkeleton hint={hint} />
            </ul>
          </div>
        </div>

        {/* SidebarFooter className="flex-row items-center gap-2" */}
        <div className="flex flex-row items-center gap-2 p-2">
          <UserMenuSkeleton />
          <span className="bg-background text-muted-foreground dark:border-input dark:bg-input/30 flex size-10 shrink-0 items-center justify-center rounded-lg border">
            <Lock className="size-4" />
          </span>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Content panel

/** VaultHome's Crumb between breadcrumb steps. */
function CrumbSeparator() {
  return (
    <ChevronRight
      className="text-muted-foreground size-3.5 shrink-0 max-sm:hidden"
      aria-hidden="true"
    />
  );
}

/** The project and file crumbs VaultHome adds once a file is open. */
export function FileCrumbsSkeleton() {
  return (
    <>
      <CrumbSeparator />
      <div className="flex h-7 min-w-0 items-center gap-1.5 px-1.5 max-sm:hidden">
        <Skeleton className="size-4 shrink-0 rounded-sm" />
        <SkeletonText className="w-20" />
      </div>
      <CrumbSeparator />
      {/* Button variant="ghost" size="sm": the file switcher. */}
      <div className="flex h-7 min-w-0 items-center gap-1.5 px-1.5">
        <span className="font-mono text-xs">
          <SkeletonText className="w-20" />
        </span>
        <ChevronsUpDown className="text-muted-foreground size-3 shrink-0" />
      </div>
    </>
  );
}

/**
 * VaultHome's content header: the sidebar toggle, its divider, and the
 * breadcrumb (workspace, then project and file when a file is open).
 */
function ContentHeaderSkeleton({ fileOpen }: { fileOpen: boolean }) {
  return (
    <header className="flex h-11 w-full shrink-0 items-center gap-1 border-b px-2 sm:px-3">
      <span
        className={cn(
          "text-muted-foreground flex size-7 shrink-0 items-center justify-center",
          fileOpen && "max-sm:hidden",
        )}
      >
        <PanelLeft className="size-4" />
      </span>
      <span
        aria-hidden="true"
        className={cn("bg-border mx-1 h-4 w-px shrink-0", fileOpen && "max-sm:hidden")}
      />
      <div className="flex min-w-0 items-center gap-0.5 text-sm">
        <div
          className={cn(
            "flex h-7 min-w-0 items-center gap-1.5 px-1.5",
            fileOpen && "max-sm:hidden",
          )}
        >
          <Skeleton className="size-4 shrink-0 rounded-sm" />
          <SkeletonText className="w-24" />
        </div>
        {fileOpen && <FileCrumbsSkeleton />}
      </div>
    </header>
  );
}

/** ProjectsOverview: the title bar, the Recent row it last had, then a card per project. */
export function OverviewSkeleton({ hint }: { hint: Pick<LayoutHint, "files" | "recent"> }) {
  return (
    <div className="@container flex w-full flex-1 flex-col">
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-2 gap-y-3 px-4 pt-5 pb-3 sm:px-6 @2xl:pt-7">
        <div className="mr-auto text-xl font-semibold">Projects</div>
        <Skeleton className="h-7 w-full rounded-lg @max-2xl:order-last @2xl:w-56" />
        <Skeleton className="h-7 w-44 shrink-0 rounded-lg @max-md:w-20" />
      </div>
      {hint.recent > 0 && (
        <div className="mx-auto w-full max-w-6xl px-4 pt-2 pb-3 sm:px-6">
          <div className="text-muted-foreground pb-2 text-xs font-medium">Recent</div>
          <div className="bg-card shadow-raised flex flex-col gap-0.5 rounded-xl border p-1.5 @md:grid @md:grid-cols-2 @md:gap-3 @md:rounded-none @md:border-0 @md:bg-transparent @md:p-0 @md:shadow-none @3xl:grid-cols-4">
            {Array.from({ length: hint.recent }, (_, i) => (
              <div
                key={i}
                className="@md:bg-card @md:shadow-raised flex h-11 w-full items-center gap-2.5 rounded-lg px-1.5 @md:h-auto @md:rounded-xl @md:border @md:p-2.5 min-w-0"
              >
                <Skeleton className="size-8 shrink-0 rounded-md" />
                <span className="flex min-w-0 flex-1 justify-between gap-3 pr-1 text-xs @md:flex-col @md:gap-0 @md:pr-0">
                  <SkeletonText className={pick(FILE_WIDTHS, i)} />
                  <SkeletonText className={pick(NAME_WIDTHS, i)} />
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="mx-auto grid w-full max-w-6xl gap-3 px-4 pt-2 pb-8 sm:px-6 @2xl:grid-cols-2 @5xl:grid-cols-3">
        {hint.files.map((files, i) => (
          <div key={i} className="bg-card shadow-raised min-w-0 rounded-xl border p-1.5">
            <div className="flex h-11 items-center gap-2.5 px-1.5 text-sm">
              <Skeleton className="size-8 shrink-0 rounded-md" />
              <SkeletonText className={pick(NAME_WIDTHS, i)} />
            </div>
            <ul className="flex flex-col gap-0.5 pt-1">
              {/* Its files, then the "New file" row. */}
              {Array.from({ length: files + 1 }, (_, j) => (
                <li key={j} className="flex h-8 pointer-coarse:h-10 items-center gap-2.5 px-1.5 text-xs">
                  <span className="flex w-8 shrink-0 justify-center">
                    <Skeleton className="size-3.5 rounded-sm" />
                  </span>
                  <SkeletonText className={pick(FILE_WIDTHS, i + j)} />
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}

/** FileTabs: the 40px strip with one 28px tab per open file. */
function FileTabsSkeleton({ tabs }: { tabs: number }) {
  return (
    <div className="bg-sidebar/50 flex h-10 shrink-0 items-center border-b">
      <div className="flex h-full min-w-0 flex-1 items-center gap-1 overflow-hidden px-1.5">
        {Array.from({ length: tabs }, (_, i) => (
          <Skeleton key={i} className="h-7 w-32 shrink-0" />
        ))}
      </div>
      <span className="text-muted-foreground mx-1.5 flex size-7 items-center justify-center">
        <ChevronDown className="size-4" />
      </span>
    </div>
  );
}

// Line lengths for the editor placeholder: a short comment, a few KEY=value
// lines, a blank line between groups, the way an env file usually reads.
// An env file's shape, not anonymous bars: a `# Heading` comment, then
// KEY=value lines (key solid, a real "=", value lighter), groups split by a
// blank line. Fixed widths, so a remount doesn't reshuffle them.
type EditorLine =
  | { comment: string }
  | { key: string; value: string }
  | null;
const EDITOR_LINES: EditorLine[] = [
  { comment: "w-16" },
  { key: "w-28", value: "w-40" },
  { key: "w-36", value: "w-24" },
  { key: "w-24", value: "w-52" },
  null,
  { comment: "w-20" },
  { key: "w-32", value: "w-32" },
  { key: "w-20", value: "w-44" },
  { key: "w-40", value: "w-16" },
  null,
  { comment: "w-12" },
  { key: "w-24", value: "w-36" },
  { key: "w-32", value: "w-28" },
];

/**
 * EnvCodeEditor's text area: the same padding and line height
 * (px-4 py-3, text-sm leading-relaxed), so lines sit where text will.
 */
export function EditorSkeleton({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "overflow-hidden px-4 py-3 font-mono text-sm leading-relaxed",
        className,
      )}
    >
      {EDITOR_LINES.map((line, i) => (
        <div key={i} className="flex items-center whitespace-pre">
          {line === null ? (
            " "
          ) : "comment" in line ? (
            <SkeletonText className={cn(line.comment, "opacity-60")} />
          ) : (
            <>
              <SkeletonText className={line.key} />
              <span className="text-muted-foreground px-1" aria-hidden="true">
                =
              </span>
              <SkeletonText className={cn(line.value, "opacity-60")} />
            </>
          )}
        </div>
      ))}
    </div>
  );
}

// FilePane's toolbar controls as they look while the file decrypts: drawn
// for real and disabled (opacity-50), the way FilePane itself draws them, so
// the hand-over changes nothing. Class strings copy TabsTrigger and Button
// (variant outline, size icon-sm, inside a ButtonGroup); change both together.
const VIEW_TAB =
  "inline-flex h-[calc(100%-1px)] flex-1 items-center justify-center rounded-md border border-transparent px-1.5 py-0.5 opacity-50 [&>svg]:size-4";
const ICON_ACTION =
  "border-border bg-background text-muted-foreground dark:border-input dark:bg-input/30 flex size-7 items-center justify-center border border-l-0 bg-clip-padding first:rounded-l-lg first:border-l last:rounded-r-lg [&>svg]:size-4";

/** FilePane's toolbar over the editor, before the pane itself has mounted. */
function FilePaneSkeleton() {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-11 shrink-0 items-center gap-2 border-b px-3 py-1.5">
        {/* TabsList: Code (selected) / Table */}
        <div className="bg-muted text-muted-foreground inline-flex h-8 w-fit items-center rounded-lg p-[3px]">
          <span
            className={cn(
              VIEW_TAB,
              "bg-background text-foreground dark:border-input dark:bg-input/30 shadow-raised",
            )}
          >
            <Code />
          </span>
          <span className={VIEW_TAB}>
            <Table2 />
          </span>
        </div>
        <div className="ml-auto flex items-center gap-1">
          {/* ButtonGroup of IconActions */}
          <div className="flex opacity-50">
            <span className={ICON_ACTION}>
              <Copy />
            </span>
            <span className={ICON_ACTION}>
              <Download />
            </span>
            <span className={ICON_ACTION}>
              <Send />
            </span>
            <span className={ICON_ACTION}>
              <Bot />
            </span>
            <span className={ICON_ACTION}>
              <History />
            </span>
          </div>
          {/* Button size="sm" "Save version", disabled until there is a change */}
          <span className="bg-primary text-primary-foreground flex h-7 items-center gap-1 rounded-lg border border-transparent px-2.5 text-sm font-medium whitespace-nowrap opacity-50">
            <Save className="size-3.5" />
            Save version
          </span>
        </div>
      </div>
      <EditorSkeleton className="min-h-80 flex-1" />
    </div>
  );
}

/** What the content panel will hold: the open file, or the overview. */
export function ContentSkeleton({ hint }: { hint: LayoutHint }) {
  return hint.fileOpen ? (
    <>
      <FileTabsSkeleton tabs={hint.tabs} />
      <FilePaneSkeleton />
    </>
  ) : (
    <OverviewSkeleton hint={hint} />
  );
}

// ---------------------------------------------------------------------------
// The whole shell

/** VaultHome as a skeleton: sidebar on the canvas, inset content panel. */
export function ShellSkeleton({ hint }: { hint: LayoutHint }) {
  return (
    <div className="bg-sidebar flex h-svh w-full overflow-hidden">
      <SidebarSkeleton hint={hint} />
      {/* SidebarInset, variant="inset" */}
      <div className="bg-background relative flex min-w-0 flex-1 flex-col overflow-hidden md:m-2 md:ml-0 md:rounded-xl md:border md:shadow-raised">
        <ContentHeaderSkeleton fileOpen={hint.fileOpen} />
        <div className="flex flex-1 flex-col overflow-hidden">
          <ContentSkeleton hint={hint} />
        </div>
      </div>
    </div>
  );
}
