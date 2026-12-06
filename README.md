# Klef

**An open-source, end-to-end encrypted vault for `.env` files. Your coding
agent uses your keys without seeing them.**

[![License: AGPL-3.0-or-later](https://img.shields.io/badge/license-AGPL--3.0--or--later-blue)](./LICENSE)
[![npm: @klefsh/cli](https://img.shields.io/npm/v/@klefsh/cli?label=%40klefsh%2Fcli)](https://www.npmjs.com/package/@klefsh/cli)
[![CI](https://github.com/BenyD/klef/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/BenyD/klef/actions/workflows/ci.yml)

Klef keeps your env files in sync across your machines and your team. Files
are encrypted on your device before upload, so the server stores ciphertext it
cannot read. It is free, with no paid plans, and all of it (server, web app,
CLI and encryption core) is in this repository under AGPL-3.0-or-later. Use it
at [klef.sh](https://klef.sh) or [host it yourself](#self-hosting).

![Klef: your .env files, encrypted and in sync](./public/og.png)

## Quickstart

1. Sign in at [klef.sh](https://klef.sh), choose a master passphrase, save
   your recovery key, and paste an env file into a project.
2. In your repository:

   ```bash
   npx @klefsh/cli setup
   ```

`setup` approves this machine in the browser, links the repo to a project
(written to `.klef.json`, which holds names only), offers to teach Claude Code
and Cursor the rules, and pulls the files that are not on disk yet. It skips
whatever is already done. Full walkthrough:
[Quickstart](https://klef.sh/docs/quickstart/).

## Why Klef

- **The server cannot read your secrets.** Not klef.sh, and not whoever
  self-hosts it. Encryption and decryption happen only in the browser or the
  CLI.
- **Safe to hand to a coding agent.** No CLI command prints a secret value.
  `klef run` redacts values from output, and `klef ask` gets a missing key
  from you without it passing through the chat.
- **Teams, free.** Share a workspace; each person can decrypt only the
  environments they were given. Production keys go to admins only. For
  someone with no account, a send link carries one encrypted value or file
  and is deleted after its last view or at expiry.
- **Small on purpose.** No always-on daemon, no file watcher, no server-side
  secret injection for CI or production. Just your env files, versioned and
  in sync.
- **Free and copyleft.** No paid plans, no ads, and no closed-source fork:
  everything is AGPL-3.0-or-later.

## How it works

- Each file is encrypted with **AES-256-GCM** under a random per-account data
  key. That key is wrapped by a key derived from your master passphrase with
  **Argon2id** (19 MiB, t=2, per-account salt), with a PBKDF2-SHA-256 (600k)
  fallback where WASM is unavailable. The passphrase never leaves your device.
- **Sign-in and unlock are separate gates.** Google, GitHub or a passkey gets
  you a session that reaches ciphertext; only the passphrase (or an enrolled
  passkey) decrypts. A signed-in but locked client sees ciphertext only.
- **Names are plaintext, values are not.** Workspace, project and file names
  are stored in the clear so the app can list them; file contents are
  encrypted.
- **No server-side recovery.** A one-time recovery key is the fallback for a
  forgotten passphrase. Lose both and the data is gone, because nobody else
  has the keys.
- **Teams** wrap each environment's key to each member's P-256 public key, in
  the admin's browser. The server stores the wraps and cannot open or forge
  one.

Klef does **not** protect against a compromised device (a keylogger, a
malicious extension), a weak passphrase brute-forced offline, or plaintext
that `klef pull` deliberately writes to disk.

Read [SECURITY.md](./SECURITY.md) for the full threat model,
[docs/security](https://klef.sh/docs/security/) for the prose version, and
[`src/shared/BLOB_FORMAT.md`](./src/shared/BLOB_FORMAT.md) for the exact
format.

## Using it with coding agents

The CLI never prints a secret value. There is no `klef get` and no `--print`:
`pull` writes a file (mode `0600`) and reports a count, and `diff` and `sync`
name keys, never values. An agent cannot unlock a device on its own; a person
approves the sign-in in the browser or types the passphrase at a terminal.

```bash
npx @klefsh/cli run -- npm run dev           # values in the env, redacted in the output
npx @klefsh/cli run --from-vault -- npm test # decrypted in memory, no file on disk
npx @klefsh/cli ask STRIPE_SECRET_KEY --reason "Stripe test checkout"
```

- **`klef run -- <command>`** starts the command with the file's variables in
  its environment and replaces every value it prints with `[klef:redacted]`,
  including JSON-escaped, URL-encoded, base64 and hex forms. A key your app
  logs never reaches the terminal or the agent's context. Values under 5
  characters and settings such as `true` or `production` are left alone.
- **`klef ask NAME`** opens a page in the Klef web app showing only the keys
  asked for. You fill them in; they go into the vault and the local file, and
  the agent learns only that they are set.
- **`klef setup`** writes a Claude Code skill and a Cursor rule (and, if you
  ask, blocks in `CLAUDE.md` and `AGENTS.md`) telling agents to use `run` and
  never to open an env file.
- **Plugins.** In Claude Code: `/plugin install klef --marketplace BenyD/klef`.
  The same folder, [`plugins/klef`](./plugins/klef), is a Cursor plugin.

**The honest limit:** redaction keeps values out of transcripts, terminals and
logs. It does not stop a program that deliberately exfiltrates a value from
its own environment, and an agent that reads the plaintext file on disk
directly would see it. See
[Using Klef with Claude Code and Cursor](https://klef.sh/docs/guides/coding-agents/)
and [`klef run`](https://klef.sh/docs/cli/run/).

Every command also takes `--json` for scripts and agents, and never prompts
where nobody can answer. See the [CLI reference](https://klef.sh/docs/cli/).

## Self-hosting

Klef runs on Cloudflare Workers and D1, both on Cloudflare's free plan. From a
clone of this repository:

```bash
pnpm install
pnpm self-host
```

`pnpm self-host` builds the app, creates the D1 database, applies the
migrations, deploys, and prints the `wrangler secret put` commands for you to
run (it never reads a secret itself). Run it again to update. A self-hosted
server has teams and no limits, sends no analytics, and is invite-only: the
first account is yours, and `KLEF_SIGNUP_DOMAINS` or `KLEF_SIGNUP=open` loosen
that. Point the CLI at it with `KLEF_API_URL`.

Full guide, including OAuth setup and doing it by hand:
[Self-hosting](https://klef.sh/docs/guides/self-hosting/).

## Develop

Requires Node 22.18+ and [pnpm](https://pnpm.io). `pnpm install` works on
Windows too.

```bash
git clone https://github.com/BenyD/klef.git
cd klef
pnpm install
cp .dev.vars.example .dev.vars   # auth secrets for local dev
pnpm db:migrate:local            # apply migrations to local D1
pnpm dev                         # SPA + Worker + local D1, one server
```

| Command | Does |
| --- | --- |
| `pnpm test` | Vitest: unit tests, plus Worker/D1 tests in real `workerd` |
| `pnpm typecheck` | `tsc` for the app, the Node configs and the docs site |
| `pnpm build` | Typecheck, production build, prerendered pages and docs |
| `pnpm docs:dev` | The docs site alone, at `/docs` |
| `pnpm cli <command>` | Run the CLI from source |
| `pnpm build:cli` | Bundle the CLI into `dist/cli` as `@klefsh/cli` |

The stack: a Vite + React SPA that owns all crypto and diffing, Hono on
Cloudflare Workers, Better Auth, and Cloudflare D1. The encryption core lives
in [`src/shared`](./src/shared) and is shared by the web app and the CLI.

## Contributing

Pull requests are welcome. Read [CONTRIBUTING.md](./CONTRIBUTING.md) first: it
covers setup, tests, the crypto contract, and the DCO sign-off
(`git commit -s`) that CI requires. This project follows the
[Code of Conduct](./CODE_OF_CONDUCT.md).

Found a vulnerability? Please report it privately through
[GitHub's private vulnerability reporting](https://github.com/BenyD/klef/security/advisories/new),
not in a public issue. See [SECURITY.md](./SECURITY.md).

## Community

- [GitHub Discussions](https://github.com/BenyD/klef/discussions) for
  questions, ideas and show-and-tell.
- [Issues](https://github.com/BenyD/klef/issues) for bugs and feature
  requests.

## Support Klef

Klef is free, with no paid plans and no ads. If it saves you time, you can
[sponsor it on GitHub](https://github.com/sponsors/BenyD). Sponsorships pay
for klef.sh's hosting and the time that goes into keeping it running.

## License

[AGPL-3.0-or-later](./LICENSE), all of it. You are free to use, self-host,
study and change Klef. If you distribute a modified version, or run one as a
network service for other people, you must offer its source under the same
licence. The model is OBS Studio: free, built in the open, and copyleft, so
nobody can sell a closed-source version. CLI versions already published under
MIT stay MIT; see [NOTICE](./NOTICE).
