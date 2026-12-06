import { env } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { contact } from "./contact.ts";

const post = (body: unknown) => ({
  method: "POST",
  headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.9" },
  body: JSON.stringify(body),
});
const good = { name: "Ada", email: "ada@example.com", topic: "support", company: "", message: "Sync stopped on one machine." };

function setup(over: Partial<Env> = {}) {
  const sent: { from: string; to: string }[] = [];
  const mail = { send: vi.fn(async (m: { from: string; to: string }) => void sent.push({ from: m.from, to: m.to })) };
  const allow = { limit: async () => ({ success: true }) };
  const e = { ...env, CONTACT_MAIL: mail, CONTACT_TO: "owner@example.com", CONTACT_LIMIT: allow, ...over } as unknown as Env;
  return { sent, mail, e };
}

afterEach(() => vi.restoreAllMocks());

describe("POST /api/contact", () => {
  it("sends a valid message to the owner from contact@klef.sh", async () => {
    const { sent, e } = setup();
    const res = await contact.request("/", post(good), e);
    expect(await res.json()).toEqual({ ok: true });
    expect(sent).toEqual([{ from: "contact@klef.sh", to: "owner@example.com" }]);
  });

  it("says what is wrong, and sends nothing", async () => {
    const { mail, e } = setup();
    const res = await contact.request("/", post({ ...good, email: "nope" }), e);
    expect(res.status).toBe(400);
    expect(mail.send).not.toHaveBeenCalled();
  });

  it("answers a bot that fills the honeypot as if sent, and sends nothing", async () => {
    const { mail, e } = setup();
    const res = await contact.request("/", post({ ...good, website: "http://spam.example" }), e);
    expect(await res.json()).toEqual({ ok: true });
    expect(mail.send).not.toHaveBeenCalled();
  });

  it("is rate limited per address", async () => {
    const { mail, e } = setup({ CONTACT_LIMIT: { limit: async () => ({ success: false }) } as unknown as RateLimit });
    expect((await contact.request("/", post(good), e)).status).toBe(429);
    expect(mail.send).not.toHaveBeenCalled();
  });

  it("says so when the email cannot be sent, pointing at the address", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { e } = setup({ CONTACT_MAIL: { send: async () => { throw new Error("destination not verified"); } } as unknown as SendEmail });
    const res = await contact.request("/", post(good), e);
    expect(res.status).toBe(502);
    expect(((await res.json()) as { error: string }).error).toContain("hello@klef.sh");
  });

  it("does not exist on a self-hosted server", async () => {
    const { e } = setup({ KLEF_SELF_HOSTED: "true" });
    expect((await contact.request("/", post(good), e)).status).toBe(404);
  });
});
