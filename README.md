# Klef

**Zero-knowledge `.env` sync.** Paste your env files in, sync them across
machines, share them with your team, pull them back down: all end-to-end
encrypted. The server only ever stores ciphertext; your keys never leave your
device.

**Live at [klef.sh](https://klef.sh)**, free for everyone, with every feature
and teams included. Klef is fully open source, and this repository holds all
of it (the server, the web app, the CLI `@klefsh/cli` and the encryption core
`@klefsh/core`) under AGPL-3.0-or-later. You can also
[host it yourself](https://klef.sh/docs/guides/self-hosting/) for free.

![Klef: your .env files, encrypted and in sync](./public/og.png)

## What it does

- **Paste → diff → save.** Paste an updated env file, review a line-level diff
  against the stored version (computed client-side, on decrypted text the
  server never sees), confirm, done.
- **End-to-end encrypted.** AES-256-GCM in the browser, before upload. The
  server, and the operator, can't read your values, ever.
- **Version history + restore.** Every save is a new immutable version.
- **Sign in ≠ unlock.** Google OAuth or passkeys prove who you are; a separate
  master passphrase (never sent anywhere) decrypts your data. Lock the vault
  (manually, by shortcut, or on an inactivity timer) without signing out.
- **Recovery key.** A one-time `KLEF-XXXXX-…` code is your only fallback if
  you forget the passphrase. Lose both and the data is unrecoverable by
  design.
- **Organize by workspace → project → file**, with environment labels
  (development/staging/production) and per-framework file-name suggestions.
- **Teams.** Share a workspace; each person opens only the environments their
  access covers, enforced by who holds which key. See
  [Teams](https://klef.sh/docs/guides/teams/).

## Who it's for

Klef is deliberately **not** an Infisical/Doppler/Vault competitor. No always-on
daemon, no file watcher, and no server-side secret access for machines: just a
dead-simple, truly zero-knowledge vault for the `.env` files you'd otherwise
sync through AirDrop, Slack DMs, or a gist. If you need machine-to-machine
secrets injection, use one of those tools; if you're a developer with several
machines and a pile of env files, or a small team sharing them, Klef is the
honest, minimal answer.

There is a CLI, but it changes none of that: it holds an access token that
reaches ciphertext and plaintext names only, and derives your key locally from
a passphrase read straight from the terminal. It cannot be run unattended by
design: `klef unlock` lets one passphrase cover a run of commands, held in
memory by a short-lived agent that locks after 15 idle minutes (or
`--for 8h`, up to 7 days).

One command gets a repo going, and skips whatever is already done:

```bash
npx @klefsh/cli setup
```

It signs you in through the browser, links the repo to a project in your vault
(every env file in it, in `.klef.json`), unlocks, and pulls the files that are
not on disk yet. It also offers to write a Claude Code skill
(`.claude/skills/klef/SKILL.md`) and a Cursor rule (`.cursor/rules/klef.mdc`),
so every later agent session in the repo already knows how to sync these files
and that it must never print a value. `setup claude-md agents` adds the same
block to `CLAUDE.md` and `AGENTS.md`, and `setup claude --global` installs the
skill for every project. Rerun it to refresh them; it only ever rewrites its
own marked block.

The individual commands:

```bash
npx @klefsh/cli login   # approve this machine in the browser
npx @klefsh/cli list    # see what is in your vault (--json for scripts)
npx @klefsh/cli link    # connect this directory to a project in your vault
npx @klefsh/cli pull    # write it to disk (mode 0600), reporting only a count
npx @klefsh/cli run -- npm run dev  # run with the variables; the output is redacted
npx @klefsh/cli ask STRIPE_KEY  # an agent asks; you set the value in Klef, not in the chat
npx @klefsh/cli unlock  # one passphrase for the next pulls and pushes
npx @klefsh/cli sync    # pull or push each file, whichever side changed
npx @klefsh/cli diff --all  # which keys differ, never their values
npx @klefsh/cli push --all  # every file listed in .klef.json, one confirmation
```

`link` records `.env.local` and `.env.production` when the project has them
(in the vault or in the directory), so `sync`, `pull --all` and `push --all`
cover both from then on. `sync` decides per file: a file edited here since it
last matched is pushed, a file changed in the vault since then is pulled over
the untouched local copy, and a file changed on both sides, or one this
machine has never synced, stops the whole run with a key-level diff and the
two commands that settle it. A file the vault does not have yet is created.

`klef audit` lists which key names Vercel, GitHub Actions and Cloudflare
Workers hold that your local files lack, and the reverse, so you (or an agent)
can ask "OLD_FLAG is on Vercel Production but not in `.env.production`; still
needed?". It is read-only and prints names only, through your own `vercel`,
`gh` and `wrangler` sign-ins; `--json` for agents. Klef never writes to those
platforms.

```bash
npx @klefsh/cli audit           # every platform set up in this directory
npx @klefsh/cli audit vercel --json
```

### Scripts, CI and coding agents

Every command takes `--json` and then prints exactly one object on stdout,
`{ "schema": 1, "ok": true, "data": ... }` or, on failure,
`{ "ok": false, "error": { "code", "message", "hint", "next": [...] }, "exit": n }`.
Hints and progress go to stderr. `klef status --json` is the one call an agent
needs first: account, link, lock state, each file's sync state, and the next
commands to run. `klef help <command>` shows each command's `data`, and
`klef help json` lists the error codes.

klef never prompts where nobody can answer. Under `--json`, `--no-input`,
`KLEF_NO_INPUT`, `CI`, or a detected coding agent, a command that needs a yes
stops with `confirmation_required` (exit 2) and the exact command to rerun
with `--yes`; one that needs the passphrase stops with `locked` (exit 4) and
`klef unlock` for a person to run. The rest of the exit codes:

| Code | Meaning |
| --- | --- |
| 0 | Success, including nothing to do |
| 1 | Network, server, or unexpected failure |
| 2 | Usage error, or a confirmation nobody could give |
| 3 | Not signed in, or the token was rejected |
| 4 | Locked: the passphrase is needed |
| 5 | Conflict: both sides changed, nothing written |
| 6 | Not linked, or no such workspace, project or file |
| 10 | Differences found (`diff` and `audit`, with `--exit-code`) |

Colour follows the terminal and respects `NO_COLOR`, `FORCE_COLOR` and
`--no-color`. Shell completion: `klef completion bash|zsh|fish`. No telemetry,
no update checks.

### A new or reset Mac

Clone your repos (their `.klef.json` is committed), then:

```bash
npm install -g @klefsh/cli
klef login              # approve in the browser
klef unlock             # the passphrase, once
klef restore ~/Developer
```

`restore` finds every linked checkout under the directory, lists them for you
to confirm, and pulls their files. It only ever pulls: a checkout with a local
file that differs from the vault is left alone and named, for `klef sync` to
settle there.

A repo with other env files, or files that live elsewhere, lists them in
`.klef.json`, each with the path it lives at locally:

```json
{
  "workspace": "personal",
  "project": "lensdrop",
  "file": ".env.local",
  "environment": null,
  "files": [
    { "file": ".env.local" },
    { "file": ".env.production" },
    { "file": "mobile.env.local", "path": "apps/mobile/.env.local" }
  ]
}
```

`pnpm build:cli` produces `@klefsh/cli` in `dist/cli` (one file, no required
dependencies). Releases are automatic: bump `CLI_VERSION` in
`src/cli/version.ts` in a pull request. Once it merges to `main`,
`.github/workflows/release.yml` typechecks, tests, builds and publishes the
CLI to npm through trusted publishing, with provenance, and tags the commit
`cli-v<version>`. Never `npm publish` by hand: a local publish has no
provenance.

**Publish before the site needs it.** The agent prompts on the landing page
name CLI subcommands, and a visitor runs them through `npx` against whatever
is on the registry, not against this repo. Ship a prompt that names a new
subcommand before the package has it and every copied prompt fails on
`Unknown command` until the package catches up. The prompt tests check that
each `npx` package is published, but they cannot see which subcommands the
published version has.

`pull` never prints a value. There is no `--print` and no `klef get`, which is
what makes it safe to hand to a coding agent. `diff` and `sync` name keys,
never values. `run` goes one further: `klef run -- <command>` puts the
variables into the command's environment (`--from-vault` decrypts them in
memory, so nothing need be on disk) and replaces every secret value the
command prints with `[klef:redacted]`, so a key an app logs never reaches the
terminal or the agent that ran it. The agent instructions `setup` writes
point agents at it. And when an agent needs a value nobody has stored yet,
`klef ask NAME` opens that file in the Klef editor for you to fill it in: it
goes into the vault and the local file, and the agent never sees it, so
nobody pastes a key into a chat. See [`docs/AGENT_ACCESS.md`](./docs/AGENT_ACCESS.md).

## How it works (threat model in brief)

- **Zero-knowledge.** Env contents are encrypted in your browser with
  AES-256-GCM under a random per-account data-encryption key (DEK). The DEK is
  wrapped by a key derived from your master passphrase: Argon2id (19 MiB,
  t=2, per-account salt), with a PBKDF2-SHA-256 (600k) fallback where WASM is
  unavailable. The server sees only ciphertext, salts, and nonces.
- **Names plaintext, values encrypted.** Workspace/project/file names are
  stored in plaintext for navigation; only env *contents* are encrypted.
- **Auth ≠ unlock.** Logging in (Google/passkey) gets you a session; a
  separate master passphrase decrypts your data. A logged-in but locked
  client sees only ciphertext.
- **No server-side recovery.** Lose both your passphrase and your recovery
  key and the data is gone, by design. There is no reset Klef could perform,
  because Klef never has the keys.

The full cryptographic contract lives in
[`src/shared/BLOB_FORMAT.md`](./src/shared/BLOB_FORMAT.md), the parameters in
[`src/shared/constants.ts`](./src/shared/constants.ts), and a prose
walkthrough at [klef.sh/security](https://klef.sh/security).

**Klef does _not_ protect against** a compromised client device (keylogger,
malicious extension), a weak passphrase brute-forced offline, or loss of both
passphrase and recovery key.

## Stack

Vite + React SPA (owns all crypto/diffing) · Hono on Cloudflare Workers ·
Better Auth · Cloudflare D1 · Wrangler + `@cloudflare/vite-plugin`. One
package, one dev server running the SPA and the Worker against real `workerd`
with a real D1 binding. No ads and no third-party scripts; klef.sh's anonymous
analytics (PostHog) is bundled in and never records anything inside the vault.

## Develop

Requires Node 22.18+ and [pnpm](https://pnpm.io).

```bash
git clone https://github.com/BenyD/klef.git
cd klef
pnpm install
cp .dev.vars.example .dev.vars        # auth secrets for local dev
pnpm db:migrate:local                 # apply migrations to local D1
pnpm dev                              # http://localhost:5173
```

Other scripts:

```bash
pnpm test          # Vitest: crypto units (node) + Worker/D1 (workerd via Miniflare)
pnpm typecheck     # tsc for the app, the Node configs and the docs site
pnpm build         # typecheck + production build + prerendered marketing pages + docs
pnpm docs:dev      # the docs site alone, at /docs
pnpm cli <command> # run the CLI from source
pnpm build:cli     # bundle the CLI into dist/cli as @klefsh/cli
```

To run your own copy on Cloudflare, see
[Self-hosting](https://klef.sh/docs/guides/self-hosting/).

## FAQ

**Why not just use Doppler/Infisical?** They're great team products with
server-side secret access for machines and CI. Klef trades all of that away
for one property they can't offer in their hosted form: the server
*mathematically cannot* read your secrets.

**What happens if klef.sh disappears?** Export your files anytime; they also
live on your machines, the blob format is published in this repository, and
you can deploy the whole app to your own Cloudflare account.

**Can I trust the client code?** The same question applies to any E2EE web
app. The crypto is isolated in small pure functions
([`src/shared/`](./src/shared)) that the CLI and the web app share, and the
server is open source too: everything that runs klef.sh is in this
repository.

## Contributing

Contributions are welcome, as pull requests on
[github.com/BenyD/klef](https://github.com/BenyD/klef). Please read
[`CONTRIBUTING.md`](./CONTRIBUTING.md) first. It covers the dev workflow, the
rule that the zero-knowledge crypto contract must stay intact, how
contributions are licensed, and the DCO sign-off (`git commit -s`) that CI
enforces.

## Support Klef

Klef is free, with no paid plans and no ads. If it saves you time, you can
[sponsor it on GitHub](https://github.com/sponsors/BenyD). Sponsorships pay
for klef.sh's hosting and the time that goes into keeping it running.

## Security

See [`SECURITY.md`](./SECURITY.md) for the threat model and how to report
vulnerabilities.

## License

Klef is free and open source software, and all of it (the server, the web app,
the CLI and the encryption core) is licensed under the GNU Affero General
Public License v3.0 or later ([`LICENSE`](./LICENSE)).

In practice: you are free to use Klef, self-host it, study it and change it.
If you distribute a modified version, or run one as a network service for
other people, you must offer its source under the same licence. The aim is
something like OBS Studio: free, built in the open with its community, and
copyleft, so nobody can take it and sell a closed-source version.

CLI versions already published under MIT stay MIT; everything from now on is
AGPL-3.0-or-later. See [`NOTICE`](./NOTICE) for the licensing history.