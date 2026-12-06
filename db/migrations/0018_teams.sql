-- Team workspaces, the first slice: keys and a team of one. Members, grants
-- and invites come in a later migration. Design: docs/SHARING_DESIGN.md.
--
-- Numbered 0018 because 0016 and 0017 are claimed by the open payments PRs;
-- nothing here depends on them, so either order applies cleanly.
--
-- Every key column is opaque to the server. user_keys.private_wrapped is the
-- user's private key under their own DEK; workspace and environment key wraps
-- open only with a member's private key or a key above them. Public keys and
-- fingerprints are public by design.
--
-- Timestamps are ISO 8601 strings written by the application.

-- One sharing keypair per account (src/shared/user-key.ts).
CREATE TABLE user_keys (
  user_id         TEXT PRIMARY KEY REFERENCES user(id) ON DELETE CASCADE,
  public_jwk      TEXT NOT NULL,          -- JSON {kty,crv,x,y}
  fingerprint     TEXT NOT NULL UNIQUE,   -- hex, 16 bytes
  private_wrapped TEXT NOT NULL,          -- JSON WrappedKey: pkcs8 under the DEK
  pins            TEXT,                   -- JSON WrappedKey: pinned fingerprints
  created_at      TEXT NOT NULL
);

-- A workspace is a team when key_gen is set (the current workspace key
-- generation); personal workspaces leave it NULL and behave as before.
-- workspaces.user_id stays the owner. trial_ends_at is the Team trial, kept
-- here rather than in Dodo (design 12.5).
ALTER TABLE workspaces ADD COLUMN key_gen INTEGER;
ALTER TABLE workspaces ADD COLUMN trial_ends_at TEXT;

-- One Team trial per owner, remembered even after the team is deleted.
CREATE TABLE team_trials (
  user_id    TEXT PRIMARY KEY REFERENCES user(id) ON DELETE CASCADE,
  started_at TEXT NOT NULL
);

-- Who is in a team. The owner has a row too. wrapped_key is the workspace key
-- wrapped to this member (owner and admins only), for generation key_gen.
CREATE TABLE workspace_members (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id      TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  role         TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'member')),
  wrapped_key  TEXT,
  key_gen      INTEGER,
  created_at   TEXT NOT NULL,
  PRIMARY KEY (workspace_id, user_id)
);
CREATE INDEX workspace_members_user_idx ON workspace_members (user_id);

-- One key per project and environment label ('' for unlabelled files), with
-- its current generation.
CREATE TABLE env_keys (
  id          TEXT PRIMARY KEY,
  project_id  TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  environment TEXT NOT NULL,
  gen         INTEGER NOT NULL,
  created_at  TEXT NOT NULL,
  UNIQUE (project_id, environment)
);

-- Every generation of an environment key: under the workspace key for
-- admins, and the chain link holding the previous generation.
CREATE TABLE env_key_gens (
  env_key_id    TEXT NOT NULL REFERENCES env_keys(id) ON DELETE CASCADE,
  gen           INTEGER NOT NULL,
  workspace_gen INTEGER NOT NULL,
  admin_wrapped TEXT NOT NULL,
  prev_wrapped  TEXT,
  created_at    TEXT NOT NULL,
  PRIMARY KEY (env_key_id, gen)
);

-- Which key encrypts a version. Both NULL: the owner's account DEK, which is
-- every row written before this migration and every personal workspace after.
-- key_scope is not a foreign key so a version's label survives its key row
-- being rebuilt; the pair only ever selects a key, and a wrong one fails to
-- decrypt rather than disclosing anything.
ALTER TABLE env_versions ADD COLUMN key_scope TEXT;
ALTER TABLE env_versions ADD COLUMN key_gen INTEGER;
