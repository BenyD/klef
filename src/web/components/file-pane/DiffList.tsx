import { useMemo, useState } from "react";
import { UnfoldVertical } from "lucide-react";
import { cn } from "../../lib/utils.ts";
import {
  collapseUnchanged,
  diffLines,
  type DiffChunk,
  type DiffOp,
} from "../../../shared/diff.ts";

// Diff lines are file content, so they render at the editor's size; the two
// often sit side by side and a size mismatch reads as sloppy.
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

export function DiffList({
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
    <div className="py-1.5 font-mono text-sm leading-relaxed">
      {chunks.map((chunk, ci) =>
        chunk.type === "gap" && !expanded.has(foldKey(chunk)) ? (
          <button
            key={ci}
            type="button"
            data-diff="gap"
            className="text-muted-foreground hover:bg-accent hover:text-foreground focus-ring-inset flex w-full items-center gap-2 px-3 py-0.5 text-left"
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
