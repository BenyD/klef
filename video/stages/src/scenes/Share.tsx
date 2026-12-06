import { Stage, type Act } from "../kit";

// The problem: how .env files get shared today. A teammate asks in a team
// chat, someone pastes the file, and the values sit there in plain text.
// A generic chat, no real product's look; the values are invented and cut
// short, and turn red once they are exposed.

const VALUES: [string, string][] = [
  ["DATABASE_URL", "postgres://app:Xk29fQ7v@db.acme.dev"],
  ["STRIPE_SECRET_KEY", "sk_live_51Hq7cW2eZvKYlo2C8m"],
  ["OPENAI_API_KEY", "sk-proj-4fT9bQx2LmP0"],
];

type S = { ask: boolean; paste: boolean; thanks: boolean; exposed: boolean };
const initial: S = { ask: false, paste: false, thanks: false, exposed: false };
const poster: S = { ask: true, paste: true, thanks: true, exposed: true };

async function script(a: Act<S>) {
  await a.wait(250);
  a.put({ ask: true });
  await a.wait(900);
  a.put({ paste: true });
  await a.wait(800);
  a.put({ thanks: true });
  await a.wait(500);
  a.mark("exposed");
  a.put({ exposed: true });
  await a.wait(2200);
}

export function Share() {
  return (
    <Stage width={600} height={400} initial={initial} poster={poster} script={script} play="once" className="klef sh">
      {(s) => (
        <div className="marketing">
          <div className="m-shot sh-chat" data-exposed={s.exposed || undefined}>
            <div className="m-shot-bar">
              <span className="m-shot-dot" />
              <span className="m-shot-dot" />
              <span className="m-shot-dot" />
              <span className="m-shot-title"># backend</span>
            </div>
            <div className="sh-feed">
              <Msg who="Maya" tone="a" show={s.ask}>
                New laptop. Can someone send me the prod .env?
              </Msg>
              <Msg who="Sam" tone="b" show={s.paste}>
                <span>here you go</span>
                <pre className="sh-env">
                  {VALUES.map(([k, v]) => (
                    <span key={k} className="sh-line">
                      {k}=<span className="sh-val">{v}</span>
                    </span>
                  ))}
                </pre>
              </Msg>
              <Msg who="Maya" tone="a" show={s.thanks}>
                thanks! also emailing it to Alex
              </Msg>
            </div>
          </div>
        </div>
      )}
    </Stage>
  );
}

function Msg({ who, tone, show, children }: { who: string; tone: "a" | "b"; show: boolean; children: React.ReactNode }) {
  return (
    <div className="sh-msg" data-enter data-on={show || undefined}>
      <span className="sh-avatar" data-tone={tone}>{who[0]}</span>
      <div className="sh-body">
        <span className="sh-who">{who}</span>
        <div className="sh-text">{children}</div>
      </div>
    </div>
  );
}
