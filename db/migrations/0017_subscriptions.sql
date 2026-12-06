-- Pro by subscription, and renewals of kit updates.
--
-- subscriptions: one row per Dodo subscription, kept in step by its webhooks
-- (src/api/billing.ts). The row holds what deciding Pro needs: Dodo's status,
-- the end of the paid period (next_billing_date) and whether it ends there.
-- event_at is the newest webhook applied, so a late delivery of an older
-- event never rolls the row back. revoked_at is ours: set when a payment is
-- refunded or a dispute is lost, it ends Pro at once whatever the status.
-- customer_id opens Dodo's billing portal for the account. Rows cascade with
-- the account; deleting an account cancels its subscription in Dodo first.
--
-- kit_renewals: one row per paid year of kit updates, by Dodo payment id, so
-- a webhook delivered twice extends the licence once. previous_expires_at is
-- what a refund puts back. The kit is bought without an account, so there is
-- no user here: the licence key id is the whole link.
--
-- Timestamps are ISO 8601 strings written by the application.

CREATE TABLE subscriptions (
  id                    TEXT PRIMARY KEY,
  user_id               TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  product               TEXT NOT NULL CHECK (product IN ('pro_monthly', 'pro_yearly')),
  status                TEXT NOT NULL,
  period_end            TEXT,
  cancel_at_period_end  INTEGER NOT NULL DEFAULT 0,
  customer_id           TEXT,
  revoked_at            TEXT,
  event_at              TEXT NOT NULL,
  created_at            TEXT NOT NULL,
  updated_at            TEXT NOT NULL
);

CREATE INDEX subscriptions_user_idx ON subscriptions (user_id);

CREATE TABLE kit_renewals (
  payment_id           TEXT PRIMARY KEY,
  license_key_id       TEXT NOT NULL,
  previous_expires_at  TEXT,
  expires_at           TEXT NOT NULL,
  refunded_at          TEXT,
  created_at           TEXT NOT NULL
);
