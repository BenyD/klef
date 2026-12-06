import { useEffect, useState } from "react";
import { Box } from "lucide-react";
import { iconStatus, rememberIcon } from "../lib/icon-cache.ts";
import { cn } from "../lib/utils.ts";

// Notion-style workspace avatar: the uploaded icon when set, the cube glyph
// otherwise. sm rides in the topbar and menus; md is the settings tile.
export function WorkspaceIcon({
  workspace,
  size = "sm",
  className,
}: {
  workspace: { name: string; icon?: string | null } | null;
  size?: "sm" | "md";
  className?: string;
}) {
  const icon = workspace?.icon ?? null;
  // A known-broken icon falls back at once, even in a menu that was just
  // mounted, instead of waiting for its error again (lib/icon-cache.ts).
  const [broken, setBroken] = useState(() => iconStatus(icon) === "broken");
  useEffect(() => setBroken(iconStatus(icon) === "broken"), [icon]);

  // Intrinsic size and async decode: the box is reserved before the image
  // arrives, and decoding stays off the menu's opening frame.
  const imgProps = icon
    ? {
        src: icon,
        alt: "",
        decoding: "async" as const,
        referrerPolicy: "no-referrer" as const,
        onLoad: () => rememberIcon(icon, "loaded"),
        onError: () => {
          rememberIcon(icon, "broken");
          setBroken(true);
        },
      }
    : null;

  if (size === "md") {
    return (
      <div
        className={cn(
          "bg-muted ring-border flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-md ring-1",
          className,
        )}
      >
        {imgProps && !broken ? (
          <img
            {...imgProps}
            width={48}
            height={48}
            className="size-full object-cover"
          />
        ) : (
          <Box className="text-muted-foreground size-6" />
        )}
      </div>
    );
  }

  if (imgProps && !broken) {
    return (
      <img
        {...imgProps}
        width={16}
        height={16}
        className={cn("size-4 shrink-0 rounded-sm object-cover", className)}
      />
    );
  }
  return (
    <Box className={cn("text-muted-foreground size-4 shrink-0", className)} />
  );
}
