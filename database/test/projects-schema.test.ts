import assert from "node:assert/strict";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { secret } from "../src/env.ts";
import { migrate } from "../src/migrate.ts";
import { provision } from "../src/provision.ts";
import { connectAs, connectTestDatabase, TEST_DATABASE } from "./database.ts";

const MIGRATIONS = fileURLToPath(new URL("../migrations", import.meta.url));

test("existing chats move into one project per account; projects belong to an account and take their messages along", async () => {
  const root = await connectTestDatabase();
  await provision(root, TEST_DATABASE, secret("MYSQL_MIGRATE_PASSWORD_FILE"), secret("MYSQL_APP_PASSWORD_FILE"));
  // The schema before projects, with two accounts' chats in it.
  const before = await mkdtemp(join(tmpdir(), "migrations-"));
  await cp(MIGRATIONS, before, { recursive: true, filter: (path) => !path.endsWith("010_projects.sql") });
  await migrate(root, before);
  await rm(before, { recursive: true });
  const [a] = await root.execute<ResultSetHeader>("INSERT INTO accounts (email, created_at) VALUES ('a@example.com', NOW())");
  const [b] = await root.execute<ResultSetHeader>("INSERT INTO accounts (email, created_at) VALUES ('b@example.com', NOW())");
  await root.execute("INSERT INTO chat_messages (account_id, role, content) VALUES (?, 'user', 'a1'), (?, 'assistant', 'a2'), (?, 'user', 'b1')", [a.insertId, a.insertId, b.insertId]);
  await migrate(root, MIGRATIONS);
  const app = await connectAs("mono_app", "MYSQL_APP_PASSWORD_FILE");
  const [moved] = await app.query<RowDataPacket[]>("SELECT p.account_id, p.region, COUNT(*) AS messages FROM chat_messages m JOIN projects p ON p.id = m.project_id GROUP BY p.id ORDER BY p.account_id");
  assert.deepEqual(moved.map((row) => [Number(row["account_id"]), row["region"], Number(row["messages"])]), [[a.insertId, "", 2], [b.insertId, "", 1]]);
  // The app creates projects and their messages; a message needs a project, and deleting the account removes both.
  const [project] = await app.execute<ResultSetHeader>("INSERT INTO projects (account_id, region) VALUES (?, 'cookie store zurich')", [a.insertId]);
  await app.execute("INSERT INTO chat_messages (account_id, project_id, role, content) VALUES (?, ?, 'user', 'hi')", [a.insertId, project.insertId]);
  await assert.rejects(app.execute("INSERT INTO chat_messages (account_id, role, content) VALUES (?, 'user', 'no project')", [a.insertId]));
  await root.execute("DELETE FROM accounts WHERE id = ?", [a.insertId]);
  const [left] = await root.query<RowDataPacket[]>("SELECT (SELECT COUNT(*) FROM projects) AS projects, (SELECT COUNT(*) FROM chat_messages) AS messages");
  assert.deepEqual([Number(left[0]!["projects"]), Number(left[0]!["messages"])], [1, 1]);
  await app.end();
});
