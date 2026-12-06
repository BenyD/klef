// Records a stage to a transparent video, frame by frame on the kit's
// virtual clock: every frame is the same on every run, nothing drops.
//
//   node scripts/record.mjs <scene> <seconds> [--width 600] [--height 400] [--scale 1.8] [--still <ms>]
//
// Needs the stages dev server (npm run dev in stages/, port 5199) and ffmpeg.
// Writes public/clips/<scene>.webm (VP9 with alpha) for Remotion, or with
// --still a single PNG at that time to out/<scene>-<ms>.png.

import { chromium } from "../stages/node_modules/playwright-core/index.mjs";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i === -1 ? fallback : args[i + 1];
};
const [scene, seconds = "8"] = args;
if (!scene) throw new Error("usage: record.mjs <scene> <seconds>");
const width = Number(flag("width", 600));
const height = Number(flag("height", 400));
const scale = Number(flag("scale", 1.8));
const still = flag("still", null);
const FPS = 30;
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale });
page.on("console", (m) => (m.type() === "warning" || m.type() === "error") && console.log(`[${m.type()}] ${m.text()}`));
page.on("pageerror", (e) => console.log(`[pageerror] ${e.message}`));
await page.goto(`http://localhost:5199/?scene=${scene}&record=1`);
await page.waitForSelector(".ss-stage");
// Let the stage measure and the fonts settle before frame 0.
await page.evaluate(async () => {
  const c = window.__stageshow.clock;
  await c.settle();
  await c.flushLayout();
});

const stage = await page.$(".ss-fit, .ss-stage");
const box = await stage.boundingBox();
const clip = { x: box.x, y: box.y, width: Math.min(box.width, width), height: Math.min(box.height, height) };
const step = (n) =>
  page.evaluate(async (frames) => {
    const c = window.__stageshow.clock;
    await c.step(frames);
    await c.flushLayout();
  }, n);

if (still !== null) {
  await step(Math.round((Number(still) / 1000) * FPS));
  mkdirSync(join(root, "out"), { recursive: true });
  const file = join(root, "out", `${scene}-${still}.png`);
  await page.screenshot({ path: file, clip, omitBackground: true });
  console.log(file);
} else {
  const frames = Math.round(Number(seconds) * FPS);
  const dir = join(root, "out", "frames", scene);
  mkdirSync(join(root, "public", "clips"), { recursive: true });
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  // Sound cues, read off the stage each frame: the script's marks, presses
  // (a target the cursor holds down) and typing (typed text growing).
  const cues = [];
  let last = { mark: "", pressed: false, typed: 0 };
  for (let f = 0; f < frames; f++) {
    await page.screenshot({ path: join(dir, `${String(f).padStart(5, "0")}.png`), clip, omitBackground: true });
    const now = await page.evaluate(() => ({
      mark: document.querySelector(".ss-stage")?.getAttribute("data-mark") ?? "",
      pressed: !!document.querySelector("[data-pressed]"),
      typed: [...document.querySelectorAll(".t-fg, .ag-value")].reduce((n, el) => n + (el.textContent?.length ?? 0), 0),
    }));
    if (now.mark && now.mark !== last.mark) cues.push({ frame: f, kind: "mark", name: now.mark });
    if (now.pressed && !last.pressed) cues.push({ frame: f, kind: "click" });
    if (now.typed > last.typed && f > 0) cues.push({ frame: f, kind: "type" });
    last = now;
    await step(1);
  }
  writeFileSync(join(root, "public", "clips", `${scene}.cues.json`), JSON.stringify(cues));
  const out = join(root, "public", "clips", `${scene}.webm`);
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", String(FPS), "-i", join(dir, "%05d.png"),
    "-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p", "-b:v", "0", "-crf", "16", "-row-mt", "1", "-auto-alt-ref", "0", out]);
  console.log(`${out} (${frames} frames)`);
}
await browser.close();
