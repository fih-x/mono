import assert from "node:assert/strict";
import { test } from "node:test";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { connectMigratedAsApp } from "./database.ts";

test("passkey tables: ids are case-sensitive and up to 1366 characters, challenges consume once, account deletion cascades", async () => {
  const app = await connectMigratedAsApp();
  const [account] = await app.execute<ResultSetHeader>("INSERT INTO accounts (email, created_at) VALUES ('a@example.com', NOW())");
  const id = account.insertId;
  await app.execute("INSERT INTO passkeys VALUES ('AbC', ?, 'key', 0, NOW(), NULL), ('abc', ?, 'key', 0, NOW(), NULL)", [id, id]);
  await app.execute("INSERT INTO passkeys VALUES (?, ?, 'key', 0, NOW(), NULL)", ["x".repeat(1366), id]);
  await app.execute("UPDATE passkeys SET counter = 1, last_used_at = NOW() WHERE credential_id = 'AbC'");
  await app.execute("INSERT INTO webauthn_challenges VALUES ('Ch', NULL, NOW()), ('ch', ?, NOW())", [id]);
  await app.beginTransaction();
  const [locked] = await app.query<RowDataPacket[]>("SELECT challenge FROM webauthn_challenges WHERE challenge = 'Ch' FOR UPDATE");
  await app.query("DELETE FROM webauthn_challenges WHERE challenge = 'Ch'");
  await app.commit();
  assert.deepEqual(locked, [{ challenge: "Ch" }]);
  await app.execute("DELETE FROM accounts WHERE id = ?", [id]);
  for (const table of ["passkeys", "webauthn_challenges"]) {
    const [rows] = await app.query<RowDataPacket[]>(`SELECT COUNT(*) AS n FROM ${table}`);
    assert.equal(rows[0]?.["n"], 0, table);
  }
});
