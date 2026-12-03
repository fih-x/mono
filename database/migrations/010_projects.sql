-- Each landing prompt starts a project with its own conversation; until now an account had a single chat. Existing chats
-- become one project per account.
CREATE TABLE projects (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  account_id BIGINT UNSIGNED NOT NULL,
  region VARCHAR(500) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (account_id) REFERENCES accounts (id) ON DELETE CASCADE
);

INSERT INTO projects (account_id, region) SELECT DISTINCT account_id, '' FROM chat_messages;
ALTER TABLE chat_messages ADD project_id BIGINT UNSIGNED NULL;
UPDATE chat_messages JOIN projects ON projects.account_id = chat_messages.account_id SET chat_messages.project_id = projects.id;
ALTER TABLE chat_messages MODIFY project_id BIGINT UNSIGNED NOT NULL, ADD FOREIGN KEY (project_id) REFERENCES projects (id) ON DELETE CASCADE;

GRANT SELECT, INSERT ON projects TO 'mono_app'@'%';
