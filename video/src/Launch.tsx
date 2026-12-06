// The Klef launch video, square and light, in the marketing page's voice.
// STORYBOARD.md has the plan; the product shots are stageshow scenes built
// from the landing page's own markup and CSS, recorded by
// scripts/record.mjs into public/clips.

import { AbsoluteFill, Series, interpolate, useCurrentFrame } from "remotion";
import { ArrowRight } from "./icons";
import { Sound, sceneHits, type Offsets } from "./Sound";
import { StrandTile } from "./Strand";
import { Backdrop, Copy, EASE_OUT, Headline, Scene, StageClip, cell, useIn } from "./parts";
import { C, mono, sans } from "./theme";

// Problem first: how .env files get shared today (share), then Klef (turn),
// then what it does: your team, your machines, your agents. End card last.
const RATE = 1.1;
export const SCENES = { share: 138, turn: 90, teams: 186, workflow: 164, run: 126, end: 196 };
export const DURATION = Object.values(SCENES).reduce((a, b) => a + b, 0);
const AT: Offsets = (() => {
  let t = 0;
  const at = {} as Offsets;
  for (const [k, v] of Object.entries(SCENES)) {
    at[k as keyof Offsets] = t;
    t += v;
  }
  return at;
})();
// Beats inside the clips, from the frames the stages reported while recording.
const EXPOSED = 74;
const INVITED = 94;
const WORKFLOW_RESTORE = Math.round(78 / RATE);
const TURN_BEATS = [34, 40, 46];

export function Launch() {
  return (
    <AbsoluteFill>
      <Backdrop />
      <Sound hits={sceneHits(AT, RATE, TURN_BEATS)} at={AT} total={DURATION} />
      <Series>
        <Series.Sequence name="Share" durationInFrames={SCENES.share}>
          <Scene len={SCENES.share}>
            <StageClip src="clips/share.webm" />
            <Copy eyebrow="The problem" color={C.danger}>
              <div style={cell}>
                <Headline lines={["Sharing .env files still means", "*Slack DMs* and emails."]} from={4} to={EXPOSED} tone="danger" />
              </div>
              <div style={cell}>
                <Headline lines={["Plaintext secrets,", "*everywhere.*"]} from={EXPOSED + 2} tone="danger" />
              </div>
            </Copy>
          </Scene>
        </Series.Sequence>
        <Series.Sequence name="Turn" durationInFrames={SCENES.turn}>
          <Scene len={SCENES.turn}>
            <Turn />
          </Scene>
        </Series.Sequence>
        <Series.Sequence name="Teams" durationInFrames={SCENES.teams}>
          <Scene len={SCENES.teams}>
            <StageClip src="clips/teams.webm" />
            <Copy eyebrow="Your team">
              <div style={cell}>
                <Headline lines={["Share with your team", "in one *invite.*"]} from={6} to={INVITED} />
              </div>
              <div style={cell}>
                <Headline lines={["Each person opens only", "*what they need.*"]} from={INVITED + 2} />
              </div>
            </Copy>
          </Scene>
        </Series.Sequence>
        <Series.Sequence name="Workflow" durationInFrames={SCENES.workflow}>
          <Scene len={SCENES.workflow}>
            <StageClip src="clips/workflow.webm" rate={RATE} />
            <Copy eyebrow="Your machines">
              <div style={cell}>
                <Headline lines={["One command", "per *repo.*"]} from={6} to={WORKFLOW_RESTORE} />
              </div>
              <div style={cell}>
                <Headline lines={["One per new", "*machine.*"]} from={WORKFLOW_RESTORE + 2} />
              </div>
            </Copy>
          </Scene>
        </Series.Sequence>
        <Series.Sequence name="Run" durationInFrames={SCENES.run}>
          <Scene len={SCENES.run}>
            <StageClip src="clips/run.webm" />
            <Copy eyebrow="Your agents">
              <Headline lines={["Agents use your keys.", "They never see the *values.*"]} from={6} />
            </Copy>
          </Scene>
        </Series.Sequence>
        <Series.Sequence name="End" durationInFrames={SCENES.end}>
          <End />
        </Series.Sequence>
      </Series>
    </AbsoluteFill>
  );
}

// The turn: the same values, encrypted on your device before they go
// anywhere. The ciphertext is drawn, not real; it only has to look like it.
const ENV: [string, string][] = [
  ["DATABASE_URL", "postgres://app:Xk29fQ7v@db"],
  ["STRIPE_SECRET_KEY", "sk_live_51Hq7cW2eZvKYlo2"],
  ["OPENAI_API_KEY", "sk-proj-4fT9bQx2LmP0"],
];
const CIPHER = ["9f3kQ2vL8xRm0pZt7wYcA1bN", "Hq4uT6eJ0sKd8gVb2nXr5mPa", "c7Lw1zF5yRq3hTk9oUj2"];

function Turn() {
  const f = useCurrentFrame();
  return (
    <AbsoluteFill>
      <div style={{ position: "absolute", left: 72, top: 190 }}>
        <Headline lines={["Introducing Klef.", "End-to-end encrypted", "*.env files.*"]} from={4} size={84} />
      </div>
      <div
        style={{
          position: "absolute",
          left: 72,
          right: 72,
          top: 640,
          padding: "28px 32px",
          display: "grid",
          gap: 14,
          border: `1px solid ${C.line}`,
          borderRadius: 16,
          background: C.bg,
          boxShadow: "0 1px 2px rgba(27,28,32,0.04), 0 18px 48px -12px rgba(27,28,32,0.14)",
          fontFamily: mono,
          fontSize: 30,
          opacity: interpolate(f, [10, 22], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }),
          translate: `0 ${interpolate(f, [10, 30], [24, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: EASE_OUT })}px`,
        }}
      >
        {ENV.map(([k, v], i) => {
          const at = TURN_BEATS[i] ?? 34;
          const p = interpolate(f, [at, at + 10], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: EASE_OUT });
          return (
            <div key={k} style={{ display: "grid", gridTemplateAreas: '"a"', whiteSpace: "pre" }}>
              <span style={{ gridArea: "a", opacity: 1 - p, filter: `blur(${p * 6}px)` }}>
                <span style={{ color: "#2563A8" }}>{k}</span>
                <span style={{ color: C.lineStrong }}>=</span>
                <span style={{ color: C.danger, background: C.dangerTint, borderRadius: 6, padding: "0 6px" }}>{v}</span>
              </span>
              <span style={{ gridArea: "a", opacity: p, filter: `blur(${(1 - p) * 6}px)` }}>
                <span style={{ color: "#2563A8" }}>{k}</span>
                <span style={{ color: C.lineStrong }}>=</span>
                <span style={{ color: C.muted, background: C.soft, borderRadius: 6, padding: "0 6px" }}>{CIPHER[i]}</span>
              </span>
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
}

// The end card: the lockup, the one command, and the address on its own
// line at the foot, the way a page's footer carries it.
function End() {
  const mark = useIn(0, 22);
  const s = [useIn(6, 16), useIn(10, 16), useIn(14, 16)];
  const word = useIn(12, 20);
  const tag = useIn(20, 18);
  const cmd = useIn(30, 20);
  const visit = useIn(44, 22);
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 32, marginTop: -110 }}>
        <div style={{ opacity: mark, scale: String(0.9 + mark * 0.1), filter: `blur(${(1 - mark) * 6}px)` }}>
          <StrandTile size={150} strands={s} />
        </div>
        <span
          style={{
            fontFamily: sans,
            fontWeight: 600,
            fontSize: 150,
            letterSpacing: "-0.045em",
            color: C.fg,
            opacity: word,
            translate: `${(1 - word) * -16}px 0`,
            filter: `blur(${(1 - word) * 6}px)`,
          }}
        >
          klef
        </span>
      </div>
      <div style={{ marginTop: 30, fontFamily: sans, fontSize: 38, fontWeight: 500, letterSpacing: "-0.02em", color: C.muted, opacity: tag, translate: `0 ${(1 - tag) * 12}px` }}>
        Your .env files, shared and synced.
      </div>
      <div
        style={{
          marginTop: 44,
          fontFamily: mono,
          fontSize: 36,
          color: C.fg,
          padding: "18px 30px",
          borderRadius: 14,
          background: C.soft,
          border: `1px solid ${C.line}`,
          opacity: cmd,
          translate: `0 ${(1 - cmd) * 16}px`,
        }}
      >
        <span style={{ color: C.brand }}>$ </span>npx @klefsh/cli setup
      </div>

      <div
        style={{
          position: "absolute",
          left: 72,
          right: 72,
          bottom: 72,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          paddingTop: 28,
          borderTop: `1px solid ${C.line}`,
          opacity: visit,
          translate: `0 ${(1 - visit) * 20}px`,
        }}
      >
        <span style={{ fontFamily: sans, fontSize: 30, color: C.muted, letterSpacing: "-0.01em" }}>Free to start. Open-source CLI.</span>
        <span
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 14,
            fontFamily: sans,
            fontSize: 34,
            fontWeight: 600,
            color: C.bg,
            background: C.ink,
            padding: "18px 30px",
            borderRadius: 999,
            letterSpacing: "-0.01em",
          }}
        >
          Visit klef.sh
          <ArrowRight size={30} />
        </span>
      </div>
    </AbsoluteFill>
  );
}
