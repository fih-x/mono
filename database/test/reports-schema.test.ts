import assert from "node:assert/strict";
import { test } from "node:test";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { connectMigratedAsApp } from "./database.ts";

const REPORT = "INSERT INTO reports (account_id, request_key, query, sources, price, status, created_at) VALUES (?, ?, 'q', '[]', ?, 'pending', NOW())";
const LEDGER = "INSERT INTO credit_ledger (account_id, delta, kind, ref) VALUES (?, ?, ?, ?)";

test("reports: one per request key, one debit and one refund each, only status and body change, never deleted directly, gone with the account", async () => {
  const app = await connectMigratedAsApp();
  const [account] = await app.execute<ResultSetHeader>("INSERT INTO accounts (email, created_at) VALUES ('a@example.com', NOW())");
  const id = account.insertId;
  const [report] = await app.execute<ResultSetHeader>(REPORT, [id, "k1", 60]);
  await assert.rejects(app.execute(REPORT, [id, "k1", 60]), { code: "ER_DUP_ENTRY" });
  await assert.rejects(app.execute(REPORT, [id, "k2", 0]), { code: "ER_CHECK_CONSTRAINT_VIOLATED" });
  for (const [delta, kind] of [[-60, "report"], [60, "refund"]] as const) {
    await app.execute(LEDGER, [id, delta, kind, String(report.insertId)]);
    await assert.rejects(app.execute(LEDGER, [id, delta, kind, String(report.insertId)]), { code: "ER_DUP_ENTRY" }, kind);
  }
  await assert.rejects(app.execute(LEDGER, [id, 1, "bonus", "x"]), { code: "WARN_DATA_TRUNCATED" });
  await app.execute("UPDATE reports SET status = 'done', body = 'text' WHERE id = ?", [report.insertId]);
  await assert.rejects(app.execute("UPDATE reports SET price = 1 WHERE id = ?", [report.insertId]), { code: "ER_COLUMNACCESS_DENIED_ERROR" });
  await assert.rejects(app.execute("DELETE FROM reports"), { code: "ER_TABLEACCESS_DENIED_ERROR" });
  await app.execute("DELETE FROM accounts WHERE id = ?", [id]);
  const [rows] = await app.query<RowDataPacket[]>("SELECT COUNT(*) AS n FROM reports");
  assert.equal(rows[0]?.["n"], 0);
});
