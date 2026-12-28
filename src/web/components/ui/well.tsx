import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"

import { cn } from "@/lib/utils"

/**
 * A quiet box set into a card or dialog, for something to read or copy: a
 * token, a code, what a role can do. A Callout is the same box with a tone.
 */
function Well({ className, render, ...props }: useRender.ComponentProps<"div">) {
  return useRender({
    defaultTagName: "div",
    props: mergeProps<"div">(
      {
        className: cn(
          "rounded-lg border bg-muted-subtle px-3 py-2 text-sm",
          className
        ),
      },
      props
    ),
    render,
    state: { slot: "well" },
  })
}

export { Well }
