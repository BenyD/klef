-- One-time sends: one secret, once, to anyone, through a link (design:
-- docs/SHARING_DESIGN.md section 4.9, src/shared/send.ts).
--
-- The key is only ever in the link's fragment, which no browser sends to a
-- server, so blob is opaque here: padded ciphertext bound to its id. Opening
-- takes one view in a single conditional UPDATE, so two people racing for
-- the last view cannot both get it; the blob is cleared once no views are
-- left, or once it expires, and the row stays a little longer so the sender
-- can see that it was opened.
--
-- Numbered 0021: 0016, 0017 and 0020 belong to billing, 0018 and 0019 to
-- teams. Nothing here depends on them.
--
-- Timestamps are ISO 8601 strings written by the application.

CREATE TABLE sends (
  id          TEXT PRIMARY KEY,            -- client-chosen, 128-bit, base64url
  user_id     TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  blob        TEXT,                        -- JSON {v,alg,nonce,ciphertext}; NULL once spent or expired
  kdf_params  TEXT,                        -- JSON KdfParams, when the sender added a passphrase
  views       INTEGER NOT NULL,            -- how many opens it allows
  views_left  INTEGER NOT NULL,
  expires_at  TEXT NOT NULL,
  opened_at   TEXT,                        -- the last open
  created_at  TEXT NOT NULL
);
CREATE INDEX sends_user_idx ON sends (user_id, created_at);
CREATE INDEX sends_expiry_idx ON sends (expires_at);
