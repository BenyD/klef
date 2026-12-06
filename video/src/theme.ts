// Colours and type for the launch video: the marketing page's light theme
// (src/web/styles/tokens.css, marketing.css), as sRGB for the renderer.

import { loadFont as loadInter } from "@remotion/google-fonts/Inter";
import { loadFont as loadMono } from "@remotion/google-fonts/JetBrainsMono";

export const sans = loadInter("normal", { weights: ["400", "500", "600"], subsets: ["latin"] }).fontFamily;
export const mono = loadMono("normal", { weights: ["400", "500"], subsets: ["latin"] }).fontFamily;
export const display = sans;

export const C = {
  bg: "#FFFFFF", // --background
  soft: "#F7F8F9", // --sidebar
  ink: "#1B1C20", // --foreground
  fg: "#1B1C20",
  muted: "#63666E", // --muted-foreground
  line: "#E4E5E8", // --border
  lineStrong: "#D3D5DA", // --input
  ember: "#F4823A", // --primary
  emberSoft: "#F7944F",
  brand: "#C2501E", // --brand, the page's ember text
  tint: "#FDE6D8", // --m-tint
  tintStrong: "#FAC6A3", // --m-tint-strong
  ok: "#1E8A5A", // --diff-add
  danger: "#C8312B", // --destructive
  dangerTint: "#F8D3CF",
  dim: "#9A9DA4",
  redacted: "#C2501E",
};

export const FPS = 30;
export const W = 1080;
export const H = 1080;
