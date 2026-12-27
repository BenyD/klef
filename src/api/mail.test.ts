import { env } from "cloudflare:test";
import { createElement } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { mailProvider, parseSender, sendMail, setMailTransport, type Outgoing } from "./mail.ts";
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

/** An EMAIL binding that keeps what it is given, or refuses it. */
function binding(refuse?: Error) {
  const sent: unknown[] = [];
  const EMAIL = {
    send: async (m: unknown) => {
      if (refuse) throw refuse;
      sent.push(m);
      return { messageId: "test" };
    },
  } as unknown as SendEmail;
  return { sent, EMAIL };
}

describe("which service a server sends through", () => {
  const { EMAIL } = binding();

  it("is Cloudflare on klef.sh, whatever Resend key is left over", () => {
    expect(mailProvider({ ...env, EMAIL } as Env)).toBe("cloudflare");
    expect(mailProvider({ ...env, EMAIL, RESEND_API_KEY: "re_test" } as Env)).toBe("cloudflare");
    expect(mailProvider({ ...env, EMAIL: undefined, RESEND_API_KEY: "re_test" } as Env)).toBeNull();
  });

  it("is Resend on a self-hosted server, only with its own key and sender", () => {
    const self = { ...env, EMAIL, KLEF_SELF_HOSTED: "true", RESEND_API_KEY: "re_test" } as Env;
    expect(mailProvider({ ...self, MAIL_FROM: "" })).toBeNull();
    expect(mailProvider({ ...self, RESEND_API_KEY: "", MAIL_FROM: "Klef <klef@example.com>" })).toBeNull();
    expect(mailProvider({ ...self, MAIL_FROM: "Klef <klef@example.com>" })).toBe("resend");
  });
});

describe("sending through Cloudflare", () => {
  const mail = { to: "a@test.dev", subject: "Hi", email: createElement(Welcome, { name: "Ada" }) };

  it("sends as Klef, with replies going to hello@klef.sh", async () => {
    const { sent, EMAIL } = binding();
    expect(await sendMail({ ...env, EMAIL } as Env, mail)).toBe(true);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      from: { name: "Klef", email: "notifications@klef.sh" },
      to: "a@test.dev",
      replyTo: "hello@klef.sh",
      subject: "Hi",
      html: expect.stringMatching(/^<!DOCTYPE html/),
      text: expect.stringMatching(/welcome to klef, ada/i),
    });
  });

  it("survives a refusal, and lets a once-only email be tried again", async () => {
    const once = { ...mail, once: { key: "test:refused" } };
    const refused = binding(new Error("E_DAILY_LIMIT_EXCEEDED"));
    expect(await sendMail({ ...env, EMAIL: refused.EMAIL } as Env, once)).toBe(false);
    expect(await sendMail({ ...env, EMAIL: binding().EMAIL } as Env, once)).toBe(true);
  });

  it("reads a sender with or without a name", () => {
    expect(parseSender("Klef <a@b.dev>")).toEqual({ name: "Klef", email: "a@b.dev" });
    expect(parseSender('"Klef, Inc" <a@b.dev>')).toEqual({ name: "Klef, Inc", email: "a@b.dev" });
    expect(parseSender("<a@b.dev>")).toBe("a@b.dev");
    expect(parseSender(" a@b.dev ")).toBe("a@b.dev");
  });
});

describe("sendMail", () => {
  it("sends nothing with no way to send, and says so", async () => {
    expect(await sendMail({ ...env, EMAIL: undefined } as Env, { to: "a@test.dev", subject: "Hi", email: welcome() })).toBe(false);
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
