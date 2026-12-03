ALTER TABLE credit_ledger MODIFY kind ENUM('purchase', 'report', 'refund', 'chat') NOT NULL;

CREATE TABLE chat_messages (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  account_id BIGINT UNSIGNED NOT NULL,
  role ENUM('user', 'assistant') NOT NULL,
  content MEDIUMTEXT NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (account_id) REFERENCES accounts (id) ON DELETE CASCADE
);

GRANT SELECT, INSERT, DELETE ON chat_messages TO 'mono_app'@'%';
