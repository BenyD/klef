# Contributing to Klef

Thanks for your interest in Klef. It's a small, deliberately scoped project.
Contributions are welcome: everything lives in one public repository,
[github.com/BenyD/klef](https://github.com/BenyD/klef), and changes land as
pull requests there. Please read this first, especially the
[Licensing](#licensing-of-contributions) and [Sign-off](#sign-off-developer-certificate-of-origin)
sections, which apply to every contribution.

## Before you start

- For anything non-trivial, **open an issue first** to discuss the change. Klef
  is intentionally minimal and tightly scoped, so a quick conversation avoids
  wasted work on something that doesn't fit.
- Small fixes (typos, docs, obvious bugs) can go straight to a PR.
- Fork the repository, push a branch, and open a pull request against `main`.

## Development

Setup and scripts live in the [README](./README.md#develop). In short:

```bash
pnpm install
cp .dev.vars.example .dev.vars
pnpm db:migrate:local
pnpm dev
```

Before opening a PR, please make sure these pass (CI runs them too):

```bash
pnpm test         # Vitest: crypto units + Worker/D1 integration
pnpm typecheck    # tsc for the app, the Node configs and the docs site
pnpm build        # typecheck + production build
```

If your change alters a feature or a CLI flag, update its page under
`docs-site/content/docs` in the same PR.

## The crypto contract is load-bearing

Klef's entire value is its zero-knowledge guarantee. The cryptographic format is
specified in [`src/shared/BLOB_FORMAT.md`](./src/shared/BLOB_FORMAT.md) and the
threat model in [`SECURITY.md`](./SECURITY.md). Changes that touch encryption,
key derivation, the blob format, or what the server is allowed to see **must**
be discussed in an issue first and must keep the contract intact. Never weaken
the "server only ever stores ciphertext" property.

If you believe you've found a security vulnerability, **do not** open a public
issue or PR; follow the disclosure process in [`SECURITY.md`](./SECURITY.md).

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
