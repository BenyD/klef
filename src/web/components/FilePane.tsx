import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import {
  ChevronLeft,
  ChevronRight,
  Code,
  Copy,
  Download,
  Eraser,
  History,
  Import,
  PanelRight,
  RotateCcw,
  Bot,
  Ellipsis,
  Save,
  Send,
  Table2,
  TriangleAlert,
  UnfoldVertical,
  X,
} from "lucide-react";
import { applyAskValues, askAnswered, type AskLink } from "../../shared/ask-link.ts";
import { AskPanel } from "./AskPanel.tsx";
import { toast } from "sonner";
import { cn } from "../lib/utils.ts";
import { filePullPrompt } from "../lib/agent-prompts.ts";
import { decryptVersion, saveFileText } from "../team-files.ts";
import { NoEnvironmentKeyError } from "../team-keyring.ts";
import { TeamApiError } from "../team-api.ts";
import {
  collapseUnchanged,
  diffLines,
  diffStats,
  finalNewlineNote,
  isUnchanged,
  type DiffChunk,
  type DiffOp,
} from "../../shared/diff.ts";
import {
  getCurrentVersion,
  getVersion,
  listVersions,
  type VersionSummary,
} from "../structure-api.ts";
import { cleanEnvWhitespace, lintEnvText } from "../lib/env-lint.ts";
import { detectFormat, isDotenv } from "../lib/config-format.ts";
import { absoluteTime, relativeTime } from "../lib/format-time.ts";
import {
  getConfirmLoadVersion,
  getConfirmSaveReview,
  setConfirmLoadVersion,
  setConfirmSaveReview,
} from "../lib/preferences.ts";
import { useVault } from "../vault-context.ts";
import type { SelectedFile } from "../vault-types.ts";
import { useIsMobile } from "../hooks/use-mobile.ts";
import { isMacPlatform } from "../lib/auto-lock.ts";
import { EnvCodeEditor } from "./EnvCodeEditor.tsx";
import { EnvTable } from "./EnvTable.tsx";
import { Badge } from "./ui/badge.tsx";
import { Button } from "./ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu.tsx";
import { Checkbox } from "./ui/checkbox.tsx";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "./ui/alert-dialog.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog.tsx";
import { Kbd, KbdGroup } from "./ui/kbd.tsx";
import { Label } from "./ui/label.tsx";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "./ui/empty.tsx";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "./ui/resizable.tsx";
import { useDefaultLayout, type LayoutStorage } from "react-resizable-panels";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "./ui/sheet.tsx";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui/select.tsx";
import { Skeleton, SkeletonText } from "./ui/skeleton.tsx";
import { LoadingStatus } from "./ui/loading-status.tsx";
import { EditorSkeleton } from "./skeletons.tsx";
import { useDelayedLoading } from "../lib/use-delayed-loading.ts";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./ui/tabs.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip.tsx";
import { SendSecretDialog, type SendInitial } from "./SendSecretDialog.tsx";
import { isSendFileName } from "../../shared/send.ts";

/** A 404 for this file: deleted, or this person is no longer in its team. */
const gone = (e: unknown) => e instanceof TeamApiError && e.status === 404;

interface Props {
  file: SelectedFile;
  onSaved: () => void;
  /**
   * Draw the editor's placeholder lines from the first frame instead of after
   * a beat: for a tab restored on load, where the boot skeleton was already
   * drawing them.
   */
  instantSkeleton?: boolean;
  /** Reports unsaved-draft state upward (drives the tab strip's dirty dot). */
  onDirtyChange?: (dirty: boolean) => void;
  /** Keys an agent asked for with `klef ask`, to fill in and save. */
  ask?: AskLink;
  /** Called once a save gives the asked-for key a value. */
  onAskDone?: () => void;
  /** The server no longer has this file for this person: deleted, or they left the team. */
  onGone?: () => void;
}

type SidePanel = "review" | "history" | null;

// The heart of Klef: paste, decrypt current in-browser, diff, save. The server
// only ever sees opaque blobs across this whole flow.
//
// Anatomy, on purpose:
// - Raw/Table is a segmented switch (two views of the same draft)
// - review and history share one docked side panel (resizable, persisted);
//   phones present the same content as full-width sheets instead

/** localStorage for the split layout, or nothing where storage is blocked. */
const layoutStorage: LayoutStorage = {
  getItem(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  setItem(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch {
      // Private mode or blocked storage: the split just isn't remembered.
    }
  },
};

export function FilePane({
  file,
  instantSkeleton = false,
  onSaved,
  onDirtyChange,
  ask,
  onAskDone,
  onGone,
}: Props) {
  const { dek } = useVault();
  // Say why, then refresh the tree so a removed team or file drops out of
  // the sidebar, rather than leaving an empty editor with "Not found".
  const reportGone = () => {
    toast.error("This file is gone, or you are no longer in this team.");
    onGone?.();
  };
  const isMobile = useIsMobile();
  const [stored, setStored] = useState("");
  // The version the draft started from, sent with each save so the server
  // can refuse it if someone else saved in between.
  const baseRef = useRef<string | null>(null);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  // A team file whose environment key this person does not hold yet (they
  // joined and an admin has not given access), shown as a notice, not an error.
  const [noKey, setNoKey] = useState<NoEnvironmentKeyError | null>(null);
  const readOnly = file.access === "read";
  const [saving, setSaving] = useState(false);
  // The pane's own chrome stays up while the version decrypts; only the
  // editor's lines are placeholders, and only if the wait is noticeable.
  const delayedSkeleton = useDelayedLoading(loading, { minMs: 0 });
  const showEditorSkeleton = loading && (instantSkeleton || delayedSkeleton);
  const [view, setView] = useState("editor");
  const [panel, setPanel] = useState<SidePanel>(null);
  const [history, setHistory] = useState<VersionSummary[] | null>(null);
  // Drill-in inside the history panel: one version decrypted as the "base" of
  // a read-only diff. The other side is chosen separately (`against`) and
  // defaults to the current saved version.
  const [compare, setCompare] = useState<{
    id: string;
    createdAt: string;
    text: string;
  } | null>(null);
  // The left/old side of the compare: a version id, or null for "current".
  // Decrypted into `againstText` so the diff stays synchronous.
  const [againstId, setAgainstId] = useState<string | null>(null);
  const [againstText, setAgainstText] = useState("");
  // Save confirmation: a final look at the diff before a version is written.
  // Preference-gated; the checkbox turns it off for this device.
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [skipFutureReviews, setSkipFutureReviews] = useState(false);
  // Load confirmation: loading a version replaces the draft, so unsaved
  // edits get a warning first. Same preference pattern as the save review.
  const [pendingLoadId, setPendingLoadId] = useState<string | null>(null);
  const [skipFutureLoadWarnings, setSkipFutureLoadWarnings] = useState(false);
  // "Send this value" from a table row: the value goes into the send dialog,
  // which encrypts it here for a one-time link.
  const [sending, setSending] = useState<SendInitial | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setView("editor");
    setPanel(null);
    setHistory(null);
    setCompare(null);
    setNoKey(null);
    getCurrentVersion(file.id)
      .then(async ({ version }) => {
        const text = version && dek ? await decryptVersion(dek, version, file.id) : "";
        if (cancelled) return;
        baseRef.current = version?.id ?? null;
        setStored(text);
        setDraft(text);
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        if (e instanceof NoEnvironmentKeyError) setNoKey(e);
        else if (gone(e)) reportGone();
        else toast.error(e instanceof Error ? e.message : String(e));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [file.id, dek]);

  /**
   * A prompt for setting a repo up with this file's project, already carrying
   * the names the agent would otherwise have to list the vault and ask about. The names
   * are plaintext in Klef by design and already sit in .klef.json, so this
   * puts nothing new in the reader's clipboard.
   */
  function copyAgentPrompt() {
    void navigator.clipboard?.writeText(
      filePullPrompt({
        workspace: file.workspace,
        project: file.project,
        file: file.name,
      }),
    );
    toast.success("Agent prompt copied", {
      description: "Paste it into Claude Code or Cursor once.",
    });
  }

  const ops = useMemo(() => diffLines(stored, draft), [stored, draft]);
  const stats = useMemo(() => diffStats(ops), [ops]);
  const newlineNote = finalNewlineNote(stored, draft);
  const changed = !isUnchanged(stored, draft);
  const lint = useMemo(() => lintEnvText(draft), [draft]);
  // dotenv gets the KV table and key features; other formats fall back to the
  // raw editor. The name usually decides it; content only settles ambiguous,
  // extensionless names.
  const format = useMemo(
    () => detectFormat(file.name, draft),
    [file.name, draft],
  );
  const dotenv = isDotenv(format);

  useEffect(() => {
    onDirtyChange?.(changed);
  }, [changed, onDirtyChange]);

  // An ask opens its own page over the file: only the keys asked for. It is
  // held here, not read from the prop, so the "saved" page can stay up after
  // the ask is cleared from the URL; "Open the whole file" leaves it.
  const askKey = ask ? `${ask.fileId}:${ask.names.join(",")}` : null;
  const [heldAsk, setHeldAsk] = useState<AskLink | null>(null);
  const [askOpen, setAskOpen] = useState(false);
  useEffect(() => {
    if (!ask) return;
    setHeldAsk(ask);
    setAskOpen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per ask, by its key
  }, [askKey]);
  const showAskPanel = askOpen && heldAsk !== null && dotenv && !loading;

  /**
   * Save the values typed on the ask page: those keys' lines in the saved
   * version, and nothing else. If someone saved in between, the values go
   * onto theirs instead (they are only these keys, so there is nothing to
   * lose).
   */
  async function saveAsk(values: Record<string, string>) {
    if (!dek) throw new Error("The vault is locked.");
    try {
      let base = baseRef.current;
      let next = applyAskValues(stored, values);
      let saved;
      try {
        saved = await saveFileText(dek, file.id, next, base ?? undefined);
      } catch (e) {
        if (!(e instanceof TeamApiError && e.code === "version_conflict")) throw e;
        const { version } = await getCurrentVersion(file.id);
        base = version?.id ?? null;
        next = applyAskValues(version ? await decryptVersion(dek, version, file.id) : "", values);
        saved = await saveFileText(dek, file.id, next, base ?? undefined);
      }
      baseRef.current = saved.id;
      setStored(next);
      setDraft(next);
      onSaved();
      if (history) await refreshHistory();
      if (heldAsk?.names.every((n) => askAnswered(next, n))) onAskDone?.();
    } catch (e) {
      if (gone(e)) reportGone();
      else toast.error(e instanceof Error ? e.message : String(e));
      throw e;
    }
  }

  // Old side (against) on the left, base version on the right, so "+" reads as
  // "added going from the against side to this version".
  const compareOps = useMemo(
    () => (compare ? diffLines(againstText, compare.text) : null),
    [compare, againstText],
  );
  const compareStats = useMemo(
    () => (compareOps ? diffStats(compareOps) : null),
    [compareOps],
  );

  // A review with nothing to review never shows.
  const activePanel: SidePanel =
    panel === "review" && !changed ? null : panel;

  // The editor/side-panel split, remembered per device. One layout with the
  // side panel open and one without, since that panel comes and goes.
  const split = useDefaultLayout({
    id: "klef.side-panel-split",
    panelIds: !isMobile && activePanel ? ["editor", "side"] : ["editor"],
    storage: layoutStorage,
  });

  const refreshHistory = useCallback(async () => {
    setHistory((await listVersions(file.id)).versions);
  }, [file.id]);

  function openHistory() {
    setCompare(null);
    setPanel((p) => (p === "history" ? null : "history"));
    if (!history) {
      refreshHistory().catch((e: unknown) =>
        toast.error(e instanceof Error ? e.message : String(e)),
      );
    }
  }

  // The toolbar's save goes through the review dialog (when the preference is
  // on); saving from the review panel skips it, the diff is already on screen.
  function requestSave() {
    if (readOnly || noKey) {
      toast.info(readOnly ? "You can read this environment but not change it." : "You do not have this environment's key yet.", {
        description: readOnly ? "A team admin can give you edit access." : "A team admin gives it from Members.",
      });
      return;
    }
    if (!changed || saving) return;
    if (getConfirmSaveReview()) {
      setSkipFutureReviews(false);
      setConfirmOpen(true);
    } else {
      void onSave();
    }
  }

  // Cmd/Ctrl+S saves the file in view. Every open tab keeps its pane
  // mounted, so only the visible one (the others sit in a display:none
  // wrapper and have no offsetParent) answers. The browser's own "save page"
  // is swallowed either way: inside the vault it never means that.
  const rootRef = useRef<HTMLDivElement>(null);
  const requestSaveRef = useRef(requestSave);
  requestSaveRef.current = requestSave;
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        !(e.metaKey || e.ctrlKey) ||
        e.shiftKey ||
        e.altKey ||
        e.key.toLowerCase() !== "s"
      ) {
        return;
      }
      const root = rootRef.current;
      if (!root?.offsetParent) return;
      e.preventDefault();
      // Table cells commit to the draft on blur, so a value still being typed
      // is not in it yet. Blur and render now, so the save below (read from
      // the ref, which that render refreshes) sees the edit, then put the
      // caret back.
      const active = document.activeElement;
      if (active instanceof HTMLElement && active !== root && root.contains(active)) {
        flushSync(() => active.blur());
        if (active.isConnected) active.focus();
      }
      requestSaveRef.current();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  async function confirmSave() {
    if (skipFutureReviews) setConfirmSaveReview(false);
    setConfirmOpen(false);
    await onSave();
  }

  /** `overwrite`: save even though someone saved a newer version (the user chose to). */
  async function onSave(overwrite = false) {
    if (!dek || !changed) return;
    setSaving(true);
    try {
      const saved = await saveFileText(dek, file.id, draft, overwrite ? undefined : baseRef.current);
      baseRef.current = saved.id;
      setStored(draft);
      setPanel((p) => (p === "review" ? null : p));
      onSaved();
      if (history) await refreshHistory();
      if (ask && ask.names.every((n) => askAnswered(draft, n))) {
        toast.success(ask.names.length === 1 ? `${ask.names[0]} saved` : `${ask.names.length} values saved`, {
          description: "Your agent picks it up from the vault and carries on. It never sees the value.",
        });
        onAskDone?.();
      } else {
        toast.success("Version saved");
      }
    } catch (e) {
      if (gone(e)) reportGone();
      else if (e instanceof TeamApiError && e.code === "version_conflict") {
        // Nothing is lost either way: the draft stays here, and theirs is in History.
        if (history) void refreshHistory();
        toast.warning("Someone saved a newer version while you were editing", {
          description: "Your changes are still here. Open History to see theirs, or save yours over it.",
          duration: 20_000,
          // The latest onSave, so a draft edited after this warning is the one saved.
          action: { label: "Save anyway", onClick: () => void onSaveRef.current(true) },
        });
      } else toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;

  async function copyToClipboard() {
    try {
      await navigator.clipboard.writeText(draft);
      toast.success("Copied to clipboard");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
  }

  function exportFile() {
    const blob = new Blob([draft], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = file.name;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${file.name}`);
  }

  // Loading only destroys work when the draft has unsaved edits; a clean
  // draft loads straight away (the current version stays saved regardless).
  function requestLoadVersion(versionId: string) {
    if (changed && getConfirmLoadVersion()) {
      setSkipFutureLoadWarnings(false);
      setPendingLoadId(versionId);
    } else {
      void loadVersion(versionId);
    }
  }

  async function confirmLoadVersion() {
    if (!pendingLoadId) return;
    if (skipFutureLoadWarnings) setConfirmLoadVersion(false);
    const versionId = pendingLoadId;
    setPendingLoadId(null);
    await loadVersion(versionId);
  }

  // Load an older version into the editor as the draft; the panel flips to
  // review so what restoring would change is immediately visible.
  async function loadVersion(versionId: string) {
    if (!dek) return;
    try {
      const { version } = await getVersion(file.id, versionId);
      setDraft(await decryptVersion(dek, version, file.id));
      setView("editor");
      setCompare(null);
      setPanel("review");
      toast.info(
        "This version is now your draft. Review the changes, then save to restore it.",
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
  }

  // Decrypt a version as the base of a read-only comparison; the other side
  // starts as the current saved version. Nothing touches the draft until the
  // user explicitly loads it.
  async function openCompare(v: VersionSummary) {
    if (!dek) return;
    try {
      const { version } = await getVersion(file.id, v.id);
      setCompare({
        id: v.id,
        createdAt: v.createdAt,
        text: await decryptVersion(dek, version, file.id),
      });
      setAgainstId(null);
      setAgainstText(stored);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
  }

  // Pick which version sits on the other side of the diff (null = current).
  async function chooseAgainst(id: string | null) {
    if (!dek) return;
    if (id === null) {
      setAgainstId(null);
      setAgainstText(stored);
      return;
    }
    try {
      const { version } = await getVersion(file.id, id);
      setAgainstId(id);
      setAgainstText(await decryptVersion(dek, version, file.id));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
  }

  const diffStatsLine = (
    <span className="font-mono text-xs">
      <span className="text-diff-add">
        +{stats.added}
      </span>{" "}
      <span className="text-diff-remove">-{stats.removed}</span>
    </span>
  );

  const reviewActions = (
    <>
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          setDraft(stored);
          setPanel(null);
        }}
      >
        <RotateCcw />
        Discard
      </Button>
      <Button size="sm" onClick={() => void onSave()} loading={saving}>
        <Save />
        Save version
      </Button>
    </>
  );

  // Newest first, grouped by day. A row is one target: it opens that
  // version beside the current one, where it can be loaded. No per-row
  // buttons, so the list reads as a list of moments, not a toolbar.
  const historyList = !history ? (
    <HistorySkeleton />
  ) : history.length === 0 ? (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>No versions yet</EmptyTitle>
        <EmptyDescription>Each save adds one here.</EmptyDescription>
      </EmptyHeader>
    </Empty>
  ) : (
    <div className="flex flex-col gap-4">
      {groupByDay(history).map(({ day, versions }) => (
        <section key={day} className="flex flex-col gap-0.5">
          <h3 className="text-muted-foreground px-2 pb-1 text-xs font-medium">
            {day}
          </h3>
          <ul className="flex flex-col gap-0.5">
            {versions.map((v) => {
              const created = new Date(v.createdAt);
              const when = (
                <>
                  <time
                    dateTime={created.toISOString()}
                    title={absoluteTime(created)}
                    className="tabular-nums"
                  >
                    {timeOfDay(created)}
                  </time>
                  <span className="text-muted-foreground truncate text-xs">
                    {relativeTime(created)}
                  </span>
                </>
              );
              return (
                <li key={v.id}>
                  {v.isCurrent ? (
                    <div className="flex h-9 items-center gap-2.5 rounded-md px-2 text-sm">
                      <span className="bg-primary size-2 shrink-0 rounded-full" aria-hidden="true" />
                      {when}
                      <span className="text-brand ml-auto shrink-0 text-xs font-medium">
                        Current
                      </span>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void openCompare(v)}
                      className="hover:bg-muted focus-ring group/version flex h-9 w-full items-center gap-2.5 rounded-md px-2 text-left text-sm transition-interactive"
                    >
                      <span className="border-border size-2 shrink-0 rounded-full border-2" aria-hidden="true" />
                      {when}
                      <ChevronRight className="text-muted-foreground group-hover/version:text-foreground ml-auto size-4 shrink-0" />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );

  // Read-only diff of an older version against the current saved version,
  // shown in place of the timeline with a back affordance.
  const compareStatsLine = compareStats && (
    <span className="font-mono text-xs">
      <span className="text-diff-add">
        +{compareStats.added}
      </span>{" "}
      <span className="text-diff-remove">
        -{compareStats.removed}
      </span>
    </span>
  );

  const compareHeader = compare && (
    <div className="flex items-center gap-1.5 border-b px-2 py-1.5">
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label="Back to versions"
        className="text-muted-foreground"
        onClick={() => setCompare(null)}
      >
        <ChevronLeft />
      </Button>
      <span className="shrink-0 truncate text-sm">
        {relativeTime(new Date(compare.createdAt))}
      </span>
      <span className="text-muted-foreground shrink-0 text-xs">vs</span>
      {/* Any version can sit on the other side of the diff, not just current. */}
      <Select
        value={againstId ?? "current"}
        onValueChange={(v) => void chooseAgainst(v === "current" ? null : v)}
      >
        <SelectTrigger size="sm" className="h-7 w-auto gap-1">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="current">Current</SelectItem>
          {(history ?? [])
            .filter((v) => !v.isCurrent && v.id !== compare.id)
            .map((v) => (
              <SelectItem key={v.id} value={v.id}>
                {relativeTime(new Date(v.createdAt))}
              </SelectItem>
            ))}
        </SelectContent>
      </Select>
      <span className="ml-auto shrink-0">{compareStatsLine}</span>
    </div>
  );

  const compareBody = compareOps && compareStats && (
    <>
      {compare && isUnchanged(compare.text, againstText) && (
        <p className="text-muted-foreground border-b px-3 py-2 text-xs">
          These two versions have the same content.
        </p>
      )}
      <DiffList
        ops={compareOps}
        note={compare ? finalNewlineNote(againstText, compare.text) : null}
      />
    </>
  );

  const compareFooter = compare && (
    <div className="flex justify-end border-t p-2">
      <Button size="sm" onClick={() => requestLoadVersion(compare.id)}>
        <Import />
        Load this version
      </Button>
    </div>
  );

  return (
    <Tabs
      ref={rootRef}
      /* Only dotenv exposes the table lens; other formats stay in the code
         view, so pin the effective value there. */
      value={dotenv ? view : "editor"}
      onValueChange={setView}
      /* min-h-0 keeps the pane viewport-bound so the side panel and table
         scroll internally instead of growing the page. */
      className="flex min-h-0 flex-1 flex-col gap-0"
      aria-busy={loading || undefined}
    >
      {noKey?.distrusted ? (
        // A key was there, but from a sender this account cannot trust: the
        // server may have swapped a key. Say so, never "waiting".
        <div role="alert" className="border-destructive/30 bg-destructive/10 text-destructive border-b px-4 py-2 text-sm text-pretty">
          {noKey.message}
        </div>
      ) : (noKey || readOnly) && (
        <div role="status" className="bg-muted/50 text-muted-foreground border-b px-4 py-2 text-sm text-pretty">
          {noKey
            ? "Waiting for access: a team admin gives you this environment's key from Members. Nothing to do here until then."
            : "Read only: you can open this environment but not save changes to it."}
        </div>
      )}
      <SendSecretDialog open={sending !== null} initial={sending} onClose={() => setSending(null)} />
      {loading && <LoadingStatus>Decrypting {file.name}</LoadingStatus>}
      {/* One toolbar row over a full-bleed editor: the file reads as a
          document, not as a form field inside a page. */}
      <div className="flex min-h-11 shrink-0 flex-wrap items-center gap-2 border-b px-3 py-1.5">
        {/* View switch: same draft, two lenses. Icons, not labeled tabs;
            the code view is the byte-for-byte source of truth, the table is
            the KV lens over it. Non-dotenv files have no table, so we show
            their detected format instead. */}
        {dotenv ? (
          <TabsList>
            <Tooltip>
              <TooltipTrigger
                render={
                  <TabsTrigger value="editor" disabled={loading} className="px-2.5">
                    <Code />
                    Code
                  </TabsTrigger>
                }
              />
              <TooltipContent>Code</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger
                render={
                  <TabsTrigger value="table" disabled={loading} className="px-2.5">
                    <Table2 />
                    Table
                  </TabsTrigger>
                }
              />
              <TooltipContent>Table</TooltipContent>
            </Tooltip>
          </TabsList>
        ) : (
          format !== "other" && (
            <Badge variant="secondary" className="uppercase">
              {format}
            </Badge>
          )
        )}

        <div className="ml-auto flex items-center gap-1">
          {changed && (
            <Button
              variant="outline"
              size="sm"
              aria-expanded={activePanel === "review"}
              onClick={() =>
                setPanel((p) => (p === "review" ? null : "review"))
              }
              className="gap-1.5 font-mono text-xs"
            >
              <span className="text-diff-add">
                +{stats.added}
              </span>
              <span className="text-diff-remove">
                -{stats.removed}
              </span>
              <span className="font-sans">Review</span>
              <PanelRight className="text-muted-foreground size-3.5" />
            </Button>
          )}
          {/* History is the one action used often enough to keep a label in
              the bar; the rest live in the menu at the end. */}
          <Button
            variant="outline"
            size="sm"
            onClick={openHistory}
            disabled={loading}
            aria-expanded={activePanel === "history"}
          >
            <History />
            History
          </Button>
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  size="sm"
                  onClick={requestSave}
                  disabled={!changed || readOnly || !!noKey}
                  loading={saving}
                >
                  <Save />
                  Save version
                </Button>
              }
            />
            <TooltipContent className="flex items-center gap-2">
              Save version
              <SaveShortcutKeys />
            </TooltipContent>
          </Tooltip>
          {/* Overflow sits at the end of the bar, never between two buttons. */}
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button variant="ghost" size="icon-sm" aria-label="More actions" className="text-muted-foreground">
                  <Ellipsis />
                </Button>
              }
            />
            <DropdownMenuContent align="end" className="min-w-52">
              <DropdownMenuItem onClick={copyToClipboard} disabled={loading}>
                <Copy />
                Copy contents
              </DropdownMenuItem>
              <DropdownMenuItem onClick={exportFile} disabled={loading}>
                <Download />
                Download file
              </DropdownMenuItem>
              {isSendFileName(file.name) && (
                <DropdownMenuItem
                  onClick={() => setSending({ label: file.name, value: draft, file: file.name })}
                  disabled={loading || draft === ""}
                >
                  <Send />
                  Send as link
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onClick={copyAgentPrompt} disabled={loading}>
                <Bot />
                Copy agent prompt
              </DropdownMenuItem>
              {changed && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem variant="destructive" onClick={() => setDraft(stored)}>
                    <RotateCcw />
                    Discard changes
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {ask && !loading && !showAskPanel && <AskBanner ask={ask} fileName={file.name} />}

      {showAskPanel ? (
        <AskPanel
          ask={heldAsk}
          fileName={file.name}
          projectName={file.project}
          existing={new Set(heldAsk.names.filter((n) => askAnswered(stored, n)))}
          blocked={
            readOnly
              ? "You can open this file but not save to it. Someone with write access has to add these."
              : noKey
                ? "You don't hold this environment's key yet, so you can't save to it."
                : changed
                  ? "This file has unsaved edits. Open it to save or discard them first."
                  : null
          }
          onSave={saveAsk}
          onOpenFile={() => setAskOpen(false)}
        />
      ) : (
      <ResizablePanelGroup
        orientation="horizontal"
        defaultLayout={split.defaultLayout}
        onLayoutChanged={split.onLayoutChanged}
        className="min-h-0 flex-1"
      >
        <ResizablePanel id="editor" defaultSize="60%" minSize="30%" className="min-w-0">
          <TabsContent value="editor" keepMounted className="h-full">
            {loading ? (
              showEditorSkeleton ? (
                <EditorSkeleton className="h-full min-h-80" />
              ) : (
                <div className="h-full min-h-80" />
              )
            ) : lint.hasIssues ? (
              // Banner and editor read as one framed unit: the wrapper owns
              // the border, rounding, and focus ring; the banner fills the
              // rounded top and the editor drops its own frame.
              <div className="flex h-full min-h-80 flex-col">
                <WhitespaceWarning
                  lint={lint}
                  onClean={() => setDraft(cleanEnvWhitespace(draft))}
                />
                <EnvCodeEditor
                  value={draft}
                  onChange={setDraft}
                  readOnly={readOnly}
                  placeholder="Paste your config here..."
                  className="min-h-0 flex-1 rounded-none border-0 focus-within:ring-0 dark:bg-transparent"
                />
              </div>
            ) : (
              <EnvCodeEditor
                value={draft}
                onChange={setDraft}
                readOnly={readOnly}
                placeholder="Paste your config here..."
                className="h-full min-h-80 rounded-none border-0 focus-within:ring-0 dark:bg-transparent"
              />
            )}
          </TabsContent>

          {dotenv && (
            <TabsContent
              value="table"
              keepMounted
              className="h-full overflow-y-auto p-3 sm:p-4"
            >
              {/* Rows normally diff against the saved version; while a version
                  is open in the compare panel, they diff against that instead,
                  so any older version can be reviewed (and cherry-picked from)
                  in place. */}
              <EnvTable
                text={draft}
                onChange={readOnly ? () => {} : setDraft}
                readOnly={readOnly}
                baseline={compare?.text ?? stored}
                comparing={compare !== null}
                focusKey={view === "table" ? ask?.names[0] : undefined}
                onSendValue={(key, value) => setSending({ label: key, value })}
                onSendLines={(lines, count) =>
                  setSending({ label: `${count} ${count === 1 ? "key" : "keys"} from ${file.name}`, value: lines, file: file.name })
                }
              />
            </TabsContent>
          )}
        </ResizablePanel>

        {/* One docked slot for review and history: resizable, and the split
            persists per device. Review keeps editing live on the left. */}
        {!isMobile && activePanel && (
          <>
            <ResizableHandle withHandle />
            <ResizablePanel id="side" defaultSize="40%" minSize="20%" className="min-w-0">
              <aside className="bg-sidebar/40 flex h-full flex-col overflow-hidden">
                {/* One header row; in a compare it becomes back + timestamp +
                    stats instead of stacking a second title underneath. */}
                <div
                  className={cn(
                    "flex h-10 shrink-0 items-center gap-2 border-b pr-2",
                    activePanel === "history" && compare ? "pl-2" : "pl-3",
                  )}
                >
                  {activePanel === "history" && compare ? (
                    <>
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        aria-label="Back to versions"
                        className="text-muted-foreground"
                        onClick={() => setCompare(null)}
                      >
                        <ChevronLeft />
                      </Button>
                      <span className="shrink-0 truncate text-sm font-medium">
                        {relativeTime(new Date(compare.createdAt))}
                      </span>
                      <span className="text-muted-foreground shrink-0 text-xs">
                        vs
                      </span>
                      {/* Diff the base against any version, not just current. */}
                      <Select
                        value={againstId ?? "current"}
                        onValueChange={(v) =>
                          void chooseAgainst(v === "current" ? null : v)
                        }
                      >
                        <SelectTrigger size="sm" className="h-7 w-auto gap-1">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="current">Current</SelectItem>
                          {(history ?? [])
                            .filter((v) => !v.isCurrent && v.id !== compare.id)
                            .map((v) => (
                              <SelectItem key={v.id} value={v.id}>
                                {relativeTime(new Date(v.createdAt))}
                              </SelectItem>
                            ))}
                        </SelectContent>
                      </Select>
                      <span className="ml-auto shrink-0">
                        {compareStatsLine}
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="text-sm font-medium">
                        {activePanel === "review"
                          ? "Review changes"
                          : "Version history"}
                      </span>
                      {activePanel === "review"
                        ? diffStatsLine
                        : history &&
                          history.length > 0 && (
                            <span className="text-muted-foreground text-xs tabular-nums">
                              {history.length}{" "}
                              {history.length === 1 ? "version" : "versions"}
                            </span>
                          )}
                    </>
                  )}
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label="Close panel"
                    className={cn(
                      "text-muted-foreground",
                      !(activePanel === "history" && compare) && "ml-auto",
                    )}
                    onClick={() => {
                      setPanel(null);
                      setCompare(null);
                    }}
                  >
                    <X />
                  </Button>
                </div>
                <div
                  className={cn(
                    "min-h-0 flex-1 overflow-y-auto",
                    activePanel === "history" && !compare && "p-2",
                  )}
                >
                  {activePanel === "review" ? (
                    <DiffList ops={ops} note={newlineNote} />
                  ) : compare ? (
                    compareBody
                  ) : (
                    historyList
                  )}
                </div>
                {activePanel === "review" && (
                  <div className="flex justify-end gap-2 border-t p-2">
                    {reviewActions}
                  </div>
                )}
                {activePanel === "history" && compareFooter}
              </aside>
            </ResizablePanel>
          </>
        )}
      </ResizablePanelGroup>
      )}

      {/* Phones: the same content as full-width sheets. */}
      {isMobile && (
        <>
          <Sheet
            open={activePanel === "review"}
            onOpenChange={(open) => !open && setPanel(null)}
          >
            <SheetContent side="right" className="gap-0 data-[side=right]:w-full">
              <SheetHeader>
                <SheetTitle>Review changes</SheetTitle>
                <SheetDescription className="font-mono">
                  <span className="text-diff-add">
                    +{stats.added}
                  </span>{" "}
                  <span className="text-diff-remove">
                    -{stats.removed}
                  </span>{" "}
                  against the saved version
                </SheetDescription>
              </SheetHeader>
              <div className="flex-1 overflow-y-auto px-4">
                <div className="rounded-md border">
                  <DiffList ops={ops} note={newlineNote} />
                </div>
              </div>
              <SheetFooter className="flex-row justify-end gap-2">
                {reviewActions}
              </SheetFooter>
            </SheetContent>
          </Sheet>

          <Sheet
            open={activePanel === "history"}
            onOpenChange={(open) => {
              if (!open) {
                setPanel(null);
                setCompare(null);
              }
            }}
          >
            <SheetContent side="right" className="gap-0 data-[side=right]:w-full">
              <SheetHeader>
                <SheetTitle>Version history</SheetTitle>
                <SheetDescription className="font-mono">
                  {file.name}
                </SheetDescription>
              </SheetHeader>
              {compareHeader}
              <div
                className={cn(
                  "flex-1 overflow-y-auto",
                  compare ? "pb-4" : "px-4 pb-4",
                )}
              >
                {compare ? compareBody : historyList}
              </div>
              {compareFooter}
            </SheetContent>
          </Sheet>
        </>
      )}

      {/* Save confirmation: the last look before a version is written. */}
      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Review changes</DialogTitle>
            <DialogDescription className="font-mono text-xs">
              {file.name} {diffStatsLine}
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-[65vh] min-h-40 overflow-y-auto rounded-md border">
            <DiffList ops={ops} note={newlineNote} />
          </div>
          <DialogFooter className="items-center gap-3 sm:justify-between">
            <div className="flex items-center gap-2">
              <Checkbox
                id="skip-save-review"
                checked={skipFutureReviews}
                onCheckedChange={(checked) =>
                  setSkipFutureReviews(checked === true)
                }
              />
              <Label
                htmlFor="skip-save-review"
                className="text-muted-foreground text-xs font-normal"
              >
                Don't show this again
              </Label>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setConfirmOpen(false)}>
                Cancel
              </Button>
              <Button onClick={() => void confirmSave()} loading={saving}>
                <Save />
                Save version
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Load warning: only when unsaved edits would be replaced. */}
      <AlertDialog
        open={pendingLoadId !== null}
        onOpenChange={(open) => !open && setPendingLoadId(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Replace unsaved edits?</AlertDialogTitle>
            <AlertDialogDescription>
              This replaces your unsaved edits to{" "}
              <span className="font-mono text-xs">{file.name}</span>. The
              saved version stays as it is.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="items-center gap-3 sm:justify-between">
            <div className="flex items-center gap-2">
              <Checkbox
                id="skip-load-warning"
                checked={skipFutureLoadWarnings}
                onCheckedChange={(checked) =>
                  setSkipFutureLoadWarnings(checked === true)
                }
              />
              <Label
                htmlFor="skip-load-warning"
                className="text-muted-foreground text-xs font-normal"
              >
                Don't show this again
              </Label>
            </div>
            <div className="flex justify-end gap-2">
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={() => void confirmLoadVersion()}>
                <Import />
                Load version
              </AlertDialogAction>
            </div>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Tabs>
  );
}

// Diff lines are file content, so they render at the editor's size; the two
// often sit side by side and a size mismatch reads as sloppy.
/**
 * What `klef ask` asked for, above the editor: the key, the agent's reason
 * (its own words, shown as text), and what saving does.
 */
function AskBanner({ ask, fileName }: { ask: AskLink; fileName: string }) {
  return (
    <div
      role="status"
      className="bg-muted/40 flex shrink-0 items-start gap-2.5 border-b px-4 py-2.5 text-sm"
    >
      <Bot className="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <p className="text-pretty">
        Your agent asked for{" "}
        {ask.names.map((n, i) => (
          <span key={n}>
            {i > 0 && ", "}
            <code className="font-mono text-xs">{n}</code>
          </span>
        ))}
        {ask.reason ? <span className="text-muted-foreground"> ({ask.reason})</span> : null}.{" "}
        <span className="text-muted-foreground">
          Type {ask.names.length === 1 ? "its value" : "their values"} below, then Save version.{" "}
          {ask.names.length === 1 ? "It's" : "They're"} saved to this file and to {fileName} on your machine; the agent only learns that {ask.names.length === 1 ? "it's" : "they're"} set.
        </span>
      </p>
    </div>
  );
}

function WhitespaceWarning({
  lint,
  onClean,
}: {
  lint: ReturnType<typeof lintEnvText>;
  onClean: () => void;
}) {
  const n = lint.trailingSpaceLines.length;
  const message =
    n === 1
      ? `Line ${lint.trailingSpaceLines[0]} has a trailing space`
      : `${n} lines have trailing spaces`;

  return (
    <div className="border-warning/30 bg-warning/10 text-warning flex items-center gap-2 border-b px-3 py-2 text-xs">
      <TriangleAlert className="size-3.5 shrink-0" />
      <span className="flex-1">
        {message}. Some parsers keep that space as part of the value, so it's
        safest to remove it.
      </span>
      <Button
        variant="ghost"
        size="sm"
        className="text-warning hover:text-warning h-6 shrink-0 px-2"
        onClick={onClean}
      >
        <Eraser className="size-3.5" />
        Clean up
      </Button>
    </div>
  );
}

/** Shared empty set so a re-render with no folds open keeps state identity. */
const NO_FOLDS_OPEN: ReadonlySet<string> = new Set<string>();

/**
 * Identify a fold by what it holds rather than where it sits. The diff is
 * recomputed on every keystroke, so a chunk index would point at a different
 * run of lines each time and an expanded fold would snap shut as soon as the
 * user typed again; a content key survives edits that don't touch that run.
 */
function foldKey(chunk: DiffChunk): string {
  return `${chunk.ops.length}:${chunk.ops[0]?.text ?? ""}`;
}

function DiffList({
  ops,
  note,
}: {
  ops: ReturnType<typeof diffLines>;
  /** Final-newline note (git's "\ No newline at end of file"), if any. */
  note?: string | null;
}) {
  const chunks = useMemo(() => collapseUnchanged(ops), [ops]);
  // Keyed by content (see foldKey), so what the user opened stays open as they
  // keep typing. Keys for folds that no longer exist are simply never matched.
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(NO_FOLDS_OPEN);

  return (
    <div className="font-mono text-sm leading-relaxed">
      {chunks.map((chunk, ci) =>
        chunk.type === "gap" && !expanded.has(foldKey(chunk)) ? (
          <button
            key={ci}
            type="button"
            data-diff="gap"
            className="text-muted-foreground hover:bg-accent hover:text-foreground flex w-full items-center gap-2 px-3 py-0.5 text-left"
            onClick={() =>
              setExpanded((prev) => new Set(prev).add(foldKey(chunk)))
            }
          >
            <UnfoldVertical className="size-3 shrink-0 opacity-60" />
            <span className="text-xs">
              Show {chunk.ops.length} unchanged{" "}
              {chunk.ops.length === 1 ? "line" : "lines"}
            </span>
          </button>
        ) : (
          chunk.ops.map((op, i) => <DiffRow key={`${ci}-${i}`} op={op} />)
        ),
      )}
      {note && (
        <div className="text-muted-foreground flex gap-2 px-3">
          <span className="w-3 shrink-0 text-center opacity-60 select-none">
            \
          </span>
          <span className="italic">{note}</span>
        </div>
      )}
    </div>
  );
}

function DiffRow({ op }: { op: DiffOp }) {
  return (
    <div
      data-diff={op.type}
      className={cn(
        "flex gap-2 px-3",
        op.type === "add"
          ? "bg-diff-add/10 text-diff-add"
          : op.type === "remove"
            ? "bg-diff-remove/10 text-diff-remove"
            : "text-muted-foreground",
      )}
    >
      <span className="w-3 shrink-0 text-center opacity-60 select-none">
        {op.type === "add" ? "+" : op.type === "remove" ? "-" : ""}
      </span>
      <span className="break-all whitespace-pre-wrap">{op.text || " "}</span>
    </div>
  );
}

function SaveShortcutKeys() {
  const mac = isMacPlatform();
  return (
    <KbdGroup className="max-sm:hidden">
      <Kbd>{mac ? "⌘" : "Ctrl"}</Kbd>
      <Kbd>S</Kbd>
    </KbdGroup>
  );
}

/** The history list's shape: a day label over three rows. */
function HistorySkeleton() {
  return (
    <div className="flex flex-col gap-0.5" aria-busy="true">
      <LoadingStatus>Loading versions</LoadingStatus>
      <span className="px-2 pb-1 text-xs">
        <SkeletonText className="w-16" />
      </span>
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex h-9 items-center gap-2.5 px-2">
          <Skeleton className="size-2 shrink-0 rounded-full" />
          <SkeletonText className="w-14 text-sm" />
          <SkeletonText className="w-20 text-xs" />
        </div>
      ))}
    </div>
  );
}

/** "2:32 PM", in the reader's locale. */
function timeOfDay(date: Date): string {
  return date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

/** "Today", "Yesterday", else a short date; the year only when it differs. */
function dayLabel(date: Date, now = new Date()): string {
  const start = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((start(now) - start(date)) / 86_400_000);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  return date.toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: date.getFullYear() === now.getFullYear() ? undefined : "numeric",
  });
}

/** Versions (newest first) in runs that share a day label. */
function groupByDay(versions: VersionSummary[]) {
  const groups: { day: string; versions: VersionSummary[] }[] = [];
  for (const v of versions) {
    const day = dayLabel(new Date(v.createdAt));
    const last = groups.at(-1);
    if (last?.day === day) last.versions.push(v);
    else groups.push({ day, versions: [v] });
  }
  return groups;
}
