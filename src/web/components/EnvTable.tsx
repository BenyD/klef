import {
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { Diff, Plus, RotateCcw, Send, Trash2, Undo2 } from "lucide-react";
import { cn } from "../lib/utils.ts";
import {
  appendBlock,
  appendEntry,
  diffEntryRows,
  ENV_KEY_RE,
  isEnvBlock,
  parseEnvText,
  pickEntries,
  removeLine,
  removeLines,
  setEntry,
  splitEntryLine,
  type EntryChange,
  type EnvEntry,
} from "../../shared/env-table.ts";
import { Button } from "./ui/button.tsx";
import { Checkbox } from "./ui/checkbox.tsx";
import { Input } from "./ui/input.tsx";
import { Kbd } from "./ui/kbd.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip.tsx";

interface Props {
  text: string;
  onChange: (next: string) => void;
  /** Saved text the diff toggle compares against. */
  baseline?: string;
  /** True while an older version is open in the compare panel; keeps the diff view on. */
  comparing?: boolean;
  /** A key whose value gets the cursor once its row is there: what `klef ask` asked for. */
  focusKey?: string;
  /** Offer to send a row's value once, as a link (Send a secret). */
  onSendValue?: (key: string, value: string) => void;
  /** Offer to send the selected rows as one link: their lines, and how many keys. */
  onSendLines?: (lines: string, count: number) => void;
  /** A team environment this person can read but not change: no editing controls. */
  readOnly?: boolean;
}

// Inputs sit dense in rows here; a halo reads as a blob at this size. A
// hairline accent border marks the focused cell instead. Cells are text
// fields, so the app's focus-ring (for controls) is not for them.
const CELL_FOCUS =
  "focus-visible:ring-0 focus-visible:border-ring aria-invalid:ring-0";

// The add-key row lights up as a whole when either field has focus, so the
// field itself adds no second border: a white fill says which side you're in.
const ADD_FIELD_FOCUS =
  "focus-visible:ring-0 focus-visible:border-transparent focus-visible:bg-background dark:focus-visible:bg-background aria-invalid:ring-0";

// The KV lens over the same draft the raw editor edits. Every change maps to
// a one-line mutation of the underlying text (see env-table.ts), so comments
// and formatting survive and the diff/save flow downstream is unchanged.
//
// The table stays clean by default; the Diff toggle overlays changes inline
// (old lines red, current rows green), matching the review panel's colors.
export function EnvTable({ text, onChange, baseline, comparing = false, focusKey, onSendValue, onSendLines, readOnly = false }: Props) {
  // Changes show by default; the toggle is for hiding them while editing.
  const [diffWanted, setDiffWanted] = useState(true);
  // Bulk selection, keyed by line index. Any text change shifts indices, so
  // the selection resets rather than silently pointing at different rows.
  const [selectedRows, setSelectedRows] = useState<Set<number>>(new Set());
  useEffect(() => {
    setSelectedRows(new Set());
  }, [text]);

  const lines = parseEnvText(text);
  // A trailing "" element is just the file's final newline, not a blank row.
  // Blank lines are hidden entirely: they'd render as empty separator rows,
  // and the comment headers already delimit sections. They survive verbatim
  // in the text; the Code view is where whitespace is edited.
  const visible = (
    lines.length > 0 && lines[lines.length - 1]!.raw === ""
      ? lines.slice(0, -1)
      : lines
  ).filter((l) => l.kind === "entry" || l.raw.trim() !== "");
  const entries = visible.filter((l): l is EnvEntry => l.kind === "entry");

  const rowDiff =
    baseline === undefined ? null : diffEntryRows(baseline, text);
  const showDiff = (comparing || diffWanted) && rowDiff !== null;
  const dirty =
    rowDiff !== null && (rowDiff.changes.size > 0 || rowDiff.removed.length > 0);

  // Put the cursor on the asked-for key's value once its row exists, once.
  const rootRef = useRef<HTMLDivElement>(null);
  const focused = useRef<string | null>(null);
  const hasFocusKey = focusKey !== undefined && entries.some((e) => e.key === focusKey);
  useEffect(() => {
    if (!focusKey || !hasFocusKey || focused.current === focusKey) return;
    const input = rootRef.current?.querySelector<HTMLInputElement>(
      `input[aria-label="Value for ${CSS.escape(focusKey)}"]`,
    );
    if (!input) return;
    focused.current = focusKey;
    input.focus();
  }, [focusKey, hasFocusKey]);

  // Read-only members can still pick rows to send; only editors delete them.
  const selectable = !readOnly || onSendLines !== undefined;
  const allSelected =
    entries.length > 0 && entries.every((e) => selectedRows.has(e.index));

  function toggleAll(checked: boolean) {
    setSelectedRows(checked ? new Set(entries.map((e) => e.index)) : new Set());
  }

  function toggleRow(index: number, checked: boolean) {
    setSelectedRows((prev) => {
      const next = new Set(prev);
      if (checked) next.add(index);
      else next.delete(index);
      return next;
    });
  }

  // Pasting a whole env block into any input splits it into rows (appended
  // verbatim, so comments and formatting survive). Returns whether handled.
  function pasteBlock(block: string): boolean {
    if (!isEnvBlock(block)) return false;
    onChange(appendBlock(text, block));
    return true;
  }

  return (
    <div ref={rootRef} className="flex flex-col gap-3">
      {/* One table: a header row that names the columns (and turns into
          the bulk actions while rows are selected), the rows, then the add
          row as its last line. */}
      <div className="overflow-hidden rounded-lg border">
      {entries.length > 0 && (
        <div className="bg-muted/40 text-muted-foreground flex h-9 items-center gap-2 border-b px-2 text-xs font-medium">
          {selectable && (
            <Checkbox
              checked={allSelected}
              indeterminate={!allSelected && selectedRows.size > 0}
              onCheckedChange={(checked) => toggleAll(checked === true)}
              aria-label="Select all keys"
              className="ml-0.5"
            />
          )}
          {selectedRows.size > 0 ? (
            // The count on the left; what to do with the selection on the
            // right, as icons beside the Changes toggle.
            <div className="flex flex-1 items-center gap-1 pl-1.5">
              <span className="text-foreground">{selectedRows.size} selected</span>
              <div className="ml-auto flex items-center gap-0.5">
                {onSendLines && (
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          aria-label={`Send ${selectedRows.size} selected as a link`}
                          className="text-muted-foreground hover:text-foreground"
                          onClick={() => onSendLines(pickEntries(text, selectedRows), selectedRows.size)}
                        >
                          <Send />
                        </Button>
                      }
                    />
                    <TooltipContent>Send as a link</TooltipContent>
                  </Tooltip>
                )}
                {!readOnly && (
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          aria-label={`Delete ${selectedRows.size} selected`}
                          className="text-muted-foreground hover:text-destructive"
                          onClick={() => onChange(removeLines(text, [...selectedRows]))}
                        >
                          <Trash2 />
                        </Button>
                      }
                    />
                    <TooltipContent>Delete</TooltipContent>
                  </Tooltip>
                )}
              </div>
            </div>
          ) : (
            <>
              <span className="w-2/5 max-w-56 shrink-0 px-1.5">Key</span>
              <span className="flex-1 px-1.5">Value</span>
            </>
          )}
          {baseline !== undefined && (
            <Button
              variant={showDiff ? "secondary" : "ghost"}
              size="xs"
              aria-label="Show changes"
              aria-pressed={showDiff}
              disabled={comparing}
              onClick={() => setDiffWanted((v) => !v)}
              className={cn("relative", selectedRows.size === 0 && "ml-auto")}
            >
              <Diff />
              {comparing ? "Comparing" : "Changes"}
              {dirty && !showDiff && (
                <span className="bg-primary size-1.5 rounded-full" aria-label="unsaved changes" />
              )}
            </Button>
          )}
        </div>
      )}
      {(visible.length > 0 ||
        (showDiff && (rowDiff?.removed.length ?? 0) > 0)) && (
        <div>
          <ul className="divide-y">
            {visible.map((line) =>
              line.kind === "entry" ? (
                <EntryRow
                  key={`${line.index}:${line.raw}`}
                  entry={line}
                  change={showDiff ? rowDiff?.changes.get(line.index) : undefined}
                  selected={selectedRows.has(line.index)}
                  onSelect={(checked) => toggleRow(line.index, checked)}
                  onEdit={(next) => onChange(setEntry(text, line.index, next))}
                  onRemove={() => onChange(removeLine(text, line.index))}
                  onSend={onSendValue ? () => onSendValue(line.key, line.value) : undefined}
                  onPasteBlock={pasteBlock}
                  readOnly={readOnly}
                  selectable={selectable}
                />
              ) : (
                <li
                  key={`${line.index}:${line.raw}`}
                  className="text-muted-foreground px-3 py-1.5 font-mono text-xs whitespace-pre-wrap"
                >
                  {line.raw || "\u{a0}"}
                </li>
              ),
            )}
            {/* Keys the baseline has that the draft doesn't, as removed diff
                lines. Restore appends at the end; the original position went
                away with the line, and the crypto contract forbids
                re-serializing. */}
            {showDiff &&
              rowDiff?.removed.map((r, i) => (
                <li
                  key={`removed:${i}:${r.key}`}
                  className="flex items-center gap-2 bg-diff-remove/5 py-0.5 pr-2 pl-3"
                >
                  <span className="w-3 shrink-0 text-center font-mono text-xs text-diff-remove/60 select-none">
                    -
                  </span>
                  <span className="min-w-0 flex-1 truncate font-mono text-xs text-diff-remove line-through">
                    {`${r.key}=${r.value}`}
                  </span>
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          aria-label="Restore"
                          className="shrink-0 text-diff-remove/70 hover:text-diff-remove"
                          onClick={() =>
                            onChange(appendEntry(text, r.key, r.value))
                          }
                        >
                          <Undo2 />
                        </Button>
                      }
                    />
                    <TooltipContent>Restore key</TooltipContent>
                  </Tooltip>
                </li>
              ))}
          </ul>
        </div>
      )}
      {!readOnly && (
        <AddRow
          onAdd={(key, value) => onChange(appendEntry(text, key, value))}
          onPasteBlock={pasteBlock}
          first={visible.length === 0}
        />
      )}
      </div>
    </div>
  );
}

// Shared paste hook-up: intercept the paste only when it's an env block.
function blockPasteHandler(onPasteBlock: (block: string) => boolean) {
  return (e: ClipboardEvent<HTMLInputElement>) => {
    if (onPasteBlock(e.clipboardData.getData("text"))) e.preventDefault();
  };
}

// Inputs hold local state while focused and commit on blur/Enter. Committing
// per keystroke would rewrite the draft mid-edit, and a momentarily invalid
// key (e.g. cleared to retype) would reclassify the line and drop the input.
function EntryRow({
  entry,
  change,
  selected,
  onSelect,
  onEdit,
  onRemove,
  onSend,
  onPasteBlock,
  readOnly,
  selectable,
}: {
  entry: EnvEntry;
  change?: EntryChange;
  selected: boolean;
  onSelect: (checked: boolean) => void;
  onEdit: (next: { key?: string; value?: string }) => void;
  onRemove: () => void;
  onSend?: () => void;
  onPasteBlock: (block: string) => boolean;
  readOnly: boolean;
  selectable: boolean;
}) {
  const onPaste = blockPasteHandler(onPasteBlock);
  const [key, setKey] = useState(entry.key);
  const [value, setValue] = useState(entry.value);
  useEffect(() => {
    setKey(entry.key);
    setValue(entry.value);
  }, [entry.key, entry.value]);

  const keyValid = ENV_KEY_RE.test(key);

  function commit() {
    const next: { key?: string; value?: string } = {};
    if (keyValid && key !== entry.key) next.key = key;
    if (!keyValid) setKey(entry.key); // revert an invalid key on blur
    if (value !== entry.value) next.value = value;
    if (next.key !== undefined || next.value !== undefined) onEdit(next);
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") e.currentTarget.blur();
    if (e.key === "Escape") {
      setKey(entry.key);
      setValue(entry.value);
    }
  }

  return (
    <li className="flex flex-col">
      {/* The baseline's line, diff-style, with the current row green below;
          one click puts the old value back. */}
      {change?.status === "modified" && (
        <div className="flex items-center gap-2 bg-diff-remove/5 py-0.5 pr-2 pl-3">
          <span className="w-3 shrink-0 text-center font-mono text-xs text-diff-remove/60 select-none">
            -
          </span>
          <span className="min-w-0 flex-1 truncate font-mono text-xs text-diff-remove line-through">
            {`${entry.key}=${change.baseValue ?? ""}`}
          </span>
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label="Revert"
                  className="shrink-0 text-diff-remove/70 hover:text-diff-remove"
                  onClick={() => onEdit({ value: change.baseValue ?? "" })}
                >
                  <RotateCcw />
                </Button>
              }
            />
            <TooltipContent>Revert value</TooltipContent>
          </Tooltip>
        </div>
      )}
      <div
        className={cn(
          "group/row hover:bg-muted/30 flex items-center gap-2 px-2 py-1 transition-interactive",
          change && "bg-diff-add/5",
        )}
      >
        {selectable && (
          <Checkbox
            checked={selected}
            onCheckedChange={(checked) => onSelect(checked === true)}
            aria-label={`Select ${entry.key}`}
            className="ml-0.5"
          />
        )}
        <Input
          aria-label={`Key for ${entry.key}`}
          value={key}
          readOnly={readOnly}
          aria-invalid={!keyValid || undefined}
          onChange={(e) => setKey(e.target.value)}
          onBlur={commit}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          className={cn(
            "h-7 w-2/5 max-w-56 shrink-0 border-transparent bg-transparent px-1.5 font-mono text-xs text-ellipsis shadow-none dark:bg-transparent",
            CELL_FOCUS,
            !keyValid && "text-destructive",
          )}
        />
        {/* Long values fade out with an ellipsis well before the row icons
            instead of clipping against them; the full text is there on focus. */}
        <Input
          aria-label={`Value for ${entry.key}`}
          value={value}
          readOnly={readOnly}
          onChange={(e) => setValue(e.target.value)}
          onBlur={commit}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          placeholder="empty"
          className={cn(
            "h-7 flex-1 border-transparent bg-transparent pr-4 pl-1.5 font-mono text-xs text-ellipsis shadow-none dark:bg-transparent",
            CELL_FOCUS,
          )}
        />
        {onSend && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Send ${entry.key} once, as a link`}
            title="Send once, as a link"
            onClick={onSend}
            className="text-muted-foreground opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100 focus-visible:opacity-100 max-sm:opacity-100"
          >
            <Send />
          </Button>
        )}
        {!readOnly && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Delete ${entry.key}`}
            title="Delete key"
            onClick={onRemove}
            className="text-muted-foreground hover:text-destructive opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100 focus-visible:opacity-100 max-sm:opacity-100"
          >
            <Trash2 />
          </Button>
        )}
      </div>
    </li>
  );
}

// The add row shares the table's column grid (a + where the checkbox sits,
// then key = value), framed with a dashed edge so it reads as "a row you can
// add", not two loose inputs. Enter adds; pasting `KEY=value` into the key
// field splits it across both fields, and a multi-line paste appends as a
// block like everywhere else in the table.
function AddRow({
  onAdd,
  onPasteBlock,
  first = false,
}: {
  onAdd: (key: string, value: string) => void;
  onPasteBlock: (block: string) => boolean;
  /** No rows above it: no rule on top. */
  first?: boolean;
}) {
  const [key, setKey] = useState("");
  const [value, setValue] = useState("");
  const keyRef = useRef<HTMLInputElement>(null);

  const keyValid = ENV_KEY_RE.test(key);
  const onPaste = blockPasteHandler(onPasteBlock);

  function onKeyPaste(e: ClipboardEvent<HTMLInputElement>) {
    const text = e.clipboardData.getData("text");
    if (onPasteBlock(text)) {
      e.preventDefault();
      return;
    }
    const split = splitEntryLine(text);
    if (split) {
      e.preventDefault();
      setKey(split.key);
      setValue(split.value);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!keyValid) return;
    onAdd(key, value);
    setKey("");
    setValue("");
    // Straight on to the next one.
    keyRef.current?.focus();
  }

  return (
    <form
      onSubmit={submit}
      className={cn(
        "focus-within:bg-muted/40 flex items-center gap-2 px-2 py-1 transition-interactive",
        !first && "border-t",
      )}
    >
      <span
        className="text-muted-foreground ml-0.5 flex size-4 shrink-0 items-center justify-center"
        aria-hidden="true"
      >
        <Plus className="size-3.5" />
      </span>
      <Input
        ref={keyRef}
        aria-label="New key"
        placeholder="NEW_KEY"
        value={key}
        aria-invalid={(key !== "" && !keyValid) || undefined}
        onChange={(e) => setKey(e.target.value)}
        onPaste={onKeyPaste}
        className={cn(
          "h-7 w-2/5 max-w-56 shrink-0 border-transparent bg-transparent px-1.5 font-mono text-xs shadow-none dark:bg-transparent",
          ADD_FIELD_FOCUS,
        )}
      />
      <Input
        aria-label="New value"
        placeholder="value, or paste KEY=value"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onPaste={onPaste}
        className={cn(
          "h-7 flex-1 border-transparent bg-transparent px-1.5 font-mono text-xs shadow-none dark:bg-transparent",
          ADD_FIELD_FOCUS,
        )}
      />
      {keyValid && (
        <span className="text-muted-foreground flex shrink-0 items-center gap-1 text-xs max-sm:hidden">
          <Kbd>↵</Kbd>
          to add
        </span>
      )}
      <Button
        type="submit"
        size="sm"
        variant="secondary"
        disabled={!keyValid}
        className="shrink-0"
      >
        Add key
      </Button>
    </form>
  );
}
