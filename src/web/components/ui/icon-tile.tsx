import * as React from "react"

import { cn } from "@/lib/utils"

/**
 * The 32px square an icon sits on when it stands for a thing (a project, a
 * passkey, a token), not an action. 12px from its label: `gap-3`. A bare 16px
 * icon sits 8px away instead (DESIGN.md, Spacing).
 */
function IconTile({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="icon-tile"
      className={cn(
        "flex size-8 shrink-0 items-center justify-center rounded-md bg-muted-subtle text-muted-foreground [&_svg:not([class*='size-'])]:size-4",
        className
      )}
      {...props}
    />
  )
}

export { IconTile }
