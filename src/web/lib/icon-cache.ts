// Workspace and project icons are small images (an upload's data: URL, or an
// https favicon/avatar). The menus that show them (workspace switcher,
// command menu) unmount when they close, so without this every open made new
// <img> elements: a remote icon went back to the network (cached only as long
// as the icon's own site allows), and one that 404s waited for its error again
// before falling back. Here each URL is loaded and decoded once per session,
// and the outcome is remembered, so a reopened menu draws its icons at once.

export type IconStatus = "loaded" | "broken";

const status = new Map<string, IconStatus>();
// Holding the element keeps its decoded image in the browser's memory cache,
// which is what lets a fresh <img> with the same src paint immediately.
const kept = new Map<string, HTMLImageElement>();
const inflight = new Map<string, Promise<IconStatus>>();

/** What is known about `src` so far; undefined until it settles. */
export function iconStatus(src: string | null | undefined): IconStatus | undefined {
  return src ? status.get(src) : undefined;
}

/** Record what an <img> found, so the next mount skips the wait. */
export function rememberIcon(src: string, outcome: IconStatus): void {
  status.set(src, outcome);
}

/**
 * Load and decode `src` ahead of time (once; later calls share the result).
 * Call it where the icon will soon be needed, e.g. when the switcher mounts,
 * long before its menu opens.
 */
export function preloadIcon(src: string | null | undefined): Promise<IconStatus | null> {
  if (!src || typeof Image === "undefined") return Promise.resolve(null);
  const known = status.get(src);
  if (known) return Promise.resolve(known);
  const running = inflight.get(src);
  if (running) return running;

  const img = new Image();
  img.decoding = "async";
  img.referrerPolicy = "no-referrer";
  const done = new Promise<IconStatus>((resolve) => {
    img.onload = () => {
      // decode() resolves once the bitmap is ready to paint; a failure here
      // still means the image loaded, so it counts as loaded.
      void img
        .decode()
        .catch(() => {})
        .then(() => resolve("loaded"));
    };
    img.onerror = () => resolve("broken");
  }).then((outcome) => {
    status.set(src, outcome);
    inflight.delete(src);
    if (outcome === "loaded") kept.set(src, img);
    return outcome;
  });
  inflight.set(src, done);
  img.src = src;
  return done;
}

/** Tests only: forget everything. */
export function resetIconCache(): void {
  status.clear();
  kept.clear();
  inflight.clear();
}
