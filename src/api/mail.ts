// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Product email, rendered from the React Email templates in src/emails and
// sent through Resend's HTTP API. Every send is best-effort: a missing key or
// a Resend error never fails the request that caused it, because no flow in
// Klef depends on an email arriving (invite links can still be copied, keys
// are still handed out in the app). A self-hosted server sends with its
// owner's own RESEND_API_KEY, and only once MAIL_FROM names a sender on a
// domain that key may send from; it never sends as klef.sh.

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

const resend: Transport = async (env, message) => {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json" },
    // Replies reach klef.sh's inbox only from klef.sh; a self-hosted
    // server's replies go to its own sender.
    body: JSON.stringify(isSelfHosted(env) ? message : { ...message, reply_to: "hello@klef.sh" }),
  });
  if (!res.ok) console.error("Resend refused an email", res.status, (await res.text()).slice(0, 300));
  return res.ok;
};

let transport: Transport | null = null;

/** Tests only: route every email to `t` (null puts Resend back). */
export function setMailTransport(t: Transport | null): void {
  transport = t;
}

export const DEFAULT_FROM = "Klef <notifications@klef.sh>";

/**
 * Whether this server sends through Resend: it needs a key, and a
 * self-hosted server also needs its own MAIL_FROM. Pure, for tests.
 */
export function mayUseResend(env: Env): boolean {
  if (!env.RESEND_API_KEY) return false;
  return !isSelfHosted(env) || Boolean(env.MAIL_FROM?.trim());
}

/** Sends one email if this server sends email at all; true once it went out. */
export async function sendMail(env: Env, mail: Mail): Promise<boolean> {
  const send = transport ?? (mayUseResend(env) ? resend : null);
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
