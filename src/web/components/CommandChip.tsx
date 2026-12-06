import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { cn } from "../lib/utils.ts";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip.tsx";

/**
 * A CLI command named in the interface: the command on a quiet tinted pill,
 * with a `$` so it reads as something to type, and the whole chip copies it.
 * The copy icon cross-fades to a check for a moment, and screen readers hear
 * "Copied". Sits inline in a sentence (`size="inline"`) or as its own control.
 */
export function CommandChip({
  command,
  size = "inline",
  className,
}: {
  command: string;
  size?: "inline" | "default";
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  function copy() {
    void navigator.clipboard?.writeText(command).then(() => {
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1500);
    });
  }

  return (
    <Tooltip>
      <TooltipTrigger
        render={<button type="button" />}
        onClick={copy}
        aria-label={`Copy ${command}`}
        className={cn(
          "group/cmd bg-muted-subtle hover:bg-muted text-foreground focus-ring inline-flex max-w-full items-center rounded-md border align-middle font-mono text-xs whitespace-nowrap transition-interactive",
          // Inline it sits in a line of prose, so it stays tight to its text.
          size === "inline" ? "h-5 gap-1 px-1" : "h-8 gap-1.5 px-2.5",
          className,
        )}
      >
        <span className="text-muted-foreground select-none" aria-hidden="true">
          $
        </span>
        <span className="truncate">{command}</span>
        {/* Both icons stay mounted and cross-fade, so nothing shifts. */}
        <span className="relative grid size-3 shrink-0 place-items-center" aria-hidden="true">
          <Copy
            className={cn(
              "text-muted-foreground group-hover/cmd:text-foreground col-start-1 row-start-1 size-3 transition-[opacity,scale,color] duration-(--duration-fast) ease-quick",
              copied && "scale-50 opacity-0",
            )}
          />
          <Check
            className={cn(
              "text-success col-start-1 row-start-1 size-3 transition-[opacity,scale] duration-(--duration-fast) ease-quick",
              !copied && "scale-50 opacity-0",
            )}
          />
        </span>
        <span className="sr-only" aria-live="polite">
          {copied ? "Copied" : ""}
        </span>
      </TooltipTrigger>
      <TooltipContent>{copied ? "Copied" : "Copy"}</TooltipContent>
    </Tooltip>
  );
}
