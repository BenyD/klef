import type { ReactNode } from "react";
import { Stage, type Act } from "../kit";

// And your agents: a Claude Code session runs the tests through `klef run`,
// which puts the variables in the environment and prints every value in the
// output as [klef:redacted] (src/cli/commands/run.ts). The session markup is
// the landing page's.

const LINES: ReactNode[] = [
  <span className="m-ln m-you">&gt; run the checkout tests</span>,
  <span className="m-ln m-tool"><i>⏺</i>Bash(klef run -- npm test)</span>,
  <span className="m-ln m-out"><i>⎿</i>klef: 14 variables from .env.local; a value in the output shows as <span className="m-cc-redacted">[klef:redacted]</span></span>,
  <span className="m-ln m-out lk-hang">[config] STRIPE_SECRET_KEY=<span className="m-cc-redacted">[klef:redacted]</span></span>,
  <span className="m-ln m-out lk-hang">[db] connected to <span className="m-cc-redacted">[klef:redacted]</span></span>,
  <span className="m-ln m-out lk-hang"><span className="m-ok">✓</span> 15 tests passed</span>,
  <span className="m-ln m-say"><i>⏺</i>All checkout tests pass.</span>,
];

type S = { lines: number };
const initial: S = { lines: 0 };
const poster: S = { lines: LINES.length };

async function script(a: Act<S>) {
  await a.wait(200);
  for (const [n, pause] of [[1, 450], [2, 450], [3, 200], [4, 160], [5, 160], [6, 350], [7, 300]] as const) {
    a.put({ lines: n });
    await a.wait(pause);
  }
  a.mark("done");
  await a.wait(1600);
}

export function Run() {
  return (
    <Stage width={600} height={400} initial={initial} poster={poster} script={script} play="once" className="klef ag lk">
      {(s) => (
        <div className="marketing">
          <div className="m-session-win ag-session">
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
