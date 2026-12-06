import type { ReactNode } from "react";
import { Stage, type Act } from "../kit";

// The problem, in the same Claude Code session the agent scene uses: asked
// to run tests, the agent reads .env.local, and every value lands in the
// transcript. The values are invented for the illustration and cut short;
// they are tinted as exposed, the one red in the video.

const LINES: ReactNode[] = [
  <span className="m-ln m-you">&gt; run the checkout tests</span>,
  <span className="m-ln m-say"><i>⏺</i>Let me check the environment first.</span>,
  <span className="m-ln m-tool"><i>⏺</i>Read(.env.local)</span>,
  <span className="m-ln m-out"><i>⎿</i>DATABASE_URL=<span className="lk-val">postgres://app:Xk29fQ7v@db.acme.dev</span></span>,
  <span className="m-ln m-out lk-hang">STRIPE_SECRET_KEY=<span className="lk-val">sk_live_51Hq7cW2eZvKYlo2C8m</span></span>,
  <span className="m-ln m-out lk-hang">OPENAI_API_KEY=<span className="lk-val">sk-proj-4fT9bQx2LmP0</span></span>,
];

type S = { lines: number; exposed: boolean };
const initial: S = { lines: 0, exposed: false };
const poster: S = { lines: LINES.length, exposed: true };

async function script(a: Act<S>) {
  await a.wait(250);
  for (const [n, pause] of [[1, 500], [2, 450], [3, 420], [4, 110], [5, 110], [6, 300]] as const) {
    a.put({ lines: n });
    await a.wait(pause);
  }
  a.mark("leak");
  a.put({ exposed: true });
  await a.wait(2400);
}

export function Leak() {
  return (
    <Stage width={600} height={400} initial={initial} poster={poster} script={script} play="once" className="klef ag lk">
      {(s) => (
        <div className="marketing">
          <div className="m-session-win ag-session" data-exposed={s.exposed || undefined}>
            <div className="m-session-bar">
              <i />
              <i />
              <i />
              <span className="m-session-title">~/code/acme · claude</span>
            </div>
            <pre className="m-session">
              <span className="m-cc-welcome">
                <span className="m-ln">
                  <span className="m-cc-mark">✻</span> Welcome to <b>Claude Code</b>!
                </span>
              </span>
              {LINES.slice(0, s.lines).map((l, i) => (
                <span key={i}>{l}</span>
              ))}
            </pre>
          </div>
        </div>
      )}
    </Stage>
  );
}
