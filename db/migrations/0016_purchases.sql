-- One-time purchases: Pro (unlimited workspaces and projects on klef.sh) and
-- the self-host kit. Dodo Payments is the merchant of record and holds the
-- billing details; this table only records which account bought what, so the
-- API can tell a free account from a paid one. Nothing here is ever a card or
-- an address.
--
-- id is Dodo's payment id, so a webhook delivered twice lands on the same row.
-- A grant (source = 'grant') is a purchase made by hand, with an id of our own,
-- for the owner's account and anyone given Pro for free.
--
-- A refund flips status to 'refunded' rather than deleting the row, so the
-- account loses Pro but the history of what happened stays. Rows cascade with
-- the account like every other table (see src/api/account-wipe.test.ts).
--
-- Timestamps are ISO 8601 strings written by the application.

CREATE TABLE purchases (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  product     TEXT NOT NULL CHECK (product IN ('pro', 'kit')),
  status      TEXT NOT NULL CHECK (status IN ('paid', 'refunded')),
  source      TEXT NOT NULL CHECK (source IN ('dodo', 'grant')),
  amount      INTEGER,               -- smallest currency unit, as Dodo reports it
  currency    TEXT,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

CREATE INDEX purchases_user_idx ON purchases (user_id);

-- Webhook deliveries already handled, by their webhook-id header, so a retry
-- is acknowledged without being applied twice.
CREATE TABLE webhook_events (
  id          TEXT PRIMARY KEY,
  type        TEXT NOT NULL,
  received_at TEXT NOT NULL
);
