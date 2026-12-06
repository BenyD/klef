-- The master passphrase becomes optional: a new vault can be set up with a
-- passkey (its DEK wrap lives in vault_passkey, from 0011) and the recovery
-- key alone. kdf_params and wrapped_dek are the passphrase wrap, so they may
-- now be NULL, but only together: a CHECK keeps a half-written passphrase
-- wrap out. wrapped_dek_recovery stays NOT NULL, as every vault has a
-- recovery key.
--
-- SQLite cannot drop NOT NULL in place, so the table is rebuilt (create,
-- copy, drop, rename), keeping every column, default and the user(id)
-- cascade. vault has no indexes beyond its primary key, and no table,
-- trigger or view refers to it. FK checks are deferred so the copy is not
-- checked row by row against user mid-swap.
--
-- Safe for code already running: every existing row has a passphrase wrap,
-- and the old code only ever writes all three columns, so it reads and
-- writes exactly as before. A request that lands during the swap itself can
-- fail once.
PRAGMA defer_foreign_keys = true;

CREATE TABLE vault_new (
  user_id               TEXT PRIMARY KEY REFERENCES user(id) ON DELETE CASCADE,
  kdf_params            TEXT, -- JSON KdfParams; NULL when no passphrase is set
  wrapped_dek           TEXT, -- JSON WrappedKey (DEK under passphrase KEK); NULL with kdf_params
  wrapped_dek_recovery  TEXT NOT NULL, -- JSON WrappedKey (DEK under recovery key)
  created_at            TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at            TEXT NOT NULL DEFAULT (datetime('now')),
  recovery_confirmed_at TEXT,
  CHECK ((kdf_params IS NULL) = (wrapped_dek IS NULL))
);

INSERT INTO vault_new (user_id, kdf_params, wrapped_dek, wrapped_dek_recovery, created_at, updated_at, recovery_confirmed_at)
  SELECT user_id, kdf_params, wrapped_dek, wrapped_dek_recovery, created_at, updated_at, recovery_confirmed_at FROM vault;

DROP TABLE vault;
ALTER TABLE vault_new RENAME TO vault;
