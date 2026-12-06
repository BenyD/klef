import type { ReactNode } from "react";
import { ChevronDown, FileText, FolderPlus, Plus } from "lucide-react";
import { Button } from "../ui/button.tsx";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "../ui/empty.tsx";

// Guided empty state: names the single next action so a fresh vault is never
// a dead end.
export function NextStep({
  icon,
  title,
  description,
  actionLabel,
  onAction,
  preview,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  /** Absent when there is nothing for this person to do yet. */
  actionLabel?: string;
  onAction?: () => void;
  /** A ghost of what the action makes, shown above the copy. */
  preview?: ReactNode;
}) {
  return (
    <div className="flex flex-1 items-center justify-center p-4 sm:p-8">
      <Empty className="max-w-lg flex-none gap-6 border px-6 py-10 sm:px-10">
        {preview ?? (
          <EmptyMedia variant="icon" className="mb-0">
            {icon}
          </EmptyMedia>
        )}
        <EmptyHeader>
          <EmptyTitle className="text-lg">{title}</EmptyTitle>
          <EmptyDescription>{description}</EmptyDescription>
        </EmptyHeader>
        {actionLabel && onAction && (
          <EmptyContent>
          <Button onClick={onAction}>
            <Plus />
            {actionLabel}
          </Button>
        </EmptyContent>
        )}
      </Empty>
    </div>
  );
}

/** The first project as the overview will show it, drawn in placeholder. */
export function ProjectPreview() {
  return (
    <div
      aria-hidden="true"
      className="bg-background shadow-raised w-full max-w-64 overflow-hidden rounded-lg border text-left select-none"
    >
      <div className="bg-muted-subtle flex h-8 items-center gap-2 border-b px-3">
        <ChevronDown className="text-muted-foreground size-3" />
        <FolderPlus className="text-muted-foreground size-3.5" />
        <span className="text-muted-foreground text-xs font-medium">
          your-app
        </span>
      </div>
      {[".env.local", ".env.production"].map((name) => (
        <div
          key={name}
          className="flex h-8 items-center gap-2 border-b pr-3 pl-8 last:border-b-0"
        >
          <FileText className="text-muted-foreground size-3" />
          <span className="text-muted-foreground font-mono text-xs">
            {name}
          </span>
          <span className="bg-muted ml-auto h-1.5 w-8 rounded-full" />
        </div>
      ))}
    </div>
  );
}
