# Klef - notes for Claude

## Git & GitHub workflow

- **main is PR-only.** A ruleset ("protect-main") blocks direct pushes, force
  pushes, and deletion - for everyone, including the owner. Never try to push
  to main; push a branch and open a PR (`gh pr create`).
- **Merges require the "Typecheck, test, build" and "Check sign-off" checks
  to pass** (from `.github/workflows/ci.yml`: `pnpm typecheck` + `pnpm test`
  + `pnpm build`, plus DCO sign-off). Zero approvals required (solo repo;
  bump when a second collaborator lands). Auto-merge is enabled if you want
  a PR to merge itself when checks pass.
- **DCO is merge-blocking**: always sign off commits (`git commit -s`); web
  UI commits are signed off automatically.
- **Merging to main deploys it.** Cloudflare's Workers Builds is connected
  to this repo (Worker `klef-web`, Settings, Builds). On every push to main
  it runs `pnpm build:app`, then D1 migrations (`db:migrate:remote`) and
  `wrangler deploy` to klef.sh. It does not wait for CI on main; the
  required PR checks are the gate. Other branches are not built. A
  migration lands seconds before the code that needs it, so it must keep
  working for the code already running.
- `.github/workflows/deploy.yml` is the same deploy from GitHub Actions,
  kept as a fallback. Leave the repository variable `DEPLOY` unset while
  Workers Builds is connected, or every merge deploys twice. To switch to
  it, disconnect Workers Builds first; its header lists the secrets it needs.
- GitHub Actions are restricted to GitHub-owned and verified-creator actions
  (plus `pnpm/action-setup`); a new third-party action in a workflow needs
  allow-listing in repo settings first.
- Dependabot: monthly grouped version PRs (`.github/dependabot.yml`) with a
  7-day cooldown against fresh releases; security updates land as one
  grouped PR whenever an advisory appears. Patch/minor PRs arm their own
  auto-merge (`.github/workflows/dependabot-auto-merge.yml`); majors and
  anything touching better-auth wait for human review (keep
  `better-auth`, `auth`, and `@better-auth/*` on one version).
- pnpm enforces a 1-day `minimumReleaseAge`, which Dependabot's cooldown
  does not cover for security PRs: if CI fails with
  `ERR_PNPM_MINIMUM_RELEASE_AGE_VIOLATION`, wait a day and
  `@dependabot recreate` rather than adding a `minimumReleaseAgeExclude`.

## Open source and licensing

- **This is the one repo: `BenyD/klef`, public.** Server, web app, CLI and
  docs all live here, and outside contributions arrive as ordinary pull
  requests. There is no private repo, no export and no payments: Klef is
  free on klef.sh and free to self-host.
- **One licence: AGPL-3.0-or-later** (root `LICENSE`) for everything,
  server, web app, CLI and core, like OBS Studio is GPL: free for anyone,
  but no closed-source fork. Source files that carry a header use
  `SPDX-License-Identifier: AGPL-3.0-or-later`. Never add a dependency or
  file under a licence that is incompatible with the AGPL, and never add a
  CLA or relicensing clause: contributions come in under the AGPL, signed
  off (DCO). `NOTICE` records the licence history (older CLI releases
  stay MIT).

## Commands

```bash
pnpm dev                  # SPA + Worker (workerd) + local D1, one server
pnpm typecheck            # tsc for app + node configs
pnpm test                 # vitest: unit (node/happy-dom) + worker (Miniflare/D1)
pnpm build                # typecheck + vite build + prerender marketing pages + docs
pnpm build:app            # the same build without the typecheck (CI runs that as its own step)
pnpm docs:dev             # the docs site alone (Fumadocs), at /docs
pnpm email:dev            # the React Email preview server for src/emails, at :3030
pnpm build:docs           # build the docs into dist/client/docs
pnpm db:migrate:local     # apply D1 migrations locally
pnpm deploy               # build + wrangler deploy (production, by hand; Cloudflare deploys main)
pnpm cli <command>        # run the CLI from source (login, link, pull, push)
pnpm build:cli            # bundle the CLI into dist/cli as @klefsh/cli
```

Publishing the CLI is automatic: bump `src/cli/version.ts` (see The CLI
below) and move the changelog's unreleased CLI entries under `## CLI <version>`
in the same PR. Once it merges, `.github/workflows/release.yml` publishes
`@klefsh/cli` to npm through trusted publishing, with provenance, and tags
the commit `cli-v<version>`. Never `npm publish` by hand: a local publish
has no provenance, which is the point of building in CI.

## The CLI

- **It never prints a secret value.** No `klef get`, no `--print`. `pull`
  writes a file and reports a count; `push` reports how many lines changed.
  This is what makes it safe to hand to an agent, so do not add a command that
  breaks it.
- **The passphrase comes from `/dev/tty`**, never stdin, argv, or an env var,
  and the prompt refuses to run on a stream whose echo it cannot disable. It
  once printed a token in the clear because that check was missing.
- **`src/cli` stays compatible with Node's type stripping** — no parameter
  properties, no enums, nothing that emits runtime code. That is why `node
  src/cli/index.ts` runs the source with no build step.
- **`src/cli` is excluded from `tsconfig.json`** and typechecked under
  `tsconfig.node.json`, which is where Node types live.
- Suggested commands go through `invocation.ts`, so a reader who arrived via
  `npx @klefsh/cli` is not told to run a `klef` binary they do not have.
- Version lives in `src/cli/version.ts`. Before choosing one, read
  `https://registry.npmjs.org/@klefsh%2fcli` — unpublished versions are
  reserved forever and `npm view` 404s once a package is unpublished.

## Hard rules

- **The crypto contract is inviolable.** Blobs store the raw pasted env text
  byte-for-byte - never a re-serialized KV form. Parameters live in
  `src/shared/constants.ts`, format in `src/shared/BLOB_FORMAT.md`. Any edit
  feature must mutate text surgically (see `src/shared/env-table.ts`).
- **The open core is a closed set.** `@klefsh/core` is whatever
  `src/shared/core.ts` reaches: files directly in `src/shared`, importing no
  package but `hash-wasm`, and the CLI takes nothing from outside `src/cli`
  except through it. `scripts/core-boundary.test.ts` enforces this, and
  `pnpm build:core` compiles the core into `dist/core` and refuses to build if
  the boundary breaks (not on npm until it is published deliberately).
- **The server never sees plaintext secrets, passphrases, or unwrapped keys.**
  Encrypt/decrypt happens only in the browser (`src/shared/crypto.ts` used
  client-side). Names (workspace/project/file) are plaintext by design.
- **Auth ≠ unlock.** Better Auth session (Google/passkey) gates the API; the
  master passphrase-derived key unlocks data client-side. Keep the two gates
  separate.
- **Tests are first-class.** New behavior ships with tests. Crypto and other
  pure logic goes in small headless functions tested in isolation.

## Testing quirks

- Per-file `// @vitest-environment happy-dom` pragma selects the DOM env; the
  happy-dom version here has **no localStorage** - stub it (see
  `src/web/lib/auto-lock.test.ts`).
- Worker tests (`src/api/**`) run in real workerd via
  `@cloudflare/vitest-pool-workers` with inline test secrets from
  `vitest.config.ts`; no `.env.local` needed.

## Conventions

- UI: shadcn-style components over **Base UI** (not Radix) in
  `src/web/components/ui/`. Base UI gotcha: `DropdownMenuLabel` must sit
  inside a `DropdownMenuGroup`.
- **The design language is written down** in `src/web/styles/DESIGN.md`:
  motion curves and durations, the three elevation layers, type rules. Reach
  for a token, not a literal - and see them side by side at `/dev/design`
  (dev-only, like `/dev/toasts`). No `transition-all`; use
  `transition-interactive` or name the properties. `pnpm check:ui`
  (`scripts/check-ui.ts`, in CI) fails on the rules a grep can hold:
  arbitrary text sizes and radii, opacity on muted, `transition-all`,
  `tracking-tight`, a raw `<button>` without `focus-ring`. An exception says
  why on the line above: `// ui-check: allow (reason)`.
- **One search**: the command palette (Cmd/Ctrl+K). `#` in it is the key
  finder, across every workspace; don't add a second search entry point,
  open the palette in the right mode instead.
- **Shortcuts live in `src/web/lib/shortcuts.ts`**: the `?` dialog lists it
  and `<ShortcutKeys id>` renders keycaps from it. A new shortcut adds its
  row there with its handler; never hand-type keycaps.
- Marketing pages (`/`, `/security`, `/terms`, `/privacy`) are plain-CSS
  (`marketing.css`), prerendered to static HTML at build time by
  `scripts/prerender.tsx` - keep them SSR-safe (no browser APIs at module
  scope or render time). The landing page prerenders to `home.html`, served
  for `/` by the Worker; `index.html` stays the bare shell that `/app` and
  workspace URLs fall back to.
- Pages are lazy chunks (`lazyPage` in `App.tsx`); `main.tsx` preloads the
  current route's chunk before the first render. Add a new route the same way.
- **Docs live in `docs-site/`** (Fumadocs on React Router, prerendered;
  pages in `content/docs/*.mdx`, sidebar order in each folder's
  `meta.json`), served at `/docs` from the same deploy. `pnpm
  dev` does not serve them; use `pnpm docs:dev`. Colours come from
  `src/web/styles/tokens.css`, shared with the app, and theme follows the
  app's `theme` localStorage key. Document only what the code does; when a
  feature or CLI flag changes, update its page in the same PR. Every page
  is also exported as `/docs/<page>.md` and listed in `/docs/llms.txt`.
- No em dashes in anything a user reads: page titles (`Klef - ...`),
  UI copy, CLI output, and the landing-page agent prompts. Prose in code
  comments is exempt.
- Forms mark required fields with a red asterisk (`<Label required>` /
  `<FieldLabel required>`, plus `aria-required` on the input) and never
  label anything "(optional)": no asterisk means it can be left empty. A
  form with a single field needs no mark.
- **Env files are three, mirrored key for key**: `.env.example` (committed,
  empty values), `.env.local` (local dev, read by `pnpm dev`) and
  `.env.production` (a copy of what the live Worker has; nothing loads it on
  deploy, the live values are the Worker's secrets in Cloudflare). Add or
  remove a key in all three. Group keys under terse `# Heading` comments, no
  other comments. A key with no value is commented out (`# KEY=`), never
  `""`, except in `.env.example`. Never add a `.dev.vars`: Wrangler would
  ignore `.env.local`.
