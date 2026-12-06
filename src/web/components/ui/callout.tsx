import * as React from "react"
import { InfoIcon, OctagonXIcon, TriangleAlertIcon } from "lucide-react"

import { cn } from "@/lib/utils"

type CalloutTone = "info" | "warning" | "destructive"

const ICONS: Record<CalloutTone, React.ComponentType<{ className?: string }>> =
  {
    info: InfoIcon,
    warning: TriangleAlertIcon,
    destructive: OctagonXIcon,
  }

/* The Banner's accent scheme, inline: the tone sets --callout-accent and the
   tint, edge and icon derive from it. The text stays foreground so it keeps
   its contrast on the tint. */
const ACCENTS: Record<CalloutTone, string> = {
  info: "[--callout-accent:var(--info)]",
  warning: "[--callout-accent:var(--warning)]",
  destructive: "[--callout-accent:var(--destructive)]",
}

/**
 * A notice inside a surface: a risk to read before acting (warning), a
 * consequence that cannot be undone (destructive), or context (info). For
 * the app shell use Banner; for transient news use a toast.
 * `action` sits at the end, kept whole beside the message.
 */
function Callout({
  tone = "info",
  action,
  className,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  tone?: CalloutTone
  action?: React.ReactNode
}) {
  const Icon = ICONS[tone]
  return (
    <div
      data-slot="callout"
      data-tone={tone}
      role="note"
      className={cn(
        "flex items-start gap-2.5 rounded-lg border border-(--callout-accent)/30 bg-(--callout-accent)/10 px-3 py-2.5 text-sm text-foreground",
        ACCENTS[tone],
        className
      )}
      {...props}
    >
      <Icon className="mt-0.5 size-4 shrink-0 text-(--callout-accent)" />
      <div className="min-w-0 flex-1 text-pretty">{children}</div>
      {action && <div className="-my-1 shrink-0">{action}</div>}
    </div>
  )
}

export { Callout, type CalloutTone }
