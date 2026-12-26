import type { ReactNode } from "react";
import { cn } from "../lib/utils.ts";
import { Skeleton, SkeletonText } from "./ui/skeleton.tsx";
import { LoadingStatus } from "./ui/loading-status.tsx";
import { PageTitle } from "./ui/page-title.tsx";

// The settings dialog's layout, Linear-style: each page has one sticky
// heading, then sections; a section is a title over a bordered card, and
// every setting in it is a row with its label and a one-line hint on the
// left and its control on the right. One heading level per group, one line
// of help per setting. Anything longer belongs in the flow it explains.

/** A settings page: sticky title and one-line summary, then its sections. */
export function SettingsPage({
  title,
  description,
  children,
}: {
  title: string;
  /** Left out when it would only repeat the title. */
  description?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-full flex-col">
      {/* On phones the tab bar right above already names the page, so only the
          summary shows, as the first line of the content. */}
      <header
        className={cn(
          "bg-popover px-4 pt-4 md:sticky md:top-0 md:z-10 md:border-b md:py-4 md:pr-12 md:pl-6",
          !description && "max-md:sr-only",
        )}
      >
        <PageTitle as="h2" className="max-md:sr-only">{title}</PageTitle>
        {description && (
          <p className="text-muted-foreground text-xs">{description}</p>
        )}
      </header>
      <div className="flex flex-col gap-8 p-4 md:p-6">{children}</div>
    </div>
  );
}

/**
 * A titled group of rows in one bordered card. `action` sits at the right of
 * the title (e.g. "Add passkey"); `tone="danger"` tints the card for
 * destructive settings and keeps them visibly apart.
 */
export function SettingsSection({
  title,
  description,
  action,
  tone = "default",
  id,
  children,
}: {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  tone?: "default" | "danger";
  id?: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className="flex scroll-mt-20 flex-col gap-2">
      <div className="flex min-h-7 items-end justify-between gap-4">
        <div className="min-w-0">
          <h3
            className={cn(
              "text-sm font-medium",
              // Danger is said by the destructive button, not by painting
              // the whole section red.
              tone === "danger" && "text-muted-foreground",
            )}
          >
            {title}
          </h3>
          {description && (
            <p className="text-muted-foreground text-xs">{description}</p>
          )}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      <div
        className={cn(
          "bg-card shadow-raised divide-y overflow-hidden rounded-xl border",
        )}
      >
        {children}
      </div>
    </section>
  );
}

/**
 * One setting: label and a one-line hint on the left, the control on the
 * right. A control too wide to share the line on a phone (a text field, a
 * pair of buttons) sets `stack` and drops under the label there. `children` renders under the row (an expanded form, a list), inside
 * the same card cell.
 */
export function SettingRow({
  label,
  hint,
  htmlFor,
  control,
  leading,
  stack = false,
  children,
  className,
}: {
  label: ReactNode;
  hint?: ReactNode;
  /** Ties the label to the control for screen readers and clicks. */
  htmlFor?: string;
  control?: ReactNode;
  /** An icon or avatar before the label. */
  leading?: ReactNode;
  /** On phones, put the control on its own line. */
  stack?: boolean;
  children?: ReactNode;
  className?: string;
}) {
  const Label = htmlFor ? "label" : "span";
  return (
    <div className={cn("flex flex-col gap-3 px-4 py-3", className)}>
      <div
        className={cn(
          "flex",
          stack
            ? "flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
            : "items-center justify-between gap-4",
        )}
      >
        <div className="flex min-w-0 items-center gap-3">
          {leading}
          <div className="flex min-w-0 flex-col">
            <Label htmlFor={htmlFor} className="text-sm font-medium">
              {label}
            </Label>
            {hint && (
              <span className="text-muted-foreground text-xs wrap-anywhere">{hint}</span>
            )}
          </div>
        </div>
        {control && (
          <div className="flex shrink-0 items-center gap-2">{control}</div>
        )}
      </div>
      {children}
    </div>
  );
}

/**
 * A list of `rows` SettingRows still loading, for a card whose rows carry a
 * leading tile and a 28px control (passkeys, access tokens). The same row,
 * so the card keeps its height when the list lands.
 */
export function SettingRowsSkeleton({
  rows = 2,
  stack,
  label,
}: {
  rows?: number;
  /** Match the rows it stands in for. */
  stack?: boolean;
  /** Announced to screen readers, e.g. "Loading passkeys". */
  label: string;
}) {
  return (
    <div aria-busy="true" className="divide-y">
      <LoadingStatus>{label}</LoadingStatus>
      {Array.from({ length: rows }, (_, i) => (
        <SettingRow
          key={i}
          stack={stack}
          leading={<Skeleton className="size-8 shrink-0" />}
          label={<SkeletonText className={i % 2 ? "w-24" : "w-32"} />}
          hint={<SkeletonText className={i % 2 ? "w-56" : "w-44"} />}
          control={<Skeleton className="size-7" />}
        />
      ))}
    </div>
  );
}
