-- Handing a kit licence key to a terminal that can't be typed into, such as
-- one a coding agent runs `klef kit setup` in (src/api/kit.ts, /connect).
--
-- The same shape as device_authorizations (0013): the CLI starts with a
-- public key and polls with a device code, of which only the SHA-256 is kept.
-- The buyer opens klef.sh/kit?connect=<user code>, and their browser seals
-- the licence key to the CLI's public key before sending it, so `sealed_key`
-- opens only in that CLI. klef.sh never holds the key in the clear here, and
-- kit buyers have no account, so nothing ties a row to a person.
--
-- Rows are short-lived: they expire with the code, and the sealed key is
-- cleared once collected (after a short grace period for a lost answer).

CREATE TABLE kit_connects (
  id           TEXT PRIMARY KEY,
  device_hash  TEXT NOT NULL UNIQUE,
  user_code    TEXT NOT NULL UNIQUE,
  public_jwk   TEXT NOT NULL,
  sealed_key   TEXT,
  approved_at  TEXT,
  collected_at TEXT,
  expires_at   TEXT NOT NULL,
  created_at   TEXT NOT NULL
);
