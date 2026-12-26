// SPDX-License-Identifier: AGPL-3.0-or-later
import { cn } from "../lib/utils.ts";

/**
 * How many files a project holds: a quiet number at the end of its row.
 * The tooltip and screen readers get "N files".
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
        "text-muted-foreground shrink-0 text-xs tabular-nums",
        className,
      )}
    >
      <span aria-hidden="true">{count}</span>
      <span className="sr-only">{label}</span>
    </span>
  );
}
