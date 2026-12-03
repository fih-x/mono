import assert from "node:assert/strict";
import { test } from "node:test";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { connectMigratedAsApp } from "./database.ts";

const INSERT = "INSERT INTO api_keys (account_id, key_hash, prefix, created_at) VALUES (?, ?, 'ak_abcdefg', NOW())";

test("api keys: hashes are unique, rows are never updated, account deletion cascades", async () => {
  const app = await connectMigratedAsApp();
  const [account] = await app.execute<ResultSetHeader>("INSERT INTO accounts (email, created_at) VALUES ('a@example.com', NOW())");
  await app.execute(INSERT, [account.insertId, "a".repeat(64)]);
  await assert.rejects(app.execute(INSERT, [account.insertId, "a".repeat(64)]), { code: "ER_DUP_ENTRY" });
  await assert.rejects(app.execute("UPDATE api_keys SET prefix = 'ak_zzzzzzz'"), { code: "ER_TABLEACCESS_DENIED_ERROR" });
  await app.execute(INSERT, [account.insertId, "b".repeat(64)]);
  await app.execute("DELETE FROM api_keys WHERE key_hash = ?", ["b".repeat(64)]);
  await app.execute("DELETE FROM accounts WHERE id = ?", [account.insertId]);
  const [rows] = await app.query<RowDataPacket[]>("SELECT COUNT(*) AS n FROM api_keys");
  assert.equal(rows[0]?.["n"], 0);
});
