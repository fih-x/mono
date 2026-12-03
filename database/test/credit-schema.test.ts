import assert from "node:assert/strict";
import { test } from "node:test";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { connectMigratedAsApp } from "./database.ts";

test("credit tables: one grant per order, no negative balance, ledger append-only, account deletion cascades", async () => {
  const app = await connectMigratedAsApp();
  const [account] = await app.execute<ResultSetHeader>(
    "INSERT INTO accounts (email, display_name, created_at) VALUES ('a@example.com', 'A', NOW())",
  );
  const id = account.insertId;
  await app.execute("INSERT INTO credit_ledger (account_id, delta, kind, ref) VALUES (?, 5, 'purchase', 'ord_1')", [id]);
  await app.execute("INSERT INTO credit_balances VALUES (?, 5) ON DUPLICATE KEY UPDATE balance = balance + 5", [id]);
  await assert.rejects(app.execute("INSERT INTO credit_ledger (account_id, delta, kind, ref) VALUES (?, 5, 'purchase', 'ord_1')", [id]), {
    code: "ER_DUP_ENTRY",
  });
  await assert.rejects(app.execute("UPDATE credit_balances SET balance = balance - 6 WHERE account_id = ?", [id]), {
    code: "ER_CHECK_CONSTRAINT_VIOLATED",
  });
  await assert.rejects(app.execute("UPDATE credit_ledger SET delta = 6"), { code: "ER_TABLEACCESS_DENIED_ERROR" });
  await assert.rejects(app.execute("DELETE FROM credit_ledger"), { code: "ER_TABLEACCESS_DENIED_ERROR" });
  await app.execute("DELETE FROM accounts WHERE id = ?", [id]);
  for (const table of ["credit_ledger", "credit_balances"]) {
    const [rows] = await app.query<RowDataPacket[]>(`SELECT COUNT(*) AS n FROM ${table}`);
    assert.equal(rows[0]?.["n"], 0, table);
  }
});
