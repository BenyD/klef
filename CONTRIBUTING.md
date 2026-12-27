# Contributing to Klef

Thanks for your interest in Klef. It is a small, deliberately scoped project,
and contributions from anyone are welcome. Everything lives in one public
repository, [github.com/BenyD/klef](https://github.com/BenyD/klef), and
changes land as pull requests there. Please read this first, especially the
[Licensing](#licensing-of-contributions) and
[Sign-off](#sign-off-developer-certificate-of-origin) sections, which apply to
every contribution. Everyone taking part is expected to follow the
[Code of Conduct](./CODE_OF_CONDUCT.md).

## Before you start

- **Questions and ideas** go to
  [GitHub Discussions](https://github.com/BenyD/klef/discussions): Q&A for
  help, Ideas for anything you would like Klef to do.
- **For anything non-trivial, open an issue first** to discuss the change.
  Klef is intentionally minimal, so a quick conversation avoids wasted work on
  something that does not fit.
- Small fixes (typos, docs, obvious bugs) can go straight to a pull request.
- Fork the repository, push a branch, and open a pull request against `main`.

### Good first issues

Issues labelled
[`good first issue`](https://github.com/BenyD/klef/labels/good%20first%20issue)
are small and self-contained, and
[`help wanted`](https://github.com/BenyD/klef/labels/help%20wanted) marks
ones where help is especially welcome. The `area:` labels say which part of
the code an issue is about (`cli`, `server`, `web`, `crypto`, `docs`,
`self-hosting`, `agents`). Comment on an issue before you start, so two
people do not do the same work.

## Development

You need Node 22.18 or newer and [pnpm](https://pnpm.io). `pnpm install`
works on Windows too.

```bash
git clone https://github.com/BenyD/klef.git
cd klef
pnpm install
cp .env.example .env.local   # auth secrets for local dev
pnpm db:migrate:local        # apply migrations to local D1
pnpm dev                     # SPA + Worker + local D1, one server
```

If you still have a `.dev.vars` from before, rename it to `.env.local`:
Wrangler ignores `.env.local` while a `.dev.vars` exists.

The docs site is separate: `pnpm docs:dev` serves it at `/docs`. To run the
CLI from source, use `pnpm cli <command>`. The [README](./README.md#develop)
lists the other scripts.

### Tests

Before opening a pull request, make sure these pass (CI runs them too):

```bash
pnpm typecheck    # tsc for the app, the Node configs and the docs site
pnpm test         # Vitest: unit tests + Worker/D1 tests in real workerd
pnpm build        # typecheck + production build
```

New behaviour ships with tests. Crypto and other pure logic goes in small
headless functions tested in isolation. Worker tests (`src/api/**`) run in
real `workerd` through `@cloudflare/vitest-pool-workers` and need no
`.env.local`.

On Windows, some unit tests are known to fail only because of file modes,
path separators or CRLF line endings. CI runs on Linux and is the
authoritative result: if a test fails only on Windows and passes in CI, you
can leave it (a fix that makes it pass on both is welcome too). Keep LF line
endings in the files you change (`git config core.autocrlf false` in your
clone).

### Docs

If your change alters a feature or a CLI flag, update its page under
`docs-site/content/docs` in the same pull request. Document only what the
code does. No em dashes in anything a user reads: UI copy, CLI output, docs
and page titles.

## Rules that are not negotiable

### The crypto contract is load-bearing

Klef's whole value is that the server cannot read your secrets. The
cryptographic format is specified in
[`src/shared/BLOB_FORMAT.md`](./src/shared/BLOB_FORMAT.md), its parameters in
[`src/shared/constants.ts`](./src/shared/constants.ts), and the threat model
in [`SECURITY.md`](./SECURITY.md).

- The server never sees plaintext secrets, passphrases or unwrapped keys.
  Encryption and decryption happen only on the client.
- Blobs store the raw env text byte for byte, never a re-serialised form. An
  edit feature changes the text surgically (see `src/shared/env-table.ts`).
- Sign-in and unlock stay two separate gates.
- The encryption core (`@klefsh/core`) is whatever `src/shared/core.ts`
  reaches, and it imports no package but `hash-wasm`.
  `scripts/core-boundary.test.ts` enforces this.

Changes that touch encryption, key derivation, the blob format, or what the
server is allowed to see **must** be discussed in an issue first and must keep
the contract intact.

### The CLI never prints a secret value

There is no `klef get` and no `--print`. `pull` writes a file and reports a
count; `push` reports how many lines changed; `diff` and `sync` name keys,
never values. This is what makes the CLI safe to hand to a coding agent, so a
change that prints a value will not be merged. Also:

- The passphrase is read from `/dev/tty`, never from stdin, argv or an
  environment variable.
- `src/cli` stays runnable with Node's type stripping: no parameter
  properties, no enums, nothing that emits runtime code.
- Commands the CLI suggests go through `src/cli/invocation.ts`, so someone
  using `npx @klefsh/cli` is not told to run a `klef` binary they do not have.

### Reporting a vulnerability

If you believe you have found a security vulnerability, **do not** open a
public issue or pull request. Report it privately through
[GitHub's private vulnerability reporting](https://github.com/BenyD/klef/security/advisories/new);
see [`SECURITY.md`](./SECURITY.md).

## Licensing of contributions

All of Klef (the server, the web app, the CLI and the encryption core) is
licensed under the
[GNU Affero General Public License v3.0 or later](./LICENSE); see
[`NOTICE`](./NOTICE) for the history.

**Inbound = outbound.** Your contribution is provided under
AGPL-3.0-or-later, the same licence as the project. You keep the copyright to
your contribution. There is no CLA, and you grant the maintainer no right to
relicense it under other terms: the signed-off commit (below) is all that is
needed.

## Sign-off (Developer Certificate of Origin)

Klef uses the [Developer Certificate of Origin](https://developercertificate.org/)
(DCO). It's a lightweight way for you to certify that you wrote, or otherwise
have the right to submit, the code you're contributing, with no separate paperwork or
account signup.

To sign off, add the `-s` flag when you commit:

```bash
git commit -s -m "Your commit message"
```

This appends a line to your commit message:

```
Signed-off-by: Your Name <your.email@example.com>
```

Use your real name and an email you can be reached at. **Every commit in a pull
request must be signed off**; CI enforces this. If you forget, you can
retroactively sign off the commits on your branch with:

```bash
git rebase --signoff main
git push --force-with-lease
```

By signing off, you certify the following:

```
Developer Certificate of Origin
Version 1.1

Copyright (C) 2004, 2006 The Linux Foundation and its contributors.

Everyone is permitted to copy and distribute verbatim copies of this
license document, but changing it is not allowed.


Developer's Certificate of Origin 1.1

By making a contribution to this project, I certify that:

(a) The contribution was created in whole or in part by me and I
    have the right to submit it under the open source license
    indicated in the file; or

(b) The contribution is based upon previous work that, to the best
    of my knowledge, is covered under an appropriate open source
    license and I have the right under that license to submit that
    work with modifications, whether created in whole or in part
    by me, under the same open source license (unless I am
    permitted to submit under a different license), as indicated
    in the file; or

(c) The contribution was provided directly to me by some other
    person who certified (a), (b) or (c) and I have not modified
    it.

(d) I understand and agree that this project and the contribution
    are public and that a record of the contribution (including all
    personal information I submit with it, including my sign-off) is
    maintained indefinitely and may be redistributed consistent with
    this project or the open source license(s) involved.
```
