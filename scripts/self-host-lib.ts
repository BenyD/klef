// The pure half of `pnpm self-host` (scripts/self-host.ts): everything about
// deploying Klef to your own Cloudflare account that can be decided from
// strings, so it is tested without Wrangler or Cloudflare.

/** The Worker's settings, as read from the build's generated wrangler.json (dist/klef_web). */
export interface BuiltConfig {
  compatibility_date: string;
  compatibility_flags?: string[];
  rules?: unknown[];
  assets?: { not_found_handling?: string; run_worker_first?: string[] | boolean };
  observability?: unknown;
}

/**
 * The Wrangler config for a self-hosted deployment, written next to the build
 * in dist/ (paths are relative to it). Built from the build's own config, so
 * the Worker runs exactly as it does on klef.sh, minus what is klef.sh's
 * alone: its domain, its database, its contact form and its rate limits.
 * KLEF_SELF_HOSTED makes it an invite-only server with no telemetry
 * (src/api/self-hosted.ts).
 */
export function selfHostConfig(built: BuiltConfig, opts: { name: string; databaseId: string }): object {
  return {
    name: opts.name,
    main: "klef_web/index.js",
    compatibility_date: built.compatibility_date,
    compatibility_flags: built.compatibility_flags ?? [],
    ...(built.rules ? { rules: built.rules } : {}),
    no_bundle: true,
    assets: {
      binding: "ASSETS",
      directory: "client",
      ...(built.assets?.not_found_handling ? { not_found_handling: built.assets.not_found_handling } : {}),
      ...(built.assets?.run_worker_first !== undefined ? { run_worker_first: built.assets.run_worker_first } : {}),
    },
    d1_databases: [
      {
        binding: "DB",
        database_name: databaseName(opts.name),
        database_id: opts.databaseId,
        migrations_dir: "../db/migrations",
      },
    ],
    vars: { KLEF_SELF_HOSTED: "true" },
    ...(built.observability ? { observability: built.observability } : {}),
  };
}

/** The D1 database a deployment named `name` uses. */
export function databaseName(name: string): string {
  return `${name}-db`;
}

/** A Worker name Cloudflare accepts: lowercase letters, digits and dashes, 1 to 54 long. */
export function isWorkerName(name: string): boolean {
  return /^[a-z0-9](?:[a-z0-9-]{0,52}[a-z0-9])?$/.test(name);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The new database's id from `wrangler d1 create` output (TOML or JSON), or null. */
export function parseDatabaseId(output: string): string | null {
  const m = /database_id"?\s*[:=]\s*"([0-9a-f-]{36})"/.exec(output);
  return m && UUID.test(m[1]!) ? m[1]! : null;
}

/** The id of the database named `name` in `wrangler d1 list --json` output, or null. */
export function findDatabaseId(output: string, name: string): string | null {
  try {
    const rows = JSON.parse(output) as unknown;
    if (!Array.isArray(rows)) return null;
    const row = rows.find((r) => (r as { name?: unknown })?.name === name) as { uuid?: unknown } | undefined;
    return typeof row?.uuid === "string" && UUID.test(row.uuid) ? row.uuid : null;
  } catch {
    return null;
  }
}

/** The workers.dev URL `wrangler deploy` prints, or null. */
export function parseDeployUrl(output: string): string | null {
  const m = /https:\/\/[a-z0-9.-]+\.workers\.dev\b/.exec(output);
  return m ? m[0] : null;
}

/**
 * The secrets the Worker needs, each as the command that sets it. The script
 * never reads or holds a value: it prints these and you run them, so a secret
 * only ever passes between you and Wrangler.
 */
export function secretSteps(url: string, workerName: string): { command: string; hint: string }[] {
  const put = (name: string) => `pnpm exec wrangler secret put ${name} --name ${workerName}`;
  return [
    { command: put("BETTER_AUTH_SECRET"), hint: "a long random string, for example the output of: openssl rand -base64 32" },
    { command: put("BETTER_AUTH_URL"), hint: `the address people sign in at: ${url}` },
    { command: put("GOOGLE_CLIENT_ID"), hint: `from a Google OAuth client whose redirect URI is ${url}/api/auth/callback/google` },
    { command: put("GOOGLE_CLIENT_SECRET"), hint: "from the same Google OAuth client" },
    { command: put("GITHUB_CLIENT_ID"), hint: `from a GitHub OAuth app whose callback URL is ${url}/api/auth/callback/github` },
    { command: put("GITHUB_CLIENT_SECRET"), hint: "from the same GitHub OAuth app" },
  ];
}

/**
 * Settings a server works without. The server is invite-only by default: the
 * first account is yours, and anyone else needs a team invite (the link can
 * be copied from the app when no email goes out).
 */
export function optionalSteps(workerName: string): { command: string; hint: string }[] {
  const put = (name: string) => `pnpm exec wrangler secret put ${name} --name ${workerName}`;
  return [
    { command: put("RESEND_API_KEY"), hint: "a Resend API key, so invites and sign-in notices arrive by email" },
    { command: put("MAIL_FROM"), hint: "the sender, on a domain verified in Resend, for example: Klef <klef@example.com>" },
    { command: put("KLEF_SIGNUP_DOMAINS"), hint: "lets anyone with an address on these domains sign up without an invite, for example: example.com" },
    { command: put("KLEF_SIGNUP"), hint: 'set it to "open" only if anyone on the internet may create an account' },
  ];
}
