// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Product email, rendered from the React Email templates in src/emails and
// sent through Cloudflare Email Sending (the EMAIL binding in wrangler.jsonc).
// Every send is best-effort: a failed one never fails the request that caused
// it, because no flow in Klef depends on an email arriving (invite links can
// still be copied, keys are still handed out in the app). A self-hosted
// server sends through Resend instead, with its owner's own RESEND_API_KEY,
// and only once MAIL_FROM names a sender on a domain that key may send from;
// it never sends as klef.sh.

import type { ReactElement } from "react";
import { render, toPlainText } from "react-email";
import { isSelfHosted } from "./self-hosted.ts";

export interface Mail {
  to: string;
  subject: string;
  email: ReactElement;
  /**
   * Set for an email that must go out at most once, such as a welcome: a
   * second send with the same key is skipped.
   */
  once?: { key: string; userId?: string };
}

/** What a send hands to the wire; tests swap the transport to inspect it. */
export interface Outgoing {
  from: string;
  to: string;
  subject: string;
  html: string;
  text: string;
}

type Transport = (env: Env, message: Outgoing) => Promise<boolean>;

/** Splits "Klef <a@b.c>" into the name and address the binding wants; a bare address stays one. */
export function parseSender(from: string): string | EmailAddress {
  const m = /^\s*"?(.*?)"?\s*<([^<>]+)>\s*$/.exec(from);
  if (!m) return from.trim();
  const email = m[2]!.trim();
  return m[1] ? { name: m[1], email } : email;
}

/** klef.sh's way out. A refused email throws, with Cloudflare's reason; sendMail logs it. */
const cloudflare: Transport = async (env, { from, ...message }) => {
  await env.EMAIL!.send({ ...message, from: parseSender(from), replyTo: "hello@klef.sh" });
  return true;
};

const resend: Transport = async (env, message) => {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json" },
    // No reply_to: a self-hosted server's replies go to its own sender.
    body: JSON.stringify(message),
  });
  if (!res.ok) console.error("Resend refused an email", res.status, (await res.text()).slice(0, 300));
  return res.ok;
};

let transport: Transport | null = null;

/** Tests only: route every email to `t` (null puts the real one back). */
export function setMailTransport(t: Transport | null): void {
  transport = t;
}

export const DEFAULT_FROM = "Klef <notifications@klef.sh>";

/**
 * How this server sends email, or null when it sends none: klef.sh through
 * its Cloudflare binding, a self-hosted server through Resend once it has
 * both its own key and its own sender. Pure, for tests.
 */
export function mailProvider(env: Env): "cloudflare" | "resend" | null {
  if (isSelfHosted(env)) return env.RESEND_API_KEY && env.MAIL_FROM?.trim() ? "resend" : null;
  return env.EMAIL ? "cloudflare" : null;
}

const TRANSPORTS = { cloudflare, resend } satisfies Record<string, Transport>;

/** Sends one email if this server sends email at all; true once it went out. */
export async function sendMail(env: Env, mail: Mail): Promise<boolean> {
  const provider = mailProvider(env);
  const send = transport ?? (provider && TRANSPORTS[provider]);
  if (!send) return false;

  if (mail.once) {
    const claimed = await env.DB.prepare("INSERT OR IGNORE INTO email_log (key, user_id, sent_at) VALUES (?, ?, ?)")
      .bind(mail.once.key, mail.once.userId ?? null, new Date().toISOString())
      .run();
    if (!claimed.meta.changes) return false;
  }

  try {
    const html = await render(mail.email);
    const ok = await send(env, {
      from: env.MAIL_FROM || DEFAULT_FROM,
      to: mail.to,
      subject: mail.subject,
      html,
      text: toPlainText(html),
    });
    if (!ok) throw new Error("not sent");
    return true;
  } catch (err) {
    if (!(err instanceof Error && err.message === "not sent")) console.error("Email failed", err);
    // Free the key so a later attempt (the next cron run) can send it.
    if (mail.once) await env.DB.prepare("DELETE FROM email_log WHERE key = ?").bind(mail.once.key).run();
    return false;
  }
}

/**
 * Sends after the response, where the runtime allows it, so a slow mail API
 * never slows a request down. Outside a request (tests calling the app
 * directly) it simply waits.
 */
export async function sendMailLater(ctx: { waitUntil(p: Promise<unknown>): void } | undefined, env: Env, mails: Mail[]): Promise<void> {
  const all = Promise.all(mails.map((m) => sendMail(env, m))).then(() => undefined);
  if (ctx) {
    try {
      ctx.waitUntil(all);
      return;
    } catch {
      // No execution context here; fall through and wait.
    }
  }
  await all;
}

/** The request's execution context, or undefined where there is none (tests calling the app directly). */
export function requestCtx(c: { readonly executionCtx: { waitUntil(p: Promise<unknown>): void } }): { waitUntil(p: Promise<unknown>): void } | undefined {
  try {
    return c.executionCtx;
  } catch {
    return undefined;
  }
}
