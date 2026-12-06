-- Team by subscription (src/api/team-billing.ts).
--
-- team_subscriptions: one row per Dodo subscription that pays for a team
-- workspace, kept in step by its webhooks like subscriptions (0017), but
-- keyed by the workspace it pays for rather than by an account. owner_id is
-- who pays: the team's owner when the checkout started. extra_seats is the
-- add-on quantity, one per member past the tenth, as Dodo last reported it.
-- A team's trial is not here: it is workspaces.trial_ends_at (0018), with no
-- card and no Dodo subscription behind it.
--
-- Rows cascade with the workspace and with the payer's account; deleting
-- either cancels the subscription in Dodo first.
--
-- Timestamps are ISO 8601 strings written by the application.

CREATE TABLE team_subscriptions (
  id                    TEXT PRIMARY KEY,
  workspace_id          TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  owner_id              TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  product               TEXT NOT NULL CHECK (product IN ('team_monthly', 'team_yearly')),
  status                TEXT NOT NULL,
  period_end            TEXT,
  cancel_at_period_end  INTEGER NOT NULL DEFAULT 0,
  extra_seats           INTEGER NOT NULL DEFAULT 0,
  customer_id           TEXT,
  revoked_at            TEXT,
  event_at              TEXT NOT NULL,
  created_at            TEXT NOT NULL,
  updated_at            TEXT NOT NULL
);

CREATE INDEX team_subscriptions_workspace_idx ON team_subscriptions (workspace_id);
CREATE INDEX team_subscriptions_owner_idx ON team_subscriptions (owner_id);
