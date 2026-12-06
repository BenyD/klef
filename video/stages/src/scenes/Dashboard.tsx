import { Stage, type Act } from "../kit";
import { Cmd, Done, TermShot, VaultCard, type Row } from "./Vault";

// The landing hero, played: the app with .env.local open, and the CLI in a
// small terminal in front of its corner. `klef sync` pushes an edit, and the
// new key arrives in the app's table. Values stay masked throughout.

const ROWS: Row[] = [
  { key: "DATABASE_URL", dots: 9 },
  { key: "STRIPE_SECRET_KEY", dots: 12 },
  { key: "OPENAI_API_KEY", dots: 10 },
];
const NEW: Row = { key: "RESEND_API_KEY", dots: 10, state: "new", grow: true };

type S = { app: boolean; term: boolean; cmd: string; out: number; added: boolean; settled: boolean };
const initial: S = { app: false, term: false, cmd: "", out: 0, added: false, settled: false };
const poster: S = { app: true, term: true, cmd: "klef sync", out: 1, added: true, settled: false };

async function script(a: Act<S>) {
  await a.wait(100);
  a.put({ app: true });
  await a.wait(500);
  a.put({ term: true });
  await a.wait(600);
  await a.type("cmd", "klef sync", { interval: 55 });
  await a.wait(300);
  await a.wait(500);
  a.put({ out: 1 });
  await a.wait(350);
  a.mark("added");
  a.put({ added: true });
  await a.wait(1800);
}

export function Dashboard() {
  return (
    <Stage width={600} height={400} initial={initial} poster={poster} script={script} play="once" className="klef db">
      {(s) => (
        <div className="marketing">
          <div className="m-shot m-app db-app" data-enter data-on={s.app || undefined}>
            <div className="m-shot-body">
              <VaultCard file=".env.local" rows={[...ROWS, { ...NEW, open: s.added }]} />
            </div>
          </div>
          <TermShot className="db-term" data-enter data-snap data-on={s.term || undefined}>
            <Cmd caret={s.out === 0}>{s.cmd}</Cmd>
            {s.out >= 1 ? <Done>Pushed 14 variables (+1 lines) to .env.local (version 3f9a2c1d)</Done> : null}
          </TermShot>
        </div>
      )}
    </Stage>
  );
}
