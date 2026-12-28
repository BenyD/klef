// "Ask": the second launch video, about one thing. An agent needs a key, you
// type it in your browser, and it never goes through the chat.
//
// Cut to the music: every scene starts on a beat (114.75 BPM), holds one big
// thing, and flips between light, dark and ember. Product strings are the
// product's own (src/cli/commands/ask.ts, run.ts, AskPanel.tsx), and the only
// key shown says it isn't real. ASK.md has the storyboard.

import type { CSSProperties, ReactNode } from "react";
import { AbsoluteFill, Audio, Easing, Sequence, interpolate, interpolateColors, random, spring, staticFile, useCurrentFrame } from "remotion";
import { STRAND_PATHS } from "./Strand";
import { C, mono, sans } from "./theme";

export const ASK_FPS = 60;
const BPM = 114.75;
/** The frame beat `n` lands on. */
const beat = (n: number) => Math.round((n * 60 * ASK_FPS) / BPM);

/** Scene starts, in beats. The music drops on `klef`. */
const S = { need: 0, paste: 2, wall: 4, klef: 6, ask: 9, browser: 12, never: 18, end: 22, stop: 29 };
export const ASK_DURATION = beat(S.stop);
/** Where the track's own drop is, in seconds. */
const DROP = 8.2;

const INK = "#131417";
const FAKE = "sk_test_notARealKey4242";
const RED = "#FF6A5E";
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const OUT = Easing.bezier(0.16, 1, 0.3, 1);
const INOUT = Easing.bezier(0.77, 0, 0.175, 1);
const IN = Easing.bezier(0.7, 0, 0.84, 0);

const prog = (f: number, from: number, len: number, easing = OUT) => interpolate(f, [from, from + len], [0, 1], { ...clamp, easing });
const mix = (a: number, b: number, p: number) => a + (b - a) * p;
/** A quick arrival with a small overshoot: 0 before `from`, settling on 1. */
const snap = (f: number, from: number, damping = 15) => (f < from ? 0 : spring({ frame: f - from, fps: ASK_FPS, config: { damping, stiffness: 260, mass: 0.7 } }));
/** A shove that dies away, for landings. */
const jolt = (f: number, at: number, size: number) => (f < at || f > at + 18 ? 0 : Math.sin((f - at) * 1.25) * size * Math.exp(-(f - at) / 5));

export function Ask() {
  const scenes: [keyof typeof S, keyof typeof S, () => ReactNode][] = [
    ["need", "paste", Need],
    ["paste", "wall", Paste],
    ["wall", "klef", DontPaste],
    ["klef", "ask", Klef],
    ["ask", "browser", AskScene],
    ["browser", "never", BrowserScene],
    ["never", "end", Never],
    ["end", "stop", End],
  ];
  return (
    <AbsoluteFill style={{ background: INK, fontFamily: sans }}>
      {scenes.map(([from, to, Scene]) => (
        <Sequence key={from} name={from} from={beat(S[from])} durationInFrames={beat(S[to]) - beat(S[from])}>
          <Scene />
        </Sequence>
      ))}
      <Sound />
    </AbsoluteFill>
  );
}

/* ---------- Pieces ---------- */

/** One line of display type that snaps up out of its own mask. */
function Big({ children, at, size, color = C.ink, y, style }: { children: ReactNode; at: number; size: number; color?: string; y: number; style?: CSSProperties }) {
  const f = useCurrentFrame();
  const p = prog(f, at, 20);
  if (f < at) return null;
  return (
    <div style={{ position: "absolute", left: 0, right: 0, top: y - size * 0.62, textAlign: "center", overflow: "hidden", height: size * 1.24, ...style }}>
      <div style={{ fontWeight: 600, fontSize: size, lineHeight: 1.2, letterSpacing: "-0.055em", color, whiteSpace: "nowrap", translate: `0 ${(1 - p) * 100}%`, rotate: `${(1 - p) * 5}deg`, transformOrigin: "0 100%" }}>{children}</div>
    </div>
  );
}

/** Soft ember light, slowly turning, over any ground. */
function Glow({ ground, strength = 1, y = 100 }: { ground: string; strength?: number; y?: number }) {
  const f = useCurrentFrame();
  const x = 50 + Math.sin(f / 50) * 14;
  return (
    <AbsoluteFill
      style={{
        background: `radial-gradient(60% 46% at ${x}% ${y}%, rgba(255,150,82,${0.95 * strength}), transparent 72%), radial-gradient(70% 60% at ${100 - x}% ${y + 8}%, rgba(214,72,24,${0.6 * strength}), transparent 75%), ${ground}`,
      }}
    />
  );
}

function Mark({ size, color, at, spin = 150 }: { size: number; color: string; at: number; spin?: number }) {
  const f = useCurrentFrame();
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" style={{ overflow: "visible", display: "block" }}>
      {STRAND_PATHS.map((d, i) => {
        const p = prog(f, at + i * 3, 30);
        return <path key={d} d={d} fill={color} opacity={Math.min(1, p * 3)} transform={`rotate(${(1 - p) * -spin} 50 50) translate(50 50) scale(${mix(2.1, 1, p)}) translate(-50 -50)`} />;
      })}
    </svg>
  );
}

const icon = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round", viewBox: "0 0 24 24" } as const;

/** The padlock; `shut` 0 to 1 drops the shackle. */
const Lock = ({ size, shut = 1 }: { size: number; shut?: number }) => (
  <svg {...icon} width={size} height={size} style={{ overflow: "visible", display: "block" }}>
    <path d="M7 11V7a5 5 0 0 1 10 0v4" style={{ translate: `0 ${(1 - shut) * -3.4}px` }} />
    <rect x="3" y="11" width="18" height="11" rx="2.4" fill="currentColor" />
  </svg>
);

/* ---------- Your agent needs a key ---------- */

function Need() {
  const f = useCurrentFrame();
  const end = beat(2);
  const key = snap(f, beat(1), 13);
  const dive = prog(f, end - 15, 15, IN);
  return (
    <AbsoluteFill style={{ background: "#fff" }}>
      <Glow ground="#fff" strength={0.42} y={108} />
      <AbsoluteFill style={{ scale: String(mix(mix(0.96, 1, prog(f, 0, 50)), 26, dive)), transformOrigin: "540px 768px" }}>
        <Big at={-30} size={200} y={300}>Your agent</Big>
        <Big at={beat(0.5)} size={200} y={508}>needs a</Big>
        <div style={{ position: "absolute", left: 0, right: 0, top: 648, display: "grid", placeItems: "center" }}>
          <div
            style={{
              padding: "0 62px 22px",
              borderRadius: 62,
              background: INK,
              color: "#fff",
              fontWeight: 600,
              fontSize: 196,
              lineHeight: "218px",
              letterSpacing: "-0.055em",
              opacity: Math.min(1, key * 3),
              scale: String(mix(1.7, 1, key)),
              rotate: `${mix(9, -3, key) + dive * 3}deg`,
              boxShadow: "0 40px 70px -24px rgba(19,20,23,0.5)",
            }}
          >
            <span style={{ opacity: 1 - prog(f, end - 13, 8, Easing.linear) }}>key.</span>
          </div>
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
}

/* ---------- The paste ---------- */

const PASTE_AT = beat(3) - beat(2);

function Paste() {
  const f = useCurrentFrame();
  const inn = prog(f, 0, 24);
  const hit = snap(f, PASTE_AT, 14);
  const down = prog(f, PASTE_AT - 3, 4) - prog(f, PASTE_AT + 5, 10);
  const x = jolt(f, PASTE_AT, 15);
  return (
    <AbsoluteFill style={{ background: INK, perspective: 1500 }}>
      <AbsoluteFill style={{ background: `radial-gradient(60% 50% at 50% 56%, rgba(255,82,68,${hit * 0.34}), transparent 75%)` }} />
      <AbsoluteFill style={{ scale: String(mix(0.86, 1, inn) + prog(f, 0, 70, Easing.linear) * 0.05), rotate: `${mix(-7, -3.5, inn)}deg`, translate: `${x}px ${jolt(f, PASTE_AT + 1, 11)}px` }}>
        <div style={{ position: "absolute", left: 66, top: 300, display: "flex", alignItems: "center", gap: 26, fontFamily: mono, fontWeight: 500, fontSize: 50, color: "#ECEDEF", opacity: inn }}>
          <i style={{ width: 24, height: 24, borderRadius: 12, background: C.ember }} />I need a key to test this
        </div>
        <div
          style={{
            position: "absolute",
            left: 44,
            right: 44,
            top: 424,
            height: 204,
            display: "flex",
            alignItems: "center",
            padding: "0 44px",
            borderRadius: 44,
            background: "#202126",
            border: `4px solid ${interpolateColors(hit, [0, 1], ["#3B3D45", RED])}`,
            boxShadow: `0 0 0 ${hit * 14}px rgba(255,106,94,0.16), 0 60px 90px -30px #000`,
            fontFamily: mono,
            fontWeight: 500,
            fontSize: 62,
            color: "#FFC0BA",
          }}
        >
          {f < PASTE_AT ? (
            <span style={{ width: 28, height: 72, background: "#ECEDEF" }} />
          ) : (
            <span style={{ scale: String(mix(1.5, 1, hit)), transformOrigin: "30% 50%", filter: `blur(${Math.max(0, 1 - hit) * 14}px)`, whiteSpace: "nowrap" }}>{FAKE}</span>
          )}
        </div>
        <div style={{ position: "absolute", right: 60, top: 704, display: "flex", gap: 20, translate: `0 ${(1 - prog(f, 5, 22)) * 260}px`, scale: String(1 - down * 0.05) }}>
          {["⌘", "V"].map((k) => (
            <span
              key={k}
              style={{
                width: 168,
                height: 168,
                display: "grid",
                placeItems: "center",
                borderRadius: 38,
                background: "linear-gradient(#fff, #ECEDF0)",
                color: INK,
                fontWeight: 500,
                fontSize: 78,
                boxShadow: `inset 0 2px 0 #fff, 0 ${mix(16, 3, down)}px 0 #A9ACB5, 0 ${mix(44, 14, down)}px 50px rgba(0,0,0,0.6)`,
                translate: `0 ${down * 13}px`,
              }}
            >
              {k}
            </span>
          ))}
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
}

/* ---------- The wall: one key, everywhere the chat goes ---------- */

/** Rows of the pasted key racing past. `sweep` (px) is how far the redaction has got. */
function Wall({ sweep = -400, dim = 1, speed = 7 }: { sweep?: number; dim?: number; speed?: number }) {
  const f = useCurrentFrame();
  const row = (text: string, color: string, bg: string, i: number) => (
    <div key={i} style={{ position: "absolute", left: -900, top: 6 + i * 91, whiteSpace: "pre", fontFamily: mono, fontWeight: 500, fontSize: 45, color, translate: `${(i % 2 ? 1 : -1) * f * (speed + (i % 3) * 1.6) + (i * 197) % 400}px 0`, opacity: prog(f, Math.abs(i - 6), 5) }}>
      {Array.from({ length: 6 }, (_, j) => (
        <span key={j} style={{ background: bg, borderRadius: 16, padding: "10px 24px", marginRight: 22 }}>{text}</span>
      ))}
    </div>
  );
  const rows = Array.from({ length: 12 }, (_, i) => i);
  return (
    <AbsoluteFill style={{ rotate: "-6deg", scale: "1.22", opacity: dim }}>
      <AbsoluteFill style={{ clipPath: `inset(-300px -300px -300px ${sweep}px)` }}>{rows.map((i) => row(FAKE, "#FF9A91", "rgba(255,90,78,0.17)", i))}</AbsoluteFill>
      {sweep > -400 && (
        <>
          <AbsoluteFill style={{ clipPath: `inset(-300px ${1080 - sweep}px -300px -300px)` }}>{rows.map((i) => row("[klef:redacted]", "#FFB27F", "rgba(244,130,58,0.2)", i))}</AbsoluteFill>
          <div style={{ position: "absolute", top: -300, bottom: -300, left: sweep - 5, width: 10, background: "#FFD9BF", boxShadow: `0 0 60px 26px ${C.ember}` }} />
        </>
      )}
    </AbsoluteFill>
  );
}

function DontPaste() {
  const f = useCurrentFrame();
  const end = beat(6) - beat(4);
  const suck = prog(f, end - 13, 13, IN);
  const under = prog(f, beat(1), 12, INOUT);
  return (
    <AbsoluteFill style={{ background: INK }}>
      <AbsoluteFill style={{ scale: String(mix(1, 0.02, suck)), rotate: `${suck * 50}deg` }}>
        <Wall dim={mix(1, 0.42, prog(f, 4, 16))} speed={11} />
        <AbsoluteFill style={{ background: `radial-gradient(62% 40% at 50% 50%, ${INK} 35%, transparent)`, opacity: prog(f, 4, 12) }} />
        <Big at={4} size={250} y={424} color="#fff">Don't</Big>
        <Big at={beat(0.5)} size={250} y={658} color="#fff">paste it.</Big>
        <div style={{ position: "absolute", left: 160, top: 800, height: 24, width: `${under * 760}px`, borderRadius: 12, background: RED, rotate: "-1.5deg" }} />
      </AbsoluteFill>
    </AbsoluteFill>
  );
}

/* ---------- klef ---------- */

function Klef() {
  const f = useCurrentFrame();
  const open = prog(f, beat(1) - 8, 28, INOUT);
  const end = beat(9) - beat(6);
  const fly = prog(f, end - 14, 14, IN);
  const line = (vertical: boolean, at: number, i: number) => {
    const p = prog(f, 6 + i * 2, 26, INOUT) * (1 - prog(f, beat(1) - 6, 16));
    return <div key={`${vertical}${at}`} style={{ position: "absolute", background: "rgba(19,20,23,0.24)", ...(vertical ? { left: at, top: 0, width: 2, height: 1080, scale: `1 ${p}` } : { top: at, left: 0, height: 2, width: 1080, scale: `${p} 1` }) }} />;
  };
  const ring = prog(f, 0, 40);
  return (
    <AbsoluteFill style={{ background: C.ember }}>
      <AbsoluteFill style={{ background: "radial-gradient(75% 75% at 50% 42%, #FFA468, transparent 70%), radial-gradient(90% 60% at 50% 115%, #D9531C, transparent 75%)" }} />
      <AbsoluteFill style={{ background: "#fff", opacity: (1 - prog(f, 0, 9)) * 0.85 }} />
      <div style={{ position: "absolute", left: 540 - 760 * ring, top: 540 - 760 * ring, width: 1520 * ring, height: 1520 * ring, borderRadius: "50%", border: `${mix(90, 1, ring)}px solid rgba(255,255,255,0.5)`, opacity: 1 - ring }} />
      {[312, 768].flatMap((v, i) => [line(true, v, i), line(false, v, i + 1)])}
      <AbsoluteFill style={{ scale: String(mix(1 + f * 0.0005, 5, fly)), opacity: 1 - prog(f, end - 5, 5), filter: `blur(${fly * 14}px)` }}>
        <div style={{ position: "absolute", left: mix(312, 74, open), top: mix(312, 372, open), scale: String(mix(1, 0.6, open)), transformOrigin: "0 0" }}>
          <Mark size={456} color={INK} at={0} />
        </div>
        <div style={{ position: "absolute", left: 392, top: 300, height: 400, width: 640, overflow: "hidden" }}>
          <div style={{ fontWeight: 600, fontSize: 326, lineHeight: "380px", letterSpacing: "-0.06em", color: INK, translate: `${(1 - open) * -100}% 0` }}>klef</div>
        </div>
        <Big at={beat(1.5)} size={62} y={780} style={{ letterSpacing: 0 }}>
          <span style={{ letterSpacing: "-0.035em", fontWeight: 500 }}>Your agent asks. You type the key.</span>
        </Big>
      </AbsoluteFill>
    </AbsoluteFill>
  );
}

/* ---------- It asks ---------- */

const CMD = "klef ask ";
const NAME = "STRIPE_SECRET_KEY";
const TYPE_AT = 9;
const TYPE_RATE = 0.75; // letters a frame

function AskScene() {
  const f = useCurrentFrame();
  const typed = Math.max(0, Math.floor((f - TYPE_AT) * TYPE_RATE));
  const lit = snap(f, beat(2), 14);
  const box = prog(f, 0, 26);
  const leave = prog(f, beat(3) - 12, 12, IN);
  return (
    <AbsoluteFill style={{ background: INK, perspective: 1400 }}>
      <Glow ground={INK} strength={0.55} y={112} />
      <AbsoluteFill style={{ translate: `0 ${leave * -1000}px`, filter: `blur(${leave * 12}px)` }}>
        <Big at={0} size={236} y={330} color="#fff">It asks.</Big>
        <div
          style={{
            position: "absolute",
            left: 40,
            right: 40,
            top: 520,
            padding: "0 40px",
            height: 270,
            borderRadius: 44,
            background: "linear-gradient(rgba(255,255,255,0.12), rgba(255,255,255,0.05))",
            border: "2px solid rgba(255,255,255,0.18)",
            boxShadow: "0 70px 110px -40px #000",
            transform: `rotateX(${mix(52, 8, box)}deg) translateY(${(1 - box) * 320}px)`,
            opacity: prog(f, 0, 8),
            fontFamily: mono,
            fontWeight: 500,
            color: "#fff",
            whiteSpace: "pre",
          }}
        >
          <div style={{ marginTop: 52, fontSize: 53, lineHeight: "84px", display: "flex", alignItems: "center" }}>
            {CMD.slice(0, typed)}
            <span style={{ padding: "0 14px", margin: "0 -14px", borderRadius: 18, background: `rgba(244,130,58,${Math.min(1, lit)})`, color: lit > 0.5 ? INK : "#fff", scale: String(1 + Math.sin(Math.min(1, lit) * Math.PI) * 0.09) }}>{NAME.slice(0, Math.max(0, typed - CMD.length))}</span>
            {lit === 0 && <span style={{ width: 24, height: 60, marginLeft: 6, background: C.ember }} />}
          </div>
          <div style={{ marginTop: 14, fontSize: 37, color: "#A6A9B3", opacity: prog(f, beat(1.5), 10) }}>Set it in your browser, not in chat</div>
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
}

/* ---------- You type it ---------- */

const FOCUS = beat(1);
const TYPE = FOCUS + 6;
const SAVE = beat(3);
const SHUT = beat(4);
const CIPHER = "Hq4uT6eJ0sKd8gVb2nXr5mP";
const GLYPHS = "abcdefghkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ0123456789#%&$";

function BrowserScene() {
  const f = useCurrentFrame();
  const inn = prog(f, 0, 38);
  const push = prog(f, FOCUS - 8, 40, INOUT) - prog(f, SHUT - 10, 26, INOUT);
  const typed = Math.min(FAKE.length, Math.max(0, Math.floor((f - TYPE) * 0.72)));
  const press = prog(f, SAVE - 3, 4) - prog(f, SAVE + 4, 10);
  const enc = prog(f, SAVE + 3, 26, Easing.linear);
  const lock = snap(f, SHUT, 13);
  const away = prog(f, beat(6) - 13, 13, IN);
  const focus = prog(f, FOCUS, 8);
  const cx = mix(mix(1010, 520, prog(f, 12, 20, INOUT)), 778, prog(f, SAVE - 24, 20, INOUT));
  const cy = mix(mix(900, 318, prog(f, 12, 20, INOUT)), 482, prog(f, SAVE - 24, 20, INOUT));
  const tap = press + prog(f, FOCUS - 3, 4) - prog(f, FOCUS + 3, 8);
  return (
    <AbsoluteFill style={{ background: "#fff" }}>
      <Glow ground="#FFF6F0" strength={0.8} y={104} />
      {f < SHUT + 2 ? (
        <Big at={3} size={188} y={mix(180, 150, push)}>You type it.</Big>
      ) : (
        <Big at={SHUT + 2} size={188} y={180}>Encrypted.</Big>
      )}
      <AbsoluteFill style={{ perspective: 1700, perspectiveOrigin: "50% 40%" }}>
        <div
          style={{
            position: "absolute",
            left: 50,
            top: 330,
            width: 980,
            height: 700,
            borderRadius: 40,
            background: "#fff",
            color: C.ink,
            boxShadow: "0 0 0 2px rgba(27,28,32,0.09), 0 90px 130px -40px rgba(120,42,10,0.55), 0 24px 50px -20px rgba(120,42,10,0.3)",
            transform: `translateY(${(1 - inn) * 900 + away * 1000 + push * -26}px) translateZ(${push * 170}px) rotateX(${mix(58, 7, inn) - push * 6 + away * -30}deg) rotateY(${mix(-24, -7, inn) + push * 9 + lock * 5}deg) rotateZ(${mix(7, 1.5, inn) - push * 1.5}deg)`,
            opacity: prog(f, 0, 6),
            filter: f > SHUT ? `blur(${Math.min(1, lock) * 7}px)` : undefined,
          }}
        >
          <div style={{ height: 78, display: "flex", alignItems: "center", gap: 15, padding: "0 36px", borderBottom: `2px solid ${C.line}` }}>
            {["#F1695E", "#F5BE4F", "#61C454"].map((c) => (
              <i key={c} style={{ width: 20, height: 20, borderRadius: 10, background: c }} />
            ))}
            <span style={{ margin: "0 auto", paddingRight: 90, fontSize: 31, fontWeight: 500, color: C.muted }}>klef.sh</span>
          </div>
          <div style={{ padding: "46px 58px" }}>
            <div style={{ fontWeight: 600, fontSize: 57, letterSpacing: "-0.035em" }}>{lock > 0.4 ? "It's saved" : "Your agent needs a value"}</div>
            <div style={{ marginTop: 36, fontFamily: mono, fontWeight: 500, fontSize: 35, color: C.muted }}>{NAME}</div>
            <div
              style={{
                position: "relative",
                marginTop: 18,
                height: 122,
                display: "flex",
                alignItems: "center",
                padding: "0 34px",
                borderRadius: 26,
                fontFamily: mono,
                fontWeight: 500,
                fontSize: 50,
                overflow: "hidden",
                border: `4px solid ${interpolateColors(focus, [0, 1], [C.lineStrong, C.ember])}`,
                boxShadow: `0 0 0 ${focus * 12}px rgba(244,130,58,0.2)`,
              }}
            >
              {typed === 0 ? (
                <span style={{ fontFamily: sans, fontWeight: 400, fontSize: 42, color: C.dim }}>Paste the value</span>
              ) : (
                Array.from({ length: typed }, (_, i) => {
                  const on = enc > (i / FAKE.length) * 0.62;
                  const set = enc > (i / FAKE.length) * 0.62 + 0.34 || enc === 1;
                  return (
                    <span key={i} style={{ width: 30, textAlign: "center", color: on ? C.brand : C.ink, scale: on ? "1" : String(mix(1.9, 1, prog(f, TYPE + i / 0.72, 8))) }}>
                      {on ? (set ? CIPHER[i] : GLYPHS[Math.floor(random(`${i}.${Math.floor(f / 2)}`) * GLYPHS.length)]) : "•"}
                    </span>
                  );
                })
              )}
              {enc > 0 && enc < 1 && <div style={{ position: "absolute", top: 0, bottom: 0, left: `${enc * 130 - 25}%`, width: 200, background: "linear-gradient(90deg, transparent, rgba(255,170,115,0.65), transparent)" }} />}
            </div>
            <div style={{ marginTop: 40, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <span style={{ fontSize: 32, color: C.muted }}>Encrypted in this browser.</span>
              <span style={{ padding: "26px 46px", borderRadius: 24, fontSize: 39, fontWeight: 600, letterSpacing: "-0.02em", background: C.ember, color: C.ink, scale: String(1 - press * 0.08), boxShadow: `0 ${mix(18, 4, press)}px 34px -12px rgba(214,72,24,0.75)`, opacity: mix(0.45, 1, prog(f, TYPE, 10)) }}>Save value</span>
            </div>
          </div>
          <svg width={92} height={92} viewBox="0 0 24 24" style={{ position: "absolute", left: cx, top: cy, opacity: prog(f, 8, 8) * (1 - prog(f, TYPE, 6) + prog(f, SAVE - 26, 6)) * (1 - prog(f, SAVE + 12, 10)), scale: String(1 - tap * 0.14), transformOrigin: "20% 10%", filter: "drop-shadow(0 10px 12px rgba(0,0,0,0.35))" }}>
            <path d="M5 2.5v16.2l4.3-4 2.6 6 2.9-1.3-2.6-5.8h5.9z" fill={INK} stroke="#fff" strokeWidth={1.4} strokeLinejoin="round" />
          </svg>
        </div>
      </AbsoluteFill>
      {f >= SHUT && (
        <AbsoluteFill style={{ placeItems: "center", display: "grid", paddingTop: 290, translate: `0 ${away * 1000}px` }}>
          <div style={{ gridArea: "1/1", width: 300, height: 300, borderRadius: "50%", border: `10px solid ${C.ember}`, scale: String(mix(0.8, 4.6, prog(f, SHUT + 5, 34))), opacity: 1 - prog(f, SHUT + 5, 30) }} />
          <div style={{ gridArea: "1/1", width: 300, height: 300, borderRadius: 84, display: "grid", placeItems: "center", background: "linear-gradient(#2A2C33, #131417)", color: C.ember, scale: String(mix(1.9, 1, lock)), opacity: Math.min(1, lock * 3), rotate: `${mix(-16, -5, lock)}deg`, boxShadow: "inset 0 3px 0 rgba(255,255,255,0.18), 0 70px 90px -26px rgba(60,20,4,0.75)" }}>
            <Lock size={168} shut={prog(f, SHUT + 7, 9, INOUT)} />
          </div>
        </AbsoluteFill>
      )}
    </AbsoluteFill>
  );
}

/* ---------- Never in the chat ---------- */

function Never() {
  const f = useCurrentFrame();
  const sweep = mix(-300, 1400, prog(f, 4, beat(1.5) - 4, INOUT));
  const t = beat(1);
  const pass = snap(f, beat(2), 13);
  const cover = prog(f, t - 4, 14);
  return (
    <AbsoluteFill style={{ background: INK }}>
      <Wall sweep={sweep} dim={mix(1, 0.34, cover)} speed={5} />
      <AbsoluteFill style={{ background: `radial-gradient(66% 46% at 50% 50%, ${INK} 40%, transparent)`, opacity: cover }} />
      <Big at={t} size={228} y={336} color="#fff">Never in</Big>
      <Big at={t + 8} size={228} y={552} color="#fff">the chat.</Big>
      <div style={{ position: "absolute", left: 0, right: 0, top: 724, display: "grid", placeItems: "center" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 24, padding: "28px 48px", borderRadius: 60, background: "#58D39A", color: "#062A1A", fontWeight: 600, fontSize: 60, letterSpacing: "-0.035em", scale: String(mix(1.6, 1, pass)), opacity: Math.min(1, pass * 3), rotate: `${mix(8, -2, pass)}deg`, boxShadow: "0 40px 80px -24px rgba(88,211,154,0.55)" }}>
          <svg {...icon} width={62} height={62} strokeWidth={3.2}>
            <path d="m4 12.5 5.2 5L20 6.5" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - prog(f, beat(2) + 4, 14)} />
          </svg>
          15 tests passed
        </div>
      </div>
    </AbsoluteFill>
  );
}

/* ---------- The end card ---------- */

function End() {
  const f = useCurrentFrame();
  const rise = prog(f, 0, 60);
  const cmd = snap(f, beat(2), 16);
  const typed = Math.max(0, Math.floor((f - beat(2) - 4) * 0.8));
  const line = "npx @klefsh/cli setup";
  return (
    <AbsoluteFill style={{ background: "#fff" }}>
      <AbsoluteFill style={{ translate: `0 ${(1 - rise) * 600}px` }}>
        <Glow ground="transparent" strength={1} y={106} />
      </AbsoluteFill>
      <AbsoluteFill style={{ scale: String(1 + prog(f, 0, 290, Easing.linear) * 0.025) }}>
        <div style={{ position: "absolute", left: 0, right: 0, top: 190, display: "flex", justifyContent: "center", alignItems: "center", gap: 46 }}>
          <Mark size={222} color={INK} at={0} />
          <div style={{ overflow: "hidden", height: 300 }}>
            <div style={{ fontWeight: 600, fontSize: 266, lineHeight: "270px", letterSpacing: "-0.06em", paddingRight: 20, translate: `${(1 - prog(f, 8, 28)) * -100}% 0` }}>klef</div>
          </div>
        </div>
        <Big at={beat(1)} size={74} y={582}>
          <span style={{ letterSpacing: "-0.045em" }}>Free and open source.</span>
        </Big>
        <div style={{ position: "absolute", left: 0, right: 0, top: 692, display: "grid", placeItems: "center" }}>
          <div style={{ width: 816, height: 136, display: "flex", alignItems: "center", paddingLeft: 54, borderRadius: 40, background: INK, color: "#fff", fontFamily: mono, fontWeight: 500, fontSize: 51, whiteSpace: "pre", scale: String(mix(0.8, 1, cmd)), opacity: Math.min(1, cmd * 3), boxShadow: "0 60px 80px -30px rgba(90,30,6,0.75)" }}>
            <span style={{ color: C.ember }}>$ </span>
            {line.slice(0, typed)}
            {(typed < line.length || Math.floor(f / 16) % 2 === 0) && <span style={{ width: 24, height: 60, marginLeft: 6, background: C.ember }} />}
          </div>
        </div>
        <Big at={beat(3.5)} size={62} y={922}>
          <span style={{ letterSpacing: "-0.035em" }}>klef.sh</span>
        </Big>
      </AbsoluteFill>
    </AbsoluteFill>
  );
}

/* ---------- Sound ---------- */

/** Effects from scripts/sfx.py, each on the frame it belongs to. */
function Sound() {
  const at = (scene: keyof typeof S, f = 0) => beat(S[scene]) + f;
  const hits: [at: number, src: string, volume: number][] = [
    [at("need", beat(0.5)), "whip", 0.3],
    [at("need", beat(1)), "pop", 0.55],
    [at("need", beat(2) - 14), "whoosh", 0.5],
    [at("paste", PASTE_AT - 1), "paste", 0.95],
    [at("wall", 0), "whip", 0.4],
    [at("wall", beat(1)), "whip", 0.4],
    [at("klef") - 64, "riser", 0.42],
    [at("klef"), "impact", 0.6],
    [at("klef", beat(1) - 8), "whoosh", 0.35],
    [at("ask") - 14, "whoosh", 0.5],
    [at("ask", beat(2)), "pop", 0.5],
    [at("browser") - 10, "whoosh", 0.5],
    [at("browser", FOCUS), "click", 0.6],
    [at("browser", SAVE), "click", 0.75],
    [at("browser", SAVE + 4), "encrypt", 0.5],
    [at("browser", SHUT + 5), "lock", 0.75],
    [at("never") - 10, "whoosh", 0.4],
    [at("never", 6), "sweep", 0.5],
    [at("never", beat(2)), "lock", 0.7],
    [at("end") - 10, "whoosh", 0.45],
    [at("end", 0), "impact", 0.5],
  ];
  const keys = (from: number, letters: number, rate: number, volume: number) => {
    for (let i = 0; i < letters; i += 2) hits.push([Math.round(from + i / rate), `key${1 + Math.floor(random(`k${from}.${i}`) * 4)}`, volume * mix(0.7, 1, random(`v${i}`))]);
  };
  keys(at("ask", TYPE_AT), CMD.length + NAME.length, TYPE_RATE, 0.42);
  keys(at("browser", TYPE), FAKE.length, 0.72, 0.42);
  keys(at("end", beat(2) + 4), 21, 0.8, 0.36);
  const drop = at("klef");
  return (
    <>
      <Audio
        src={staticFile("audio/music.mp3")}
        startFrom={Math.round(DROP * ASK_FPS) - drop}
        volume={(f) => interpolate(f, [0, 8, drop - 14, drop - 4, drop, ASK_DURATION - 70, ASK_DURATION - 4], [0, 0.68, 0.68, 0.14, 0.44, 0.44, 0], clamp)}
      />
      {hits.map(([from, src, volume], i) => (
        <Sequence key={i} from={from} durationInFrames={90} layout="none">
          <Audio src={staticFile(`audio/ask/${src}.wav`)} volume={volume * 0.85} />
        </Sequence>
      ))}
    </>
  );
}
