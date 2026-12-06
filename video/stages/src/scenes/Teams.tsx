import { Check, Copy, UserPlus } from "lucide-react";
import { Stage, type Act } from "../kit";
import { VaultCard, type Row } from "./Vault";

// Share with your team, as the app does it (TeamMembersDialog.tsx and the
// Teams guide): the Members dialog over the vault, an email typed, the
// Developer access chosen, Invite, and the invite lands in the list with its
// Copy link. Values in the vault behind stay masked.

const EMAIL = "maya@acme.dev";
const ROWS: Row[] = [
  { key: "DATABASE_URL", dots: 9 },
  { key: "STRIPE_SECRET_KEY", dots: 12 },
  { key: "OPENAI_API_KEY", dots: 10 },
];

type S = { open: boolean; email: string; invited: boolean; copied: boolean };
const initial: S = { open: false, email: "", invited: false, copied: false };
const poster: S = { open: true, email: "", invited: true, copied: true };

async function script(a: Act<S>) {
  await a.wait(300);
  a.put({ open: true });
  await a.wait(600);
  await a.move("email");
  await a.click();
  await a.type("email", EMAIL, { interval: 45 });
  await a.wait(250);
  await a.move("invite");
  await a.click();
  a.mark("invited");
  a.put({ invited: true, email: "" });
  await a.wait(700);
  await a.move("copy");
  await a.click();
  a.put({ copied: true });
  await a.wait(1800);
}

export function Teams() {
  return (
    <Stage
      width={600}
      height={400}
      initial={initial}
      poster={poster}
      script={script}
      play="once"
      className="klef tm"
      cursor={{ at: { x: 540, y: 380 }, style: "real", idle: 900 }}
    >
      {(s) => (
        <div className="marketing">
          <div className="m-shot m-app tm-app">
            <div className="m-shot-body tm-dim" data-dim={s.open || undefined}>
              <VaultCard file=".env.production" rows={ROWS} />
            </div>
          </div>
          <div className="tm-dialog" data-enter data-on={s.open || undefined}>
            <div className="tm-title">Members of Acme</div>
            <div className="tm-desc">Each person opens only the environments their access covers.</div>
            <div className="tm-form">
              <span className="tm-field" data-target="email" data-cursor="ibeam" data-focus={s.email.length > 0 || undefined}>
                <span className="tm-ph">name@company.com</span>
                {s.email}
              </span>
              <span className="tm-select">Developer</span>
              <span className="tm-btn" data-target="invite" data-cursor="pointer">
                <UserPlus size={14} /> Invite
              </span>
            </div>
            <div className="tm-list">
              <div className="tm-row">
                <span className="tm-avatar">B</span>
                <span className="tm-name">you@acme.dev</span>
                <span className="tm-role">Owner</span>
                <span />
              </div>
              <div className="tm-row tm-new" data-open={s.invited || undefined}>
                <span className="tm-avatar" data-tone="b">M</span>
                <span className="tm-name">{EMAIL}</span>
                <span className="tm-role">Developer</span>
                <span className="tm-copy" data-target="copy" data-cursor="pointer">
                  {s.copied ? <Check size={12} /> : <Copy size={12} />} {s.copied ? "Copied" : "Copy link"}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </Stage>
  );
}
