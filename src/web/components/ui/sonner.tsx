import { useTheme } from "next-themes"
import { Toaster as Sonner, type ToasterProps } from "sonner"
import {
  CircleCheckIcon,
  InfoIcon,
  TriangleAlertIcon,
  OctagonXIcon,
  Loader2Icon,
  XIcon,
} from "lucide-react"

const Toaster = ({ ...props }: ToasterProps) => {
  const { theme = "system" } = useTheme()

  return (
    <Sonner
      theme={theme as ToasterProps["theme"]}
      className="toaster group"
      closeButton
      icons={{
        success: <CircleCheckIcon className="size-4" />,
        info: <InfoIcon className="size-4" />,
        warning: <TriangleAlertIcon className="size-4" />,
        error: <OctagonXIcon className="size-4" />,
        loading: <Loader2Icon className="size-4 animate-spin" />,
        close: <XIcon className="size-3" />,
      }}
      toastOptions={{
        unstyled: true,
        classNames: {
          /* The same white card as a menu or a dialog: only the icon carries
             the type's colour. The child-fade rule replicates sonner's
             collapsed-stack behavior (hide content of toasts behind the front
             one), which its own CSS only applies to styled toasts. */
          toast:
            "group/toast relative flex w-full items-start gap-2.5 rounded-xl border bg-popover p-3 font-sans text-popover-foreground shadow-overlay [&[data-expanded=false][data-front=false]>*]:opacity-0",
          content: "flex min-w-0 flex-1 flex-col gap-0.5",
          title: "text-sm font-medium",
          /* !important where sonner ships un-gated dark-theme rules that
             would otherwise out-specificity these classes. */
          description: "text-sm text-pretty text-muted-foreground!",
          icon: "mt-0.5 flex size-4 shrink-0 items-center justify-center text-(--toast-accent)",
          /* sonner centers .sonner-loader absolutely via an un-gated rule;
             put the spinner back in flow like the other icons. */
          loader: "relative! top-auto! left-auto! transform-none!",
          /* Outline, like every secondary button: the page behind the toast
             already has its one ember action. */
          actionButton:
            "inline-flex h-7 shrink-0 items-center justify-center self-center rounded-lg border border-border bg-background px-2.5 text-sm font-medium whitespace-nowrap transition-interactive focus-ring select-none hover:bg-muted motion-safe:active:scale-[0.97] dark:border-input dark:bg-input/30 dark:hover:bg-input/50",
          cancelButton:
            "inline-flex h-7 shrink-0 items-center justify-center self-center rounded-lg px-2 text-sm font-medium whitespace-nowrap text-muted-foreground transition-interactive focus-ring select-none hover:bg-muted hover:text-foreground motion-safe:active:scale-[0.97]",
          /* On the corner, so it never covers the text or the action. */
          closeButton:
            "absolute -top-2 -right-2 flex size-6 items-center justify-center rounded-full border bg-popover! text-muted-foreground! opacity-0 shadow-raised transition-interactive focus-ring group-hover/toast:opacity-100 hover:text-foreground! focus-visible:opacity-100 pointer-coarse:opacity-100",
          success: "[--toast-accent:var(--success)]",
          error: "[--toast-accent:var(--destructive)]",
          warning: "[--toast-accent:var(--warning)]",
          /* No `default` accent: sonner applies classNames.default to every
             toast, so a fallback there would override the per-type accents
             (same specificity, later in the generated stylesheet). Untyped
             toasts render no icon, so none is needed. */
          info: "[--toast-accent:var(--info)]",
          loading: "[--toast-accent:var(--muted-foreground)]",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
