/**
 * True on a self-hosted server (KLEF_SELF_HOSTED="true" in its wrangler
 * config, which `pnpm self-host` writes). Such a server is for one person:
 * one account (self-host-accounts.ts), no teams (team-access.ts), and it
 * sends no telemetry, mail through klef.sh's provider or contact messages.
 */
export function isSelfHosted(env: Env): boolean {
  return env.KLEF_SELF_HOSTED === "true";
}
