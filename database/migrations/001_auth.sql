CREATE TABLE accounts (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(254) NOT NULL UNIQUE,
  display_name VARCHAR(64) NOT NULL,
  created_at DATETIME NOT NULL
);

CREATE TABLE identities (
  provider ENUM('google', 'github') NOT NULL,
  subject VARCHAR(255) NOT NULL,
  account_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (provider, subject),
  FOREIGN KEY (account_id) REFERENCES accounts (id) ON DELETE CASCADE
);

CREATE TABLE sessions (
  token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  account_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL,
  expires_at DATETIME NOT NULL,
  INDEX (expires_at),
  FOREIGN KEY (account_id) REFERENCES accounts (id) ON DELETE CASCADE
);

CREATE TABLE oauth_codes (
  code_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  account_id BIGINT UNSIGNED NOT NULL,
  redirect_uri VARCHAR(255) NOT NULL,
  code_challenge CHAR(43) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  auth_time DATETIME NOT NULL,
  expires_at DATETIME NOT NULL,
  used_at DATETIME NULL,
  FOREIGN KEY (account_id) REFERENCES accounts (id) ON DELETE CASCADE
);

CREATE TABLE access_tokens (
  token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  account_id BIGINT UNSIGNED NOT NULL,
  code_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  auth_time DATETIME NOT NULL,
  expires_at DATETIME NOT NULL,
  INDEX (code_hash),
  INDEX (expires_at),
  FOREIGN KEY (account_id) REFERENCES accounts (id) ON DELETE CASCADE
);

GRANT SELECT, INSERT, UPDATE, DELETE ON accounts TO 'mono_app'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON identities TO 'mono_app'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON sessions TO 'mono_app'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON oauth_codes TO 'mono_app'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON access_tokens TO 'mono_app'@'%';
