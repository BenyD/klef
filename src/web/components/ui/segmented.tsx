import * as React from "react"
import { Toggle as TogglePrimitive } from "@base-ui/react/toggle"
import { ToggleGroup as ToggleGroupPrimitive } from "@base-ui/react/toggle-group"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

/**
 * One choice out of a few, all visible at once: filters, view toggles, the
 * theme. Pressed is the active step (`bg-accent`), never ember. Built on
 * Base UI's ToggleGroup, so arrow keys move between items and each item is
 * a button with aria-pressed.
 *
 * Always single-select and never empty once chosen: pressing the pressed
 * item again keeps it. `value` may be null for "none of these yet" (the
 * file-name suggestions, which follow what was typed).
 */
const segmentedItemVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md font-medium whitespace-nowrap text-muted-foreground transition-interactive focus-ring select-none not-data-pressed:hover:bg-muted not-data-pressed:hover:text-foreground data-pressed:bg-accent data-pressed:text-foreground disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        // Quiet until pressed: filter rows, view toggles.
        default: "",
        // Each item its own bordered chip: suggestions you can pick from.
        outline: "border border-border",
      },
      size: {
        sm: "h-6 px-2 text-xs [&_svg:not([class*='size-'])]:size-3",
        default: "h-7 px-2.5 text-sm [&_svg:not([class*='size-'])]:size-4",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  }
)

type SegmentedStyle = VariantProps<typeof segmentedItemVariants>

const SegmentedContext = React.createContext<SegmentedStyle>({})

function Segmented<T extends string>({
  value,
  onValueChange,
  variant = "default",
  size = "default",
  className,
  children,
  ...props
}: Omit<
  ToggleGroupPrimitive.Props<T>,
  "value" | "defaultValue" | "onValueChange" | "multiple"
> &
  SegmentedStyle & {
    value: T | null
    onValueChange: (value: T) => void
  }) {
  return (
    <SegmentedContext.Provider value={{ variant, size }}>
      <ToggleGroupPrimitive<T>
        data-slot="segmented"
        data-variant={variant}
        data-size={size}
        value={value === null ? [] : [value]}
        onValueChange={(next) => {
          // Pressing the pressed item would empty the group; keep it.
          const [first] = next
          if (first !== undefined) onValueChange(first)
        }}
        className={cn(
          "flex items-center",
          variant === "outline" ? "flex-wrap gap-1.5" : "gap-0.5",
          className
        )}
        {...props}
      >
        {children}
      </ToggleGroupPrimitive>
    </SegmentedContext.Provider>
  )
}

/**
 * An item. `count` sits after the label in muted tabular figures. An
 * icon-only item takes `label`: it becomes the accessible name and a
 * tooltip, so no icon goes unexplained.
 */
function SegmentedItem({
  className,
  count,
  label,
  children,
  ...props
}: Omit<TogglePrimitive.Props, "pressed" | "defaultPressed"> & {
  value: string
  count?: React.ReactNode
  label?: string
}) {
  const { variant, size } = React.useContext(SegmentedContext)
  const item = (
    <TogglePrimitive
      data-slot="segmented-item"
      aria-label={label}
      className={cn(
        segmentedItemVariants({ variant, size }),
        label && (size === "sm" ? "w-6 px-0" : "w-7 px-0"),
        className
      )}
      {...props}
    >
      {children}
      {count !== undefined && count !== null && count !== false && (
        <span
          data-slot="segmented-count"
          className="text-muted-foreground tabular-nums"
        >
          {count}
        </span>
      )}
    </TogglePrimitive>
  )
  if (!label) return item
  return (
    <Tooltip>
      <TooltipTrigger render={item} />
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

export { Segmented, SegmentedItem, segmentedItemVariants }
