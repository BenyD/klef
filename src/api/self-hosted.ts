// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * True on a self-hosted server (KLEF_SELF_HOSTED="true" in its wrangler
 * config, which `pnpm self-host` writes). Such a server has teams like
 * klef.sh, but is invite-only (self-host-accounts.ts). It sends no telemetry
 * or contact messages, and email only with its owner's own Resend key and
 * sender (mail.ts).
 */
export function isSelfHosted(env: Env): boolean {
  return env.KLEF_SELF_HOSTED === "true";
}
