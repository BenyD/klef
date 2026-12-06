import { Stage, type Act } from "../kit";
import { Cmd, Dim, Done, Out, TermShot } from "./Vault";

// How it works: one command per repo (setup), one per new machine
// (restore). Transcripts from LandingTerminal.tsx, the page's own copy of
// what the CLI prints. A new machine's window comes forward over the first.

const SETUP = "npx @klefsh/cli setup";
const RESTORE = "klef restore ~/Developer";

type S = { cmd1: string; out1: number; second: boolean; cmd2: string; out2: number };
const initial: S = { cmd1: "", out1: 0, second: false, cmd2: "", out2: 0 };
const poster: S = { cmd1: SETUP, out1: 6, second: true, cmd2: RESTORE, out2: 6 };

async function script(a: Act<S>) {
  await a.wait(300);
  await a.type("cmd1", SETUP, { interval: 30 });
  await a.wait(250);
  for (let i = 1; i <= 6; i++) {
    a.put({ out1: i });
    await a.wait(i === 3 ? 260 : 150);
  }
  await a.wait(350);
  a.mark("restore");
  a.put({ second: true });
  await a.wait(450);
  await a.type("cmd2", RESTORE, { interval: 30 });
  await a.wait(250);
  for (let i = 1; i <= 6; i++) {
    a.put({ out2: i });
    await a.wait(i === 4 ? 320 : 150);
  }
  await a.wait(900);
}

export function Workflow() {
  return (
    <Stage width={600} height={400} initial={initial} poster={poster} script={script} play="once" className="klef wf">
      {(s) => (
        <div className="marketing">
          <TermShot title="acme-shop" className="wf-a" data-receded={s.second || undefined}>
            <Cmd caret={s.out1 === 0}>{s.cmd1}</Cmd>
            {[
              <Out fg><Dim>1/4</Dim>  Signed in as you@example.com</Out>,
              <Out fg><Dim>2/4</Dim>  Linked to personal / acme-shop (2 files)</Out>,
              <Out fg><Dim>3/4</Dim>  Instructions for Claude Code and Cursor</Out>,
              <Out fg><Dim>4/4</Dim>  Pull .env.local, .env.production</Out>,
              <Done>Wrote 14 variables to .env.local</Done>,
              <Done>Wrote 9 variables to .env.production</Done>,
            ].slice(0, s.out1).map((l, i) => <span key={i}>{l}</span>)}
          </TermShot>
          <TermShot title="new-laptop" className="wf-b" data-enter data-on={s.second || undefined}>
            <Cmd caret={s.second && s.out2 === 0}>{s.cmd2}</Cmd>
            {[
              <Out>Linked checkouts under /Users/you/Developer:</Out>,
              <Out>  acme-shop  <Dim>personal / acme-shop</Dim></Out>,
              <Out>  blog       <Dim>personal / blog</Dim></Out>,
              <Out>Restore these 2? [y/N] <span className="t-fg">y</span></Out>,
              <Out fg>acme-shop</Out>,
              <Done indent="  ">Wrote 14 variables to .env.local</Done>,
            ].slice(0, s.out2).map((l, i) => <span key={i}>{l}</span>)}
          </TermShot>
        </div>
      )}
    </Stage>
  );
}
