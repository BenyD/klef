// "Ask": the second launch video, about one thing. An agent needs a key, you
// type it in your browser, and it never goes through the chat.
//
// Square, light, 60 fps. The agent's session is dark and your browser is
// white, so who holds the key is always clear. Every product string is the
// product's own (src/cli/commands/ask.ts, run.ts, AskPanel.tsx), and the only
// key shown says it isn't real. ASK.md has the storyboard.

import type { CSSProperties, ReactNode } from "react";
import { AbsoluteFill, Audio, Easing, Sequence, interpolate, interpolateColors, random, staticFile, useCurrentFrame } from "remotion";
import { STRAND_PATHS, StrandTile } from "./Strand";
import { Backdrop, EASE_IN_OUT, EASE_OUT } from "./parts";
import { C, mono, sans } from "./theme";

export const ASK_FPS = 60;
export const ASK_DURATION = 1530;

// Every beat of the film, in frames.
const T = {
  need: 34, // the agent stops
  paste: 178, // the key lands in the chat box
  strike: 232,
  flood: 306, // ember fills the frame
  drain: 478, // and drains into the command
  ask: 506,
  browser: 640, // your browser comes forward
  field: 716,
  type: 730,
  save: 842,
  saved: 866,
  back: 968, // the agent carries on
  run: 1034,
  end: 1262,
};

const DARK = { bg: "#17181C", bar: "#1F2025", line: "#2E3037", fg: "#ECEDEF", dim: "#8D9099", ok: "#5FCB95" };
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const DRAWER = Easing.bezier(0.32, 0.72, 0, 1);

const prog = (f: number, from: number, len: number, easing = EASE_OUT) => interpolate(f, [from, from + len], [0, 1], { ...clamp, easing });
const mix = (a: number, b: number, p: number) => a + (b - a) * p;

export function Ask() {
  return (
    <AbsoluteFill style={{ background: C.bg }}>
      <Backdrop />
      <Sequence name="Problem" durationInFrames={T.flood + 50}>
        <Problem />
      </Sequence>
      <Sequence name="Product" durationInFrames={T.end + 20}>
        <Product />
      </Sequence>
      <Sequence name="Klef" from={T.flood} durationInFrames={T.drain - T.flood + 44}>
        <Flood />
      </Sequence>
      <Sequence name="End" from={T.end}>
        <End />
      </Sequence>
      <Sound />
    </AbsoluteFill>
  );
}

/* ---------- Type ---------- */

/** Two lines that rise out of their masks; a word in *stars* gets the page's highlighter. */
function Title({ lines, from, to, danger }: { lines: string[]; from: number; to?: number; danger?: boolean }) {
  const f = useCurrentFrame();
  if (f < from || (to !== undefined && f > to)) return null;
  const out = to === undefined ? 0 : prog(f, to - 14, 14, Easing.bezier(0.4, 0, 1, 1));
  const mark = danger ? C.dangerTint : C.tintStrong;
  return (
    <div
      style={{
        position: "absolute",
        left: 72,
        top: 74,
        fontFamily: sans,
        fontWeight: 600,
        fontSize: 92,
        lineHeight: 1.08,
        letterSpacing: "-0.04em",
        color: C.fg,
        opacity: 1 - out,
        filter: `blur(${out * 8}px)`,
        translate: `0 ${out * -16}px`,
      }}
    >
      {lines.map((line, i) => {
        const p = prog(f, from + i * 6, 40);
        const sweep = prog(f, from + i * 6 + 22, 34) * 100;
        return (
          <div key={line} style={{ overflow: "hidden", padding: "0 0.12em 0.12em", margin: "0 0 -0.12em -0.12em" }}>
            <div style={{ translate: `0 ${(1 - p) * 105}%`, filter: `blur(${(1 - p) * 8}px)` }}>
              {line.split(/(\*[^*]+\*)/).map((s, j) =>
                s.startsWith("*") ? (
                  <span key={j} style={{ padding: "0 0.1em", margin: "0 -0.1em", borderRadius: 10, background: `linear-gradient(${mark}, ${mark}) no-repeat 0 0 / ${sweep}% 100%` }}>
                    {s.slice(1, -1)}
                  </span>
                ) : (
                  s
                ),
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* ---------- The agent's session ---------- */

const WIN = { left: 72, top: 336, width: 936, height: 672 };

function Session({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  return (
    <div
      style={{
        position: "absolute",
        ...WIN,
        borderRadius: 26,
        overflow: "hidden",
        background: DARK.bg,
        boxShadow: "0 0 0 1px rgba(23,24,28,0.9), 0 40px 90px -24px rgba(27,28,32,0.45), 0 10px 28px -10px rgba(27,28,32,0.25)",
        color: DARK.fg,
        fontFamily: mono,
        fontSize: 29,
        lineHeight: "48px",
        ...style,
      }}
    >
      <div style={{ height: 60, display: "flex", alignItems: "center", gap: 11, padding: "0 26px", background: DARK.bar, borderBottom: `1px solid ${DARK.line}` }}>
        {[0, 1, 2].map((i) => (
          <i key={i} style={{ width: 14, height: 14, borderRadius: 7, background: "#41434B" }} />
        ))}
        <span style={{ marginLeft: 14, fontSize: 21, color: DARK.dim }}>~/code/acme · claude</span>
      </div>
      <div style={{ padding: "26px 34px" }}>{children}</div>
    </div>
  );
}

/** A line of session output, arriving from just below. */
function Line({ at, children, gap = 0, indent = 0 }: { at: number; children: ReactNode; gap?: number; indent?: number }) {
  const p = prog(useCurrentFrame(), at, 16);
  if (p === 0) return null;
  return <div style={{ marginTop: gap, paddingLeft: indent, opacity: p, translate: `0 ${(1 - p) * 10}px`, whiteSpace: "pre" }}>{children}</div>;
}

const Dot = ({ c = C.ember }: { c?: string }) => <span style={{ color: c }}>{"● "}</span>;
const B = ({ children }: { children: ReactNode }) => <span style={{ color: C.emberSoft, fontWeight: 500 }}>{children}</span>;

function Typed({ text, at, rate = 1.1 }: { text: string; at: number; rate?: number }) {
  const f = useCurrentFrame();
  return <>{text.slice(0, Math.max(0, Math.floor((f - at) * rate)))}</>;
}

/* ---------- 1. The problem ---------- */

const FAKE = "sk_test_notARealKey4242";

function Problem() {
  const f = useCurrentFrame();
  const need = prog(f, T.need, 26);
  const pasted = prog(f, T.paste, 22);
  const strike = prog(f, T.strike, 24, EASE_IN_OUT);
  const key = prog(f, T.paste - 26, 14) * (1 - prog(f, T.paste + 26, 14));
  const press = prog(f, T.paste - 6, 5) - prog(f, T.paste + 4, 9);
  const shake = f > T.strike && f < T.strike + 26 ? Math.sin((f - T.strike) * 0.9) * 7 * (1 - (f - T.strike) / 26) : 0;
  return (
    <AbsoluteFill>
      <Title from={-60} to={T.paste - 34} lines={["Your agent", "needs a *key.*"]} />
      <Title from={T.paste - 32} danger lines={["Don't paste it", "*in the chat.*"]} />
      <Session style={{ scale: String(mix(1, 1.035, prog(f, 0, 330, Easing.linear))), translate: `${shake}px 0` }}>
        <div>
          <span style={{ color: DARK.dim }}>{"> "}</span>add Stripe checkout
        </div>
        <Line at={6} gap={22}>
          <Dot c={DARK.ok} />
          <span>Edit(src/checkout.ts)</span>
        </Line>
        <Line at={14} indent={35}>
          <span style={{ color: DARK.dim }}>Added 48 lines</span>
        </Line>
        <div style={{ marginTop: 22, opacity: need, translate: `0 ${(1 - need) * 14}px`, whiteSpace: "pre" }}>
          <Dot />I need a key to test this.
        </div>
        <div
          style={{
            marginTop: 18,
            marginLeft: 35,
            width: "fit-content",
            padding: "14px 24px",
            borderRadius: 14,
            fontSize: 42,
            fontWeight: 500,
            color: C.ink,
            background: C.ember,
            opacity: prog(f, T.need + 16, 16),
            scale: String(mix(0.94, 1, prog(f, T.need + 16, 34, Easing.bezier(0.34, 1.4, 0.64, 1)))),
            transformOrigin: "0 50%",
          }}
        >
          STRIPE_SECRET_KEY
        </div>
        {/* The chat box */}
        <div
          style={{
            position: "absolute",
            left: 34,
            right: 34,
            bottom: 34,
            height: 92,
            display: "flex",
            alignItems: "center",
            padding: "0 26px",
            borderRadius: 18,
            fontSize: 32,
            background: "#1E1F24",
            border: `2px solid ${interpolateColors(pasted, [0, 1], ["#3A3C44", "#E5564C"])}`,
            boxShadow: `0 0 0 ${pasted * 7}px rgba(229,86,76,0.16)`,
          }}
        >
          <span style={{ color: DARK.dim, whiteSpace: "pre" }}>{"> "}</span>
          {f >= T.paste ? (
            <span
              style={{
                position: "relative",
                padding: "4px 12px",
                borderRadius: 8,
                color: "#FFB4AD",
                background: "rgba(229,86,76,0.22)",
                scale: String(mix(1.08, 1, pasted)),
                transformOrigin: "0 50%",
                filter: `blur(${(1 - pasted) * 5}px)`,
              }}
            >
              {FAKE}
              <span style={{ position: "absolute", left: 0, top: "50%", height: 5, marginTop: -2, borderRadius: 3, width: `${strike * 100}%`, background: "#FF6F63" }} />
            </span>
          ) : (
            <span style={{ width: 16, height: 38, background: DARK.fg, opacity: Math.floor(f / 30) % 2 ? 0 : 0.85 }} />
          )}
        </div>
      </Session>
      <div style={{ position: "absolute", right: 126, top: 790, display: "flex", gap: 10, opacity: key, translate: `0 ${(1 - key) * 10}px`, scale: String(1 - press * 0.06) }}>
        {["⌘", "V"].map((k) => (
          <span
            key={k}
            style={{
              width: 76,
              height: 76,
              display: "grid",
              placeItems: "center",
              borderRadius: 17,
              background: "#fff",
              color: C.ink,
              fontFamily: sans,
              fontWeight: 500,
              fontSize: 35,
              boxShadow: `0 ${mix(6, 1, press)}px 0 #C9CBD1, 0 14px 26px rgba(0,0,0,0.35)`,
              translate: `0 ${press * 5}px`,
            }}
          >
            {k}
          </span>
        ))}
      </div>
    </AbsoluteFill>
  );
}

/* ---------- 2. Klef ---------- */

/** Ember pours out of the pasted key, holds the name, then drains into the command. */
function Flood() {
  const f = useCurrentFrame();
  const DRAIN = T.drain - T.flood;
  const grow = prog(f, 0, 42, EASE_IN_OUT);
  const drain = prog(f, DRAIN, 42, EASE_IN_OUT);
  const r = drain > 0 ? mix(1320, 0, drain) : mix(0, 1320, grow);
  const at = drain > 0 ? "330px 513px" : "400px 928px";
  const out = prog(f, DRAIN - 6, 18, Easing.bezier(0.4, 0, 1, 1));
  const word = prog(f, 54, 40);
  const line = prog(f, 82, 40);
  return (
    <AbsoluteFill style={{ background: C.ember, clipPath: `circle(${r}px at ${at})` }}>
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", opacity: 1 - out, scale: String(mix(1, 0.94, out) * mix(1, 1.03, prog(f, 30, 160, Easing.linear))), filter: `blur(${out * 10}px)` }}>
        <div style={{ display: "flex", alignItems: "center", gap: 38 }}>
          <svg width={218} height={218} viewBox="0 0 100 100" style={{ overflow: "visible" }}>
            {STRAND_PATHS.map((d, i) => {
              const p = prog(f, 26 + i * 7, 46);
              return <path key={d} d={d} fill={C.ink} opacity={Math.min(1, p * 2)} transform={`rotate(${(1 - p) * -120} 50 50) translate(50 50) scale(${mix(0.7, 1, p)}) translate(-50 -50)`} />;
            })}
          </svg>
          <span style={{ fontFamily: sans, fontWeight: 600, fontSize: 250, lineHeight: 1, letterSpacing: "-0.055em", color: C.ink, opacity: word, translate: `${(1 - word) * -40}px 0`, filter: `blur(${(1 - word) * 12}px)`, marginTop: -26 }}>klef</span>
        </div>
        <div style={{ marginTop: 54, fontFamily: sans, fontWeight: 500, fontSize: 52, letterSpacing: "-0.03em", color: C.ink, opacity: line, translate: `0 ${(1 - line) * 22}px` }}>
          Your agent asks. You type the key.
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
}

/* ---------- 3. The product ---------- */

function Product() {
  const f = useCurrentFrame();
  if (f < T.drain || f > T.end + 20) return null;
  const away = prog(f, T.browser, 46, DRAWER) - prog(f, T.back, 46, DRAWER);
  const out = prog(f, T.end - 6, 22, Easing.bezier(0.4, 0, 1, 1));
  return (
    <AbsoluteFill style={{ opacity: 1 - out, filter: `blur(${out * 10}px)`, translate: `0 ${out * -20}px` }}>
      <Title from={T.drain + 20} to={T.browser + 8} lines={["Now it asks", "*with Klef.*"]} />
      <Title from={T.browser + 10} to={T.saved + 4} lines={["You type it in", "*your browser.*"]} />
      <Title from={T.saved + 6} to={T.back + 4} lines={["Encrypted", "*before it leaves.*"]} />
      <Title from={T.back + 6} to={T.run + 88} lines={["Your agent", "*carries on.*"]} />
      <Title from={T.run + 90} lines={["The key never", "touched *the chat.*"]} />
      <Session style={{ scale: String(mix(1, 0.92, away)), translate: `0 ${away * -34}px`, filter: `blur(${away * 3}px) brightness(${1 - away * 0.12})` }}>
        <div style={{ marginBottom: 22 }}>
          <span style={{ color: DARK.dim }}>{"> "}</span>add Stripe checkout
        </div>
        <div style={{ whiteSpace: "pre" }}>
          <Dot c={f > T.back ? DARK.ok : C.ember} />
          <Typed text="klef ask STRIPE_SECRET_KEY" at={T.ask} />
        </div>
        <Line at={T.ask + 42} indent={35}>
          <B>STRIPE_SECRET_KEY</B> is needed (Stripe checkout).
        </Line>
        <Line at={T.ask + 50} indent={35}>
          Set it in your browser, not in chat.
        </Line>
        <Line at={T.ask + 58} indent={35}>
          <span style={{ color: DARK.dim }}>Waiting for .env.local to be saved...</span>
        </Line>
        <Line at={T.back + 26} indent={35}>
          <span style={{ color: DARK.ok }}>✓</span> <B>STRIPE_SECRET_KEY</B> is set in the vault
        </Line>
        <div style={{ height: 22 }} />
        {f >= T.run && (
          <div style={{ whiteSpace: "pre" }}>
            <Dot c={f > T.run + 70 ? DARK.ok : C.ember} />
            <Typed text="klef run -- npm test" at={T.run} />
          </div>
        )}
        <Line at={T.run + 34} indent={35}>
          STRIPE_SECRET_KEY=<span style={{ color: C.ink, background: C.ember, borderRadius: 7, padding: "3px 9px" }}>[klef:redacted]</span>
        </Line>
        <Line at={T.run + 60} indent={35}>
          <span style={{ color: DARK.ok }}>✓ 15 tests passed</span>
        </Line>
        <Line at={T.run + 92} gap={22}>
          <Dot c={DARK.ok} />
          Checkout works. All tests pass.
        </Line>
      </Session>
      <Browser f={f} />
    </AbsoluteFill>
  );
}

/* The page klef ask opens (AskPanel.tsx), drawn at the film's size. */

const CIPHER = "Hq4uT6eJ0sKd8gVb2nXr5mPa";
const GLYPHS = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ0123456789";

function Browser({ f }: { f: number }) {
  const inn = prog(f, T.browser, 50, DRAWER);
  const out = prog(f, T.back, 40, DRAWER);
  if (inn === 0 || out === 1) return null;
  const focus = prog(f, T.field, 12);
  const dots = Math.min(FAKE.length, Math.max(0, Math.floor((f - T.type) / 3.6)));
  const enabled = prog(f, T.type + 4, 14);
  const press = prog(f, T.save - 4, 6) - prog(f, T.save + 4, 12);
  const scramble = prog(f, T.save + 4, 26, Easing.linear);
  const done = prog(f, T.saved, 24);
  const title: CSSProperties = { gridArea: "a", fontFamily: sans, fontWeight: 600, fontSize: 37, letterSpacing: "-0.025em", whiteSpace: "nowrap" };
  return (
    <div
      style={{
        position: "absolute",
        left: 72,
        top: 372,
        width: 936,
        height: 636,
        borderRadius: 26,
        overflow: "hidden",
        background: C.soft,
        color: C.fg,
        fontFamily: sans,
        boxShadow: `0 0 0 1px ${C.lineStrong}, 0 50px 110px -20px rgba(27,28,32,0.5), 0 12px 32px -12px rgba(27,28,32,0.28)`,
        translate: `0 ${(1 - inn) * 760 + out * 760}px`,
        scale: String(mix(1, 1.03, prog(f, T.field, 200, Easing.linear))),
      }}
    >
      <div style={{ height: 60, display: "flex", alignItems: "center", gap: 11, padding: "0 26px", background: "#fff", borderBottom: `1px solid ${C.line}` }}>
        {["#F1695E", "#F5BE4F", "#61C454"].map((c) => (
          <i key={c} style={{ width: 14, height: 14, borderRadius: 7, background: c }} />
        ))}
        <span style={{ margin: "0 auto", paddingRight: 64, display: "flex", alignItems: "center", gap: 9, fontSize: 22, color: C.muted }}>
          <Lock size={18} /> klef.sh
        </span>
      </div>
      <div style={{ padding: "32px 60px" }}>
        <div style={{ display: "grid", gridTemplateAreas: '"a"' }}>
          <div style={{ ...title, opacity: 1 - done, filter: `blur(${done * 5}px)` }}>Your agent needs a value</div>
          <div style={{ ...title, opacity: done, filter: `blur(${(1 - done) * 5}px)` }}>STRIPE_SECRET_KEY is saved</div>
        </div>
        <div style={{ display: "grid", gridTemplateAreas: '"a"', marginTop: 6, fontSize: 25, color: C.muted }}>
          <span style={{ gridArea: "a", opacity: 1 - done }}>Stripe checkout</span>
          <span style={{ gridArea: "a", opacity: done }}>Your agent carries on from here. It never sees the value.</span>
        </div>
        <div style={{ marginTop: 26, borderRadius: 18, background: "#fff", border: `1px solid ${C.line}`, boxShadow: "0 1px 3px rgba(27,28,32,0.06)" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16, padding: "18px 26px", borderBottom: `1px solid ${C.line}` }}>
            <FileIcon />
            <span style={{ fontFamily: mono, fontSize: 23 }}>.env.local</span>
            <span style={{ marginLeft: "auto", fontSize: 22, color: C.muted }}>acme</span>
          </div>
          <div style={{ padding: "22px 26px 26px" }}>
            <div style={{ display: "flex", alignItems: "center", height: 32, fontFamily: mono, fontSize: 23 }}>
              STRIPE_SECRET_KEY
              <span style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 9, fontFamily: sans, color: C.ok, opacity: done, scale: String(mix(0.9, 1, done)) }}>
                <Check p={prog(f, T.saved + 4, 24)} /> Saved
              </span>
            </div>
            <div
              style={{
                marginTop: 14,
                height: 74,
                display: "flex",
                alignItems: "center",
                padding: "0 22px",
                borderRadius: 13,
                fontFamily: mono,
                fontSize: 30,
                background: done > 0 ? C.soft : "#fff",
                border: `2px solid ${interpolateColors(focus - done, [0, 1], [C.lineStrong, C.ember])}`,
                boxShadow: `0 0 0 ${(focus - done) * 6}px rgba(244,130,58,0.2)`,
              }}
            >
              {scramble > 0 ? (
                <Cipher f={f} p={scramble} />
              ) : dots > 0 ? (
                <span style={{ letterSpacing: "0.02em" }}>{"•".repeat(dots)}</span>
              ) : (
                <span style={{ fontFamily: sans, fontSize: 25, color: C.dim, opacity: 1 - focus * 0.4 }}>Paste the value</span>
              )}
              {focus > 0 && scramble === 0 && dots > 0 && <span style={{ width: 3, height: 36, marginLeft: 3, background: C.ember }} />}
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "18px 26px", borderTop: `1px solid ${C.line}` }}>
            <span style={{ display: "flex", alignItems: "center", gap: 11, fontSize: 21, color: C.muted }}>
              <Lock size={20} /> Encrypted in this browser.
            </span>
            <span style={{ padding: "14px 28px", borderRadius: 12, fontSize: 24, fontWeight: 500, color: C.ink, background: C.ember, opacity: mix(0.45, 1, enabled) * (1 - done * 0.55), scale: String(1 - press * 0.05) }}>Save value</span>
          </div>
        </div>
      </div>
      <Cursor f={f} />
    </div>
  );
}

/** The typed dots turning into ciphertext, left to right. */
function Cipher({ f, p }: { f: number; p: number }) {
  return (
    <span style={{ color: C.brand }}>
      {CIPHER.split("").map((c, i) => {
        const at = i / CIPHER.length;
        if (p < at) return <span key={i} style={{ color: C.fg }}>•</span>;
        const settled = p > Math.min(0.99, at + 0.3) || p === 1;
        return <span key={i}>{settled ? c : GLYPHS[Math.floor(random(`${i}-${Math.floor(f / 2)}`) * GLYPHS.length)]}</span>;
      })}
    </span>
  );
}

/** A Mac pointer: to the field, then to Save, then out of the way. */
function Cursor({ f }: { f: number }) {
  const a = prog(f, T.browser + 34, 40, EASE_IN_OUT);
  const b = prog(f, T.save - 44, 36, EASE_IN_OUT);
  const c = prog(f, T.saved + 14, 40, EASE_IN_OUT);
  const x = mix(mix(mix(860, 420, a), 768, b), 700, c);
  const y = mix(mix(mix(600, 392, a), 476, b), 600, c);
  const hit = (at: number) => prog(f, at - 4, 5) - prog(f, at + 3, 10);
  const press = hit(T.field) + hit(T.save);
  const hide = prog(f, T.type, 10) * (1 - prog(f, T.save - 48, 8));
  return (
    <svg width={46} height={46} viewBox="0 0 24 24" style={{ position: "absolute", left: x, top: y, opacity: (1 - hide) * (1 - c), scale: String(1 - press * 0.14), transformOrigin: "20% 10%", filter: "drop-shadow(0 4px 6px rgba(0,0,0,0.3))" }}>
      <path d="M5 2.5v16.2l4.3-4 2.6 6 2.9-1.3-2.6-5.8h5.9z" fill="#111" stroke="#fff" strokeWidth={1.5} strokeLinejoin="round" />
    </svg>
  );
}

const icon = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round", viewBox: "0 0 24 24" } as const;
const Lock = ({ size }: { size: number }) => (
  <svg {...icon} width={size} height={size}>
    <rect x="3" y="11" width="18" height="11" rx="2" />
    <path d="M7 11V7a5 5 0 0 1 10 0v4" />
  </svg>
);
const FileIcon = () => (
  <svg {...icon} width={26} height={26} color={C.muted}>
    <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" />
    <path d="M14 2v4a2 2 0 0 0 2 2h4M10 9H8M16 13H8M16 17H8" />
  </svg>
);
const Check = ({ p }: { p: number }) => (
  <svg {...icon} width={27} height={27}>
    <circle cx="12" cy="12" r="10" />
    <path d="m8 12 3 3 5-6" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - p} />
  </svg>
);

/* ---------- 4. The end card ---------- */

function End() {
  const f = useCurrentFrame();
  const mark = prog(f, 12, 40);
  const word = prog(f, 26, 40);
  const tag = prog(f, 42, 36);
  const cmd = prog(f, 58, 40);
  const url = prog(f, 78, 40);
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", fontFamily: sans, color: C.fg }}>
      <div style={{ display: "flex", alignItems: "center", gap: 36 }}>
        <div style={{ opacity: mark, scale: String(mix(0.9, 1, mark)) }}>
          <StrandTile size={168} strands={[prog(f, 18, 34), prog(f, 25, 34), prog(f, 32, 34)]} />
        </div>
        <span style={{ fontWeight: 600, fontSize: 178, lineHeight: 1, letterSpacing: "-0.05em", marginTop: -18, opacity: word, translate: `${(1 - word) * -24}px 0`, filter: `blur(${(1 - word) * 8}px)` }}>klef</span>
      </div>
      <div style={{ marginTop: 44, fontSize: 45, fontWeight: 500, letterSpacing: "-0.028em", color: C.muted, opacity: tag, translate: `0 ${(1 - tag) * 16}px` }}>Free and open source, for you and your team.</div>
      <div
        style={{
          marginTop: 58,
          padding: "28px 44px",
          borderRadius: 20,
          background: DARK.bg,
          color: DARK.fg,
          fontFamily: mono,
          fontSize: 41,
          whiteSpace: "pre",
          boxShadow: "0 28px 60px -18px rgba(27,28,32,0.45)",
          opacity: cmd,
          translate: `0 ${(1 - cmd) * 24}px`,
        }}
      >
        <span style={{ color: C.ember }}>$ </span>npx @klefsh/cli setup
      </div>
      <div style={{ marginTop: 50, fontSize: 45, fontWeight: 600, letterSpacing: "-0.02em", color: C.brand, opacity: url, translate: `0 ${(1 - url) * 16}px` }}>klef.sh</div>
    </AbsoluteFill>
  );
}

/* ---------- Sound ---------- */

/** The bed's beat drops 8.07 s in; it is started so the drop is Klef's name. */
function Sound() {
  const HITS: [at: number, src: string, volume: number, len?: number][] = [
    [T.need + 14, "chime", 0.14],
    [T.paste - 4, "click", 0.5],
    [T.strike, "warn", 0.42],
    [T.flood - 4, "whoosh", 0.36],
    [T.drain - 4, "whoosh", 0.28],
    [T.ask, "typing", 0.28, 26],
    [T.browser - 4, "whoosh", 0.24],
    [T.field, "click", 0.5],
    [T.type, "typing", 0.32, 84],
    [T.save, "click", 0.55],
    [T.save + 6, "redact", 0.36],
    [T.saved + 4, "chime", 0.34],
    [T.back - 4, "whoosh", 0.22],
    [T.run, "typing", 0.28, 20],
    [T.run + 60, "chime", 0.28],
    [T.end - 4, "whoosh", 0.24],
  ];
  const drop = T.flood + 30;
  return (
    <>
      <Audio
        src={staticFile("audio/music.mp3")}
        startFrom={Math.round(8.07 * ASK_FPS) - drop}
        volume={(f) => interpolate(f, [0, 30, T.flood, drop, ASK_DURATION - 80, ASK_DURATION], [0, 0.16, 0.18, 0.4, 0.4, 0], clamp)}
      />
      {HITS.map(([at, src, volume, len], i) => (
        <Sequence key={i} from={at} durationInFrames={len ?? 60} layout="none">
          <Audio src={staticFile(`audio/${src}.mp3`)} volume={volume} />
        </Sequence>
      ))}
    </>
  );
}
