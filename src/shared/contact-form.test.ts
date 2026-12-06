import { describe, expect, it } from "vitest";
import { contactEmail, readContact } from "./contact-form.ts";

const good = { name: "Ada Lovelace", email: "ada@example.com", topic: "enterprise", company: "Analytical", message: "We want Klef for 40 people." };
const opts = { from: "contact@klef.sh", to: "owner@example.com", id: "abc", date: new Date("2026-11-02T10:00:00Z") };

function decodeBody(raw: string): string {
  const b64 = raw.split("\r\n\r\n")[1]!.replace(/\r\n/g, "");
  return new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
}

function header(raw: string, name: string): string {
  return raw.split("\r\n\r\n")[0]!.split("\r\n").find((l) => l.startsWith(`${name}: `))!.slice(name.length + 2);
}

function decodeWord(value: string): string {
  const m = /=\?UTF-8\?B\?([^?]*)\?=/.exec(value)!;
  return new TextDecoder().decode(Uint8Array.from(atob(m[1]!), (c) => c.charCodeAt(0)));
}

describe("readContact", () => {
  it("accepts a complete message and trims it", () => {
    expect(readContact({ ...good, name: "  Ada Lovelace " })).toEqual(good);
  });

  it("says what is missing or wrong", () => {
    expect(readContact({ ...good, name: "" })).toEqual({ error: "Add your name." });
    expect(readContact({ ...good, email: "not-an-email" })).toEqual({ error: "That email address does not look right." });
    expect(readContact({ ...good, email: "a@b.c\r\nBcc: x@y.z" })).toEqual({ error: "That email address does not look right." });
    expect(readContact({ ...good, topic: "sales" })).toEqual({ error: "Choose what this is about." });
    expect(readContact({ ...good, message: "hi" })).toEqual({ error: "Write a little more, so we can help." });
    expect(readContact({ ...good, message: "x".repeat(5001) })).toEqual({ error: "That message is too long." });
    expect(readContact(null)).toEqual({ error: "Add your name." });
  });
});

describe("contactEmail", () => {
  it("goes to the owner, with replies going to the sender", () => {
    const raw = contactEmail(good as never, opts);
    expect(header(raw, "To")).toBe("<owner@example.com>");
    expect(header(raw, "From")).toMatch(/<contact@klef\.sh>$/);
    expect(header(raw, "Reply-To")).toMatch(/<ada@example\.com>$/);
    expect(decodeWord(header(raw, "Subject"))).toBe("[Klef Enterprise] Ada Lovelace");
    expect(decodeBody(raw)).toContain("Company: Analytical\n\nWe want Klef for 40 people.");
  });

  it("keeps anything typed out of the headers, line breaks and all", () => {
    const raw = contactEmail({ ...(good as unknown as Parameters<typeof contactEmail>[0]), name: "Eve\r\nBcc: victim@example.com", message: "ünïcödé ✓ message" }, opts);
    const head = raw.split("\r\n\r\n")[0]!;
    expect(head).not.toMatch(/^Bcc:/m);
    expect(decodeWord(header(raw, "Reply-To"))).toBe("Eve Bcc: victim@example.com");
    expect(decodeBody(raw)).toContain("ünïcödé ✓ message");
  });
});
