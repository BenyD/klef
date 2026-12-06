import { Composition } from "remotion";
import { DURATION, Launch } from "./Launch";
import { FPS, H, W } from "./theme";

export function Root() {
  return <Composition id="Launch" component={Launch} durationInFrames={DURATION} fps={FPS} width={W} height={H} />;
}
