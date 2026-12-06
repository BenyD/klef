-- Public halves of sharing keys, kept after the account that made them is
-- deleted. user_keys cascades with the account, but wraps the account made
-- (the workspace and environment keys it gave out as an admin) name its
-- fingerprint as their sender, and members open them with that sender's
-- public key. Losing it would lock everyone out of what the departed admin
-- wrapped until someone rotates. A public key is public, so keeping it
-- after the account is gone holds nothing secret.
--
-- No foreign key on user_id on purpose: this row outlives the user row.
-- Timestamps are ISO 8601 strings written by the application.

CREATE TABLE public_keys (
  fingerprint TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL,
  public_jwk  TEXT NOT NULL,
  created_at  TEXT NOT NULL
);

INSERT INTO public_keys (fingerprint, user_id, public_jwk, created_at)
  SELECT fingerprint, user_id, public_jwk, created_at FROM user_keys;
