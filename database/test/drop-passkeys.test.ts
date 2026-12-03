import assert from "node:assert/strict";
import { test } from "node:test";
import { createConnection, type ResultSetHeader, type RowDataPacket } from "mysql2/promise";
import { mysqlOptions } from "../src/env.ts";
import { connectMigratedAsApp, TEST_DATABASE } from "./database.ts";

test("passkey tables and session scope are gone, and the app user keeps no grant on them", async () => {
  const app = await connectMigratedAsApp();
  // Asked as root: after the REVOKE the app user could no longer see a table that was left behind.
  const root = await createConnection(mysqlOptions());
  const [tables] = await root.query<RowDataPacket[]>("SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME IN ('passkeys', 'webauthn_challenges')", [TEST_DATABASE]);
  await root.end();
  assert.deepEqual(tables, []);
  const [account] = await app.execute<ResultSetHeader>("INSERT INTO accounts (email, created_at) VALUES ('a@example.com', NOW())");
  await app.execute("INSERT INTO sessions (token_hash, account_id, created_at, expires_at) VALUES (?, ?, NOW(), NOW())", ["a".repeat(64), account.insertId]);
  const [grants] = await app.query<RowDataPacket[]>("SHOW GRANTS FOR CURRENT_USER()");
  const ours = grants.map((row) => String(Object.values(row)[0])).filter((grant) => grant.includes(`\`${TEST_DATABASE}\``));
  assert.ok(ours.length > 0);
  assert.ok(!ours.some((grant) => /passkeys|webauthn_challenges/.test(grant)), ours.join("\n"));
});
