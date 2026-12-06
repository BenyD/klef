// SPDX-License-Identifier: AGPL-3.0-or-later
import { FileText } from "lucide-react";
import { cn } from "../lib/utils.ts";

/**
 * How many files a project or group holds, the same everywhere it appears
 * (sidebar, list headers): a small pill with a file icon, so the number
 * says what it counts without a word after it. Screen readers get "N files".
 */
export function FileCountBadge({
  count,
  className,
}: {
  count: number;
  className?: string;
}) {
  const label = `${count} ${count === 1 ? "file" : "files"}`;
  return (
    <span
      title={label}
      className={cn(
        "bg-muted-subtle text-muted-foreground inline-flex h-5 shrink-0 items-center gap-1 rounded-md px-1.5 text-[11px] font-medium tabular-nums",
        className,
      )}
    >
      <FileText className="size-3 opacity-70" aria-hidden="true" />
      <span aria-hidden="true">{count}</span>
      <span className="sr-only">{label}</span>
    </span>
  );
}
