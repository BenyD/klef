import * as React from "react"

import { Button } from "@/components/ui/button"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"

/**
 * A button that is only an icon. `label` is required: it is the accessible
 * name and the tooltip, so no icon goes unexplained and no control falls
 * back to a native `title`. `shortcut` (keycaps) shows after the label.
 *
 * Composes like Button: pass it as a trigger's `render` and the trigger's
 * props and ref reach the button underneath.
 */
function IconButton({
  label,
  shortcut,
  side,
  variant = "ghost",
  size = "icon-sm",
  children,
  ...props
}: Omit<React.ComponentProps<typeof Button>, "size" | "aria-label"> & {
  label: string
  shortcut?: React.ReactNode
  side?: React.ComponentProps<typeof TooltipContent>["side"]
  size?: "icon-xs" | "icon-sm" | "icon"
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant={variant}
            size={size}
            aria-label={label}
            {...props}
          >
            {children}
          </Button>
        }
      />
      <TooltipContent side={side}>
        {label}
        {shortcut}
      </TooltipContent>
    </Tooltip>
  )
}

export { IconButton }
