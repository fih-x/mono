import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildApp } from '../src/app.ts';
import type { Db, Row, Statement } from '../src/db.ts';
import { TEST_CONFIG } from './helpers.ts';

const AUTH = { authorization: `Bearer ${'a'.repeat(43)}` };
const AUTH_TIME = '2026-01-01 00:00:00';

test('balance is the caller account balance as a decimal string, 0 without a row', async () => {
	// Answers statements in order: token lookup, balance, token lookup, balance.
	const answers: Row[][] = [[{ account_id: '7', auth_time: AUTH_TIME }], [{ balance: '9007199254740993' }], [{ account_id: '8', auth_time: AUTH_TIME }], []];
	const statements: Statement[] = [];
	const db: Db = async (batch) => {
		statements.push(...batch);
		return { ok: true, results: [{ rows: answers[statements.length - 1]! }] };
	};
	const app = buildApp(TEST_CONFIG, db, { write() {} });
	assert.equal((await app.inject({ url: '/api/credits/balance' })).statusCode, 401);
	assert.deepEqual((await app.inject({ url: '/api/credits/balance', headers: AUTH })).json(), { balance: '9007199254740993' });
	assert.deepEqual(statements[1]?.params, ['7']);
	assert.deepEqual((await app.inject({ url: '/api/credits/balance', headers: AUTH })).json(), { balance: '0' });
	assert.deepEqual(statements[3]?.params, ['8']);
});
