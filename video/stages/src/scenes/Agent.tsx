import type { ReactNode } from "react";
import { Check } from "lucide-react";
import { Stage, type Act } from "../kit";
import { VaultCard, type Row } from "./Vault";

// The landing page's agent band, played: its Claude Code session (same
// markup, Landing.tsx Agents) needs a key, asks through Klef, klef.sh comes
// forward with the ask banner (FilePane.tsx's wording), the value is typed
// as dots and saved, and the session runs with it without seeing it.

const KEY = "STRIPE_SECRET_KEY";
const LINES: ReactNode[] = [
  <span className="m-ln m-you">&gt; add a Stripe test checkout</span>,
  <span className="m-ln m-say"><i>⏺</i>It needs {KEY}, which .env.local doesn't have. I'll ask for it through Klef, so it never goes through this chat.</span>,
  <span className="m-ln m-tool"><i>⏺</i>Bash(klef ask {KEY})</span>,
  <span className="m-ln m-out"><i>⎿</i>Set it in your browser, not in chat: <span className="m-cc-link">https://klef.sh/app?file=…</span></span>,
  <span className="m-ln m-out"><span className="m-ok">✓</span> {KEY} is set in the vault and in .env.local</span>,
  <span className="m-ln m-tool"><i>⏺</i>Bash(klef run -- node scripts/checkout-test.js)</span>,
  <span className="m-ln m-out"><i>⎿</i>Using Stripe key <span className="m-cc-redacted">[klef:redacted]</span></span>,
  <span className="m-ln m-say"><i>⏺</i>Checkout works. I used the key without ever seeing it.</span>,
];

type S = { lines: number; app: boolean; typed: number; saved: boolean; toast: boolean };
const initial: S = { lines: 0, app: false, typed: 0, saved: false, toast: false };
const poster: S = { lines: LINES.length, app: false, typed: 0, saved: false, toast: false };

async function script(a: Act<S>) {
  await a.wait(200);
  for (const [n, pause] of [[1, 450], [2, 750], [3, 380], [4, 500]] as const) {
    a.put({ lines: n });
    await a.wait(pause);
  }
  a.mark("app");
  a.put({ app: true });
  await a.wait(650);
  await a.move("value");
  await a.click();
  for (let i = 1; i <= 18; i++) {
    a.put({ typed: i });
    await a.wait(32);
  }
  await a.wait(250);
  await a.move("save");
  await a.click();
  a.put({ saved: true, toast: true });
  await a.wait(1100);
  a.mark("back");
  a.put({ app: false, toast: false });
  await a.wait(450);
  for (const [n, pause] of [[5, 450], [6, 420], [7, 700], [8, 300]] as const) {
    a.put({ lines: n });
    await a.wait(pause);
  }
  await a.wait(1200);
}

export function Agent() {
  return (
    <Stage
      width={600}
      height={400}
      initial={initial}
      poster={poster}
      script={script}
      play="once"
      className="klef ag"
      cursor={{ at: { x: 520, y: 380 }, style: "real", idle: 900 }}
    >
      {(s) => {
        const rows: Row[] = [
          { key: "DATABASE_URL", dots: 9 },
          { key: "OPENAI_API_KEY", dots: 10 },
          {
            key: KEY,
            dots: 0,
            state: s.saved ? undefined : "asked",
            // One box from typing to saved: the field's edge fades away
            // instead of the field being swapped for plain text.
            value: (
              <span className="ag-value" data-target="value" data-cursor="ibeam" data-saved={s.saved || undefined}>
                {"•".repeat(s.typed)}
                <span className="v-caret" data-on={(s.typed > 0 && !s.saved) || undefined} />
              </span>
            ),
          },
        ];
        return (
          <div className="marketing">
            <div className="m-session-win ag-session" data-receded={s.app || undefined}>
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
            <div className="m-shot m-app ag-app" data-enter data-on={s.app || undefined}>
              <div className="m-shot-body">
                <VaultCard
                  file=".env.local"
                  rows={rows}
                  saved={s.saved}
                  banner={
                    <div className="ag-banner">
                      Your agent asked for <code>{KEY}</code>.
                      <br />
                      <span>Type its value below, then Save version.</span>
                    </div>
                  }
                />
              </div>
              <div className="ag-toast" data-enter data-on={s.toast || undefined}>
                <Check size={16} color="var(--m-ok)" /> {KEY} saved
              </div>
            </div>
          </div>
        );
      }}
    </Stage>
  );
}
