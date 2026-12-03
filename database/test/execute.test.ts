import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mysqlOptions, secret } from "../src/env.ts";
import { createDatabasePool, createExecutor } from "../src/execute.ts";
import { connectMigratedAsApp, TEST_DATABASE } from "./database.ts";

await connectMigratedAsApp();
const POOL = createDatabasePool({ ...mysqlOptions(), user: "mono_app", password: secret("MYSQL_APP_PASSWORD_FILE"), database: TEST_DATABASE });
after(() => POOL.end());
const execute = createExecutor(POOL);
const INSERT_ACCOUNT = { sql: "INSERT INTO accounts (email, display_name, created_at) VALUES (?, 'A', NOW())", params: ["a@example.com"] };

test("a batch runs on one connection in UTC and returns exact values", async () => {
  assert.deepEqual(
    await execute([
      { sql: "SELECT @@session.time_zone AS zone, CAST(? AS SIGNED) AS big, CAST(? AS DATETIME(3)) AS at", params: ["9007199254740993", "2024-01-02 03:04:05.678"] },
      INSERT_ACCOUNT,
      { sql: "INSERT INTO identities VALUES ('github', '1', LAST_INSERT_ID(), NOW())", params: [] },
      { sql: "SELECT a.id FROM accounts a JOIN identities i ON i.account_id = a.id", params: [] },
    ]),
    {
      results: [
        { rows: [{ zone: "+00:00", big: "9007199254740993", at: "2024-01-02 03:04:05.678" }] },
        { affectedRows: 1, insertId: "1" },
        { affectedRows: 1, insertId: "0" },
        { rows: [{ id: "1" }] },
      ],
    },
  );
});

test("a failing statement rolls back the whole batch and reports its index", async () => {
  const insert = { ...INSERT_ACCOUNT, params: ["b@example.com"] };
  assert.deepEqual(await execute([insert, insert]), { error: "ER_DUP_ENTRY", statement: 1 });
  assert.deepEqual(await execute([{ sql: "SELECT COUNT(*) AS n FROM accounts WHERE email = 'b@example.com'", params: [] }]), {
    results: [{ rows: [{ n: "0" }] }],
  });
});

test("stacked statements are rejected", async () => {
  assert.deepEqual(await execute([{ sql: "SELECT 1; DELETE FROM accounts", params: [] }]), { error: "ER_PARSE_ERROR", statement: 0 });
});
