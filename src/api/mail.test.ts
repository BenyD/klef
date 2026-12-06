import { env } from "cloudflare:test";
import { createElement } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { mayUseResend, sendMail, setMailTransport, type Outgoing } from "./mail.ts";
import { firstName, sendWelcome } from "./account-mail.ts";
import Welcome from "../emails/welcome.tsx";

// The sender and the jobs that use it, against real D1, with the wire swapped
// for an outbox so nothing leaves the test.

let outbox: Outgoing[] = [];
let failNext = false;
function capture() {
  outbox = [];
  setMailTransport(async (_env, m) => {
    if (failNext) {
      failNext = false;
      return false;
    }
    outbox.push(m);
    return true;
  });
}
afterEach(() => setMailTransport(null));

const welcome = () => createElement(Welcome, { name: "Ada" });

async function user(id: string) {
  const now = new Date().toISOString();
  await env.DB.prepare("INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, ?, ?, 1, ?, ?)")
    .bind(id, `${id} Lovelace`, `${id}@test.dev`, now, now)
    .run();
}

describe("which server sends through Resend", () => {
  it("is klef.sh with a key, and a self-hosted server only with its own key and sender", () => {
    expect(mayUseResend({ ...env, RESEND_API_KEY: "" } as Env)).toBe(false);
    expect(mayUseResend({ ...env, RESEND_API_KEY: "re_test", MAIL_FROM: "" } as Env)).toBe(true);
    const self = { ...env, KLEF_SELF_HOSTED: "true", RESEND_API_KEY: "re_test" } as Env;
    expect(mayUseResend({ ...self, MAIL_FROM: "" })).toBe(false);
    expect(mayUseResend({ ...self, MAIL_FROM: "Klef <klef@example.com>" })).toBe(true);
  });
});

describe("sendMail", () => {
  it("sends nothing without a Resend key, and says so", async () => {
    expect(env.RESEND_API_KEY).toBeFalsy();
    expect(await sendMail(env, { to: "a@test.dev", subject: "Hi", email: welcome() })).toBe(false);
  });

  it("renders HTML and plain text, from notifications@klef.sh", async () => {
    capture();
    expect(await sendMail(env, { to: "a@test.dev", subject: "Hi", email: welcome() })).toBe(true);
    expect(outbox).toHaveLength(1);
    expect(outbox[0]).toMatchObject({ to: "a@test.dev", subject: "Hi", from: "Klef <notifications@klef.sh>" });
    expect(outbox[0]!.html).toMatch(/^<!DOCTYPE html/);
    expect(outbox[0]!.text).toMatch(/welcome to klef, ada/i);
  });

  it("sends a once-only email once, and again after a failed attempt", async () => {
    capture();
    const mail = { to: "a@test.dev", subject: "Once", email: welcome(), once: { key: "test:once" } };
    failNext = true;
    expect(await sendMail(env, mail)).toBe(false);
    expect(await sendMail(env, mail)).toBe(true);
    expect(await sendMail(env, mail)).toBe(false);
    expect(outbox).toHaveLength(1);
  });

  it("greets by first name, or the start of the address", async () => {
    expect(firstName("Ada Lovelace", "ada@x.dev")).toBe("Ada");
    expect(firstName("  ", "grace@x.dev")).toBe("grace");
  });

  it("welcomes an account once", async () => {
    capture();
    await user("welcome-ada");
    const u = { id: "welcome-ada", name: "welcome-ada Lovelace", email: "welcome-ada@test.dev" };
    await sendWelcome(env, u);
    await sendWelcome(env, u);
    expect(outbox.map((m) => m.subject)).toEqual(["Welcome to Klef"]);
  });
});
