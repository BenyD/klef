import { Composition } from "remotion";
import { ASK_DURATION, ASK_FPS, Ask } from "./Ask";
import { DURATION, Launch } from "./Launch";
import { FPS, H, W } from "./theme";

export function Root() {
  return (
    <>
      <Composition id="Launch" component={Launch} durationInFrames={DURATION} fps={FPS} width={W} height={H} />
      <Composition id="Ask" component={Ask} durationInFrames={ASK_DURATION} fps={ASK_FPS} width={W} height={H} />
    </>
  );
}
