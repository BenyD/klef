import { ChevronLeft, RotateCcw } from "lucide-react";
import {
  finalNewlineNote,
  isUnchanged,
  type DiffOp,
} from "../../../shared/diff.ts";
import type { VersionSummary } from "../../structure-api.ts";
import { relativeTime } from "../../lib/format-time.ts";
import { Button } from "../ui/button.tsx";
import { IconButton } from "../ui/icon-button.tsx";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../ui/select.tsx";
import { DiffList } from "./DiffList.tsx";

/** One older version decrypted as the base of a read-only diff. */
export interface CompareBase {
  id: string;
  createdAt: string;
  text: string;
}

/** "+3 -1", in the diff colours. */
export function DiffStatsLine({
  stats,
}: {
  stats: { added: number; removed: number };
}) {
  return (
    <span className="font-mono text-xs">
      <span className="text-diff-add">+{stats.added}</span>{" "}
      <span className="text-diff-remove">-{stats.removed}</span>
    </span>
  );
}

/** Back to the list. */
export function CompareBack({ onBack }: { onBack: () => void }) {
  return (
    <IconButton
      size="icon-xs"
      label="Back to versions"
      className="text-muted-foreground"
      onClick={onBack}
    >
      <ChevronLeft />
    </IconButton>
  );
}

/** Any version can sit on the other side of the diff, not just current. */
export function CompareAgainstSelect({
  compare,
  againstId,
  history,
  onChoose,
}: {
  compare: CompareBase;
  againstId: string | null;
  history: VersionSummary[] | null;
  onChoose: (id: string | null) => void;
}) {
  // Named here, not left to SelectValue, which would show the version's id.
  const against = history?.find((v) => v.id === againstId);
  return (
    <Select
      value={againstId ?? "current"}
      onValueChange={(v) => onChoose(v === "current" ? null : v)}
    >
      <SelectTrigger size="sm" className="w-auto gap-1">
        <SelectValue>
          {against ? relativeTime(new Date(against.createdAt)) : "Current"}
        </SelectValue>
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
  );
}

/**
 * The phone sheet's compare header: back, the version's time, "vs" the
 * other side, and the stats.
 */
export function CompareHeader({
  compare,
  againstId,
  history,
  stats,
  onBack,
  onChoose,
}: {
  compare: CompareBase;
  againstId: string | null;
  history: VersionSummary[] | null;
  stats: { added: number; removed: number } | null;
  onBack: () => void;
  onChoose: (id: string | null) => void;
}) {
  return (
    <div className="flex items-center gap-1.5 border-b px-2 py-1.5">
      <CompareBack onBack={onBack} />
      <span className="shrink-0 truncate text-sm">
        {relativeTime(new Date(compare.createdAt))}
      </span>
      <span className="text-muted-foreground shrink-0 text-xs">vs</span>
      <CompareAgainstSelect
        compare={compare}
        againstId={againstId}
        history={history}
        onChoose={onChoose}
      />
      <span className="ml-auto shrink-0">
        {stats && <DiffStatsLine stats={stats} />}
      </span>
    </div>
  );
}

/** Read-only diff of an older version against the other side. */
export function CompareBody({
  compare,
  againstText,
  ops,
}: {
  compare: CompareBase;
  againstText: string;
  ops: DiffOp[];
}) {
  return (
    <>
      {isUnchanged(compare.text, againstText) && (
        <p className="text-muted-foreground border-b px-3 py-2 text-xs">
          These two versions have the same content.
        </p>
      )}
      <DiffList ops={ops} note={finalNewlineNote(againstText, compare.text)} />
    </>
  );
}

export function CompareFooter({ onLoad }: { onLoad: () => void }) {
  return (
    <div className="flex justify-end border-t p-2">
      <Button size="sm" onClick={onLoad}>
        <RotateCcw />
        Load this version
      </Button>
    </div>
  );
}
