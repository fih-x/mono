import assert from "node:assert/strict";
import { test } from "node:test";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { connectMigratedAsApp } from "./database.ts";

const HASH = "a".repeat(64);

test("auth tables: identities and emails are unique, account deletion cascades", async () => {
  const app = await connectMigratedAsApp();
  const [account] = await app.execute<ResultSetHeader>(
    "INSERT INTO accounts (email, display_name, created_at) VALUES ('a@example.com', 'A', NOW())",
  );
  const id = account.insertId;
  await app.execute("INSERT INTO identities VALUES ('github', '1', ?, NOW())", [id]);
  await assert.rejects(app.execute("INSERT INTO identities VALUES ('github', '1', ?, NOW())", [id]), { code: "ER_DUP_ENTRY" });
  await assert.rejects(app.execute("INSERT INTO accounts (email, display_name, created_at) VALUES ('A@example.com', 'B', NOW())"), {
    code: "ER_DUP_ENTRY",
  });
  await app.execute("INSERT INTO sessions (token_hash, account_id, created_at, expires_at, scope) VALUES (?, ?, NOW(), NOW(), 'full')", [HASH, id]);
  await app.execute("INSERT INTO oauth_codes VALUES (?, ?, 'https://example.com/cb', ?, NOW(), NOW(), NULL)", [HASH, id, "c".repeat(43)]);
  await app.execute("INSERT INTO access_tokens VALUES (?, ?, ?, NOW(), NOW())", [HASH, id, HASH]);
  await app.execute("DELETE FROM accounts WHERE id = ?", [id]);
  for (const table of ["identities", "sessions", "oauth_codes", "access_tokens"]) {
    const [rows] = await app.query<RowDataPacket[]>(`SELECT COUNT(*) AS n FROM ${table}`);
    assert.equal(rows[0]?.["n"], 0, table);
  }
});
