# Teams and sharing: design

Status: **approved, built in a stack of PRs** (#28 core, #29 team API, #33
members, #36 app, #38 CLI, #41 moves, #39 sends). This document describes the
design; where the build differs, the section says so.

Since 6 December 2026 Klef is free and fully open source, so the Team plan
and its billing described in earlier drafts are gone: teams, and every
feature, are free on klef.sh. Section 12 records what is left of that.

Two features, one document:

1. **Team workspaces.** A workspace is either personal or a team. A team has
   an owner, admins and members; members get read or write access per project
   **and per environment**, so "edit development, never see production" is
   enforced by who holds which key, not only by the server. Members pull,
   push, sync and `klef run` as with their own projects, and their coding
   agents use the secrets without anyone pasting a value.
2. **Sends.** One secret, once, to anyone: a link that decrypts in the
   recipient's browser, needs no account, and expires. The way new people
   meet Klef.

Both keep the rule the codebase is built on: the server stores ciphertext,
salts, nonces and public keys, never plaintext, passphrases or unwrapped keys.
Names stay plaintext. Blobs stay the raw pasted env text, byte for byte.

---

## 1. Where we start

From `src/shared/crypto.ts`, `src/api/vault.ts` and `db/migrations`:

- One random 32-byte **DEK per account** encrypts every `env_versions.blob`.
- The DEK is wrapped three ways: passphrase KEK (Argon2id), recovery key
  (HKDF), passkey PRF (HKDF). Wrapping is AES-GCM over the raw 32 bytes.
- The CLI holds the DEK in-process, in the OS keychain (`key-store.ts`) or in
  the unlock agent (`agent-protocol.ts`: `encrypt` / `decrypt` ops).
- Ownership is `workspaces.user_id`; a user already has any number of
  workspaces. Projects hang off workspaces, env files off projects, and each
  file carries an optional free-form `environment` label (`development`,
  `preview`, `production`, `staging`...).
- P-256 ECDH + HKDF + AES-GCM already exists in the core
  (`device-seal.ts`: `CURVE`, `sharedKey`) for sealing to the CLI at login.

Nothing can be given to a second person without giving them the DEK, which
opens everything.

## 2. How others do it

Researched November 2026 from public docs (Doppler, Infisical, Phase,
Bitwarden Secrets Manager, 1Password, dotenvx, and Vercel, GitHub, Linear,
Figma for the account model). Sources at the end.

**Personal space and teams.** The common model (GitHub, Vercel, Figma,
Bitwarden) keeps a personal space that survives joining teams; teams are
separate namespaces in a switcher; one person can be in several. Team data
belongs to the team, so leaving means losing access. Secrets-only products
(Doppler, Infisical, Phase) have no personal space at all.

**Moving projects.** Vercel and GitHub need owner or admin on the source and
create rights on the target; history and config move, integrations and tokens
mostly do not. E2E products (Bitwarden, 1Password) re-encrypt or re-wrap on
the client when an item changes hands. The secrets managers have no transfer
at all; you export and import.

**Roles.** Two layers is the norm: workspace roles (owner, admin, member) and
per-project access (none, read, write), with **per-environment scoping**
(Doppler, Infisical, Phase) where admin implies every environment. Machine
tokens are scoped to project and environment. Custom roles, approval flows and
temporary access are upper-tier upsells everywhere.

**Where E2E products draw the crypto line.** At whatever unit is shared:
Phase holds a key per environment, wrapped to each person and service
account; 1Password a key per vault; Bitwarden one key for the whole
organization with projects as a server-only boundary. Read versus write is
server-enforced in all of them. None re-encrypts old data on removal.

**What Klef takes from this:** personal workspaces stay; teams are separate
workspaces; access is per project and environment, enforced by keys like
Phase; transfer is a key re-wrap with no blob re-encryption where possible;
teams include per-environment access, which competitors sell as an upper-tier
feature.

## 3. Goals and non-goals

Goals

- A small startup (2 to 15 people) runs its env files in one team workspace.
- Access per project and environment: none, read, or write.
- Members use it from the web, the CLI and their coding agents (`klef run`,
  `klef ask`) with no new ceremony after accepting.
- Removing a member, or taking away an environment, cuts API access at once
  and rotates exactly the keys they held.
- Projects move between personal and team workspaces, and between teams,
  keeping their history and their id (so `.klef.json` links keep working).
- A send link opens in any browser, once, and is useless to the server.
- No migration for anyone who stays solo. No change to the blob format.

Non-goals (v1, with a place in section 13)

- Groups, custom roles, approval on production changes, temporary or
  requested access, SSO and SCIM.
- Service tokens for CI with their own keys (designed in 13, built after).
- Cryptographically enforced read-only. Readers and writers of an environment
  hold the same key; the server enforces write.
- Taking back what a removed member already saw. Klef lists what they could
  read so the values can be rotated at the provider.

## 4. Cryptography

All primitives are WebCrypto, available in browsers, Node 20+ and workerd:
P-256 ECDH, HKDF-SHA-256, AES-256-GCM, SHA-256. P-256 matches the existing
`device-seal.ts`; X25519 is not yet universal in WebCrypto. The curve is named
in every wire object, so X25519 can be added later as a new `alg`.

Code lives in small headless files in `src/shared` reached from `core.ts` (AGPL-3.0-or-later,
in `@klefsh/core`), importing nothing but `encoding.ts`, `constants.ts`,
`crypto.ts`, `device-seal.ts` and each other:

- `aead.ts` - AES-GCM with additional data for key objects. **Built.**
- `user-key.ts` - user keypair, fingerprint, pins. **Built.**
- `send.ts` - one-time sends. **Built.**
- `team-keys.ts` - authenticated wraps to a person, the workspace key,
  environment keys, chains, rotation plans. **Built.**

### 4.1 Key hierarchy

```
passphrase / recovery key / passkey
        |
     account DEK  ------------------------------> personal workspaces' blobs (unchanged)
        |
  user private key (P-256, wrapped under the DEK)
        |
        +--> workspace key, gen w  (wrapped to the owner and each admin)
        |          |
        |          v
        +--> environment key (project, environment), gen e
                   wrapped under the workspace key, and to each member
                   granted that environment
                   |
                   v
             env_versions.blob  (EncryptedBlob v1, unchanged)
```

- The **workspace key** is held only by the owner and admins, who can reach
  every environment through it. Admin implies all environments, so one wrap
  per admin covers the team however many projects it has.
- An **environment key** exists per project and environment label. Files with
  no label share the project's "unlabelled" key. A member granted
  `production` on project A receives that one key, wrapped to them; without
  it, the production blobs are ciphertext they cannot open, whatever the
  server does.

Why not one key per team (Bitwarden): then per-environment access is a server
promise only, and removing one member means rotating everything. Why not one
key per file: grants and rotation would scale with files, and an environment
is what people actually grant.

### 4.2 Blobs do not change

`EncryptedBlob` stays `{ v: 1, alg: "AES-GCM", nonce, ciphertext }` and its
plaintext stays the raw env text. What changes is **which 32-byte key**
encrypts a version, recorded beside the blob, not inside it:
`env_versions.key_scope` and `env_versions.key_gen` (section 5). Both NULL is
the owner's account DEK: every row today, and every personal workspace going
forward. A wrong label can only make a decrypt fail, never disclose anything.
`BLOB_FORMAT_VERSION` stays 1; `BLOB_FORMAT.md` gains a "Team keys" section for
the new key objects, versioned on their own.

### 4.3 User keypair (built: `user-key.ts`)

- One P-256 ECDH keypair per account, generated client-side on first unlock
  after release (browser or CLI).
- Public key as a JWK `{ kty, crv, x, y }`, in the clear, with a
  **fingerprint**: the first 16 bytes of
  `SHA-256("klef/user-key/v1\n" + crv + "\n" + x + "\n" + y)`, shown to people
  as four groups of four Crockford characters (`ABCD EFGH JKMN PQRS`).
- Private key as PKCS8, AES-GCM under the **account DEK**, additional data
  `"klef/user-key/v1\n" + userId + "\n" + fingerprint`. Every unlock path
  (passphrase, recovery key, passkey, remembered key, unlock agent) yields the
  DEK, so it opens the private key with no new prompt. Re-imported
  non-extractable.
- **Pins**: `{ userId: fingerprint }` for everyone this user has granted to or
  received from, AES-GCM under the DEK. A key that changes for a pinned person
  is a loud stop, never silent trust.

### 4.4 Wrapping a key to a person

An authenticated ephemeral-static ECDH seal, the shape of HPKE's auth mode
(RFC 9180 `mode_auth`) from WebCrypto parts. Used for the workspace key (to
admins) and environment keys (to granted members):

```
eph   = fresh P-256 keypair
ikm   = ECDH(eph.priv, R.pub) || ECDH(S.priv, R.pub)          // 32 + 32 bytes
k     = HKDF-SHA-256(ikm, salt = empty, info = purpose) -> AES-256-GCM
aad   = purpose + "\n" + scope... + "\n" + gen + "\n" + fpr(S) + "\n" + fpr(R)
wrap  = AES-GCM(k, nonce = 12 random bytes, keyBytes, aad)
```

`purpose` is `klef/workspace-key/v1` (scope: workspace id) or
`klef/env-key/v1` (scope: workspace id, project id, environment). `S` is the
granter, `R` the recipient. Only a holder of `S.priv` can make a wrap that
opens, so the server cannot invent a key and hand it to a member to capture
their pushes without also faking the granter's public key (section 5.3). The owner wraps the first workspace key to themself
(`S = R`).

```jsonc
{
  "v": 1,
  "alg": "P256-AUTH+HKDF-SHA256+AES-GCM",
  "gen": 3,
  "sender": "<fingerprint hex>",
  "ephemeralPublicJwk": { "kty": "EC", "crv": "P-256", "x": "...", "y": "..." },
  "nonce": "<b64 12>",
  "ciphertext": "<b64 32+16>"
}
```

### 4.5 Environment keys under the workspace key

Each environment key generation is also stored as
`AES-GCM(workspaceKey[w], envKey[e], aad = "klef/env-key-admin/v1\n" + workspaceId + "\n" + projectId + "\n" + environment + "\n" + e + "\n" + w)`,
so admins (and the owner) reach every environment with their one workspace
key wrap.

### 4.6 Chains: reading old versions

Each new environment key generation stores its predecessor:
`AES-GCM(envKey[e+1], envKey[e], aad = "klef/env-key-chain/v1\n" + projectId + "\n" + environment + "\n" + e)`.
Holding the current key is enough to walk back and read every older version,
so a member granted an environment today reads its history, and nobody needs
one wrap per generation.

### 4.7 Rotation: exactly what the person could open

| Event | Rotates |
|---|---|
| A member loses an environment (grant removed, or member removed) | That environment key: new gen, wrapped under the workspace key, to every remaining grantee, chained |
| An admin is removed or demoted | The workspace key (new gen, to remaining admins) and **every** environment key in the team, since an admin could open all of them |
| A project moves to another workspace | Every environment key of that project, re-wrapped for the target (section 6.3) |
| On demand ("Rotate keys" in team settings) | Everything |

Rotation is one atomic request built by an admin's client. Old versions are not
re-encrypted: the person already had them and loses API access; a database
leak later still needs a key they never get. A team of 10 with 30 projects and
3 environments rotates in one request of roughly 100 kB in the worst case
(admin removed).

Writes must name the current generation of their environment key; any other is
refused with `409 key_rotated`, so no client keeps writing under a revoked key
once it refreshes.

### 4.8 Changing a file's environment

Relabelling every file of an environment (`staging` to `stage`) renames the
key scope and touches no crypto. Moving one file from `development` to
`production` re-encrypts that file's history under the other key, client-side,
by someone with write on both, with the same decrypt-and-compare check as
section 6.

### 4.9 Sends (built: `send.ts`)

```
k     = 32 random bytes                              // only in the URL fragment
id    = 16 random bytes, base64url                   // chosen by the client
if passphrase:
  p   = Argon2id(passphrase, fresh KDF params)
  k'  = HKDF-SHA-256(k || p, info = "klef/send/v1/passphrase")
else
  k'  = HKDF-SHA-256(k, info = "klef/send/v1")
pt    = 4-byte big-endian length || utf8(text), zero-padded to 256 B, 1, 4, 16 or 64 KiB
blob  = AES-GCM(k', nonce, pt, aad = "klef/send/v1\n" + id)
url   = https://klef.sh/s/<id>#<base64url(k)>
```

A send is one value or a note, not an env blob, so the padding is not a
contract issue. Max 64 KiB less the prefix.

## 5. Threat model

### 5.1 Actors

| Actor | Can | Must not be able to |
|---|---|---|
| Database thief / curious operator | Read every row | Decrypt any blob, key, private key or send |
| Malicious server (alters JS or data) | Anything the browser runs | General web-E2E limit; see 5.3 |
| Active key-directory attacker | Substitute an invitee's public key | Do it undetected by people who compare fingerprints |
| Removed member | Keep what they already decrypted | Read anything written after; reach the API |
| Member without `production` | Everything they were granted | Decrypt production, even with full database access |
| Member with read only | Decrypt what they were granted | Have a write accepted |
| A member's coding agent | What `klef run` and `klef ask` allow | Print values, change access, create sends |
| Someone holding a send link | Open it before the recipient | Open it twice, after expiry, or without its passphrase |
| Link-preview bots | Fetch the URL | Burn the one view (the page fetches only on a click) |

### 5.2 Guarantees

- Values stay confidential against the database and server storage.
- Per-environment access holds against the server too: a key never wrapped to
  you cannot be produced by the server.
- Every wrap carries its scope and generation as additional data; it cannot
  be replayed onto another row.

### 5.3 What we trust the server for

Like every E2E product with a hosted key directory (1Password, Bitwarden,
Phase), Klef trusts the server to return the right public key for an email at
grant time. Mitigations: fingerprints shown at every grant and on each
account page; pinning (a changed key for a pinned person stops the client); and
the CLI, built from the public repo with provenance, as an independent client.
Serving altered JavaScript to the browser is the general limit of web E2E.

## 6. Personal workspaces, teams, and moving projects

### 6.1 Account model

**Changed December 2026:** the app has one kind of workspace. "New team" is
gone; every workspace has a Members page, and its first invite makes it a team
(6.2). "Personal" and "team" below still name the two key states a workspace
can be in, and nothing else.

- **Personal workspaces stay** exactly as they are, under the account DEK.
  Joining a team adds a team to the
  workspace switcher; it never touches personal workspaces.
- **A person can be in several teams**, and own some of them.
- **Team data belongs to the team.** Leaving or being removed ends access to
  everything in it. Nothing is copied out. (Klef cannot stop a member copying
  values they can read, any more than anyone can; it can stop them reaching
  new ones.)

### 6.2 Making a team

- **New team** (the API only; the app stopped offering it in December 2026):
  a workspace that is a team from birth. Workspace key gen 1,
  wrapped to the owner. Projects created in it get environment keys as files
  are added. Nothing to re-encrypt.
- **Turn a personal workspace into a team**: its first invite does this
  (`POST /api/workspaces/:id/team`, `src/api/share.ts`). The owner's browser
  re-encrypts every version of every project as 6.3 does, and the server swaps
  all of them, the keys and the owner's membership in one batch, so it is never
  half converted. Unlabelled files take the label their name implies. The
  workspace keeps its id. There is no way back to personal.

Keypairs appear lazily: the first unlock after release, in the browser or a
CLI that knows about them, generates one. An invitee who has never unlocked
does so while accepting.

### 6.3 Moving a project

The project keeps its id in every case, so `.klef.json` links, file ids and
history survive the move. What does not move: grants (the target's admins
decide who gets it), pending `klef ask` requests, and anything scoped to the
old workspace.

| From | To | Who | Crypto |
|---|---|---|---|
| Personal | Team | Owner of the personal workspace who is an admin of the team | Re-encrypt history from the DEK to new environment keys |
| Team | Team | Admin of both | Re-wrap only: new environment key gens for the target, old gens chained under them. No blob re-encryption |
| Team | Personal | Admin of the team, moving into their own personal workspace | Re-encrypt history from environment keys to their DEK |

**Re-encryption** (into or out of a team) runs in the mover's browser: fetch
every version, decrypt, re-encrypt under the target key, **decrypt the new blob
and compare it to the original string**, upload in batches. The server accepts
a replacement only for rows of that project still on the old key, so an
interrupted move resumes, and the source owner can still read every row in the
meantime. Plaintext is unchanged byte for byte; only ciphertext and nonce
differ. 500 versions is a few hundred kilobytes and seconds.

**Built so far:** every move re-encrypts (`POST /api/projects/:id/move`, `src/api/moves.ts`), including team to team; the re-wrap below is an optimisation for later.

**Re-wrap** (team to team) is why the environment-key layer exists: the
history is already under environment keys, so the move adds one generation
per environment, wrapped under the target's workspace key, with the old
generation chained beneath it. The source team's members never receive the new
generation and lose API access to the project when it moves.

**Team to personal** is an admin action because the team owns the data; a
plain member cannot take a project out.

### 6.4 Old CLIs

A CLI from before this release would decrypt a team version with the DEK and
fail. New CLIs send `X-Klef-Features: team-keys`; for a team workspace the
server answers anything without it with `426 Upgrade Required` and an update
message. Solo users are unaffected.

## 7. Roles and access

### 7.1 Two layers

**Workspace role**, one per member:

| Can | Owner | Admin | Member |
|---|---|---|---|
| Every project and environment, read and write | yes | yes | only what is granted |
| Create, rename, delete projects; move projects in and out | yes | yes | no |
| Invite, remove, grant, change roles, rotate keys | yes | yes, except owners and other admins | no |
| See the team's activity log | yes | yes | no |
| Delete the team, transfer ownership | yes | no | no |

**Grants**, per member, per project, per environment: `none`, `read` or
`write`. Read covers pull, sync, `klef run`, history and asking with
`klef ask`; write adds pushing, editing in the browser, adding files in that
environment, and fulfilling `klef ask` requests for it.

A grant can name an environment that has no files yet, so "write on
development" covers a `.env.development` someone adds next week.

### 7.2 Defaults that keep it simple

A five-person startup should not fill in a matrix. Invites carry a preset:

- **Admin.**
- **Developer**: write on every environment except `production`, which is
  `none`. (Any label containing `prod` counts, case-insensitively; the admin
  can adjust.)
- **Read only**: read on every environment except `production`.
- **Custom**: pick per project and environment.

New projects and environments inherit: each member's preset applies to them
unless an admin changed that member to custom. So the common case is one
choice at invite time and nothing afterwards.

### 7.3 What is enforced how

| Rule | Enforced by |
|---|---|
| Who can read an environment | Keys (4.1), and the server (404 to everyone else) |
| Who can write | Server only |
| Admin reaches everything | Keys (workspace key) and server |
| Removed or downgraded people lose future versions | Rotation (4.7) |

## 8. Flows

### 8.1 Invite (owner or admin)

Team settings, **Members**, **Invite**: emails, a preset (7.2), optionally
custom grants. Klef creates an invite per email and shows a link to copy,
`https://klef.sh/invite/<token>`. Klef sends no email today; with a provider,
the same invite is also emailed. The link holds no key material.

If an invitee already has a keypair, the inviter's browser wraps their keys
right away, showing the fingerprint, so access works on acceptance. Otherwise
the wraps wait for 8.3.

### 8.2 Accept (invitee)

Sign in or sign up (the invite is bound to its email), unlock or set up the
vault (creating the keypair), accept. The team appears in the switcher. If the
wraps were made at invite time, they are in; otherwise "Waiting for an admin to
confirm".

### 8.3 Confirm (owner or admin, when needed)

On unlock, an admin's client lists members whose grants have no wrap yet, with
name, email and fingerprint. **Confirm** wraps every key the member's grants
call for. One click per person, and the moment to compare fingerprints.

The same mechanism serves every later grant change: an admin's client is the
only thing that can wrap a key, so any grant that adds access takes effect when
an admin's browser next runs (immediately, when an admin made the change).

### 8.4 Change access

Raising access (read to write) is server-only. Adding an environment wraps its
key to the member (8.3). Removing an environment or demoting an admin rotates
(4.7) in the same dialog. Klef shows what was lost: "They could see 12 values
in 2 production files", names only.

### 8.5 Remove a member, or leave

The server deletes the membership and grants in the same request (their next
call is a 404), and the admin's client rotates exactly what they held (4.7).
When someone leaves on their own or deletes their account, no admin client is
present: the server sets `rotation_due` on the affected keys and the next admin
client to open the team rotates first. The window shows in team settings.

### 8.6 Activity log

Server-side metadata only, for admins: invites, accepts, grants, removals,
rotations, moves, and who pushed which file when. Never values (the server
has none to log).

### 8.7 Sends

**Send** from the sidebar, or **Send this value** on a row of a file's table:
value, expiry (1 hour, 1 day, 7 days; default 1 day), views (1 default, up to
5), optional passphrase. Klef encrypts locally (4.9), uploads, and shows the
link. The **Sends** list shows Waiting / Opened at / Expired, with **Revoke**.

The recipient's `/s/<id>` page is static, with a strict CSP, no third-party
script, `Referrer-Policy: no-referrer`, `Cache-Control: no-store`. It fetches
nothing until **Reveal**, which calls `POST /api/s/:id/open`: one
statement decrements `views_left` and returns the blob, or deletes the row and
returns it on the last view (`DELETE ... RETURNING`). The page decrypts with
the fragment key, shows the value with **Copy**, and one line about Klef.

## 9. Data model

Migrations take the next free numbers at merge time (`0016`, `0017` are on the
payments PRs).

```sql
CREATE TABLE user_keys (
  user_id         TEXT PRIMARY KEY REFERENCES user(id) ON DELETE CASCADE,
  public_jwk      TEXT NOT NULL,          -- JSON {kty,crv,x,y}
  fingerprint     TEXT NOT NULL UNIQUE,   -- hex, 16 bytes
  private_wrapped TEXT NOT NULL,          -- WrappedKey: pkcs8 under DEK
  pins            TEXT,                   -- WrappedKey: pinned fingerprints
  created_at      TEXT NOT NULL
);

-- NULL = personal workspace (today). workspaces.user_id stays the owner.
ALTER TABLE workspaces ADD COLUMN key_gen INTEGER;

CREATE TABLE workspace_members (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id      TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  role         TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'member')),
  preset       TEXT NOT NULL CHECK (preset IN ('admin', 'developer', 'read', 'custom')),
  wrapped_key  TEXT,                       -- workspace key, owner/admin only
  key_gen      INTEGER,
  created_at   TEXT NOT NULL,
  PRIMARY KEY (workspace_id, user_id)
);
CREATE INDEX workspace_members_user_idx ON workspace_members (user_id);

-- One key per project and environment label ('' = unlabelled files).
CREATE TABLE env_keys (
  id            TEXT PRIMARY KEY,
  project_id    TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  environment   TEXT NOT NULL,
  gen           INTEGER NOT NULL,
  rotation_due  INTEGER NOT NULL DEFAULT 0,
  UNIQUE (project_id, environment)
);

-- Every generation: under the workspace key, and chained to the previous one.
CREATE TABLE env_key_gens (
  env_key_id    TEXT NOT NULL REFERENCES env_keys(id) ON DELETE CASCADE,
  gen           INTEGER NOT NULL,
  workspace_gen INTEGER NOT NULL,
  admin_wrapped TEXT NOT NULL,             -- under workspace key gen
  prev_wrapped  TEXT,                      -- gen-1 under this gen
  created_at    TEXT NOT NULL,
  PRIMARY KEY (env_key_id, gen)
);

-- Grants for members. Admins and the owner need none.
CREATE TABLE env_grants (
  workspace_id TEXT NOT NULL,
  user_id      TEXT NOT NULL,
  project_id   TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  environment  TEXT NOT NULL,
  access       TEXT NOT NULL CHECK (access IN ('read', 'write')),
  wrapped_key  TEXT,                       -- current env key gen, to this member
  key_gen      INTEGER,
  PRIMARY KEY (user_id, project_id, environment),
  FOREIGN KEY (workspace_id, user_id) REFERENCES workspace_members ON DELETE CASCADE
);

-- Which key encrypts this version. Both NULL = owner's account DEK.
ALTER TABLE env_versions ADD COLUMN key_scope TEXT;   -- env_keys.id
ALTER TABLE env_versions ADD COLUMN key_gen INTEGER;

CREATE TABLE workspace_invites (
  id           TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  email        TEXT NOT NULL,
  role         TEXT NOT NULL CHECK (role IN ('admin', 'member')),
  preset       TEXT NOT NULL,
  grants       TEXT,                       -- JSON, for preset 'custom'
  token_hash   TEXT NOT NULL UNIQUE,
  invited_by   TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  accepted_by  TEXT REFERENCES user(id) ON DELETE CASCADE,
  expires_at   TEXT NOT NULL,
  created_at   TEXT NOT NULL
);

CREATE TABLE workspace_events (           -- activity log, metadata only
  id           TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  actor_id     TEXT REFERENCES user(id) ON DELETE SET NULL,
  kind         TEXT NOT NULL,              -- invite, accept, grant, revoke, rotate, move, push...
  detail       TEXT NOT NULL,              -- JSON: names and ids, never values
  created_at   TEXT NOT NULL
);

CREATE TABLE sends (
  id          TEXT PRIMARY KEY,            -- client-chosen, 128-bit, base64url
  user_id     TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  blob        TEXT NOT NULL,               -- WrappedKey shape
  kdf_params  TEXT,                        -- JSON KdfParams, when a passphrase was set
  views_left  INTEGER NOT NULL DEFAULT 1,
  expires_at  TEXT NOT NULL,               -- at most 7 days out
  opened_at   TEXT,
  created_at  TEXT NOT NULL
);
```

Every new table cascades from `user`, `workspaces` or `projects`, so
`account-wipe.test.ts` keeps proving deletion leaves nothing behind. Every
migration is additive and keeps the running code working.

## 10. API

Session = browser only; token = CLI access token allowed. Every route checks
role and grants in SQL through one helper in `structure.ts`
(`access(userId, project, environment) -> none | read | write | admin`),
returning 404 to anyone with `none` so ids do not leak. Personal workspaces
resolve as an implicit owner, so their queries keep their shape.

| Route | Auth | Who | Does |
|---|---|---|---|
| `GET /api/keys/me` | session, token | self | Own record and pins |
| `PUT /api/keys/me` | session, token* | self | Create own keypair, only if none |
| `PUT /api/keys/me/pins` | session | self | Replace pins |
| `GET /api/workspaces/:id/keys` | session, token | member | Own workspace-key wrap (admins), own grant wraps, gens and chains for what they can open |
| `POST /api/workspaces` | session | anyone | `team: { id, wrappedKey }` creates a team; the client picks the id because the workspace key's wrap is bound to it |
| `POST /api/workspaces/:id/team` | session | owner | Turn into a team |
| `POST /api/projects/:id/env-keys` | session, token | owner, admin | First generation of an environment's key, made when its first file is saved |
| `GET /api/workspaces/:id/members` | session, token | member | Members, roles, presets; grants and invites for admins |
| `POST /api/workspaces/:id/invites` | session | admin | Invites, with optional immediate wraps |
| `GET /api/invites/:token`, `POST .../accept` | session | invitee | See, accept |
| `PATCH /api/workspaces/:id/members/:userId` | session | admin | Role, preset, custom grants; answers with what must rotate |
| `GET /api/workspaces/:id/pending` | session | admin | Who is waiting for a wrap, and what is due for rotation |
| `PUT /api/workspaces/:id/wraps` | session | admin | Store wraps made by the caller's own key, for the current generation |
| `DELETE /api/workspaces/:id/members/:userId` | session | admin, or self | Remove or leave |
| `POST /api/workspaces/:id/rotate` | session | admin | New gens, chains, wraps, atomically |
| `POST /api/projects/:id/move` | session | 6.3 rules | Start a move: target, new gens or rekey session |
| `PUT /api/projects/:id/rekey` | session | mover | Replace versions still on the old key, in batches |
| `GET /api/workspaces/:id/events` | session | admin | Activity log |
| `GET /api/tree` | session, token | | Personal and team workspaces, with access per project and environment |
| `GET /api/files/:id/...` | session, token | read+ | Versions carry `keyScope`, `keyGen` |
| `POST /api/files/:id/versions` | session, token | write+ | Requires the current gen (409 `key_rotated`) |
| `POST /api/sends`, `GET /api/sends`, `DELETE /api/sends/:id` | session | account | Create, list, revoke |
| `POST /api/s/:id/open` | none | anyone | One view, rate-limited per IP |

\* The one new write a token gets, so a CLI-only user can be invited. Create
only; replacing a key is session-only, because it drops every wrap.

Membership, grants, rotation, moves and sends are **session-only**. An agent
holding a CLI token can never add a person, widen access, move a project, or
mint a link to a value.

Worker tests per route: `none` gets 404; read cannot write; a member cannot see
an environment's wraps they were not granted; admins cannot touch admins;
stale generations are refused; tokens cannot reach session-only routes;
`rekey` cannot touch another project's rows or rows already moved; `open` is
single-use under concurrent requests; account wipe removes every new row.

## 11. CLI and coding agents

### 11.1 The CLI

- `klef link` lists team projects next to personal ones. A repo's
  `.klef.json` works for every teammate with access.
- `pull`, `sync`, `push`, `run --from-vault`, `audit`: for a version with a
  `keyScope`, the CLI derives the environment key
  (`DEK -> private key -> grant wrap or workspace key -> env key -> chain to gen`),
  imports it non-extractable, and calls `encryptBlob` / `decryptBlob`
  unchanged.
- Files in environments you have no grant for are listed by name as "no
  access", never fetched. `pull --all` skips them and says so.
- Read-only access gets a plain refusal on push: "You can read production in
  this project but not change it. Ask a team admin."
- `key_rotated` on push: refetch keys once and retry.
- **Unlock agent**: `encrypt` / `decrypt` gain an optional `key` field naming the
  scope and carrying the wraps; the agent opens it with the DEK it holds and
  caches the environment key. The command process never sees a private,
  workspace or environment key.
- **Keypair creation** after an unlock, when none exists.

### 11.2 A teammate's coding agent, with no value pasted anywhere

1. A new engineer accepts an invite as **Developer** (write on everything but
   production) and runs `klef login` once.
2. The repo already has `.klef.json` pointing at the team project.
3. Their agent runs `klef run --from-vault -- npm run dev`. The CLI decrypts
   the development file with the engineer's keys and puts the values in the
   child process's environment. Output is redacted, values never pass through
   the agent's context, nothing is written to disk.
4. The agent cannot reach production, and not because a server says no: the
   engineer's CLI holds no production key.
5. The agent needs a value that is missing (`STRIPE_WEBHOOK_SECRET`) and runs
   `klef ask STRIPE_WEBHOOK_SECRET`. In a team, the request goes to everyone
   with write on that project and environment. Whoever has the value pastes it
   in their own browser, which encrypts it under the environment key and saves
   a new version. The agent's next `klef run` has it. The value never passed
   through a chat, a terminal or the agent's context.
6. When the engineer leaves, removal rotates the development keys they held;
   their agent's next `klef run` gets a 404.

What teams need from `klef ask` (built in another session): a request carries
project, environment and key name (plaintext names, as everywhere); write on
that environment can fulfil; read can ask. Coordinated through the shared
notes folder.

### 11.3 What agents cannot do

- No new value-printing path: no `klef share`, no `klef send` in v1. A send link
  is a capability to a value; an agent that can create one can read it.
- No access changes from a token (section 10).
- `src/cli/agent-setup.ts` gets at most one line later ("a project may belong to
  a team; `klef run` and `klef ask` work the same"), after `klef ask` lands.

## 12. Cost and self-hosting

Teams were first built with a paid Team plan. Since 6 December 2026 Klef is
free: teams, sends and every other feature cost nothing on klef.sh, with no
workspace or project limits, and nothing in this design depends on billing.

### 12.1 Sends

Available on every account; every recipient lands on a Klef page.

### 12.2 Self-hosted servers: invite-only

A self-hosted server (`KLEF_SELF_HOSTED=true`) has teams and sharing exactly
as klef.sh does. What differs is who may create an account
(`src/api/self-host-accounts.ts`): the first account is the owner's, and after
that only an address with a pending, unexpired team invite, an address on a
domain in `KLEF_SIGNUP_DOMAINS`, or anyone when `KLEF_SIGNUP=open`. The check
runs before Better Auth creates the account; existing accounts are never
locked out. Email goes out only with the server's own `RESEND_API_KEY` and
`MAIL_FROM`; without them, invite links are copied by hand.
## 13. Later, and how it fits

- **Service tokens for CI** (scoped to project and environment, read-only by
  default, expiring): a token is a principal with its own P-256 keypair; the
  environment key is wrapped to it like to a member; the token string carries
  the private key, the server keeps only its hash and public key. E2E for CI,
  free per the research (machine identities are not billed per person).
- **Agent-scoped tokens**: the same mechanism lets a person give an agent a
  token that holds only development, narrower than their own access.
- **Groups and custom roles**: a group is a set of grants; wraps stay per
  person.
- **Approval on production writes and requested or temporary access**: a
  pending version or grant an admin approves; temporary grants end with a
  rotation.
- **Ownership transfer** as a button (a role swap).
- **Signed versions** for cryptographic write roles.
- **Email delivery** for invites (Resend or Postmark).
- **X25519** once WebCrypto support is universal.

## 14. Build plan

Each a PR against `main` in BenyD/klef, signed off, with tests and docs.

1. **Core crypto.** Built so far: `aead.ts`, `user-key.ts`, `send.ts`. To add:
   `team-keys.ts` (authenticated wraps, workspace key, environment keys,
   admin wraps, chains, a rotation planner that takes "who can open what" and
   returns the request body). Vectors for every AAD, wrong-recipient and
   wrong-sender cases, chain walks. `BLOB_FORMAT.md` section. No API.
2. **Teams, dark.** Migrations, keys API, team creation, environment keys on
   write, the access helper, `keyScope`/`keyGen` on reads and writes, the 426
   gate. A team of one.
3. **Members and access (API).** Invites, presets, grants, the pending-wraps
   and wraps endpoints that confirm access, roles, removal, rotation,
   activity log.
3b. **Teams in the app.** New team, the browser keyring that opens team
   keys and picks the right one per version, the Members dialog (invite
   links, access, give access, remove, rotate), the invite page, the
   sharing-key fingerprint in Settings, a banner for admins when people are
   waiting, and no team UI on a self-hosted server. Custom grants have an
   API but no editor yet, and fingerprint pins are not enforced yet.
4. **Moves.** Personal to team, team to team, team to personal, with the
   rekey and re-wrap paths.
5. **CLI.** Team projects in every command, the agent `key` field, keypair
   creation, the feature header, version bump, docs.
6. **Sends.** API, `/s/:id`, Sends list, "Send this value", cleanup, docs.
   Depends only on 1.

## 15. Decisions for you

1. **Keys per project and environment**, with a workspace key for admins
   (proposed, as Phase), instead of one key per team.
2. **Two role layers**: owner, admin, member at the workspace; none, read,
   write per project and environment, with Admin / Developer / Read only /
   Custom presets.
3. ~~Personal workspaces stay and teams sit beside them~~; since December 2026
   there is one kind of workspace, shared by its first invite (6.1). Team data
   belongs to the team.
4. **Moves in all three directions**, team to team without re-encryption;
   team to personal by admins only.
5. **Invite links copied by the inviter**, since Klef sends no email yet.
6. **Membership, access, moves and sends are browser-only.**
7. **Cost**: none; teams are free (section 12).

## Sources

- Phase: https://docs.phase.dev/access-control/roles, https://docs.phase.dev/security/architecture, https://phase.dev/pricing
- Infisical: https://infisical.com/docs/documentation/platform/access-controls/role-based-access-controls, https://infisical.com/docs/documentation/platform/pr-workflows, https://infisical.com/docs/documentation/platform/access-controls/access-requests, https://infisical.com/pricing
- Doppler: https://docs.doppler.com/docs/workplace-team, https://docs.doppler.com/docs/project-permissions, https://docs.doppler.com/docs/custom-roles, https://www.doppler.com/pricing
- Bitwarden: https://bitwarden.com/help/secrets-manager-overview/, https://bitwarden.com/help/bitwarden-security-white-paper/, https://bitwarden.com/help/sharing/, https://bitwarden.com/help/policies/
- 1Password: https://agilebits.github.io/security-design/1Password_Security_Design.pdf, https://www.1password.dev/service-accounts/, https://support.1password.com/offboarding/
- dotenvx: https://dotenvx.com/armor/
- Vercel: https://vercel.com/docs/accounts, https://vercel.com/docs/projects/transferring-projects
- GitHub: https://docs.github.com/en/repositories/creating-and-managing-repositories/transferring-a-repository
- Linear: https://linear.app/docs/workspaces
- Figma: https://help.figma.com/hc/en-us/articles/360038511573
