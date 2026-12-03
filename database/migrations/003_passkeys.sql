ALTER TABLE accounts MODIFY display_name VARCHAR(64) NULL;

CREATE TABLE passkeys (
  credential_id VARCHAR(1366) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  account_id BIGINT UNSIGNED NOT NULL,
  public_key TEXT CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  counter INT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL,
  last_used_at DATETIME NULL,
  FOREIGN KEY (account_id) REFERENCES accounts (id) ON DELETE CASCADE
);

CREATE TABLE webauthn_challenges (
  challenge VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  account_id BIGINT UNSIGNED NULL,
  expires_at DATETIME NOT NULL,
  INDEX (expires_at),
  FOREIGN KEY (account_id) REFERENCES accounts (id) ON DELETE CASCADE
);

GRANT SELECT, INSERT, UPDATE, DELETE ON passkeys TO 'mono_app'@'%';
GRANT SELECT, INSERT, DELETE ON webauthn_challenges TO 'mono_app'@'%';
