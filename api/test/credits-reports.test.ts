import assert from 'node:assert/strict';
import { test } from 'node:test';
import { debitReport, refundReport } from '../src/credits/reports.ts';
import type { Db, Outcome, Statement } from '../src/db.ts';

const REPORT = { query: 'q', sources: ['https://a.test'], price: 60 };

// Answers each batch with the next outcome; a SELECT outside a batch returns the existing report.
function fakeDb(...outcomes: Outcome[]) {
	const batches: Statement[][] = [];
	const db: Db = async (batch) => (batches.push(batch), batch[0]!.sql.startsWith('SELECT') ? { ok: true, results: [{ rows: [{ id: '5' }] }] } : outcomes.shift()!);
	return { db, batches };
}

test('a debit creates the pending report, books it against the report id and takes the price from the balance', async () => {
	const { db, batches } = fakeDb({ ok: true, results: [{ insertId: '9' }, {}, {}, {}] });
	assert.deepEqual(await debitReport(db, '7', 'k1', REPORT), { ok: true, reportId: '9' });
	assert.deepEqual(batches[0]!.map((statement) => statement.params), [['7', 'k1', 'q', '["https://a.test"]', 60], ['7', -60], ['7'], [60, '7']]);
	assert.match(batches[0]![1]!.sql, /'report', LAST_INSERT_ID\(\)/);
});

test('insufficient credits and a reused request key are told apart, and nothing else is swallowed', async () => {
	assert.deepEqual(await debitReport(fakeDb({ ok: false, code: 'ER_CHECK_CONSTRAINT_VIOLATED', statement: 3 }).db, '7', 'k1', REPORT), { ok: false, reason: 'insufficient_credits' });
	assert.deepEqual(await debitReport(fakeDb({ ok: false, code: 'ER_DUP_ENTRY', statement: 0 }).db, '7', 'k1', REPORT), { ok: false, reason: 'duplicate', reportId: '5' });
	await assert.rejects(debitReport(fakeDb({ ok: false, code: 'ER_DUP_ENTRY', statement: 1 }).db, '7', 'k1', REPORT));
	await assert.rejects(debitReport(fakeDb({ ok: false, code: 'ER_CHECK_CONSTRAINT_VIOLATED', statement: 0 }).db, '7', 'k1', { ...REPORT, price: 0 }));
});

test('a refund happens once and never for a report that is not pending', async () => {
	assert.equal(await refundReport(fakeDb({ ok: true, results: [{ affectedRows: 1 }, { affectedRows: 1 }, { affectedRows: 1 }] }).db, '7', '9'), true);
	assert.equal(await refundReport(fakeDb({ ok: false, code: 'ER_DUP_ENTRY', statement: 1 }).db, '7', '9'), false);
	assert.equal(await refundReport(fakeDb({ ok: true, results: [{ affectedRows: 0 }, { affectedRows: 0 }, { affectedRows: 0 }] }).db, '7', '9'), false);
});
