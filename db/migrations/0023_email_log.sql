-- Emails Klef must send at most once (a welcome, each trial reminder), keyed
-- by what they are for. A row is written just before sending; a failed send
-- removes it, so the next attempt can try again.
CREATE TABLE IF NOT EXISTS email_log (
  key     TEXT PRIMARY KEY,
  user_id TEXT REFERENCES user(id) ON DELETE CASCADE,
  sent_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS email_log_user_idx ON email_log (user_id);
