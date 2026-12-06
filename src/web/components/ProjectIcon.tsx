import { useEffect, useState } from "react";
import { Folder } from "lucide-react";
import type { ProjectNode } from "../../shared/api-types.ts";
import { iconStatus, rememberIcon } from "../lib/icon-cache.ts";
import { FrameworkIcon } from "./FrameworkIcon.tsx";

// Custom icon (site favicon, GitHub avatar, or upload) with a graceful chain
// of fallbacks: broken image -> framework mark -> folder. Custom icons render
// as full tiles; brand marks as glyphs.
const SIZES = {
  /** Row scale: palette results, list rows. */
  sm: { img: "size-4 rounded-sm", px: 16, mark: "size-4", folder: "size-4" },
  /** Card scale: the projects overview. */
  md: { img: "size-8 rounded-md", px: 32, mark: "size-6", folder: "size-5" },
} as const;

export function ProjectIcon({
  project,
  size = "md",
}: {
  project: Pick<ProjectNode, "icon" | "framework">;
  size?: keyof typeof SIZES;
}) {
  const s = SIZES[size];
  const icon = project.icon;
  // Remembered per URL (lib/icon-cache.ts), so the command menu, which
  // mounts fresh on every open, doesn't wait on a dead icon each time.
  const [broken, setBroken] = useState(() => iconStatus(icon) === "broken");
  useEffect(() => setBroken(iconStatus(icon) === "broken"), [icon]);

  if (icon && !broken) {
    return (
      <img
        src={icon}
        alt=""
        width={s.px}
        height={s.px}
        decoding="async"
        className={s.img}
        referrerPolicy="no-referrer"
        onLoad={() => rememberIcon(icon, "loaded")}
        onError={() => {
          rememberIcon(icon, "broken");
          setBroken(true);
        }}
      />
    );
  }
  if (project.framework) {
    return <FrameworkIcon framework={project.framework} className={s.mark} />;
  }
  return <Folder className={`text-muted-foreground ${s.folder}`} />;
}
