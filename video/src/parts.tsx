// Shared pieces of the launch video: the page ground, the marketing page's
// eyebrow and headline (with its ember highlight), scene entry and exit,
// and a recorded stage clip.
//
// Motion: entries ease out fast and settle (cubic-bezier(0.23, 1, 0.32, 1)),
// exits are quicker than entries, and a little blur bridges every change of
// state so nothing reads as two things swapping.

import type { CSSProperties, ReactNode } from "react";
import { AbsoluteFill, Easing, OffthreadVideo, interpolate, staticFile, useCurrentFrame } from "remotion";
import { C, mono, sans } from "./theme";

export const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);
export const EASE_IN_OUT = Easing.bezier(0.77, 0, 0.175, 1);
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

/** 0 to 1 over [from, from + len], eased out. */
export function useIn(from: number, len = 18, easing = EASE_OUT) {
  return interpolate(useCurrentFrame(), [from, from + len], [0, 1], { ...clamp, easing });
}

/** The page: white, a faint dot grid fading out, one warm glow top-left. */
export function Backdrop() {
  return (
    <AbsoluteFill style={{ background: C.bg }}>
      <AbsoluteFill
        style={{
          backgroundImage: `radial-gradient(${C.lineStrong} 1.4px, transparent 1.4px)`,
          backgroundSize: "28px 28px",
          maskImage: "radial-gradient(900px 700px at 15% 0%, rgba(0,0,0,0.55), transparent 70%)",
        }}
      />
      <AbsoluteFill style={{ background: `radial-gradient(700px 420px at 0% 0%, ${C.tint}, transparent 70%)` }} />
    </AbsoluteFill>
  );
}

/**
 * A scene's frame: everything in it arrives together over the first frames
 * and leaves, faster, over the last, with a touch of blur on the way out.
 * Scenes play back to back on one ground, so nothing ever overlaps.
 */
export function Scene({ len, children }: { len: number; children: ReactNode }) {
  const f = useCurrentFrame();
  const out = interpolate(f, [len - 9, len], [0, 1], { ...clamp, easing: Easing.bezier(0.4, 0, 1, 1) });
  return (
    <AbsoluteFill style={{ opacity: 1 - out, filter: `blur(${out * 8}px)`, translate: `0 ${-out * 14}px` }}>{children}</AbsoluteFill>
  );
}

/** The marketing page's .m-label: small mono caps in the ember text colour. */
export function Eyebrow({ children, at = 0, color = C.brand }: { children: ReactNode; at?: number; color?: string }) {
  const p = useIn(at, 16);
  return (
    <div
      style={{
        fontFamily: mono,
        fontSize: 22,
        fontWeight: 500,
        letterSpacing: "0.1em",
        textTransform: "uppercase",
        color,
        opacity: p,
        translate: `${(1 - p) * -10}px 0`,
      }}
    >
      {children}
    </div>
  );
}

/**
 * A headline in lines. Each line rises out of its own mask, a few frames
 * after the one above, sharpening from a slight blur; a word in *stars*
 * then gets the page's highlighter sweep behind it. With `to`, the block
 * leaves quickly, blurring up and out, so the next headline can take its
 * place.
 */
export function Headline({ lines, from = 0, to, size = 68, center, tone = "ember", style }: { lines: string[]; from?: number; to?: number; size?: number; center?: boolean; tone?: "ember" | "danger"; style?: CSSProperties }) {
  const mark = tone === "danger" ? C.dangerTint : C.tintStrong;
  const f = useCurrentFrame();
  const out = to === undefined ? 0 : interpolate(f, [to - 8, to], [0, 1], { ...clamp, easing: Easing.bezier(0.4, 0, 1, 1) });
  return (
    <div
      style={{
        fontFamily: sans,
        fontWeight: 600,
        fontSize: size,
        lineHeight: 1.08,
        letterSpacing: "-0.035em",
        color: C.fg,
        textAlign: center ? "center" : "left",
        opacity: 1 - out,
        filter: `blur(${out * 6}px)`,
        translate: `0 ${-out * 12}px`,
        ...style,
      }}
    >
      {lines.map((line, i) => {
        const start = from + i * 4;
        const p = interpolate(f, [start, start + 20], [0, 1], { ...clamp, easing: EASE_OUT });
        const sweep = interpolate(f, [start + 12, start + 28], [0, 100], { ...clamp, easing: EASE_OUT });
        return (
          <div key={i} style={{ overflow: "hidden", paddingBottom: "0.08em", marginBottom: "-0.08em" }}>
            <div style={{ translate: `0 ${(1 - p) * 105}%`, filter: `blur(${(1 - p) * 6}px)`, opacity: 0.2 + p * 0.8 }}>
              {line.split(/(\*[^*]+\*)/).map((part, j) =>
                part.startsWith("*") ? (
                  <span
                    key={j}
                    style={{
                      padding: "0 0.1em",
                      margin: "0 -0.04em",
                      borderRadius: 6,
                      background: `linear-gradient(${mark}, ${mark}) no-repeat 0 0 / ${sweep}% 100%`,
                    }}
                  >
                    {part.slice(1, -1)}
                  </span>
                ) : (
                  <span key={j}>{part}</span>
                ),
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** The copy block above a product shot: eyebrow, then headline(s) stacked in one cell. */
export function Copy({ eyebrow, children, color }: { eyebrow: string; children: ReactNode; color?: string }) {
  return (
    <div style={{ position: "absolute", left: 72, top: 78, width: 936, display: "grid", gap: 20 }}>
      <Eyebrow at={2} color={color}>{eyebrow}</Eyebrow>
      <div style={{ display: "grid", gridTemplateAreas: '"a"' }}>{children}</div>
    </div>
  );
}
export const cell: CSSProperties = { gridArea: "a" };

/**
 * A recorded stage: 600x400 at 1.8x, so exactly 1080x720 on the bottom of
 * the square, with the stage's own bleeds landing on the frame's right and
 * bottom edges. It rises in as the scene opens.
 */
export function StageClip({ src, rate = 1 }: { src: string; rate?: number }) {
  const p = useIn(0, 22);
  return (
    <OffthreadVideo
      src={staticFile(src)}
      transparent
      playbackRate={rate}
      muted
      style={{ position: "absolute", left: 0, top: 360, width: 1080, height: 720, opacity: p, translate: `0 ${(1 - p) * 36}px` }}
    />
  );
}
