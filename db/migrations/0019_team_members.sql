-- Team workspaces, the second slice: members, per-environment access,
-- invites, rotation flags and the activity log. Design: docs/SHARING_DESIGN.md
-- sections 7 to 9.
--
-- Access is plain metadata the server enforces; the keys that make it real
-- are the wraps in env_grants, which only an owner's or admin's client can
-- make. A grant with no wrap yet is access granted but not yet usable: the
-- next admin client to open the team fills it in.
--
-- Timestamps are ISO 8601 strings written by the application.

-- How a member's access is decided. admin: everything (owners and admins).
-- developer: write everywhere but production. read: read everywhere but
-- production. custom: exactly the rows in env_grants.
ALTER TABLE workspace_members ADD COLUMN preset TEXT NOT NULL DEFAULT 'admin'
  CHECK (preset IN ('admin', 'developer', 'read', 'custom'));

-- Set when someone who could open keys is gone but no admin client was there
-- to rotate them; the next admin client to open the team rotates first.
ALTER TABLE workspaces ADD COLUMN rotation_due INTEGER NOT NULL DEFAULT 0;
ALTER TABLE env_keys ADD COLUMN rotation_due INTEGER NOT NULL DEFAULT 0;

-- A member's access to one environment of one project, and that
-- environment's key wrapped to them (NULL until an admin client wraps it).
-- Owners and admins have no rows: the workspace key reaches everything.
CREATE TABLE env_grants (
  workspace_id TEXT NOT NULL,
  user_id      TEXT NOT NULL,
  project_id   TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  environment  TEXT NOT NULL,             -- '' for unlabelled files
  access       TEXT NOT NULL CHECK (access IN ('read', 'write')),
  wrapped_key  TEXT,                      -- PersonWrap of the env key, or NULL
  key_gen      INTEGER,                   -- env key generation it holds
  created_at   TEXT NOT NULL,
  PRIMARY KEY (user_id, project_id, environment),
  FOREIGN KEY (workspace_id, user_id)
    REFERENCES workspace_members (workspace_id, user_id) ON DELETE CASCADE
);
CREATE INDEX env_grants_project_idx ON env_grants (project_id, environment);

-- Invitations by email. The link carries a random token; only its hash is here.
CREATE TABLE workspace_invites (
  id           TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  email        TEXT NOT NULL,              -- lower-cased
  role         TEXT NOT NULL CHECK (role IN ('admin', 'member')),
  preset       TEXT NOT NULL CHECK (preset IN ('admin', 'developer', 'read', 'custom')),
  grants       TEXT,                       -- JSON [{projectId, environment, access}] for custom
  token_hash   TEXT NOT NULL UNIQUE,       -- base64 SHA-256 of the link token
  invited_by   TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  accepted_by  TEXT REFERENCES user(id) ON DELETE CASCADE,
  expires_at   TEXT NOT NULL,
  created_at   TEXT NOT NULL
);
CREATE INDEX workspace_invites_workspace_idx ON workspace_invites (workspace_id);

-- What happened in a team, for its admins. Names and ids, never values (the
-- server has none to log).
CREATE TABLE workspace_events (
  id           TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  actor_id     TEXT REFERENCES user(id) ON DELETE SET NULL,
  kind         TEXT NOT NULL,
  detail       TEXT NOT NULL,              -- JSON
  created_at   TEXT NOT NULL
);
CREATE INDEX workspace_events_workspace_idx ON workspace_events (workspace_id, created_at);
