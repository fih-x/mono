CREATE TABLE credit_ledger (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  account_id BIGINT UNSIGNED NOT NULL,
  delta BIGINT NOT NULL,
  kind ENUM('purchase') NOT NULL,
  ref VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE (kind, ref),
  FOREIGN KEY (account_id) REFERENCES accounts (id) ON DELETE CASCADE
);

CREATE TABLE credit_balances (
  account_id BIGINT UNSIGNED PRIMARY KEY,
  balance BIGINT NOT NULL DEFAULT 0 CHECK (balance >= 0),
  FOREIGN KEY (account_id) REFERENCES accounts (id) ON DELETE CASCADE
);

GRANT SELECT, INSERT ON credit_ledger TO 'mono_app'@'%';
GRANT SELECT, INSERT, UPDATE ON credit_balances TO 'mono_app'@'%';
