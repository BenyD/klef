// SPDX-License-Identifier: AGPL-3.0-or-later
import { APIError } from "better-auth/api";
import { isSelfHosted } from "./self-hosted.ts";

// Who may create an account on a self-hosted server (self-hosted.ts). klef.sh
// is open to anyone; a self-hosted server is invite-only by default, because
// its sign-in page is on the open internet and its owner did not agree to
// host strangers. An account may be created when:
// - the server has no account yet: that first account is the owner's;
// - its email has a pending, unexpired team invite on this server;
// - its email's domain is listed in KLEF_SIGNUP_DOMAINS ("acme.com,acme.io");
// - or KLEF_SIGNUP is "open".
// Only creating a new account is refused: an account that exists is never
// locked out, and its owner can still sign in with any method they linked.

export const INVITE_ONLY_MESSAGE =
  "This Klef server is invite-only. Ask someone on it to invite your email address to their team, then sign in again.";

/** The domains KLEF_SIGNUP_DOMAINS lets in, lower-cased, without a leading "@". Pure, for tests. */
export function signupDomains(raw: string | undefined): string[] {
  return (raw ?? "")
    .split(",")
    .map((d) => d.trim().toLowerCase().replace(/^@/, ""))
    .filter(Boolean);
}

/** The domain part of an email address, lower-cased; "" when there is none. */
function domainOf(email: string): string {
  const at = email.lastIndexOf("@");
  return at < 0 ? "" : email.slice(at + 1).trim().toLowerCase();
}

/** Whether `email` may create an account on this server. Always true on klef.sh. */
export async function maySignUp(env: Env, email: string | undefined): Promise<boolean> {
  if (!isSelfHosted(env)) return true;
  if (env.KLEF_SIGNUP === "open") return true;

  const users = await env.DB.prepare("SELECT COUNT(*) AS n FROM user").first<{ n: number }>();
  if ((users?.n ?? 0) === 0) return true;

  const address = (email ?? "").trim().toLowerCase();
  if (!address) return false;
  if (signupDomains(env.KLEF_SIGNUP_DOMAINS).includes(domainOf(address))) return true;

  const invited = await env.DB.prepare(
    "SELECT 1 FROM workspace_invites WHERE lower(email) = ? AND accepted_by IS NULL AND expires_at > ?",
  )
    .bind(address, new Date().toISOString())
    .first();
  return invited !== null;
}

/** Runs before Better Auth creates an account (auth.ts). Throws when this email may not sign up here. */
export async function assertCanCreateAccount(env: Env, email: string | undefined): Promise<void> {
  if (!(await maySignUp(env, email))) throw new APIError("FORBIDDEN", { message: INVITE_ONLY_MESSAGE });
}
