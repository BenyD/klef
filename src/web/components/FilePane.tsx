import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  Code,
  History,
  PanelRight,
  RotateCcw,
  Save,
  Table2,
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
  diffLines,
  diffStats,
  finalNewlineNote,
  isUnchanged,
} from "../../shared/diff.ts";
import {
  getCurrentVersion,
  getVersion,
  listVersions,
  type VersionSummary,
} from "../structure-api.ts";
import { cleanEnvWhitespace, lintEnvText } from "../lib/env-lint.ts";
import { detectFormat, isDotenv } from "../lib/config-format.ts";
import { relativeTime } from "../lib/format-time.ts";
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
import { Kbd, KbdGroup } from "./ui/kbd.tsx";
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
import { LoadingStatus } from "./ui/loading-status.tsx";
import { EditorSkeleton } from "./skeletons.tsx";
import { useDelayedLoading } from "../lib/use-delayed-loading.ts";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./ui/tabs.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip.tsx";
import { IconButton } from "./ui/icon-button.tsx";
import { Callout } from "./ui/callout.tsx";
import { SendSecretDialog, type SendInitial } from "./SendSecretDialog.tsx";
import { isSendFileName } from "../../shared/send.ts";
import { AskBanner, WhitespaceWarning } from "./file-pane/notices.tsx";
import { DiffList } from "./file-pane/DiffList.tsx";
import { HistoryList } from "./file-pane/HistoryList.tsx";
import {
  CompareAgainstSelect,
  CompareBack,
  CompareBody,
  CompareFooter,
  CompareHeader,
  DiffStatsLine,
} from "./file-pane/CompareView.tsx";
import { FileMoreMenu } from "./file-pane/FileMoreMenu.tsx";
import { LoadVersionDialog, SaveReviewDialog } from "./file-pane/ConfirmDialogs.tsx";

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
    // The banner above the toolbar already says why; no toast on top.
    if (readOnly || noKey) return;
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
          description: "Your edits are kept. Check History or save anyway.",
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
      toast.info("Loaded as draft. Save to restore.");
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

  const diffStatsLine = <DiffStatsLine stats={stats} />;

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

  const historyList = (
    <HistoryList history={history} onOpen={(v) => void openCompare(v)} />
  );

  // Read-only diff of an older version against the current saved version,
  // shown in place of the timeline with a back affordance.
  const compareStatsLine = compareStats && <DiffStatsLine stats={compareStats} />;

  const compareHeader = compare && (
    <CompareHeader
      compare={compare}
      againstId={againstId}
      history={history}
      stats={compareStats}
      onBack={() => setCompare(null)}
      onChoose={(id) => void chooseAgainst(id)}
    />
  );

  const compareBody = compare && compareOps && (
    <CompareBody compare={compare} againstText={againstText} ops={compareOps} />
  );

  const compareFooter = compare && (
    <CompareFooter onLoad={() => requestLoadVersion(compare.id)} />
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
        <Callout
          tone="destructive"
          role="alert"
          className="rounded-none border-x-0 border-t-0 px-4 py-2"
        >
          {noKey.message}
        </Callout>
      ) : (noKey || readOnly) && (
        <div role="status" className="bg-muted-subtle text-muted-foreground border-b px-4 py-2 text-sm text-pretty">
          {noKey
            ? "Waiting for a team admin to give you access."
            : "Read only."}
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
          <FileMoreMenu
            loading={loading}
            onCopy={copyToClipboard}
            onDownload={exportFile}
            onSend={
              isSendFileName(file.name)
                ? () => setSending({ label: file.name, value: draft, file: file.name })
                : undefined
            }
            sendDisabled={draft === ""}
            onCopyAgentPrompt={copyAgentPrompt}
            onDiscard={changed ? () => setDraft(stored) : undefined}
          />
        </div>
      </div>

      {ask && !loading && !showAskPanel && <AskBanner ask={ask} />}

      {showAskPanel ? (
        <AskPanel
          ask={heldAsk}
          fileName={file.name}
          projectName={file.project}
          existing={new Set(heldAsk.names.filter((n) => askAnswered(stored, n)))}
          blocked={
            readOnly
              ? "Someone with write access has to add these."
              : noKey
                ? "You can save once you have access."
                : changed
                  ? "Unsaved edits here. Open the file to save or discard them."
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
                      <CompareBack onBack={() => setCompare(null)} />
                      <span className="shrink-0 truncate text-sm font-medium">
                        {relativeTime(new Date(compare.createdAt))}
                      </span>
                      <span className="text-muted-foreground shrink-0 text-xs">
                        vs
                      </span>
                      <CompareAgainstSelect
                        compare={compare}
                        againstId={againstId}
                        history={history}
                        onChoose={(id) => void chooseAgainst(id)}
                      />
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
                  <IconButton
                    size="icon-xs"
                    label="Close panel"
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
                  </IconButton>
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

      <SaveReviewDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        fileName={file.name}
        stats={diffStatsLine}
        ops={ops}
        note={newlineNote}
        skipFuture={skipFutureReviews}
        onSkipFutureChange={setSkipFutureReviews}
        saving={saving}
        onConfirm={() => void confirmSave()}
      />

      <LoadVersionDialog
        open={pendingLoadId !== null}
        onCancel={() => setPendingLoadId(null)}
        fileName={file.name}
        skipFuture={skipFutureLoadWarnings}
        onSkipFutureChange={setSkipFutureLoadWarnings}
        onConfirm={() => void confirmLoadVersion()}
      />
    </Tabs>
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
