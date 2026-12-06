import { Hono } from "hono";
import { EmailMessage } from "cloudflare:email";
import { isSelfHosted } from "./self-hosted.ts";
import { contactEmail, readContact } from "../shared/contact-form.ts";

// POST /api/contact: the klef.sh contact form (enterprise, support,
// security and anything else). Public, so it is guarded three ways before
// anything is sent: a per-address rate limit, a honeypot field that people
// never see and bots fill in, and strict field checks (src/shared/contact-form.ts).
// The message goes out through Cloudflare's send_email binding (CONTACT_MAIL)
// to the address Email Routing forwards klef.sh mail to; nothing is stored.

export const contact = new Hono<{ Bindings: Env }>();

export const CONTACT_FROM = "contact@klef.sh";

contact.post("/", async (c) => {
  if (isSelfHosted(c.env) || !c.env.CONTACT_MAIL || !c.env.CONTACT_TO) {
    return c.json({ ok: false, error: "The contact form is not available here." }, 404);
  }
  const ip = c.req.header("cf-connecting-ip") ?? "unknown";
  if (c.env.CONTACT_LIMIT && !(await c.env.CONTACT_LIMIT.limit({ key: ip })).success) {
    return c.json({ ok: false, error: "Too many messages. Wait a minute and try again." }, 429);
  }

  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  // A filled honeypot is a bot: answer as if sent, so it learns nothing.
  if (typeof body?.website === "string" && body.website.trim() !== "") return c.json({ ok: true });
  const fields = readContact(body);
  if ("error" in fields) return c.json({ ok: false, error: fields.error }, 400);

  const raw = contactEmail(fields, { from: CONTACT_FROM, to: c.env.CONTACT_TO, id: crypto.randomUUID(), date: new Date() });
  try {
    await c.env.CONTACT_MAIL.send(new EmailMessage(CONTACT_FROM, c.env.CONTACT_TO, raw));
  } catch (err) {
    console.error("Contact email failed", err instanceof Error ? err.message : err);
    return c.json({ ok: false, error: "Could not send your message right now. Email hello@klef.sh instead." }, 502);
  }
  return c.json({ ok: true });
});
