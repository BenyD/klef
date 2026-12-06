// The mix, kept soft: a quiet music bed and a few quiet UI sounds, each
// placed on a frame the stage itself reported while it was recorded
// (public/clips/*.cues.json: marks, presses and typing), so a click lands on
// the click. The problem plays almost dry; the music comes up with Klef.

import { Audio, Sequence, interpolate, staticFile } from "remotion";
import shareCues from "../public/clips/share.cues.json";
import teamsCues from "../public/clips/teams.cues.json";
import workflowCues from "../public/clips/workflow.cues.json";
import runCues from "../public/clips/run.cues.json";

type Cue = { frame: number; kind: "mark" | "click" | "type"; name?: string };
type Hit = { at: number; src: string; volume: number; len?: number };
export type Offsets = { share: number; turn: number; teams: number; workflow: number; run: number; end: number };

/** Runs of consecutive typing frames, at least `min` long (single output lines are not typing). */
function typingRuns(cues: Cue[], min = 4): { from: number; len: number }[] {
  const frames = cues.filter((c) => c.kind === "type").map((c) => c.frame);
  const runs: { from: number; len: number }[] = [];
  for (const f of frames) {
    const last = runs[runs.length - 1];
    if (last && f - (last.from + last.len) <= 1) last.len = f - last.from + 1;
    else runs.push({ from: f, len: 1 });
  }
  return runs.filter((r) => r.len >= min);
}

const mark = (cues: Cue[], name: string) => cues.find((c) => c.kind === "mark" && c.name === name)?.frame ?? 0;

/** Every sound hit, in video frames. The workflow clip plays at `rate`, so its cues are scaled. */
export function sceneHits(at: Offsets, rate: number, turnBeats: number[]): Hit[] {
  const s = (f: number) => Math.round(f / rate);
  const hits: Hit[] = [];
  const S = shareCues as Cue[];
  const T = teamsCues as Cue[];
  const W = workflowCues as Cue[];
  const R = runCues as Cue[];

  for (const cut of [at.turn, at.teams, at.workflow, at.run, at.end]) hits.push({ at: cut - 5, src: "audio/whoosh.mp3", volume: 0.12 });
  // The problem: the pasted values are flagged.
  hits.push({ at: at.share + mark(S, "exposed"), src: "audio/warn.mp3", volume: 0.26 });
  // The turn: each value encrypting.
  for (const f of turnBeats) hits.push({ at: at.turn + f, src: "audio/redact.mp3", volume: 0.16 });
  // Teams: the email typed, Invite and Copy link clicked, the invite lands.
  for (const c of T.filter((c) => c.kind === "click")) hits.push({ at: at.teams + c.frame, src: "audio/click.mp3", volume: 0.3 });
  for (const r of typingRuns(T)) hits.push({ at: at.teams + r.from, src: "audio/typing.mp3", volume: 0.16, len: r.len });
  hits.push({ at: at.teams + mark(T, "invited") + 2, src: "audio/chime.mp3", volume: 0.2 });
  // Workflow: two commands typed, the new laptop comes forward.
  for (const r of typingRuns(W)) hits.push({ at: at.workflow + s(r.from), src: "audio/typing.mp3", volume: 0.16, len: s(r.len) });
  hits.push({ at: at.workflow + s(mark(W, "restore")), src: "audio/whoosh.mp3", volume: 0.08 });
  // Agents: the tests pass with every value redacted.
  hits.push({ at: at.run + mark(R, "done"), src: "audio/chime.mp3", volume: 0.16 });
  return hits;
}

/**
 * The bed starts so its beat drops as the first feature opens (the track's
 * drop is 8.1 s in): near silent under the problem, rising with Klef, then
 * low under everything, fading out over the end card.
 */
export function Sound({ hits, at, total }: { hits: Hit[]; at: Offsets; total: number }) {
  const DROP = 242;
  const start = at.teams - DROP;
  const music = (
    <Audio
      src={staticFile("audio/music.mp3")}
      startFrom={Math.max(0, -start)}
      volume={(f) =>
        interpolate(f + Math.max(0, start), [0, at.turn, at.teams, total - 45, total], [0, 0.04, 0.15, 0.15, 0], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        })
      }
    />
  );
  return (
    <>
      {start > 0 ? (
        <Sequence from={start} layout="none">
          {music}
        </Sequence>
      ) : (
        music
      )}
      {hits.map((h, i) => (
        <Sequence key={i} from={h.at} durationInFrames={h.len ?? 30} layout="none">
          <Audio src={staticFile(h.src)} volume={h.volume} />
        </Sequence>
      ))}
    </>
  );
}
