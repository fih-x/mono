import assert from "node:assert/strict";
import { test } from "node:test";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { connectMigratedAsApp } from "./database.ts";

test("every session names its scope: full or enroll, nothing else, and no default", async () => {
  const app = await connectMigratedAsApp();
  const [account] = await app.execute<ResultSetHeader>("INSERT INTO accounts (email, created_at) VALUES ('a@example.com', NOW())");
  const insert = "INSERT INTO sessions (token_hash, account_id, created_at, expires_at, scope) VALUES (?, ?, NOW(), NOW(), ?)";
  await assert.rejects(app.execute("INSERT INTO sessions (token_hash, account_id, created_at, expires_at) VALUES (?, ?, NOW(), NOW())", ["a".repeat(64), account.insertId]), {
    code: "ER_NO_DEFAULT_FOR_FIELD",
  });
  await app.execute(insert, ["b".repeat(64), account.insertId, "full"]);
  await app.execute(insert, ["c".repeat(64), account.insertId, "enroll"]);
  for (const scope of ["admin", "FULL"]) {
    await assert.rejects(app.execute(insert, ["d".repeat(64), account.insertId, scope]), { code: "ER_CHECK_CONSTRAINT_VIOLATED" }, scope);
  }
  const [rows] = await app.query<RowDataPacket[]>("SELECT scope FROM sessions ORDER BY token_hash");
  assert.deepEqual(rows, [{ scope: "full" }, { scope: "enroll" }]);
});
