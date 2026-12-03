ALTER TABLE credit_ledger MODIFY kind ENUM('purchase', 'report', 'refund') NOT NULL;

CREATE TABLE reports (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  account_id BIGINT UNSIGNED NOT NULL,
  request_key VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  query VARCHAR(500) NOT NULL,
  sources JSON NOT NULL,
  price BIGINT NOT NULL CHECK (price > 0),
  status ENUM('pending', 'done', 'failed') NOT NULL,
  body MEDIUMTEXT NULL,
  created_at DATETIME NOT NULL,
  UNIQUE (account_id, request_key),
  FOREIGN KEY (account_id) REFERENCES accounts (id) ON DELETE CASCADE
);

GRANT SELECT, INSERT, UPDATE (status, body) ON reports TO 'mono_app'@'%';
