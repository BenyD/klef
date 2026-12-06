import { APIError } from "better-auth/api";
import { isSelfHosted } from "./self-hosted.ts";

// A self-hosted server (self-hosted.ts) is for one person, so it holds one
// account. Counted on `user`, so an account that never
// finished setting up a vault still counts and the limit cannot be dodged.
// Only creating a new account is refused: an account that exists is never
// locked out, and its owner can still sign in with any method they linked.
//
// accountsLeft is also the seam team invites check (the sharing design): on a
// self-hosted server there is nobody else to invite, so invites are refused
// there before anyone is sent a link they cannot use.

/** How many accounts a self-hosted server may hold. */
export const SELF_HOSTED_ACCOUNTS = 1;

export const ONE_ACCOUNT_MESSAGE =
  "This is a personal Klef server and it already has its owner's account.";

/** Accounts that can still be created: a number on a self-hosted server, null (no limit) on klef.sh. */
export async function accountsLeft(env: Env): Promise<number | null> {
  if (!isSelfHosted(env)) return null;
  const row = await env.DB.prepare("SELECT COUNT(*) AS n FROM user").first<{ n: number }>();
  return Math.max(0, SELF_HOSTED_ACCOUNTS - (row?.n ?? 0));
}

/** Runs before Better Auth creates an account (auth.ts). Throws when the server has no account left to give. */
export async function assertCanCreateAccount(env: Env): Promise<void> {
  const left = await accountsLeft(env);
  if (left !== null && left <= 0) throw new APIError("FORBIDDEN", { message: ONE_ACCOUNT_MESSAGE });
}
