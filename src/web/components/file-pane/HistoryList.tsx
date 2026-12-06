import { ChevronRight } from "lucide-react";
import { type VersionSummary } from "../../structure-api.ts";
import { absoluteTime, relativeTime } from "../../lib/format-time.ts";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "../ui/empty.tsx";
import { Skeleton, SkeletonText } from "../ui/skeleton.tsx";
import { LoadingStatus } from "../ui/loading-status.tsx";

/**
 * Newest first, grouped by day. A row is one target: it opens that version
 * beside the current one, where it can be loaded. No per-row buttons, so the
 * list reads as a list of moments, not a toolbar.
 */
export function HistoryList({
  history,
  onOpen,
}: {
  history: VersionSummary[] | null;
  onOpen: (version: VersionSummary) => void;
}) {
  if (!history) return <HistorySkeleton />;
  if (history.length === 0) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>No versions yet</EmptyTitle>
          <EmptyDescription>Each save adds one here.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  return (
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
                      onClick={() => onOpen(v)}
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
