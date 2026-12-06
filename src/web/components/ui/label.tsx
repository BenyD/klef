import * as React from "react"

import { cn } from "@/lib/utils"

// Forms mark what is required, never what is optional: a field without the
// red asterisk can be left empty. Single-field forms need no mark at all.
function Label({
  className,
  required,
  children,
  ...props
}: React.ComponentProps<"label"> & { required?: boolean }) {
  return (
    <label
      data-slot="label"
      className={cn(
        "flex items-center gap-2 text-sm leading-none font-medium select-none group-data-[disabled=true]:pointer-events-none group-data-[disabled=true]:opacity-50 peer-disabled:cursor-not-allowed peer-disabled:opacity-50",
        className
      )}
      {...props}
    >
      {children}
      {/* A sibling, not a wrapper, so labels with an icon keep their layout;
          the negative margin pulls it in against the flex gap. */}
      {required && (
        <span aria-hidden="true" className="text-destructive -ml-1">
          *
        </span>
      )}
    </label>
  )
}

export { Label }
