// One stage per page: /?scene=workflow. With &record=1 the page runs on the
// kit's virtual clock, so scripts/record.mjs can step it one video frame at a
// time; without it the scene plays live for previewing.

import { installVirtualClock } from "./kit/clock";

const params = new URLSearchParams(location.search);
const FPS = 30;
if (params.has("record")) installVirtualClock({ fps: FPS, epoch: Date.UTC(2026, 10, 4, 15, 0) });

async function boot() {
  await document.fonts.ready;
  const [{ createRoot }, { createElement }, { SCENES }] = await Promise.all([
    import("react-dom/client"),
    import("react"),
    import("./scenes"),
  ]);
  const name = params.get("scene") ?? "workflow";
  const Scene = SCENES[name];
  if (!Scene) throw new Error(`No scene "${name}". Have: ${Object.keys(SCENES).join(", ")}`);
  createRoot(document.getElementById("root")!).render(createElement(Scene));
}

void boot();
