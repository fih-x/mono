import { selectRows, type Db } from '../db.ts';

export type Debit = { ok: true; reportId: string } | { ok: false; reason: 'insufficient_credits' } | { ok: false; reason: 'duplicate'; reportId: string };

// Creates the pending report and takes its price in one batch. The zero-balance upsert only makes sure the row exists:
// MySQL checks CHECK (balance >= 0) on an upsert's insert values before the duplicate path, so the debit is a plain UPDATE.
export async function debitReport(db: Db, accountId: string, requestKey: string, report: { query: string; sources: unknown; price: number }): Promise<Debit> {
	const outcome = await db([
		{ sql: "INSERT INTO reports (account_id, request_key, query, sources, price, status, created_at) VALUES (?, ?, ?, ?, ?, 'pending', NOW())", params: [accountId, requestKey, report.query, JSON.stringify(report.sources), report.price] },
		{ sql: "INSERT INTO credit_ledger (account_id, delta, kind, ref) VALUES (?, ?, 'report', LAST_INSERT_ID())", params: [accountId, -report.price] },
		{ sql: 'INSERT INTO credit_balances (account_id, balance) VALUES (?, 0) ON DUPLICATE KEY UPDATE balance = balance', params: [accountId] },
		{ sql: 'UPDATE credit_balances SET balance = balance - ? WHERE account_id = ?', params: [report.price, accountId] },
	]);
	if (outcome.ok) return { ok: true, reportId: String(outcome.results[0]!.insertId) };
	if (outcome.code === 'ER_CHECK_CONSTRAINT_VIOLATED' && outcome.statement === 3) return { ok: false, reason: 'insufficient_credits' };
	if (outcome.code !== 'ER_DUP_ENTRY' || outcome.statement !== 0) throw new Error(`report debit rejected: ${outcome.code}`);
	const [existing] = await selectRows(db, 'SELECT id FROM reports WHERE account_id = ? AND request_key = ?', [accountId, requestKey]);
	return { ok: false, reason: 'duplicate', reportId: String(existing!.id) };
}

// Fails a pending report and returns its price, once: the price comes from the report row, a done report refunds nothing,
// and a second refund hits UNIQUE (kind, ref) on the ledger. True when this call refunded.
export async function refundReport(db: Db, accountId: string, reportId: string): Promise<boolean> {
	const outcome = await db([
		{ sql: "UPDATE reports SET status = 'failed' WHERE id = ? AND account_id = ? AND status = 'pending'", params: [reportId, accountId] },
		{ sql: "INSERT INTO credit_ledger (account_id, delta, kind, ref) SELECT account_id, price, 'refund', id FROM reports WHERE id = ? AND account_id = ? AND status = 'failed'", params: [reportId, accountId] },
		{ sql: "UPDATE credit_balances b JOIN reports r ON r.account_id = b.account_id SET b.balance = b.balance + r.price WHERE r.id = ? AND r.account_id = ? AND r.status = 'failed'", params: [reportId, accountId] },
	]);
	if (!outcome.ok && outcome.code === 'ER_DUP_ENTRY' && outcome.statement === 1) return false;
	if (!outcome.ok) throw new Error(`report refund rejected: ${outcome.code}`);
	return outcome.results[1]!.affectedRows === 1;
}
