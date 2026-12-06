-- Drop the billing tables. Klef has had no payments since it became free and
-- open source (AGPL-3.0-or-later): no Pro, no Team plan, no self-host kit, so
-- nothing reads or writes these any more. They came from 0016 (purchases,
-- webhook_events), 0017 (subscriptions, kit_renewals), 0018 (team_trials and
-- workspaces.trial_ends_at), 0020 (team_subscriptions) and 0024
-- (kit_connects). email_log (0023) stays: it still keeps one-off emails from
-- going twice.
--
-- IRREVERSIBLE: the rows are deleted with the tables, and no later migration
-- can bring them back. Export anything worth keeping before this runs.
--
-- Dropping a table drops its indexes with it. No other table references any
-- of these, and none has a trigger or view. trial_ends_at is a plain TEXT
-- column (no index, constraint, trigger or view uses it), so SQLite can drop
-- it in place.

DROP TABLE IF EXISTS purchases;
DROP TABLE IF EXISTS webhook_events;
DROP TABLE IF EXISTS subscriptions;
DROP TABLE IF EXISTS kit_renewals;
DROP TABLE IF EXISTS team_trials;
DROP TABLE IF EXISTS team_subscriptions;
DROP TABLE IF EXISTS kit_connects;

ALTER TABLE workspaces DROP COLUMN trial_ends_at;
