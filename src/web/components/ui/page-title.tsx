import * as React from "react"

import { cn } from "@/lib/utils"

/**
 * The one title style for a page or a full-screen step (DESIGN.md: page
 * titles are text-xl at 600). Dialogs, sheets and cards have their own title
 * primitives at text-lg; nothing sets a title size by hand.
 * `as` picks the heading level, which follows the document, not the look.
 */
function PageTitle({
  as: Comp = "h1",
  className,
  ...props
}: React.ComponentProps<"h1"> & { as?: "h1" | "h2" }) {
  return (
    <Comp
      data-slot="page-title"
      className={cn("text-xl font-semibold", className)}
      {...props}
    />
  )
}

export { PageTitle }
